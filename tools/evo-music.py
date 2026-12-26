#!/usr/bin/env python3
"""Serves Evo on this computer and lets the page hear what the computer plays.

Usage: python3 tools/evo-music.py [port]        (default 8092)
       python3 tools/evo-music.py 0 --play x.wav     a 16-bit WAV in place of the computer's sound, in real time (for the tests)

It listens on 127.0.0.1 only. GET /sound streams what the current output device plays (its monitor, 32-bit floats, stereo, 48 kHz) and
follows the default output when it changes. It is read with pw-record, only while a page has music on; nothing you hear changes and no setting is touched.
Only a monitor is ever passed on: while the recording is linked to anything else, a microphone for example, the page gets silence.
GET /sound/from?id=<n> says which output that is. Other web sites cannot read either: both need a header that browsers send to the same site only.
"""
import array, functools, itertools, json, os, shutil, subprocess, sys, threading, time, wave
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ADDRESS = ('/evo/index.html?n=256#sp=R5,B25..42,S24..46,W-1;R3,B8..14,S6..14,W-1&mu32=279429&r=1..6&w=-1..-1&kin=3&L=160&D=0&P=225'
           '&bw=47&sw=0&K=32&shape=1&prof=2&start=patches,0.5&seed=2304955781')
RATE, SILENCE = 48000, bytes(1024 * 8)
ids, live = itertools.count(1), {}


def linked(name):
    """The output a recording listens to: {output, monitor, late}. late: what the device adds after the monitor, in ms, as far as it says."""
    graph = json.loads(subprocess.run(['pw-dump'], capture_output=True, timeout=5).stdout)
    info = {o['id']: o.get('info') or {} for o in graph}
    prop = lambda i: info.get(i, {}).get('props') or {}
    me = next((i for i in info if prop(i).get('node.name') == name), None)
    links = [v for v in info.values() if me is not None and v.get('input-node-id') == me]
    if not links:
        return {'output': None, 'monitor': False, 'late': 0}
    node = links[0]['output-node-id']
    late = next((q for q in (info[node].get('params') or {}).get('Latency') or [] if q.get('direction') == 'Input'), {})
    return {'output': None if prop(node).get('node.name') == 'auto_null' else prop(node).get('node.description') or prop(node).get('node.name'),
            # both, because the port of a virtual microphone calls itself a monitor too
            'monitor': all(str(prop(v['output-node-id']).get('media.class')).startswith('Audio/Sink') and prop(v['output-port-id']).get('port.monitor') is True for v in links),
            'late': round(1000 * (late.get('maxQuantum', 0) * 1024 + late.get('maxRate', 0)) / RATE + late.get('maxNs', 0) / 1e6)}


class Handler(SimpleHTTPRequestHandler):
    wav = sound = None

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def reply(self, code, body):
        body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        port = self.server.server_address[1]
        if self.headers.get('Host') not in (f'127.0.0.1:{port}', f'localhost:{port}'):
            return self.reply(403, {'error': 'this address only answers on this computer'})
        url = urlsplit(self.path)
        if url.path not in ('/sound', '/sound/from'):
            return super().do_GET()
        if self.headers.get('X-Evo') != '1':
            return self.reply(403, {'error': 'for the Evo page only'})
        if url.path == '/sound/from':
            return self.reply(200, live.get(int(parse_qs(url.query).get('id', ['0'])[0]), {}))
        if self.wav is None and not (shutil.which('pw-record') and shutil.which('pw-dump')):
            return self.reply(503, {'error': 'pw-record is missing (PipeWire tools)'})
        me = next(ids)
        self.connection.setsockopt(6, 1, 1)                      # TCP_NODELAY
        self.send_response(200)
        self.send_header('Content-Type', 'application/octet-stream')
        self.send_header('Evo-Id', str(me))
        self.send_header('Evo-Start', str(time.time() * 1000))
        self.end_headers()
        try:
            (self.play if self.wav else self.listen)(me)
        except (BrokenPipeError, ConnectionResetError):
            pass
        finally:
            live.pop(me, None)

    def listen(self, me):
        name = f'evo-music-{os.getpid()}-{me}'
        props = f'{{ stream.capture.sink=true node.name={name} node.description="Evo music" state.restore-target=false state.restore-props=false }}'
        rec = subprocess.Popen(['pw-record', '-P', props, '--format', 'f32', '--rate', str(RATE), '--channels', '2', '--latency', '1024', '-'],
                               stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        live[me] = {'output': None, 'monitor': False, 'late': 0}

        def watch():
            while rec.poll() is None:
                try:
                    live[me] = linked(name)
                except Exception:
                    live[me] = {'output': None, 'monitor': False, 'late': 0}
                time.sleep(.1 if not live[me]['monitor'] else 1)
        threading.Thread(target=watch, daemon=True).start()
        try:
            while data := os.read(rec.stdout.fileno(), 65536):
                self.wfile.write(data if live[me]['monitor'] else bytes(len(data)))
        finally:
            rec.terminate()
            rec.wait()

    def play(self, me):
        live[me] = {'output': os.path.basename(self.wav), 'monitor': True, 'late': 0}
        both = self.sound
        start = time.time()
        for k in itertools.count():
            time.sleep(max(0, start + (k + 1) * 1024 / RATE - time.time()))      # a block is there once it has been played, as with pw-record
            self.wfile.write(both[8192 * k:8192 * (k + 1)].ljust(8192, b'\0') if 8192 * k < len(both) else SILENCE)


if __name__ == '__main__':
    args = sys.argv[1:]
    if '--play' in args:
        i = args.index('--play')
        Handler.wav = args[i + 1]
        with wave.open(Handler.wav) as w:
            assert w.getsampwidth() == 2 and w.getframerate() == RATE, 'a 16-bit WAV at 48 kHz, please'
            one, a = w.getnchannels() == 1, array.array('h', w.readframes(w.getnframes()))
        Handler.sound = array.array('f', (v / 32768 for v in a for _ in range(2 if one else 1))).tobytes()
        del args[i:i + 2]
    try:
        server = ThreadingHTTPServer(('127.0.0.1', int(args[0]) if args else 8092), functools.partial(Handler, directory=ROOT))
    except OSError as e:
        sys.exit(f'Port {args[0] if args else 8092} is taken ({e.strerror}). Another one: python3 tools/evo-music.py 8093')
    server.daemon_threads = True
    print(f'Evo: http://127.0.0.1:{server.server_address[1]}{ADDRESS}\nOpen it, press "music" and play anything on this computer. Ctrl+C stops.', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
