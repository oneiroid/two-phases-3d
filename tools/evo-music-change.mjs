// How much of the grid does a beat change, and how suddenly? Plays the same seconds of a WAV into the same grown world once per way to move, and
// compares the alive cells of the frame before each strong beat with those 1, 6, 15 and 30 frames after it. Beside it the same from moments
// without a strong beat (none in the last 0.2 s, none up to the frame compared; '-' where the track leaves no such moment).
// Usage: flock /tmp/evo-gpu.lock env NODE_PATH=$(npm root -g) node tools/evo-music-change.mjs <sound.wav> <out.json> [from s] [to s] [seed] [way ...]
//        way: gentle, ripples, beats, tone, or with changes to RIPPLE in evo/music.js: 'ripples:reach=40/20,strength=.6'; off: no music, 480 a second.
//        default: off gentle ripples beats. The strong beats are those the analysis finds, the same for every way.
// WARM=<generations> grows the world first (default 10000; a young world boils: at 3 000 the base world changes 40% of its cells a generation).
// Known answer: 'beats' far above 'gentle'. When both are there it says whether that holds, and ends with 1 if not.
import {writeFile} from 'node:fs/promises';import {openEvo, HASH} from './evo-music-lib.mjs';import {readWav} from './evo-music-synth.mjs';import {score, placed} from './evo-music-follow.mjs';
const AFTER = [1, 6, 15, 30], TILE = 16;
// 'gentle!L,K': the same with these settings left at the world's own, to find which one does what
const without = (frames, keys) => keys ? frames.map(f => ({...f, set: Object.fromEntries(Object.entries(f.set).filter(([k]) => !keys.split(',').includes(k)))})) : frames;
// frames with a strong beat: over 0.6 of the strongest of the last seconds, as the mapping counts them
export function strongBeats(frames) {let top = 0;return frames.flatMap((f, i) => {top = Math.max(top * Math.exp(-1 / 300), f.f.beat || 0);return f.f.beat > .6 * top ? [i] : []})}
// for the page: plays frames and keeps the alive cells of each; then the shares for pairs [frame before, frames after]
export const CHANGE = `
window.__play = frames => {const G = window.__grids = [];const keep = () => {count();const a = new Uint8Array(N * N);for (let i = 0; i < a.length; i++) a[i] = px[i] & 1;G.push(a)};keep();for (const [n, set, touch] of frames) {play(n, set, touch);keep()}};
window.__pairs = (pairs, T) => pairs.map(([a, k]) => {
  const A = window.__grids[a], B = window.__grids[a + k], C = Math.ceil(N / T), t = new Uint16Array(C * C);let d = 0;
  for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) {d++;t[(i / N / T | 0) * C + (i % N / T | 0)]++}
  let m = 0;for (const v of t) m += v > T * T / 3;return [d / A.length, m / t.length];
});`;
if (process.argv[1]?.endsWith('evo-music-change.mjs')) {
  const [wav, out, a = 21, b = 31, seed = '2304955781', ...more] = process.argv.slice(2), ways = more.length ? more : ['off', 'gentle', 'ripples', 'beats'], t0 = Date.now();
  const sound = readWav(wav), cut = {...sound, x: sound.x.subarray(0, Math.ceil(b * sound.rate) + 1)}, first = Math.round(a * 60), last = Math.round(b * 60);
  const plays = ways.map(w => (w === 'off' ? Array.from({length: last}, (_, i) => ({n: 8, gen: 8 * i, set: {}, f: {}})) : without(score(cut, w.split('!')[0]), w.split('!')[1])).slice(first, last));
  // grids[i] is the picture after frame i - 1: the one before beat frame i
  const L = Math.min(...plays.map(p => p.length)), beats = strongBeats(score(cut, 'gentle')).map(i => i - first).filter(i => i >= 0 && i + 30 <= L);
  const free = k => Array.from({length: Math.floor(L / 2)}, (_, i) => 2 * i).filter(m => m >= 12 && m + k <= L && !beats.some(q => q > m - 12 && q < m + k));
  if (!beats.length) throw new Error('no strong beat there');
  const {page, close, url} = await openEvo({w: 256, h: 256, extra: CHANGE, hash: HASH.replace(/seed=\d+/, 'seed=' + seed)});
  await page.goto(url);await page.waitForFunction(() => window.__evo && window.__play);
  const gen = await page.evaluate(WARM => {const e = window.__evo;e.pause(true);e.seedWorld();for (const prof of [0, 1, 2]) e.music.prepare({prof});for (let g = 0; g < WARM; g += 100) {e.step(100);e.count()}window.__save();return e.stats().gen}, +(process.env.WARM || 10000));
  const mean = v => v.length ? v.reduce((x, y) => x + y, 0) / v.length : NaN, pc = v => (isNaN(v) ? '-' : (100 * v).toFixed(1)).padStart(6), rows = [];
  const measure = async (at, k) => {const r = at.length ? await page.evaluate(([p, T]) => window.__pairs(p, T), [at.map(m => [m, k]), TILE]) : [];return [mean(r.map(v => v[0])), mean(r.map(v => v[1])), Math.max(0, ...r.map(v => v[0]))]};
  for (const [i, w] of ways.entries()) {
    await page.evaluate(() => window.__restore(1));await page.evaluate(f => window.__play(f), placed(plays[i], gen));
    const row = {way: w, gens: plays[i].reduce((s, f) => s + f.n, 0), beat: [], without: []};
    for (const k of AFTER) {row.beat.push(await measure(beats, k));row.without.push(await measure(free(k), k))}
    // the largest change from one frame to the next, among the 6 frames from a beat on
    row.jump = (await measure(beats.flatMap(q => [0, 1, 2, 3, 4, 5].map(d => q + d)).filter(q => q < L), 1))[2];
    rows.push(row);
  }
  await close();await writeFile(out, JSON.stringify({wav, a, b, seed, beats, rows}));
  const wide = Math.max(12, ...ways.map(w => w.length)), head = AFTER.map(k => ('+' + k).padStart(6)).join('');
  console.log(`${wav} ${a} to ${b} s, seed ${seed}: ${beats.length} strong beats, moments without: ${AFTER.map(k => free(k).length).join(', ')}; ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  for (const [q, name] of [[0, 'cells whose alive state differs, %'], [1, `tiles of ${TILE} cells with more than a third of their cells changed, %`]]) {
    console.log(`\n${name}\n${''.padEnd(wide)}  after a beat${''.padEnd(12)}  without one${''.padEnd(13)}${q ? '' : '  largest in one frame'}\n${''.padEnd(wide)}  ${head}  ${head}${q ? '' : '   gens'.padStart(16)}`);
    for (const r of rows) console.log(`${r.way.padEnd(wide)}  ${r.beat.map(v => pc(v[q])).join('')}  ${r.without.map(v => pc(v[q])).join('')}${q ? '' : `  ${pc(r.jump)}  ${String(r.gens).padStart(6)}`}`);
  }
  // two unrelated pictures of this world differ in 2·alive·(1 - alive) of their cells, 45 to 50%: near that the measure cannot rise any more
  const busy = rows.filter(r => r.without[1][0] > .25);if (busy.length) console.log(`\nnote: ${busy.map(r => r.way).join(', ')}: over 25% of the cells differ after 6 frames without a beat too; the world is that restless here, take another seed or other seconds`);
  const g = rows.find(r => r.way === 'gentle'), h = rows.find(r => r.way === 'beats');
  if (g && h) {const c = h.beat[1][0] / g.beat[1][0], t = h.beat[1][1] / Math.max(1e-4, g.beat[1][1]), good = c >= 2 && t >= 2;console.log(`\n${good ? 'pass' : 'FAIL'}: 6 frames after a beat, beats against gentle: ${c.toFixed(1)} times the cells, ${t.toFixed(1)} times the tiles (wanted: 2 or more of both)`);process.exitCode = good ? 0 : 1}
}
