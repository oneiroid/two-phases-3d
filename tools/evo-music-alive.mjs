// Does the world live through it? Minutes of the loudest music the mapping can meet (full loudness, a beat as often as the pattern may break) or of silence.
// Usage: flock /tmp/evo-gpu.lock env NODE_PATH=$(npm root -g) node tools/evo-music-alive.mjs <out.json> loud|quiet|silence|own|<sound.wav> <seconds> [mode] [seed] [held]
//        held: settings kept at the world's own, to find what does harm (K,P,prof,touch; all: only the pace is left).
//        own: no music, the world at 480 a second. WARM=<generations> before it starts, default 6000. AIR=<D>: the same world with breathing room.
//        quiet: sound that never gets loud (every value 0, no beats). A WAV plays once at most. Ends with 20 s of silence, to see the world come back. A picture every quarter: <out>-<k>.jpg
import {writeFile} from 'node:fs/promises';
import {openEvo, HASH} from './evo-music-lib.mjs';import {readWav} from './evo-music-synth.mjs';import {score, flashes, player, placed} from './evo-music-follow.mjs';import {due} from '../evo/music.js';
const [out, what, secs = 60, mode = 'blooms', seed = 2304955781, held = ''] = process.argv.slice(2), t0 = Date.now(), AIR = +(process.env.AIR || 0), OWN = {seed: +seed, mu32: 279429, kin: 3, L: 160, D: AIR, P: 225, bw: 47, sw: 0, K: 32, shape: 1, prof: 2};
let frames;
if (what.endsWith('.wav')) {                             // repeated until <seconds> are full
  const w = readWav(what), x = new Float32Array(Math.ceil(secs * w.rate) + 1);for (let i = 0; i < x.length; i++) x[i] = w.x[i % w.x.length];
  frames = score({...w, x}, mode).slice(0, secs * 60);if (frames.length < secs * 60) throw new Error(`only ${frames.length} frames`);
}
const odd = !!process.env.ODD, next = player(mode, OWN, 240, undefined, odd ? Math.floor : due);    // ODD=1: as many generations as are owed, odd numbers too, to show what that does
if (what === 'own') frames = Array.from({length: secs * 60}, (_, i) => ({n: 8, set: {}, gen: 8 * i}));
// a beat as often as the way to move answers one, and a loud part that begins every 8 s: blooms every 0.18 s, a broken pattern every 0.46 s. BEAT=<frames> for another.
const each = +process.env.BEAT || (mode.startsWith('blooms') ? 11 : 28);
const v = what === 'loud' ? 1 : 0, made = (n, f) => Array.from({length: n}, (_, i) => next(f(i)));
frames ||= made(secs * 60, i => ({on: what === 'silence' ? 0 : 1, loud: v, section: v, bright: v, pitch: i / each % 2 ? .7 : .2, beat: v && i % each === 0 ? 1 : 0, opens: v && i % 480 === 0 ? 1 : 0}));
const G = f => f ? f.gen + f.n : 0, end = G(frames.at(-1)), rest = made(1200, () => ({on: 0, loud: 0, section: .5, bright: .5, beat: 0})), by = end - rest[0].gen;
frames = [...frames, ...rest.map(f => ({...f, gen: f.gen + by, touch: f.touch && {...f.touch, drops: f.touch.drops.map(d => ({...d, born: d.born + by}))}}))];
for (const f of frames) {for (const k in f.set) if (held === 'all' || held.split(',').includes(k)) delete f.set[k];if (held === 'all' || held.split(',').includes('touch')) delete f.touch}
const {page, close, url} = await openEvo({w: 512, h: 512, hash: HASH.replace(/seed=\d+/, 'seed=' + seed).replace('&D=0&', `&D=${AIR}&`), extra: `
const LIN = Float32Array.from({length: 256}, (_, i) => {const c = i / 255;return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4}), buf = new Uint8Array(4 * 128 * 128);
// steps the frames and returns, for each, the mean luminance of the 8 x 8 patches of 32 cells of the drawn picture (2 x 2 cells a pixel)
window.__run = fr => {
  const kept = [W, H, cx, cy, zoom], out = [];W = H = 128;cx = cy = N / 2;zoom = 128 / N;
  for (const [n, s, touch] of fr) {
    play(n, s, __one(touch));draw();gl.readPixels(0, 0, 128, 128, gl.RGBA, gl.UNSIGNED_BYTE, buf);const t = new Float32Array(64);
    for (let y = 0, i = 0; y < 128; y++) for (let x = 0; x < 128; x++, i += 4) t[(y >> 4) * 8 + (x >> 4)] += (.2126 * LIN[buf[i]] + .7152 * LIN[buf[i + 1]] + .0722 * LIN[buf[i + 2]]) / 256;
    out.push(Array.from(t, v => +v.toFixed(4)));
  }
  [W, H, cx, cy, zoom] = kept;return out;
};`});
await page.goto(url);await page.waitForFunction(() => window.__evo && window.__run);
await page.evaluate(w => {for (const x of document.querySelectorAll('.hud,#hint')) x.style.display = 'none';window.__warm(w);window.__evo.cam(128, 128, 2)}, +(process.env.WARM || 6000));
if (process.env.CALM) await page.evaluate(v => window.__evo.calm(v), +process.env.CALM);          // seconds the light of an area takes; 0: as the cells are
const rows = [], light = [], every = 240;const START = await page.evaluate(() => window.__evo.stats().gen);let k = 0, extra = 0;      // extra: the census steps the world by itself now and then
for (let i = 0; i < frames.length; i += every) {
  light.push(...await page.evaluate(q => window.__run(q), placed(frames.slice(i, i + every), START + frames[i].gen + extra)));
  const c = await page.evaluate(() => window.__evo.census());extra = c.gen - START - G(frames[Math.min(frames.length, i + every) - 1]);rows.push({s: Math.round((i + every) / 60), gen: c.gen, alive: c.aliveMean, change: c.change, blink: c.blink, structure: c.structure, kinds: c.kindsEff, lead: c.lead});
  if (i + every >= (k + 1) * frames.length / 4) await writeFile(`${out}-${++k}.jpg`, await page.evaluate(() => new Promise(r => {window.__evo.pause(true);requestAnimationFrame(() => requestAnimationFrame(r))})).then(() => page.screenshot({type: 'jpeg', quality: 85})));
  if (rows.length % 5 === 0) console.log(JSON.stringify(rows[rows.length - 1]));
}
await close();await writeFile(out, JSON.stringify(rows));
const r = (key, a = rows) => {const v = a.map(x => x[key]);return `${Math.min(...v)} to ${Math.max(...v)}`}, last = rows.slice(-3);
console.log(`${what} ${mode} seed ${seed}${held && ' held ' + held}: ${secs} s, ${rows[rows.length - 1].gen} generations, ${((Date.now() - t0) / 1000).toFixed(0)} s of run\n  alive ${r('alive')}; change ${r('change')}; blink ${r('blink')}; structure ${r('structure')}; kinds ${r('kinds')}; leaders ${new Set(rows.map(x => x.lead)).size}\n  after 8 to 20 s of silence: alive ${r('alive', last)}; change ${r('change', last)}`);
// flashes in the worst second (WCAG 2.3.1 allows 3): of the whole picture, of its sixteenths, of patches of 32 cells
const M = a => a.reduce((x, y) => x + y, 0) / a.length, six = light.map(t => Array.from({length: 16}, (_, q) => {const x = (q % 4) * 2, y = (q >> 2) * 16;return (t[y + x] + t[y + x + 1] + t[y + x + 8] + t[y + x + 9]) / 4}));
const f32 = flashes(light), f64 = flashes(six);
console.log(`  flashes in the worst second: whole picture ${flashes(light.map(t => [M(t)]))[0]}; sixteenths ${Math.max(...f64)} (${f64.filter(v => v > 3).length} of 16 over 3); patches of 32 cells ${Math.max(...f32)} (${f32.filter(v => v > 3).length} of 64 over 3)`);
// a standstill counts when it lasts three samples (12 s): cells born together also die together, and in between the grid can rest for a moment
const bad = rows.some((x, i) => x.alive < .1 || x.alive > .97 || (i > 1 && [x, rows[i - 1], rows[i - 2]].every(y => y.change < .001)));console.log(bad ? 'FAIL: it died, filled or froze' : 'pass: alive throughout');process.exit(bad ? 1 : 0);
