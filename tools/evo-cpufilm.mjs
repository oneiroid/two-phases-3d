// Films worlds on the CPU, for a machine without a real GPU (software WebGL makes about 10 generations a second at 256²).
// Usage: gcc -O3 -march=native -fopenmp -o <bin> tools/evo-fast.c -lm
//        NODE_PATH=$(npm root -g) EVO_FAST=<bin> node tools/evo-cpufilm.mjs <out> <gens> '<name>#<page address>' [...]
// The page (evo/index.html) makes the start from the address, tools/evo-fast.c steps it, and every CENSUS (default 5000) generations the page
// loads the state one generation earlier, steps it itself and must get the same cells, genomes and ages (`page` in the output: checks passed);
// its census is taken there. Per world, in the flat colours of the two-step view, 20 frames a second, no caption:
//   <name>.mp4        the whole run, a frame every EVERY (default 250) generations; tools/evo-novelty.py reads it
//   <name>-close.mp4  CLOSE (default 200) frames from <gens> on, 2 generations apart
//   <name>.json       meta-rules, address, census series, and lively() of tools/evo-measure.mjs over records 500 generations apart
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {join, extname, dirname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {encode, decode} from './evo-state.mjs';
import {frame, pair, lively} from './evo-measure.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [out, gensS, ...worlds] = process.argv.slice(2), bin = process.env.EVO_FAST, gens = +gensS, n = 256;
const every = +(process.env.EVERY || 250), cens = +(process.env.CENSUS || 5000), CLOSE = +(process.env.CLOSE || 200), rec = 500;
if (!worlds.length || !bin || every % 2 || gens % every || gens % cens || rec % every) {console.log('usage: see the top of the file; EVERY must be even and divide 500 and <gens>, CENSUS must divide <gens>');process.exit(2)}
await mkdir(out, {recursive: true});
// added to the page here, not in evo.js: writes a whole state into the grid. upload() gives dead cells age 255, but the census reads age 0 there
// as "died in the last step", so all ages are written again after it.
const LOAD = `
window.__load = (genome, age, g) => {let top = 1;const a = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) if (genome[4 * i]) {a[i] = 1;top = Math.max(top, genome[4 * i] >> 9)}
  upload(0, 0, N, N, a, genome, age);
  const t = new Uint8Array(2 * N * N);for (let i = 0; i < N * N; i++) {t[2 * i] = 255 * a[i];t[2 * i + 1] = age[i]}
  gl.bindTexture(gl.TEXTURE_2D, src.t);gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, N, gl.RG, gl.UNSIGNED_BYTE, t);gen = g;rcap = top};
window.__raw = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
window.__b64 = u => {let s = '';for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));return btoa(s)};
window.__dump = () => {const s = window.__evo.state(), u = new Uint8Array(9 * N * N);u.set(new Uint8Array(Uint16Array.from(s.genome).buffer));u.set(s.age, 8 * N * N);return {gen: s.gen, meta: s.meta, b64: __b64(u)}};`;
const {chromium} = createRequire(import.meta.url)('playwright');
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css'};
const server = createServer(async (req, res) => {
  try {
    const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(root + sep)) throw 0;
    const body = await readFile(p);
    res.writeHead(200, {'content-type': types[extname(p)] || 'application/octet-stream'});res.end(p.endsWith('evo.js') ? body + LOAD : body);
  } catch {res.writeHead(404);res.end()}
}).listen(0);
const browser = await chromium.launch(), page = await browser.newPage({viewport: {width: 2 * n, height: 2 * n}});
page.on('pageerror', e => {console.log('page error: ' + e.message);process.exit(1)});

// gcol() of the display shader, on a genome's texel
const ss = (a, b, x) => {const t = Math.max(0, Math.min(1, (x - a) / (b - a)));return t * t * (3 - 2 * t)};
function gcol(X, Y, Z, W, M) {
  Z &= 511;                                                  // the bits above hold the heading (phase 2p)
  const r = X >> 9, w = (Y >> 9) - 2, bc = ((X & 511) + (Y & 511)) / 2 / M[r], sc = (Z + W) / 2 / M[r], sw = (W - Z) / M[r];
  const c = [0, -1 / 3, 1 / 3].map(o => .5 + .5 * Math.cos(2 * Math.PI * (4 * bc + 2 * sc + .06 * r + .16 * w + o)));
  const grey = .3 * c[0] + .55 * c[1] + .15 * c[2], k = .55 + .45 * ss(.04, .3, sw), v = .7 + .4 * ss(.1, .7, sc);
  return c.map(x => Math.round(255 * Math.min(1, (grey + (x - grey) * k) * v)));
}
function encoder(file) {
  const p = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${n}x${n}`, '-framerate', '20', '-i', '-', '-vf', `vflip,scale=${2 * n}:${2 * n}:flags=neighbor`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '25', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-threads', '2', file], {stdio: ['pipe', 'inherit', 'inherit']});
  const end = new Promise((ok, no) => p.on('exit', c => c ? no(new Error('ffmpeg exit ' + c)) : ok()));
  return {add: b => new Promise(r => p.stdin.write(b, r)), end: () => {p.stdin.end();return end}};
}
async function* states(proc, size) {
  let parts = [], have = 0;
  for await (const b of proc.stdout) {parts.push(b);have += b.length;
    while (have >= size) {const all = Buffer.concat(parts);yield all.subarray(0, size);parts = [Buffer.from(all.subarray(size))];have -= size}}
}
const {M: cells} = await import('./evo-ref.mjs');
for (const w of worlds) {
  const t0 = Date.now(), at = w.indexOf('#'), name = w.slice(0, at), address = w.slice(at);
  await page.goto('about:blank');await page.goto(`http://localhost:${server.address().port}/evo/index.html?n=${n}${address}`);
  await page.waitForFunction(() => window.__evo && window.__dump, null, {timeout: 60000});
  const start = await page.evaluate(() => {__evo.pause(true);__evo.seedWorld();for (const x of document.querySelectorAll('.hud,#hint,#bar')) x.style.display = 'none';return __dump()});
  await page.evaluate(() => window.__evo.flat(true));
  const b0 = Buffer.from(start.b64, 'base64'), meta = start.meta, genome0 = new Uint16Array(b0.buffer.slice(b0.byteOffset, b0.byteOffset + 8 * n * n));
  await writeFile(join(out, name + '.state'), encode({N: n, gen: 0, meta, genome: genome0, age: b0.subarray(8 * n * n)}));
  const Ms = Array.from({length: 11}, (_, r) => r && cells(r, meta.shape));
  const proc = spawn(bin, [join(out, name + '.state'), `0:${gens}:${every}`, `${rec + 2}:${gens + 2}:${rec}`, `${cens - 1}:${gens - 1}:${cens}`, `${gens}:${gens + 2 * CLOSE - 2}:2`], {stdio: ['ignore', 'pipe', 'inherit']});
  const long = encoder(join(out, name + '.mp4')), close = encoder(join(out, name + '-close.mp4')), series = [], frames = [];let before, held, prev, checks = 0, died = 0;
  const save = g => writeFile(join(out, name + '.json'), JSON.stringify({name, gen: g, gens, meta, address, checks, died, secs: Math.round((Date.now() - t0) / 1000), ...lively(frames, gens), series, frames}));
  for await (const buf of states(proc, 64 + 9 * n * n)) {
    const s = decode(buf), g = s.gen, G = s.genome, film = g <= gens && g % every === 0;
    if (film || g >= gens && !((g - gens) & 1) && g < gens + 2 * CLOSE) {
      const rgb = Buffer.alloc(3 * n * n), memo = new Map();
      for (let i = 0; i < n * n; i++) if (G[4 * i]) {
        const k = G[4 * i] + G[4 * i + 1] * 65536 + (G[4 * i + 2] * 512 + G[4 * i + 3]) * 2 ** 32;let c = memo.get(k);
        if (!c) memo.set(k, c = gcol(G[4 * i], G[4 * i + 1], G[4 * i + 2], G[4 * i + 3], Ms));
        rgb[3 * i] = c[0];rgb[3 * i + 1] = c[1];rgb[3 * i + 2] = c[2];
      }
      if (film) await long.add(rgb);
      if (g >= gens) await close.add(rgb);
      s.rgb = rgb;
    }
    if (g && g % rec === 0 && g <= gens) held = s;
    if (g % rec === 2 && held && held.gen === g - 2) {
      const f = frame(Buffer.concat([Buffer.from(held.genome.buffer), Buffer.from(s.alive)]), n, meta.shape);
      frames.push({gen: held.gen, ...f.m, ...(prev ? pair(prev, f) : {})});prev = f;held = null;
    }
    if (g % cens === cens - 1) before = Buffer.from(buf.subarray(64));
    if (g && g % cens === 0 && g <= gens) {
      const {c, d} = await page.evaluate(async ([b64, g]) => {
        const u = __raw(b64), q = N => u.length / 9;__load(new Uint16Array(u.buffer.slice(0, 8 * q())), u.slice(8 * q()), g - 1);
        const c = await __evo.census();return {c, d: __dump()};
      }, [before.toString('base64'), g]);
      const mine = Buffer.from(buf.subarray(64)), his = Buffer.from(d.b64, 'base64');
      if (d.gen !== g || !mine.equals(his)) throw new Error(`${name}: the page and evo-fast differ at generation ${g}`);
      checks++;
      if (g === cens) {                                              // the colours too, once: a screenshot against the frame
        await page.evaluate(n => {__evo.cam(n / 2, n / 2, 2);return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))}, n);
        const png = await page.screenshot(), px = spawn('ffmpeg', ['-loglevel', 'error', '-i', '-', '-vf', `scale=${n}:${n}:flags=neighbor,vflip`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']), got = [];
        px.stdin.end(png);for await (const b of px.stdout) got.push(b);const p = Buffer.concat(got);let off = 0;
        for (let i = 0; i < p.length; i++) {        // the page darkens toward the corners, the film does not
          const c = i / 3 | 0, u = (c % n + .5) / n - .5, v = ((c / n | 0) + .5) / n - .5;if (Math.abs(p[i] - s.rgb[i] * (1 - .45 * (u * u + v * v))) > 2) off++;
        }
        console.log(`${name}: colour values off by more than 2 of 255 against the page: ${off} of ${p.length}`);
      }
      series.push({gen: c.gen, alive: c.alive, aliveMean: c.aliveMean, change: c.change, change2: c.change2, blink: c.blink, structure: c.structure, kinds: c.kinds, kindsEff: c.kindsEff, genomes: c.genomes, lead: c.lead, top: c.top.slice(0, 3)});
      if (!c.alive) died ||= g;
      await save(g);
      if (g % (4 * cens) === 0) console.log(`${name} gen ${g} alive ${c.alive} change2 ${c.change2} kinds ${c.kindsEff} lead ${c.lead} · page ${checks} · ${Math.round((Date.now() - t0) / 1000)} s`);
    }
  }
  await long.end();await close.end();await save(gens);      // again: the last record comes after the last check
  const l = lively(frames, gens);
  console.log(`${name} done ${Math.round((Date.now() - t0) / 1000)} s, page agrees at ${checks} of ${gens / cens} checks${died ? ', DIED by ' + died : ''}, lively ${JSON.stringify(l)}`);
}
await browser.close();server.close();
