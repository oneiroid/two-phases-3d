// How much of the grid does a beat change, and how suddenly? Plays the same seconds of a WAV into the same grown world once per way to move, and
// compares the cells of the frame before each strong beat with those 1, 6, 15 and 30 frames after it. Beside it the same from moments
// without a strong beat (none in the last 0.2 s, none up to the frame compared; '-' where the track leaves no such moment).
// Usage: flock /tmp/evo-gpu.lock env NODE_PATH=$(npm root -g) node tools/evo-music-change.mjs <sound.wav> <out.json> [from s] [to s] [seed] [way ...]
//        way: gentle, blooms, beats, tone, or with changes to BLOOM in evo/music.js: 'blooms:kin=0,area=.04/.02'; off: no music, 480 a second.
//        default: off gentle blooms 'blooms:kin=0,fill=.5' beats. The strong beats are those the analysis finds, the same for every way.
// WARM=<generations> grows the world first (default 10000; a young world boils: at 3 000 the base world changes 40% of its cells a generation).
// Last table: inside the discs just sown against outside all discs of the last seconds. There a cell differs when it is alive in only one of the
// two pictures or has another genome: that is what one sees. Ways without discs are measured in the same places as the first way with some.
// Known answers: 'beats' far above 'gentle'; a bloom changes most cells inside at once, and those outside no more than 'gentle' does.
// It says whether they hold, for the ways that are there, and ends with 1 if not.
import {writeFile} from 'node:fs/promises';import {openEvo, HASH} from './evo-music-lib.mjs';import {readWav} from './evo-music-synth.mjs';import {score, placed} from './evo-music-follow.mjs';
const AFTER = [1, 6, 15, 30], TILE = 16;
// 'gentle!L,K': the same with these settings left at the world's own, to find which one does what
const without = (frames, keys) => keys ? frames.map(f => ({...f, set: Object.fromEntries(Object.entries(f.set).filter(([k]) => !keys.split(',').includes(k)))})) : frames;
// frames with a strong beat: over 0.6 of the strongest of the last seconds, as the mapping counts them
export function strongBeats(frames) {let top = 0;return frames.flatMap((f, i) => {top = Math.max(top * Math.exp(-1 / 300), f.f.beat || 0);return f.f.beat > .6 * top ? [i] : []})}
// for the page: plays frames and keeps the alive cells of each; then the shares for pairs [frame before, frames after]
export const CHANGE = `
window.__play = frames => {const G = window.__grids = [];const keep = () => {count();const g = readGenomes(), a = new Uint16Array(N * N);for (let i = 0; i < a.length; i++) if (px[i] & 1) a[i] = Math.imul(g[4 * i] * 31 + g[4 * i + 1] * 7919 + g[4 * i + 2] * 104729 + g[4 * i + 3] * 1299709, 0x9e3779b1) >>> 16 | 1;G.push(a)};keep();for (const [n, set, touch] of frames) {play(n, set, __one(touch));keep()}};
window.__pairs = (pairs, T) => pairs.map(([a, k]) => {
  const A = window.__grids[a], B = window.__grids[a + k], C = Math.ceil(N / T), t = new Uint16Array(C * C);let d = 0;
  for (let i = 0; i < A.length; i++) if (!A[i] !== !B[i]) {d++;t[(i / N / T | 0) * C + (i % N / T | 0)]++}
  let m = 0;for (const v of t) m += v > T * T / 3;return [d / A.length, m / t.length];
});
// discs: [frame, x, y, radius], each new in that frame. The share of cells that differ k frames on, inside each disc and outside all of the last 120 frames
window.__discs = (discs, k) => {
  const w = v => {v = Math.abs(v) % N;return Math.min(v, N - v)}, out = [];
  for (const d of discs) {
    const A = window.__grids[d[0]], B = window.__grids[d[0] + k], near = discs.filter(q => q[0] > d[0] - 120 && q[0] < d[0] + k && q !== d);let a = 0, b = 0, c = 0, e = 0;
    for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++, i++) {
      const s = w(x - d[1]) ** 2 + w(y - d[2]) ** 2, diff = A[i] !== B[i];
      if (s < (.8 * d[3]) ** 2) {a++;b += diff}
      else if (s > (d[3] + 6) ** 2 && !near.some(q => w(x - q[1]) ** 2 + w(y - q[2]) ** 2 < (q[3] + 6) ** 2)) {c++;e += diff}
    }
    out.push([b / a, c ? e / c : NaN]);
  }
  return [0, 1].map(j => {const v = out.map(q => q[j]).filter(q => !isNaN(q));return v.reduce((x, y) => x + y, 0) / v.length});
};`;
if (process.argv[1]?.endsWith('evo-music-change.mjs')) {
  const [wav, out, a = 21, b = 31, seed = '2304955781', ...more] = process.argv.slice(2), ways = more.length ? more : ['off', 'gentle', 'blooms', 'blooms:kin=0,fill=.5', 'beats'], t0 = Date.now();
  const sound = readWav(wav), cut = {...sound, x: sound.x.subarray(0, Math.ceil(b * sound.rate) + 1)}, first = Math.round(a * 60), last = Math.round(b * 60);
  const plays = ways.map(w => (w === 'off' ? Array.from({length: last}, (_, i) => ({n: 8, gen: 8 * i, set: {}, f: {}})) : without(score(cut, w.split('!')[0]), w.split('!')[1])).slice(first, last));
  // grids[i] is the picture after frame i - 1: the one before beat frame i
  const L = Math.min(...plays.map(p => p.length)), beats = strongBeats(score(cut, 'gentle')).map(i => i - first).filter(i => i >= 0 && i + 30 <= L);
  const free = k => Array.from({length: Math.floor(L / 2)}, (_, i) => 2 * i).filter(m => m >= 12 && m + k <= L && !beats.some(q => q > m - 12 && q < m + k));
  if (!beats.length) throw new Error('no strong beat there');
  const {page, close, url} = await openEvo({w: 256, h: 256, extra: CHANGE, hash: HASH.replace(/seed=\d+/, 'seed=' + seed)});
  await page.goto(url);await page.waitForFunction(() => window.__evo && window.__play);
  const gen = await page.evaluate(w => {const g = window.__warm(w);window.__save();return g}, +(process.env.WARM || 10000));
  const mean = v => v.length ? v.reduce((x, y) => x + y, 0) / v.length : NaN, pc = v => (isNaN(v) ? '-' : (100 * v).toFixed(1)).padStart(6), rows = [];
  const measure = async (at, k) => {const r = at.length ? await page.evaluate(([p, T]) => window.__pairs(p, T), [at.map(m => [m, k]), TILE]) : [];return [mean(r.map(v => v[0])), mean(r.map(v => v[1])), Math.max(0, ...r.map(v => v[0]))]};
  // the discs of a way: what it sows in each frame that leaves 30 more to look at
  const discs = p => p.flatMap((f, i) => i + 30 <= L ? (f.touch?.drops || []).filter(d => d.sow && d.born === f.gen).map(d => [i, d.x, d.y, d.speed ? d.reach : d.width]) : []), some = plays.map(discs).find(d => d.length);
  for (const [i, w] of ways.entries()) {
    await page.evaluate(() => window.__restore(1));await page.evaluate(f => window.__play(f), placed(plays[i], gen));
    const row = {way: w, gens: plays[i].reduce((s, f) => s + f.n, 0), beat: [], without: []};
    for (const k of AFTER) {row.beat.push(await measure(beats, k));row.without.push(await measure(free(k), k))}
    // the largest change from one frame to the next, among the 6 frames from a beat on
    row.jump = (await measure(beats.flatMap(q => [0, 1, 2, 3, 4, 5].map(d => q + d)).filter(q => q < L), 1))[2];
    const here = discs(plays[i]), at = here.length ? here : some;row.sown = here.length;
    if (at) row.discs = await page.evaluate(([d, K]) => K.map(k => window.__discs(d, k)), [at, AFTER]);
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
  if (some) {
    console.log(`\ninside and outside the discs: cells that live or belong to another kind than before, %\n${''.padEnd(wide)}  inside${''.padEnd(18)}  outside\n${''.padEnd(wide)}  ${head}  ${head}    discs`);
    for (const r of rows) console.log(`${r.way.padEnd(wide)}  ${r.discs.map(v => pc(v[0])).join('')}  ${r.discs.map(v => pc(v[1])).join('')}   ${String(r.sown || 'none').padStart(6)}`);
  }
  const g = rows.find(r => r.way === 'gentle'), h = rows.find(r => r.way === 'beats'), ok = (c, t) => {console.log(`${c ? 'pass' : 'FAIL'}: ${t}`);if (!c) process.exitCode = 1};console.log('');
  if (g && h) {const c = h.beat[1][0] / g.beat[1][0], t = h.beat[1][1] / Math.max(1e-4, g.beat[1][1]);ok(c >= 2 && t >= 2, `6 frames after a beat, beats against gentle: ${c.toFixed(1)} times the cells, ${t.toFixed(1)} times the tiles (wanted: 2 or more of both)`)}
  for (const r of rows) if (r.sown && !/ring=1/.test(r.way)) {
    ok(r.discs[0][0] >= .4 && r.discs[0][0] > 4 * r.discs[0][1], `${r.way}: seen on the beat, ${(100 * r.discs[0][0]).toFixed(0)}% inside at +1 against ${(100 * r.discs[0][1]).toFixed(1)}% outside (wanted: 40% and four times as much)`);
    if (g) ok(r.discs[1][1] <= 1.3 * g.discs[1][1] + .01, `${r.way}: calm outside, ${(100 * r.discs[1][1]).toFixed(1)}% at +6 against ${(100 * g.discs[1][1]).toFixed(1)}% with gentle (wanted: at most 1.3 times and 1 more)`);
  }
}
