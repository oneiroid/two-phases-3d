// Checks tools/evo-fast.c against the CPU reference (tools/evo-ref.mjs): alive, genomes and ages of every cell, live or dead, every generation.
// Usage: node tools/evo-fast-test.mjs <evo-fast binary> [generations = 12] [prof: 0 to 3] [fair: 0 to 7]
// With neither prof nor fair: every prof with fair 0 and the ring with fair 1, 2, 4 and 7, in processes side by side.
import {spawn, spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {step, rnd, pack, unpack, fit, fmt, M} from './evo-ref.mjs';
import {encode, decode} from './evo-state.mjs';

if (process.argv.length < 5) {                                         // everything: one process per part
  const parts = [['0', '0'], ['1', '0'], ['2', '0'], ['3', '0'], ['2', '1'], ['2', '2'], ['2', '4'], ['2', '7']];
  const codes = await Promise.all(parts.map(q => new Promise(done => {
    let t = '';const c = spawn(process.execPath, [fileURLToPath(import.meta.url), process.argv[2], process.argv[3] || '12', ...q], {env: {...process.env, OMP_NUM_THREADS: '1'}});
    c.stdout.on('data', d => t += d);c.stderr.on('data', d => t += d);c.on('close', code => {process.stdout.write(t);done(code)});
  })));
  console.log(codes.some(c => c) ? 'FAILED' : 'every part passes');process.exit(+codes.some(c => c));
}
const [bin, gensS, profS, fairS] = process.argv.slice(2), gens = +(gensS || 12), only = profS ? [+profS] : [0, 1, 2], dir = mkdtempSync(join(tmpdir(), 'evo-fast-'));
const base = {mu32: 0, rlo: 1, rhi: 10, wlo: -2, whi: 2, kin: 0, L: 0, D: 0, P: 256, bw: 0, sw: 0, K: 0};
// share of the neighbourhood -> limits, so one list serves both shapes
const sp = (shape, ...a) => a.map(([r, b0, b1, s0, s1, w, h = 0]) => {const m = M(r, shape), q = v => Math.round(v * m);return {r, b0: Math.max(1, q(b0)), b1: q(b1), s0: q(s0), s1: q(s1), w, h}});
const five = [5, .26, .375, .25, .475], three = [3, .23, .36, .17, .375];
const all = {mu32: 2 ** 28, kin: 3, L: 40, D: 4, P: 200, K: 128};
const worlds = [
  ['one genome', 96, {}, [[...five, 0]]],
  ['pair, w -2', 96, {}, [[...five, -2], [...three, -2]]],
  ['pair, w 2', 96, {}, [[...five, 2], [...three, 2]]],
  ['six species, much mutation', 90, {mu32: 2 ** 29}, [[1, .3, .4, .2, .5, 0], [3, .2, .4, .1, .5, 1], [5, .2, .4, .2, .5, -1], [7, .2, .4, .2, .5, 0], [9, .2, .4, .2, .5, 2], [10, .2, .4, .2, .5, -2]]],
  ['every meta-rule', 100, all, [[...five, -1], [...three, 1], [10, .2, .4, .2, .5, 0]]],
  ['every meta-rule, fixed widths', 100, {...all, bw: 40, sw: 90}, [[...five, -1], [...three, 1], [8, .2, .4, .2, .5, 0]]],
  ['takeover without kin', 64, {K: 256, mu32: 2 ** 27}, [[...five, 0], [...three, 0]]],
  ['a climate that stands still', 90, {clim: 128, mu32: 2 ** 27, kin: 3, K: 64}, [[...five, -1], [...three, -1]]],
  ['every meta-rule and a climate', 100, {...all, bw: 40, clim: 77, year: 13}, [[...five, -1], [...three, 1], [10, .2, .4, .2, .5, 0]]],
  ['headings', 128, {mu32: 2 ** 27, rlo: 3, rhi: 6, kin: 3, K: 32, P: 225, L: 250, bw: 47, clim: 128, year: 5000, head: 5}, [[...five, -1, 1], [...three, -1, 3]]],
  ['headings, one kind, no climate', 96, {head: 16, rhi: 8}, [[...five, 0, 5]]],
  ['headings and every meta-rule', 100, {...all, bw: 40, clim: 77, year: 13, head: 11}, [[...five, -1, 2], [...three, 1, 8], [10, .2, .4, .2, .5, 0, 0]]],
  ['the base world of PLAN.md', 128, {mu32: 279429 * 64, rhi: 6, wlo: -1, whi: -1, kin: 3, L: 160, P: 225, bw: 47, K: 32}, [[...five, -1], [...three, -1]]],
];
let bad = 0;
const sets = fairS !== undefined ? only.flatMap(p => [0, 1].map(s => [p, s, +fairS])) : [...only.flatMap(p => [0, 1].map(s => [p, s, 0])), ...(only.includes(2) ? [1, 2, 4, 7].map(f => [2, 1, f]) : [])];
for (const [prof, shape, fair] of sets) for (const [name, N, m, species] of worlds) {
  const meta = {...base, ...m, shape, prof, fair, seed: 1234567 + N}, gs = sp(shape, ...species).map(g => fit(g, meta)), NN = N * N;
  let s = {N, gen: 0, meta, alive: new Uint8Array(NN), genome: new Uint16Array(4 * NN), age: new Uint8Array(NN)};
  for (let i = 0; i < NN; i++) {
    const h = rnd(meta.seed, i % N, i / N | 0, 0, 0, 3);if (h & 1) continue;
    const x = Math.floor(i % N / 16), y = Math.floor(i / N / 16);
    s.alive[i] = 1;s.genome.set(pack(gs[rnd(meta.seed, x, y, 0, 0, 5) % gs.length]), 4 * i);s.age[i] = meta.L ? (h >>> 8) % meta.L : 255;
  }
  const file = join(dir, 's.bin');writeFileSync(file, encode(s));
  const r = spawnSync(bin, [file, `0:${gens}:1`], {maxBuffer: 2 ** 30});
  if (r.status) {console.log(`FAIL ${name}: exit ${r.status} ${r.stderr}`);bad++;continue}
  const size = r.stdout.length / (gens + 1);let wrong = '', seen = {births: 0, mutations: 0, aged: 0, smothered: 0, skipped: 0, taken: 0};
  for (let g = 0; g <= gens && !wrong; g++) {
    const t = decode(r.stdout.subarray(g * size, (g + 1) * size));
    if (t.gen !== g) wrong = `generation ${t.gen} instead of ${g}`;
    for (let i = 0; i < NN && !wrong; i++) {
      const at = [0, 1, 2, 3].map(k => 4 * i + k);
      if (s.age[i] !== t.age[i] || at.some(k => s.genome[k] !== t.genome[k])) {
        const f = u => u.genome[4 * i] ? fmt(unpack(...at.map(k => u.genome[k]))) + ` age ${u.age[i]}` : `dead ${u.age[i]}`;
        wrong = `generation ${g}, cell (${i % N}, ${i / N | 0}): reference ${f(s)}, evo-fast ${f(t)}`;
      }
    }
    if (g < gens) {s = step(s);for (const k in seen) seen[k] += s[k]}
  }
  if (wrong) bad++;
  console.log(`${wrong ? 'FAIL' : 'ok  '} ${['flat', 'near', 'ring', 'round'][prof]} ${shape ? 'disc  ' : 'square'} fair ${fair} ${name}: ${wrong || `${gens} generations, alive ${(s.alive.reduce((a, b) => a + b) / NN).toFixed(3)}, ${Object.entries(seen).map(([k, v]) => k + ' ' + v).join(', ')}`}`);
}
rmSync(dir, {recursive: true});
console.log(bad ? `${bad} FAILED` : 'all pass');process.exitCode = bad ? 1 : 0;
