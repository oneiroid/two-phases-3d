// The local pass of evo.js on the graphics card, against answers that are known.
// Usage: flock /tmp/evo-gpu.lock env NODE_PATH=$(npm root -g) node tools/evo-music-touch.mjs smoke | all [commit to compare with, default 2f33cb6]
//   smoke  compiles every shader the ripples can need and steps a few frames with rings (seconds)
//   all    also: without ripples the same cells as that commit; chance 1 everywhere is the setting on the whole grid; every cell of single generations
//          with rings is the one the field says; record and replay; what the second pass costs
import {openEvo} from './evo-music-lib.mjs';import {score, placed} from './evo-music-follow.mjs';import {readWav} from './evo-music-synth.mjs';import {chance, field, DROPS} from './evo-music-field.mjs';
import {recorder, cellsOf} from '../evo/music.js';import {existsSync} from 'node:fs';
const [what = 'all', rev = '2f33cb6'] = process.argv.slice(2);let bad = 0;const ok = (n, c, i = '') => {if (!c) bad++;console.log((c ? 'pass  ' : 'FAIL  ') + n + (i !== '' ? '  ' + i : ''))};
const EXTRA = `
window.__err = () => gl.getError();
window.__single = (set, touch, f, at) => {
  const chance = ${chance.toString()}, was = window.__save(), take = () => {const s = state();window.__restore(was);return s};
  window.__restore(was);                                 // a restored state counts its dead cells' ages anew: all three must start from one
  f = {...f, ring: Int32Array.from(f.ring), peak: Int32Array.from(f.peak)};
  play(1, set);const A = take();play(1, {...set, ...touch.set});const B = take();play(1, set, touch);const C = take();
  let wrong = 0, picked = 0, tell = 0;
  for (let i = 0; i < N * N; i++) {
    const x = i % N, y = i / N | 0, hit = (rnd(meta.seed, x, y, at, 512, 3) >>> 17) < chance(x, y, N, f), S = hit ? B : A, same = (P, Q) => P.alive[i] === Q.alive[i] && P.age[i] === Q.age[i] && [0, 1, 2, 3].every(c => P.genome[4 * i + c] === Q.genome[4 * i + c]);
    picked += hit;tell += hit && !same(A, B);wrong += !same(S, C);
  }
  return {wrong, picked, tell};
};`;
const ring = (born, o = {}) => ({x: 90, y: 100, born, strength: .9, width: 7, speed: .4, reach: 64, ...o});
const open = async o => {const e = await openEvo({w: 256, h: 256, extra: EXTRA, ...o});await e.page.goto(e.url);await e.page.waitForFunction(() => window.__evo && window.__music);await e.page.evaluate(() => {const v = window.__evo;v.pause(true);v.seedWorld()});return e};
const t0 = Date.now(), {page, close} = await open({}), run = (f, a) => page.evaluate(f, a), cells = async () => cellsOf(await run(() => window.__evo.state()));
const begin = g => run(g => {window.__evo.seedWorld();window.__evo.step(g)}, g);

const err = await run(() => {const m = window.__evo.music;for (const prof of [0, 1, 2]) {m.prepare({prof});m.prepare({}, {prof})}return window.__err()});
ok('the shaders compile and draw', err === 0, `gl error ${err}, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
await begin(300);const s0 = await cells();
await run(d => {for (let i = 0; i < 6; i++) window.__evo.music.play(4, {}, {set: {prof: 1}, drops: [d], all: 0})}, ring(300));
const s1 = await cells(), st = await run(() => ({...window.__evo.stats(), err: window.__err()}));
await begin(324);ok('six frames with a ring step, and it shows', st.err === 0 && st.gen === 324 && s1 !== s0 && s1 !== await cells(), `generation ${st.gen}, ${(100 * st.alive).toFixed(0)}% alive`);
if (what === 'smoke') {await close();console.log(bad ? `${bad} failed` : `all passed, ${((Date.now() - t0) / 1000).toFixed(0)} s`);process.exit(bad ? 1 : 0)}

// 1. the same cells as before the ripples
const song = 'live/music/sound/song.wav', heard = existsSync(song) && readWav(song), some = heard && {...heard, x: heard.x.subarray(0, 48000 * 27)};
if (!heard) console.log('no song.wav (node tools/evo-music-synth.mjs live/music/sound): the checks that need it are left out');
const frames = m => placed(score(some, m).slice(24 * 60), 400), through = async f => {await begin(400);await run(f => {for (const [n, s, t] of f) window.__evo.music.play(n, s, t)}, f)};
await begin(700);const plain = await cells(), beatsF = heard && frames('beats');let mine;if (heard) {await through(beatsF);mine = await cells()}
const old = await open({rev}), o = async () => cellsOf(await old.page.evaluate(() => window.__evo.state()));
await old.page.evaluate(() => {window.__evo.seedWorld();window.__evo.step(700)});ok(`700 generations: the same cells as ${rev}`, plain === await o(), plain);
if (heard) {await old.page.evaluate(f => {window.__evo.seedWorld();window.__evo.step(400);for (const [n, s] of f) window.__evo.music.play(n, s)}, beatsF);ok(`three seconds of 'beats': the same cells as ${rev}`, mine === await o(), mine)}
const time = (p, touch) => p.evaluate(touch => {const e = window.__evo, one = () => {e.seedWorld();e.step(400);e.count();const t = performance.now();e.music.play(300, {}, touch);e.count();return performance.now() - t};one();return [one(), one(), one()].sort((a, b) => a - b)[1] / 300}, touch);
const before = await time(old.page);await old.close();
// 2. known answers for the field
const S = {prof: 1};
await begin(400);await run(S => window.__evo.music.play(40, S), S);const all = await cells();
await begin(400);await run(S => window.__evo.music.play(40, {}, {set: S, all: 1}), S);ok('chance 1 everywhere = the setting on the whole grid', all === await cells());
await begin(440);const own = await cells();
await begin(400);await run(d => window.__evo.music.play(40, {}, {set: {}, drops: [d], all: .5}), ring(390));ok('nothing lent: the ring changes nothing', own === await cells());
await begin(400);await run(d => window.__evo.music.play(40, {}, {set: {prof: 1}, drops: [d], all: 0}), ring(200));ok('an empty field: nothing changes', own === await cells());
for (const [name, set, touch] of [['one ring', {}, {set: S, drops: [ring(320)]}], ['three over the edge, one spot, other settings lent too', {P: 160, L: 120}, {set: {prof: 1, P: 256}, drops: [ring(300, {x: 3, y: 250}), ring(380, {x: 100, y: 5, speed: .6, width: 4, reach: 40}), ring(350, {x: 200}), {x: 128, y: 128, born: 390, strength: 1, width: 20, speed: 0, life: 60}]}], ['more than the shader takes, and a chance everywhere', {}, {set: {P: 40}, drops: Array.from({length: DROPS + 3}, (_, i) => ring(330 + 5 * i, {x: 20 * i})), all: .1}]]) {
  await begin(400);const f = field(touch, 400, 256), r = await run(q => window.__single(...q), [set, touch, {n: f.n, all: f.all, ring: [...f.ring], peak: [...f.peak]}, 400]);
  ok(`a generation with ${name}: every cell is the one the field says`, r.wrong === 0 && r.tell > 20, `${r.wrong} wrong, ${r.picked} picked, ${r.tell} of them differ by it`);
}
// 3. record and replay
const replay = async p => {await run(p => window.__music.replay(p, true), p);await page.waitForFunction(() => /End of the performance/.test(document.getElementById('mus-say').textContent), null, {timeout: 40000});const t = await page.textContent('#mus-say');await run(() => {window.__evo.pause(true)});return t};
if (heard) for (const m of ['ripples', 'beats']) {
  const f = frames(m), rec = recorder();await through(f);rec.add(0, 400, {});for (const [n, s, t] of f) rec.add(1000 / 60, n, s, t);
  const p = {evo: 1, page: '?n=256' + await run(() => window.__evo.music.now().address), generations: rec.gen, cells: await cells(), sets: rec.sets, frames: rec.frames, ...rec.touched.length ? {touches: rec.touches, touched: rec.touched} : {}};
  if (m === 'beats') {ok('a recording without ripples, as before them, replays', !p.touches && /the same cells/.test(await replay(p)));continue}
  ok('a recording with ripples replays to the same cells', p.touches?.length > 3 && /the same cells/.test(await replay(p)), `${p.touches?.length - 1} sets of drops`);
  const q = JSON.parse(JSON.stringify(p));for (const d of q.touches[1].drops) d.x = (d.x + 60) % 256;ok('one drop moved is noticed', /cells differ/.test(await replay(q)));
}
// 4. cost
const none = await time(page), three = await time(page, {set: S, drops: [0, 1, 2].map(i => ring(400, {x: 80 * i, speed: .1}))}), e2 = await run(() => window.__err());
console.log(`ms a generation: ${before.toFixed(2)} at ${rev}, ${none.toFixed(2)} now without ripples, ${three.toFixed(2)} with three`);
ok('no slower without ripples', none < 1.15 * before + .05);ok('no gl error', e2 === 0);
await close();console.log(bad ? `${bad} failed` : 'all passed', `${((Date.now() - t0) / 1000).toFixed(0)} s`);process.exit(bad ? 1 : 0);
