// Does the world live through it? Minutes of the loudest music the mapping can meet (full loudness, a beat as often as the pattern may break) or of silence.
// Usage: flock /tmp/evo-gpu.lock env NODE_PATH=$(npm root -g) node tools/evo-music-alive.mjs <out.json> loud|quiet|silence|<sound.wav> <seconds> [mode] [seed] [held]
//        held: settings kept at the world's own, to find what does harm (mu32,L,K,P,prof; all: only the pace is left).
//        quiet: sound that never gets loud (every value 0, no beats). A WAV is repeated. Ends with 20 s of silence, to see the world come back. A picture every quarter: <out>-<k>.jpg
import {writeFile} from 'node:fs/promises';
import {openEvo, HASH} from './evo-music-lib.mjs';import {readWav} from './evo-music-synth.mjs';import {score} from './evo-music-follow.mjs';import {mapper} from '../evo/music.js';
const [out, what, secs = 60, mode = 'beats', seed = 2304955781, held = ''] = process.argv.slice(2), t0 = Date.now(), OWN = {seed: +seed, mu32: 279429, kin: 3, L: 160, D: 0, P: 225, bw: 47, sw: 0, K: 32, shape: 1, prof: 2};
let frames;
if (what.endsWith('.wav')) {const s = score(readWav(what), mode);frames = Array.from({length: secs * 60}, (_, i) => s[i % s.length])}
const map = mapper();let owed = 0;
const v = what === 'loud' ? 1 : 0, made = (n, f) => Array.from({length: n}, (_, i) => {const m = map(f(i), OWN, 60, mode, 1 / 60);owed += m.rate / 60;const g = Math.floor(owed);owed -= g;return {n: g, set: {...m.set}}});
frames ||= made(secs * 60, i => ({on: what === 'silence' ? 0 : 1, loud: v, section: v, bright: v, beat: v && i % 21 === 0 ? 1 : 0}));
frames = [...frames, ...made(1200, () => ({on: 0, loud: 0, section: .5, bright: .5, beat: 0}))];
for (const f of frames) for (const k in f.set) if (held === 'all' || held.split(',').includes(k)) delete f.set[k];
const {page, close, url} = await openEvo({w: 512, h: 512, hash: HASH.replace(/seed=\d+/, 'seed=' + seed), extra: `
window.__run = fr => {for (const [n, s] of fr) {play(n, s);if (n && gen % 32 < n) count()}count();return gen};`});
await page.goto(url);await page.waitForFunction(() => window.__evo && window.__run);
await page.evaluate(() => {const e = window.__evo;e.pause(true);e.seedWorld();for (const prof of [0, 1, 2]) e.music.prepare({prof});for (const x of document.querySelectorAll('.hud,#hint')) x.style.display = 'none';e.cam(128, 128, 2);for (let i = 0; i < 20; i++) {e.step(100);e.count()}});
const rows = [], every = 240;let k = 0;
for (let i = 0; i < frames.length; i += every) {
  await page.evaluate(q => window.__run(q), frames.slice(i, i + every).map(f => [f.n, f.set]));
  const c = await page.evaluate(() => window.__evo.census());rows.push({s: Math.round((i + every) / 60), gen: c.gen, alive: c.aliveMean, change: c.change, blink: c.blink, structure: c.structure, kinds: c.kindsEff, lead: c.lead});
  if (i + every >= (k + 1) * frames.length / 4) await writeFile(`${out}-${++k}.jpg`, await page.evaluate(() => new Promise(r => {window.__evo.pause(true);requestAnimationFrame(() => requestAnimationFrame(r))})).then(() => page.screenshot({type: 'jpeg', quality: 85})));
  if (rows.length % 5 === 0) console.log(JSON.stringify(rows[rows.length - 1]));
}
await close();await writeFile(out, JSON.stringify(rows));
const r = (key, a = rows) => {const v = a.map(x => x[key]);return `${Math.min(...v)} to ${Math.max(...v)}`}, last = rows.slice(-3);
console.log(`${what} ${mode} seed ${seed}${held && ' held ' + held}: ${secs} s, ${rows[rows.length - 1].gen} generations, ${((Date.now() - t0) / 1000).toFixed(0)} s of run\n  alive ${r('alive')}; change ${r('change')}; blink ${r('blink')}; structure ${r('structure')}; kinds ${r('kinds')}; leaders ${new Set(rows.map(x => x.lead)).size}\n  after 8 to 20 s of silence: alive ${r('alive', last)}; change ${r('change', last)}`);
const bad = rows.some(x => x.alive < .1 || x.alive > .95 || x.change < .001);console.log(bad ? 'FAIL: it died, filled or froze' : 'pass: alive throughout');process.exit(bad ? 1 : 0);
