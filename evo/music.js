// Evo plays along with music: a file, a browser tab or an audio input. The sound is analysed here and goes nowhere else.
// Nothing is drawn over the world. The music moves its settings: generations per second, P, prof, L and K, none of which needs a restart.
// What each of them does to a running world was measured first (tools/evo-music-probe.mjs, PLAN.md "Music"):
//   prof near instead of ring, for a tenth of a second   the stripes break into foam within a frame and knit together again in about 100 generations
//   P down                                               motion falls by three quarters in 50 ms, stripes come out clean
//   L, K                                                 L at once, K weakly; both are safe to hold
//   mu32                                                 nothing to see for half a second, and what it brings stays: never touched
//   kin                                                  the world does not come back within the 0.65 s watched: never touched
// An answer takes generations, not milliseconds, so a beat also brings a burst of them.
// The analysis and the mapping are plain functions of the samples and the time, so tools/evo-music-*.mjs run the same code in Node.

// ---- analysis ----
const SIZE = 2048, BANDS = 24;
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const ease = (dt, tau) => 1 - Math.exp(-dt / tau);
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1;for (; j & b; b >>= 1) j ^= b;j ^= b;
    if (i < j) {let t = re[i];re[i] = re[j];re[j] = t;t = im[i];im[i] = im[j];im[j] = t}
  }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, a = -2 * Math.PI / len;
    for (let k = 0; k < h; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k);
      for (let i = k; i < n; i += len) {
        const x = re[i + h] * c - im[i + h] * s, y = re[i + h] * s + im[i + h] * c;
        re[i + h] = re[i] - x;im[i + h] = im[i] - y;re[i] += x;im[i] += y;
      }
    }
  }
}
// Places a value within its own recent past: 0.5 is the usual, 0 and 1 are two usual deviations away. It learns fast at first.
function relative(tau, least, first = .4) {
  let mean = 0, dev = 0, seen = 0;
  return (x, dt, learn = true) => {
    if (learn) {
      if (!seen) mean = x;
      seen += dt;
      const k = ease(dt, Math.min(tau, first + seen));
      dev += (Math.abs(x - mean) - dev) * k;mean += (x - mean) * k;
    }
    return clamp(.5 + (x - mean) / (4 * Math.max(dev, least)));
  };
}
const QUIET = -68, HEARD = -62;                         // dB below full scale: silence begins under the first and ends over the second
// feed(samples, dt): the last SIZE samples and the seconds since the last call. All results are 0 to 1:
//   on (0 in silence), loud, bass, mid, treble, bright (dark to bright), section (loudness over seconds against the last minute),
//   beat (0, or the strength of an onset found in this call).
export function analyser(rateHz) {
  const re = new Float64Array(SIZE), im = new Float64Array(SIZE), win = new Float64Array(SIZE), hann = new Float64Array(SIZE), hz = rateHz / SIZE;
  // Two windows, two spectra out of one transform (one in the real part, one in the imaginary): win rises slowly and falls in the last
  // 256 samples, so a new sound counts almost at once, but it smears; hann keeps the bands apart and is for the levels.
  for (let i = 0; i < SIZE; i++) hann[i] = .5 - .5 * Math.cos(2 * Math.PI * (i + .5) / SIZE);
  for (let i = 0; i < SIZE; i++) win[i] = i < SIZE - 256 ? Math.sin(Math.PI / 2 * i / (SIZE - 256)) ** 2 : Math.cos(Math.PI / 2 * (i - SIZE + 256) / 256) ** 2;
  const edge = Array.from({length: BANDS + 1}, (_, i) => Math.round(35 * (13000 / 35) ** (i / BANDS) / hz));
  for (let i = 1; i <= BANDS; i++) edge[i] = Math.max(edge[i], edge[i - 1] + 1);
  const range = (lo, hi) => [Math.max(1, Math.round(lo / hz)), Math.min(SIZE / 2, Math.round(hi / hz))];
  const three = [range(30, 160), range(160, 2000), range(2000, 12000)];
  const rel = {loud: relative(15, 2), bass: relative(12, 2.5), mid: relative(12, 2.5), treble: relative(12, 2.5), bright: relative(12, .25), section: relative(45, 2.5, 6)};
  const now = {on: 0, level: -100, loud: 0, bass: 0, mid: 0, treble: 0, bright: .5, section: .5, beat: 0};
  let was = new Float64Array(BANDS), was2 = was, usual = 0, spread = 0, since = 9, slow = null, sounding = 0, top = 1e-9;
  const smooth = (k, v, dt, up, down) => {now[k] += (v - now[k]) * ease(dt, v > now[k] ? up : down)};
  return (x, dt) => {
    let ms = 0;for (let i = SIZE / 2; i < SIZE; i++) ms += x[i] * x[i];
    now.level = 10 * Math.log10(ms / (SIZE / 2) + 1e-12);
    now.beat = 0;since += dt;
    const sound = now.level > (sounding ? QUIET : HEARD);
    now.on += ((sound ? 1 : 0) - now.on) * ease(dt, sound ? .05 : .35);
    if (!sound) {
      sounding = 0;was2 = was;was = new Float64Array(BANDS);usual -= usual * ease(dt, .6);spread -= spread * ease(dt, .6);
      for (const k of ['loud', 'bass', 'mid', 'treble']) smooth(k, 0, dt, .1, .2);
      return now;
    }
    sounding += dt;
    for (let i = 0; i < SIZE; i++) {re[i] = x[i] * win[i];im[i] = x[i] * hann[i]}
    fft(re, im);
    const quick = (a, b) => {let s = 0;for (let i = a; i < b; i++) s += (re[i] + re[SIZE - i]) ** 2 + (im[i] - im[SIZE - i]) ** 2;return s / 4};
    const pow = (a, b) => {let s = 0;for (let i = a; i < b; i++) s += (im[i] + im[SIZE - i]) ** 2 + (re[SIZE - i] - re[i]) ** 2;return s / 4};
    const db = p => 10 * Math.log10(p + 1e-9);
    const all = pow(1, SIZE / 2);
    smooth('loud', rel.loud(now.level, dt), dt, .03, .12);
    ['bass', 'mid', 'treble'].forEach((k, i) => {
      const p = pow(...three[i]), there = clamp((db(p) - db(all) + 40) / 12);      // a band 40 dB under the whole is not heard
      smooth(k, there * rel[k](db(Math.max(p, all * 1e-4)), dt), dt, .03, .12);
    });
    slow = slow === null ? now.level : slow + (now.level - slow) * ease(dt, Math.min(3, .3 + sounding));
    now.section += (rel.section(slow, dt, sounding > 1.5) - now.section) * ease(dt, 1);
    // onsets: how much the bands rose since the call before last, in a log scale against the loudest band of the recent past
    const lev = new Float64Array(BANDS);let most = 0, cen = 0, sum = 0;
    for (let b = 0; b < BANDS; b++) {const p = quick(edge[b], edge[b + 1]);lev[b] = p;most = Math.max(most, p);const a = Math.sqrt(pow(edge[b], edge[b + 1]));cen += a * b;sum += a}
    smooth('bright', rel.bright(cen / (sum + 1e-9), dt), dt, .08, .2);
    top = Math.max(most, top * Math.exp(-dt / 4));
    for (let b = 0; b < BANDS; b++) lev[b] = Math.log(1 + 300 * lev[b] / top);
    let rise = 0;for (let b = 0; b < BANDS; b++) rise += Math.max(0, lev[b] - Math.max(was[b], was2[b]));
    rise /= BANDS;
    const over = rise - usual - 4 * spread;
    if (over > .05 && since > .11) {now.beat = clamp(over / .8, .15);since = 0}
    // what is usual is learnt from capped rises, or the beats of a sparse track would lift their own threshold
    const k = ease(dt, Math.min(1.2, .1 + sounding)), r = Math.min(rise, usual + 2 * spread + .04);spread += (Math.abs(r - usual) - spread) * k;usual += (r - usual) * k;
    was2 = was;was = lev;
    return now;
  };
}

// ---- mapping ----
// Three ways to move: 'beats' (a beat breaks the pattern), 'tone' (dark sound ring, middle flat, bright near), 'gentle' (pace only).
// All of them: loudness sets the pace and P, a whole section's loudness sets life and takeover.
export const MOVES = [['beats', 'beats break the pattern'], ['tone', 'bright or dark picks the pattern'], ['gentle', 'pace only']];
const FAST = 480, REST = 60;
// Generations to make this frame out of what is owed: always an even number. Parts of a world can flip every generation; with an odd
// number a frame, the screen would show that as flicker, up to 30 flashes a second in large patches.
export const due = (owed, cap = 32) => 2 * Math.floor(Math.min(owed, Math.max(2, cap)) / 2);
const step8 = v => 8 * Math.round(v / 8);
export function mapper() {
  let burst = 0, held = 0, broken = 0, since = 9, tone = 2, strong = 0;
  // f: what the analyser returned; own: the world's own meta-rules; rate: its own generations a second. Gives {rate, set}.
  return (f, own, rate, mode, dt) => {
    since += dt;held -= dt;if (held <= 0) burst *= Math.exp(-dt / .12);broken -= dt;
    strong *= Math.exp(-dt / 5);
    if (f.beat) {
      strong = Math.max(strong, f.beat);
      // a strong beat gets the full pace for a moment, the small ones between (hats, notes) a nudge
      const main = f.beat > .6 * strong;
      if (main) held = .06;
      burst = Math.max(burst, main ? 1 : .6 * f.beat / strong);
      // at most once in 0.46 s whatever the music does: it changes the light of the whole picture, and three flashes a second are the limit
      if (mode === 'beats' && since > .46 && main) {broken = .075 + .05 * f.beat;since = 0}
    }
    const on = f.on, lo = Math.min(rate, REST), hi = Math.max(rate, FAST), pace = clamp(.15 * f.section + .95 * f.loud - .05);
    const lively = lo * (hi / lo) ** (mode === 'gentle' ? pace : Math.max(pace * .6, burst));
    const out = {rate: rate * (lively / rate) ** on, set: {}}, set = out.set;
    if (on < .02) return out;
    const mix = (a, b, t) => a + (b - a) * t, s = clamp(1.6 * (f.section - .5) + .5);
    set.P = clamp(step8(own.P * mix(1, mix(.45, 1, Math.max(f.loud, mode === 'gentle' ? 0 : burst)), on)), 1, own.P);
    // slow ones, only where the world uses the setting at all, within bounds the world lives in
    if (own.L) set.L = Math.round(clamp(step8(own.L * mix(1, mix(1.3, .55, s), on)), Math.min(own.L, 40), 255));
    if (own.K) set.K = Math.round(clamp(step8(own.K + on * mix(-.5 * own.K, 64, s)), 0, 256));
    if (mode === 'beats' && broken > 0) set.prof = own.prof === 1 ? 2 : 1;
    if (mode === 'tone') {                              // with a margin, so it does not flicker between two
      const b = f.bright, up = [.72, 9, .5], down = [.4, .62, -9];     // by prof: 0 flat, 1 near, 2 ring
      if (since > .34) {const next = b > up[tone] ? (tone === 2 ? 0 : 1) : b < down[tone] ? (tone === 1 ? 0 : 2) : tone;if (next !== tone) {tone = next;since = 0}}
      if (on > .5) set.prof = tone;
    }
    for (const k in set) if (set[k] === own[k]) delete set[k];
    return out;
  };
}

// ---- performances: every generation since the world's seed, with the settings it was made with ----
// {evo: 1, page, frames: [ms, generations, index into sets, ...], sets, cells, track}. sets[0] is {}: the world's own settings.
// ms 0 marks generations made while no music played; a replay runs through them without waiting.
export function recorder() {
  const frames = [], sets = [{}], index = new Map([['{}', 0]]);let gen = 0, ms = 0;
  return {frames, sets, get gen() {return gen}, get ms() {return ms},
    add(t, n, set) {
      const key = JSON.stringify(set);let i = index.get(key);
      if (i === undefined) {i = sets.length;sets.push({...set});index.set(key, i)}
      frames.push(Math.round(t * 10) / 10, n, i);gen += n;ms += t;
    }};
}
// a fingerprint of all cells: alive, age and genome
export function cellsOf(s) {
  let h = 0;
  for (let i = 0; i < s.alive.length; i++) if (s.alive[i]) for (const v of [i, s.age[i], s.genome[4 * i], s.genome[4 * i + 1], s.genome[4 * i + 2], s.genome[4 * i + 3]]) h = (Math.imul(h, 0x01000193) ^ v) >>> 0;
  return h;
}

// ---- the page ----
if (typeof document !== 'undefined') page();
function page() {
  const $ = id => document.getElementById(id), evo = window.__evo, world = evo.music;
  const say = (t = '') => {$('mus-say').textContent = t};
  for (const [v, t] of MOVES) $('mus-moves').add(new Option(v, v)), $('mus-moves').lastChild.title = t;
  const about = () => {$('mus-about').textContent = MOVES.find(m => m[0] === $('mus-moves').value)[1]};
  $('mus-moves').value = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'gentle' : 'beats';about();$('mus-moves').onchange = about;

  let ctx = null, node = null, source = null, stream = null, url = null, kind = '', name = '', address = '';
  let feed = null, map = null, rec = null, stirs = -1, sound = false,   // sound: the record is whole, from the seed on
    owed = 0, playing = null, last = {};
  const buf = new Float32Array(SIZE), audio = $('mus-audio');

  // the record starts at the world's seed; generations made while no music played go in as one stretch
  function sync() {
    const w = world.now();
    if (!rec || w.stirs !== stirs || w.gen < rec.gen) {rec = recorder();stirs = w.stirs;address = w.address;sound = w.seeded}
    if (w.address !== address) sound = false;                  // a setting of its own was changed without a restart
    if (w.gen > rec.gen) rec.add(0, w.gen - rec.gen, {});
  }
  function begin(k, title) {
    for (const prof of [0, 1, 2]) world.prepare({prof});
    feed = analyser(ctx.sampleRate);map = mapper();owed = 0;kind = k;name = title;playing = null;
    $('mus-name').textContent = title;$('mus-stop').disabled = false;document.body.classList.add('playing');
    evo.pause(false);sync();world.drive(drive);
  }
  function drive(ms) {
    sync();
    node.getFloatTimeDomainData(buf);
    const dt = ms / 1000, w = world.now(), f = feed(buf, dt), m = map(f, evo.meta(), w.rate, $('mus-moves').value, dt);
    owed = Math.min(owed + dt * m.rate, Math.max(2, w.cap));
    const n = due(owed, w.cap);owed -= n;
    world.play(n, m.set);rec.add(ms, n, m.set);
    last = {f: {...f}, rate: m.rate, set: m.set, n, ms};
    meters(f, m);
    $('mus-save').disabled = false;
  }
  const bars = ['loud', 'bass', 'mid', 'treble'];
  let lit = 0;
  function meters(f, m) {
    for (const k of bars) $('mus-' + k).style.transform = `scaleX(${f[k].toFixed(3)})`;
    lit = f.beat ? 1 : lit * .85;$('mus-beat').style.opacity = .15 + .85 * lit;
    $('mus-now').textContent = `${Math.round(m.rate)} gen/s · ${['flat', 'near', 'ring'][m.set.prof ?? evo.meta().prof]}`;
  }
  async function listen() {
    ctx ||= new AudioContext({latencyHint: 'interactive'});
    if (ctx.state !== 'running') {
      const go = ctx.resume();
      await Promise.race([go, new Promise(r => setTimeout(r, 400))]);
      if (ctx.state !== 'running') addEventListener('pointerdown', () => ctx.resume().then(() => {say();if (kind === 'file' && audio.paused) audio.play()}), {once: true});   // a drop is not a click to the browser
    }
    node ||= ctx.createAnalyser();node.fftSize = SIZE;
  }
  function stop() {
    world.drive(null);document.body.classList.remove('playing');playing = null;
    source?.disconnect();source = null;stream?.getTracks().forEach(t => t.stop());stream = null;
    audio.pause();audio.hidden = true;kind = '';$('mus-dev').hidden = true;
    $('mus-name').textContent = 'off';$('mus-stop').disabled = true;$('mus-now').textContent = '';
    for (const k of bars) $('mus-' + k).style.transform = 'scaleX(0)';
    say();
  }

  // a file: heard through the page. The analysis waits as long as the output does, so that picture and sound meet (a Bluetooth headset is late)
  let element = null, wait = null;
  async function file(f) {
    if (/\.json$/i.test(f.name) || f.type === 'application/json') return load(f);
    stop();await listen();
    if (url) URL.revokeObjectURL(url);
    audio.src = url = URL.createObjectURL(f);audio.hidden = false;
    if (!element) {element = ctx.createMediaElementSource(audio);element.connect(ctx.destination);wait = ctx.createDelay(1);element.connect(wait)}
    wait.connect(node);source = wait;
    try {await audio.play()} catch (e) {if (e.name !== 'NotAllowedError') {stop();return say(`Cannot play ${f.name}`)}}
    begin('file', f.name);
    if (ctx.state !== 'running' || audio.paused) say('Click the page to start the sound');
  }
  setInterval(() => {if (kind === 'file' && wait) wait.delayTime.value = Math.max(0, Math.min(.8, (ctx.outputLatency || 0) - .03))}, 500);
  const RAW = {echoCancellation: false, noiseSuppression: false, autoGainControl: false};
  function take(s, k, title) {
    stream = s;source = ctx.createMediaStreamSource(new MediaStream(s.getAudioTracks()));source.connect(node);
    s.getAudioTracks()[0].onended = () => {if (stream === s) {stop();say(`${title} ended`)}};
    begin(k, title);
  }
  async function tab() {
    let s;const c = window.CaptureController && new CaptureController();
    c?.setFocusBehavior?.('no-focus-change');      // Chrome would bring the shared tab to the front, and a page behind another draws once a second
    try {s = await navigator.mediaDevices.getDisplayMedia({...c && {controller: c}, video: true, audio: {...RAW, suppressLocalAudioPlayback: false}, systemAudio: 'include', selfBrowserSurface: 'exclude'})}
    catch (e) {return say(e.name === 'NotAllowedError' ? 'Nothing shared' : `No sound from there: ${e.message}. Share a tab instead of a window or the screen`)}
    if (!s.getAudioTracks().length) {s.getTracks().forEach(t => t.stop());return say('Shared without sound: pick a tab and switch on “Also share tab audio”')}
    stop();await listen();
    s.getVideoTracks().forEach(t => {t.enabled = false});       // the picture is not used; the track stays, because the share ends with it
    take(s, 'tab', 'tab');
  }
  const VIRTUAL = /evo music/i;
  async function input(id) {
    let s;const open = c => navigator.mediaDevices.getUserMedia({audio: {...RAW, ...c}});
    try {
      s = await open(id ? {deviceId: {exact: id}} : {});
      const all = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'), dev = $('mus-dev');
      const pick = id || all.find(d => VIRTUAL.test(d.label))?.deviceId || s.getAudioTracks()[0].getSettings().deviceId;
      if (pick !== s.getAudioTracks()[0].getSettings().deviceId) {s.getTracks().forEach(t => t.stop());s = await open({deviceId: {exact: pick}})}
      stop();await listen();
      dev.textContent = '';for (const d of all) dev.add(new Option(d.label || 'input', d.deviceId));dev.value = pick;dev.hidden = false;
      take(s, 'input', all.find(d => d.deviceId === pick)?.label || 'input');
      if (!VIRTUAL.test(name)) say('This input is a microphone or line. For the sound of VLC or the whole computer, start the “Evo music” input first (evo/MUSIC.md)');
    } catch (e) {say(e.name === 'NotFoundError' ? 'No audio input. Start the “Evo music” input first (evo/MUSIC.md)' : e.name === 'NotAllowedError' ? 'The browser may not use an audio input here' : e.message)}
  }

  // saving and playing a performance
  function performance_() {
    sync();
    return {evo: 1, page: `?n=${evo.N}${address}`, generations: rec.gen, seconds: Math.round(rec.ms / 1000), track: name, cells: cellsOf(evo.state()), sets: rec.sets, frames: rec.frames};
  }
  function save() {
    if (!sound) return say('This world did not start from its seed: restart it (B) to record');
    const p = performance_(), a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(p)], {type: 'application/json'}));a.download = `evo-${p.generations}.json`;a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);say(`Saved ${p.generations} generations`);
  }
  async function load(f) {
    let p;try {p = JSON.parse(await f.text())} catch {}
    if (p?.evo !== 1 || !Array.isArray(p.frames) || !Array.isArray(p.sets)) return say(`${f.name} is not a performance`);
    replay(p);
  }
  function replay(p, fast = false) {
    const n = +/n=(\d+)/.exec(p.page)?.[1];
    if (n !== evo.N) return say(`Recorded on a grid of ${n}: open this page with ?n=${n}, then load it again`);
    stop();world.open(p.page.slice(p.page.indexOf('#')));rec = null;
    for (const s of p.sets) if (s.prof !== undefined) world.prepare(s);
    playing = {p, i: 0, left: 0, due: 0, done: 0, fast};
    $('mus-name').textContent = p.track ? `replay · ${p.track}` : 'replay';$('mus-stop').disabled = false;document.body.classList.add('playing');
    evo.pause(false);world.drive(again);
  }
  function again(ms) {
    const {p} = playing, q = playing, F = p.frames;let room = Math.max(4, world.now().cap);
    q.due += ms;
    while (q.i < F.length && (q.fast || F[q.i] === 0 || q.due >= F[q.i])) {
      const n = F[q.i + 1], k = Math.min(n - q.left, room);
      world.play(k, p.sets[F[q.i + 2]]);q.left += k;room -= k;q.done += k;
      if (q.left < n) break;
      if (F[q.i]) q.due = Math.min(q.due - F[q.i], 100);else q.due = 0;
      q.left = 0;q.i += 3;
      if (!room) break;
    }
    const quiet = q.i < F.length && F[q.i] === 0;
    $('mus-now').textContent = quiet ? `up to the music: ${Math.round(100 * q.left / F[q.i + 1])}%` : `${Math.round(100 * q.done / p.generations)}%`;
    if (q.i >= F.length) {stop();const same = cellsOf(evo.state()) === p.cells;evo.pause(true);say(same ? 'End of the performance: the same cells as recorded' : 'End of the performance: the cells differ from the recording')}
  }

  $('mus-file').onclick = () => $('mus-pick').click();
  $('mus-pick').onchange = e => {const f = e.target.files[0];e.target.value = '';if (f) file(f)};
  $('mus-tab').onclick = tab;$('mus-in').onclick = () => input();$('mus-dev').onchange = e => input(e.target.value);
  $('mus-stop').onclick = stop;$('mus-save').onclick = save;
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => {e.preventDefault();const f = e.dataTransfer.files[0];if (f) file(f)});
  // full screen: the panels hide while the pointer rests
  const full = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {});
  $('mus-full').onclick = full;
  let rest = 0;const wake = () => {document.body.classList.remove('rest');clearTimeout(rest);if (document.fullscreenElement) rest = setTimeout(() => document.body.classList.add('rest'), 2000)};
  addEventListener('pointermove', wake);addEventListener('keydown', wake);document.addEventListener('fullscreenchange', wake);
  addEventListener('keydown', e => {if (e.key.toLowerCase() === 'f' && !/^(INPUT|SELECT)$/.test(e.target.tagName) && !e.metaKey && !e.ctrlKey && !e.altKey) full()});
  window.__music = {file, stop, replay, save, take: async (s, k = 'tab', t = 'test') => {stop();await listen();take(s, k, t)}, listen: async () => {await listen();return ctx},
    performance: performance_, last: () => last, kind: () => kind, stream: () => stream, name: () => name, busy: () => !!playing, heard: () => ({latency: ctx?.outputLatency, base: ctx?.baseLatency, wait: wait?.delayTime.value})};
}
