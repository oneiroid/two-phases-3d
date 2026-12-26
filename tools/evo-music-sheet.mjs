// One beat, side by side: a row per way to move, the frame before the beat and 1, 6, 15 and 30 frames after it, all from the same grown world.
// Usage: flock /tmp/evo-gpu.lock env NODE_PATH=$(npm root -g) node tools/evo-music-sheet.mjs <sound.wav> <out.jpg> [from s] [seed] [way ...]
//        WARM=<generations> grows the world first (default 10000; a young world boils: at 3 000 the base world changes 40% of its cells a generation).
//        the first strong beat after <from> with no other within half a second (or the one with most room, in the 20 s after it).
//        way: as in evo-music-change.mjs; default gentle ripples beats. Up to 10 rows. 2 x 2 pixels a cell.
// Every row runs in with 1.5 s of 'gentle', so that the slow settings are in force and the first column is the same; from the beat on it goes its own way.
import {writeFile} from 'node:fs/promises';import {openEvo, HASH} from './evo-music-lib.mjs';import {readWav} from './evo-music-synth.mjs';import {score, placed} from './evo-music-follow.mjs';import {strongBeats} from './evo-music-change.mjs';
const [wav, out, from = 21, seed = '2304955781', ...more] = process.argv.slice(2), ways = (more.length ? more : ['gentle', 'ripples', 'beats']).slice(0, 10), t0 = Date.now(), AFTER = [1, 6, 15, 30], IN = 90;
const sound = readWav(wav), cut = {...sound, x: sound.x.subarray(0, Math.ceil((+from + 22) * sound.rate))}, calm = score(cut, 'gentle'), strong = strongBeats(calm);
const room = q => Math.min(99, ...strong.filter(v => v > q).map(v => v - q)), there = strong.filter(q => q >= Math.max(IN, from * 60) && q + 31 <= calm.length);
if (!there.length) throw new Error('no strong beat there');
const beat = there.find(q => room(q) > 30) ?? there.reduce((x, y) => room(y) > room(x) ? y : x), next = room(beat);
const {page, close, url} = await openEvo({w: 512, h: 512, hash: HASH.replace(/seed=\d+/, 'seed=' + seed), extra: `
window.__row = (frames, after, y, label) => {
  const s = window.__sheet, c = s.getContext('2d'), put = i => {draw();c.drawImage(canvas, i * 516, y + 24)};
  c.fillStyle = '#e8edf2';c.font = '15px monospace';c.fillText(label, 6, y + 17);
  put(0);frames.forEach(([n, set, touch], i) => {play(n, set, touch);const k = after.indexOf(i + 1);if (k >= 0) put(k + 1)});
};`});
await page.goto(url);await page.waitForFunction(() => window.__evo && window.__row);
const gen = await page.evaluate(([rows, WARM]) => {
  const e = window.__evo;e.pause(true);e.seedWorld();for (const prof of [0, 1, 2]) e.music.prepare({prof});for (let g = 0; g < WARM; g += 100) {e.step(100);e.count()}e.cam(e.N / 2, e.N / 2, 2);
  const s = window.__sheet = document.createElement('canvas');s.width = 5 * 516 - 4;s.height = 24 + rows * 540;const c = s.getContext('2d');c.fillStyle = '#0b0e12';c.fillRect(0, 0, s.width, s.height);
  return e.stats().gen;
}, [ways.length, +(process.env.WARM || 10000)]);
const run = placed(calm.slice(beat - IN, beat), gen), here = gen + run.reduce((s, f) => s + f[0], 0);
await page.evaluate(f => {for (const [n, set] of f) window.__evo.music.play(n, set);window.__evo.count();window.__save()}, run);
await page.evaluate(t => {const c = window.__sheet.getContext('2d');c.fillStyle = '#9fb0c0';c.font = '15px monospace';t.forEach((v, i) => c.fillText(v, i * 516 + 6, 17))}, ['before the beat', ...AFTER.map(k => `+${k} frames (${(k / 60).toFixed(2)} s)`)]);
for (const [i, w] of ways.entries()) {
  const f = score(cut, w).slice(beat, beat + 30), g = f[0].gen, own = f.map(q => q.touch ? {...q, touch: {...q.touch, drops: q.touch.drops.filter(d => d.born >= g)}} : q);     // no rings from beats before
  await page.evaluate(() => window.__restore(1));await page.evaluate(q => window.__row(...q), [placed(own, here), AFTER, 24 + i * 540, `${w}: ${own.slice(0, 6).reduce((s, q) => s + q.n, 0)} generations in 6 frames, ${own.reduce((s, q) => s + q.n, 0)} in 30`]);
}
const jpg = await page.evaluate(() => window.__sheet.toDataURL('image/jpeg', .9));await close();
await writeFile(out, Buffer.from(jpg.split(',')[1], 'base64'));
console.log(`${out}: beat at ${((beat + 1) / 60).toFixed(2)} s, the next strong one ${next < 99 ? next + ' frames later' : 'far off'}; ${ways.length} rows, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
