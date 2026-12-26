// Which meta-rules does a running world answer to, how fast, and does it recover? Evidence for the mapping in evo/music.js.
// Usage: flock /tmp/evo-gpu.lock env NODE_PATH=$(npm root -g) node tools/evo-music-probe.mjs <out.json> [from,from,...] [pulse frames] [settings json]
//        Runs the base world, keeps its state at each <from> generation, and from there plays 0.75 s (45 frames of 8 generations, the page at
//        480 a second) for every setting: 'hold' leaves it on, 'pulse' puts it back after [pulse frames] frames (default 6, a tenth of a second).
// Per frame: alive, light (mean luminance of the picture, one pixel per cell), move (mean change of a pixel's luminance since the last frame) and
// far (the same against the untouched branch). The tables give each as a difference from the untouched branch.
import {writeFile} from 'node:fs/promises';
import {openEvo, BASE} from './evo-music-lib.mjs';
const [out = 'live/music/probe.json', froms = '4000,8000', pulse = 6, custom] = process.argv.slice(2);
const F = 45, G = 8;
const SETS = custom ? JSON.parse(custom) : [{P: 48}, {P: 128}, {P: 256}, {prof: 0}, {prof: 1}, {L: 30}, {L: 80}, {L: 255}, {K: 0}, {K: 128}, {mu32: 0}, {mu32: 43000000}, {D: 2}, {kin: 0}, {kin: 10}];
const {page, close} = await openEvo({w: 256, h: 256, extra: `
window.__play = (id, set, frames, G, hold) => {
  __restore(id);const own = {...meta}, w = 256, buf = new Uint8Array(4 * w * w), rows = {alive: [], light: [], move: [], pics: []};let was = null;
  cx = cy = N / 2;zoom = 1;
  const shot = () => {draw();gl.readPixels(0, 0, w, w, gl.RGBA, gl.UNSIGNED_BYTE, buf);const p = new Float32Array(w * w);for (let i = 0; i < w * w; i++) p[i] = (.2126 * LIN[buf[4 * i]] + .7152 * LIN[buf[4 * i + 1]] + .0722 * LIN[buf[4 * i + 2]]);return p};
  was = shot();
  for (let f = 0; f < frames; f++) {
    Object.assign(meta, own, f < hold ? set : {});step(G);Object.assign(meta, own);
    count();const p = shot();let l = 0, m = 0;for (let i = 0; i < p.length; i++) {l += p[i];m += Math.abs(p[i] - was[i])}
    rows.alive.push(pop / N / N);rows.light.push(l / p.length);rows.move.push(m / p.length);rows.pics.push(p);was = p;
  }
  return rows;
};
const LIN = Float32Array.from({length: 256}, (_, i) => {const c = i / 255;return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4});
window.__probe = (id, sets, frames, G, pulse) => {
  const base = __play(id, {}, frames, G, 0), res = [];
  for (const s of sets) for (const [kind, hold] of [['hold', frames], ['pulse', pulse]]) {
    const r = __play(id, s, frames, G, hold);
    r.far = r.pics.map((p, f) => {let d = 0;const q = base.pics[f];for (let i = 0; i < p.length; i++) d += Math.abs(p[i] - q[i]);return d / p.length});
    delete r.pics;res.push({set: s, kind, ...r});
  }
  delete base.pics;return {base, res};
};`});
await page.goto(BASE);await page.waitForFunction(() => window.__evo && window.__probe);
const t0 = Date.now(), all = [];
await page.evaluate(() => {window.__evo.pause(true);window.__evo.seedWorld();window.__evo.setMeta({prof: 0});window.__evo.step(1);window.__evo.setMeta({prof: 1});window.__evo.step(1);window.__evo.setMeta({prof: 2});window.__evo.seedWorld()});
for (const g of froms.split(',').map(Number)) {
  await page.evaluate(g => {const e = window.__evo;if (window.__last) window.__restore(window.__last);e.step(g - e.stats().gen);window.__last = window.__save()}, g);
  all.push({from: g, ...await page.evaluate(([S, F, G, p]) => window.__probe(window.__last, S, F, G, p), [SETS, F, G, +pulse])});
  console.log(`from ${g} done, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
await writeFile(out, JSON.stringify(all));
// tables: mean over the starts of (setting - untouched) at a few times, and the spread of the untouched branches over the starts
const at = [0, 2, 5, 11, 20, 29, 44], ms = f => Math.round((f + 1) * 1000 / 60);
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
for (const key of ['alive', 'light', 'move', 'far']) for (const kind of ['hold', 'pulse']) {
  console.log(`\n${key}, ${kind}: change against the untouched branch, by ms after the switch` + (key === 'far' ? '' : `  (untouched: ${at.map(f => mean(all.map(a => a.base[key][f])).toFixed(3)).join(' ')})`));
  console.log('setting'.padEnd(18) + at.map(f => (ms(f) + '').padStart(8)).join(''));
  for (const s of SETS) {
    console.log(JSON.stringify(s).replace(/["{}]/g, '').padEnd(18) + at.map(f => mean(all.map(a => {const r = a.res.find(r => r.kind === kind && JSON.stringify(r.set) === JSON.stringify(s));return key === 'far' ? r.far[f] : r[key][f] - a.base[key][f]})).toFixed(3).padStart(8)).join(''));
  }
}
await close();
