// Self-test of the Evo CPU reference (tools/evo-ref.mjs) against evo/PLAN.md, "Phase 2 rule, exact". Node only.
// Usage: node tools/evo-ref-test.mjs   (npm run evo-ref). Prints pass/fail per test; exits non-zero on any failure.
import {pcg, rnd, M, pack, unpack, fmt, step, stepPlain, dist, mutate, fit, Wb, inside, offsets, weight, S, holds, climate, slope, behind} from './evo-ref.mjs';
import {execSync, spawn} from 'node:child_process';
import {writeFileSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

let fails = 0;
// The groups of tests do not depend on each other: they run in several processes side by side (JOBS, default 8), every process takes each JOBSth one.
const JOBS = +process.env.JOBS || 8, PART = process.env.PART, GROUPS = 52;
let group = 0;const mine = () => group++ % JOBS === +PART;
if (PART === undefined) {
  const codes = await Promise.all(Array.from({length: JOBS}, (_, i) => new Promise(done => spawn(process.execPath, [fileURLToPath(import.meta.url)], {env: {...process.env, JOBS, PART: i}, stdio: 'inherit'}).on('exit', done))));
  console.log(codes.every(c => c === 0) ? 'all tests passed' : 'some tests failed, see above');process.exit(codes.every(c => c === 0) ? 0 : 1);
}
const report = (name, ok, detail = '') => {console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail ? ': ' + detail : ''}`);if (!ok) fails++};

// Test-side PRNG for building soups (unrelated to the rule's hash).
const prng = s => () => {s = (s + 0x6D2B79F5) | 0;let t = Math.imul(s ^ (s >>> 15), 1 | s);t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;return ((t ^ (t >>> 14)) >>> 0) / 4294967296};
const META = {seed: 12345, mu32: 0, rlo: 1, rhi: 10, wlo: -2, whi: 2};
const world = (N, meta, gen = 0) => ({N, gen, meta: {...META, ...meta}, alive: new Uint8Array(N * N), genome: new Uint16Array(4 * N * N)});
const set = (st, x, y, g) => {const p = y * st.N + x;st.alive[p] = 1;st.genome.set(pack(g), 4 * p)};
const get = (st, x, y) => {const p = y * st.N + x;return st.alive[p] ? unpack(...st.genome.subarray(4 * p, 4 * p + 4)) : null};
const soup = (N, meta, g, d, rand) => {const st = world(N, meta);for (let p = 0; p < N * N; p++) if (rand() < d) {st.alive[p] = 1;st.genome.set(pack(g), 4 * p)}return st};
const same = (a, b) => a && b && ['r', 'b0', 'b1', 's0', 's1', 'w'].every(k => a[k] === b[k]);

// 0. Hash values computed independently (Python integers, mask 2^32 - 1).
if (mine()) {
  const pv = [0, 1, 2, 12345, 0xffffffff, 0x80000000].map(pcg), pw = [129708002, 2831084092, 2055130248, 4099845390, 3861530882, 566699590];
  const rv = [rnd(1, 0, 0, 0, 0, 0), rnd(7, 3, 5, 11, 2, 0), rnd(0xdeadbeef, 255, 17, 100000, 0, 1), rnd(42, 1, 2, 3, 0, 2)], rw = [3842895649, 2980694390, 1258611838, 3059297307];
  report('hash: pcg and rnd match Python big-integer values', pv.every((v, i) => v === pw[i]) && rv.every((v, i) => v === rw[i]), `pcg ${pv.join(' ')}; rnd ${rv.join(' ')}`);
}
// 0b. pack/unpack round trip over the whole genome space corners.
if (mine()) {
  let ok = true;
  for (let r = 1; r <= 10; r++) for (const w of [-2, -1, 0, 1, 2]) for (const v of [0, 1, M(r)]) {
    const g = {r, b0: Math.max(1, v), b1: v, s0: v, s1: M(r) - v, w};
    if (!same(unpack(...pack(g)), g) || pack(g).some(c => c < 0 || c > 65535)) ok = false;
  }
  report('pack/unpack: round trip, channels within uint16', ok && pack({r: 0, b0: 0, b1: 0, s0: 0, s1: 0, w: -2}).join() === '0,0,0,0');
}

// (a) mu32 = 0, one genome: equal to the phase 1 rule.
if (mine()) for (const [rule, N, d, gens, rhi] of [
  [{r: 1, b0: 3, b1: 3, s0: 2, s1: 3, w: 1}, 64, 0.35, 120, 10],        // Life
  [{r: 5, b0: 34, b1: 45, s0: 33, s1: 57, w: -2}, 64, 0.4, 80, 5],      // Bosco's rule, rhi exactly r
  [{r: 10, b0: 150, b1: 250, s0: 120, s1: 280, w: 0}, 64, 0.3, 60, 10],
  [{r: 7, b0: 75, b1: 110, s0: 75, s1: 140, w: 2}, 64, 0.5, 60, 7],
  [{r: 3, b0: 7, b1: 11, s0: 5, s1: 6, w: 2}, 64, 0.25, 60, 7],         // narrow survival interval
  [{r: 4, b0: 9, b1: 30, s0: 25, s1: 60, w: -1}, 64, 0.3, 60, 6],      // wide, overlapping intervals
  [{r: 2, b0: 6, b1: 5, s0: 3, s1: 10, w: 1}, 48, 0.5, 30, 3],         // empty birth interval: only dies out
]) {
  const rand = prng(1);
  let st = soup(N, {seed: 99 + rule.r, rhi}, rule, d, rand), plain = Uint8Array.from(st.alive), bad = -1, why = '';
  const pk = pack(rule).join(), pop0 = plain.reduce((a, c) => a + c, 0);
  for (let t = 1; t <= gens && bad < 0; t++) {
    st = step(st);plain = stepPlain(plain, N, rule);
    for (let p = 0; p < N * N && bad < 0; p++) {
      const gs = Array.from(st.genome.subarray(4 * p, 4 * p + 4)).join();
      if (st.alive[p] !== plain[p]) {bad = t;why = `cell ${p % N},${Math.floor(p / N)}: step ${st.alive[p]}, plain ${plain[p]}`}
      else if (gs !== (st.alive[p] ? pk : '0,0,0,0')) {bad = t;why = `cell ${p % N},${Math.floor(p / N)} genome ${gs}`}
    }
  }
  const live = plain.reduce((a, c) => a + c, 0), dies = rule.b0 > rule.b1;   // the empty birth interval case may die out; the others must not
  report(`(a) one genome, mu32 0, ${fmt(rule)} n ${N} rhi ${rhi}: equals phase 1 for ${gens} generations`, bad < 0 && (dies || live > 0),
    bad < 0 ? `live ${pop0} -> ${live}` : `generation ${bad}, ${why}`);
}

// (b) mutation share, genes and directions, from many births of one interior genome (no clamp can undo a step).
if (mine()) for (const mu of [0.25, 1 / 16]) {
  const mu32 = Math.round(mu * 2 ** 32), meta = {mu32, rlo: 1, rhi: 6, wlo: -2, whi: 2};
  const G0 = {r: 3, b0: 10, b1: 25, s0: 8, s1: 30, w: 0}, N = 64, rand = prng(7);
  let births = 0, mutated = 0, other = 0;const seen = {};
  for (let rep = 0; rep < 24; rep++) {
    const st = soup(N, {...meta, seed: 1000 + rep}, G0, 0.3, rand);st.gen = rep * 37;
    const nx = step(st);
    for (let p = 0; p < N * N; p++) if (!st.alive[p] && nx.alive[p]) {
      births++;
      const g = unpack(...nx.genome.subarray(4 * p, 4 * p + 4));
      if (same(g, G0)) continue;
      mutated++;
      // which gene moved: r first (a change of r may clamp limits), else the one gene that differs
      const diff = g.r !== G0.r ? ['r'] : ['b0', 'b1', 's0', 's1', 'w'].filter(k => g[k] !== G0[k]);
      if (diff.length !== 1) {other++;continue}
      const k = diff[0], dv = g[k] - G0[k], stepv = k === 'r' || k === 'w' ? 1 : Math.max(1, Math.floor(M(G0.r) / 32));
      if (Math.abs(dv) !== stepv) {other++;continue}
      seen[k + (dv > 0 ? '+' : '-')] = (seen[k + (dv > 0 ? '+' : '-')] || 0) + 1;
    }
  }
  const share = mutated / births, sd = Math.sqrt(mu * (1 - mu) / births);
  report(`(b) mutated share at mu ${mu.toFixed(4)} over ${births} births`, Math.abs(share - mu) < 5 * sd, `${share.toFixed(4)} (expected ${mu.toFixed(4)} ± ${(5 * sd).toFixed(4)})`);
  const keys = ['r', 'b0', 'b1', 's0', 's1', 'w'].flatMap(k => [k + '+', k + '-']), exp = mutated / 12;
  const even = keys.every(k => seen[k] && Math.abs(seen[k] - exp) < 5 * Math.sqrt(exp));
  report(`(b) all six genes in both directions, about evenly, one notch each`, other === 0 && even, keys.map(k => `${k} ${seen[k] || 0}`).join(', ') + (other ? `; ${other} unexplained` : ''));
}
// (b) clamps: genomes on the edges of every range, mutation on almost every birth.
if (mine()) for (const [G0, meta] of [
  [{r: 5, b0: 1, b1: 120, s0: 0, s1: 120, w: 1}, {rlo: 2, rhi: 5, wlo: -1, whi: 1}],
  [{r: 2, b0: 1, b1: 24, s0: 0, s1: 24, w: -2}, {rlo: 2, rhi: 4, wlo: -2, whi: 0}],
  [{r: 10, b0: 1, b1: 440, s0: 0, s1: 440, w: 2}, {rlo: 9, rhi: 10, wlo: 2, whi: 2}],
  [{r: 1, b0: 1, b1: 8, s0: 0, s1: 8, w: 0}, {rlo: 1, rhi: 1, wlo: 0, whi: 0}],
]) {
  const N = 48, rand = prng(G0.r);let births = 0, badg = null;const kinds = new Set();
  for (let rep = 0; rep < 6; rep++) {
    let st = soup(N, {...meta, mu32: 0xffffffff, seed: 77 + rep}, G0, 0.2, rand);
    for (let t = 0; t < 3; t++) {
      const nx = step(st);
      for (let p = 0; p < N * N; p++) if (!st.alive[p] && nx.alive[p]) {
        births++;
        const g = unpack(...nx.genome.subarray(4 * p, 4 * p + 4));kinds.add(fmt(g));
        const m = M(g.r);
        if (!(g.r >= meta.rlo && g.r <= meta.rhi && g.b0 >= 1 && [g.b0, g.b1, g.s0, g.s1].every(v => v >= 0 && v <= m) && g.w >= meta.wlo && g.w <= meta.whi)) badg = g;
      }
      st = nx;
    }
  }
  report(`(b) clamps from ${fmt(G0)} r ${meta.rlo}..${meta.rhi} w ${meta.wlo}..${meta.whi}`, !badg && births > 1000, badg ? `out of range: ${fmt(badg)}` : `${births} births, ${kinds.size} genomes, all within range`);
}
// (b) the clamp of the limits uses the new r: from r 5 with b1 = s1 = 120, a step of r down must give b1 = s1 = 80.
if (mine()) {
  const G0 = {r: 5, b0: 1, b1: 120, s0: 0, s1: 120, w: 0}, meta = {mu32: 0xffffffff, rlo: 1, rhi: 5, wlo: 0, whi: 0, seed: 5};
  const st = soup(48, meta, G0, 0.2, prng(3)), nx = step(st);let down = 0, ok = true;
  for (let p = 0; p < 48 * 48; p++) if (!st.alive[p] && nx.alive[p]) {
    const g = unpack(...nx.genome.subarray(4 * p, 4 * p + 4));
    if (g.r === 4) {down++;if (g.b1 !== 80 || g.s1 !== 80 || g.b0 !== 1 || g.s0 !== 0) ok = false}
  }
  report('(b) limits clamp to M(new r) after r steps down', ok && down > 0, `${down} newborns at r 4, all with B1..80, S0..80`);
}

// (c) kin weight: live A at (5,5) with one A and one B neighbour; c2 = 2 + A.w. B's own w must not matter.
if (mine()) {
  const rows = [];let ok = true;
  for (const [s, wins] of [[0, -2], [1, 0], [2, 2]]) for (const wA of [-2, 0, 2]) for (const wB of [-2, 0, 2]) {
    const st = world(16, {rhi: 1});
    const A = {r: 1, b0: 8, b1: 8, s0: s, s1: s, w: wA}, B = {r: 1, b0: 8, b1: 8, s0: 0, s1: 8, w: wB};
    set(st, 5, 5, A);set(st, 6, 5, A);set(st, 5, 6, B);
    const lives = !!step(st).alive[5 * 16 + 5], want = wA === wins;
    if (lives !== want) ok = false;
    if (wB === 0) rows.push(`S${s}..${s} w ${wA}: ${lives ? 'lives' : 'dies'}`);
  }
  report('(c) kin weight decides survival (c2 = 2 + w, survive iff 2·s0 <= c2 <= 2·s1)', ok, rows.join('; '));
}
// (c) kin weight in birth: empty p, one candidate parent P (r 2, distance 1) and a foreign F (r 1, distance 2: not a candidate, but within P's r). c2 = 2 + P.w.
if (mine()) {
  let ok = true;const rows = [];
  for (const wP of [-2, -1, 0, 1, 2]) {
    const st = world(16, {rhi: 2});
    const P = {r: 2, b0: 1, b1: 1, s0: 0, s1: 24, w: wP}, F = {r: 1, b0: 1, b1: 8, s0: 0, s1: 8, w: 2};
    set(st, 7, 8, P);set(st, 10, 8, F);
    const g = get(step(st), 8, 8), want = 2 * 1 <= 2 + wP && 2 + wP <= 2 * 1;
    if (!!g !== want || (g && !same(g, P))) ok = false;
    rows.push(`w ${wP}: ${g ? 'born' : 'empty'}`);
  }
  report('(c) kin weight decides birth under the parent genome (born iff 2·b0 <= 2 + w <= 2·b1)', ok, rows.join('; '));
}
// (c) candidate rule: a live cell at distance d is a candidate only if its own r >= d; non-candidates still count.
if (mine()) {
  const A = {r: 1, b0: 1, b1: 8, s0: 0, s1: 8, w: 2}, B0 = {r: 2, b0: 1, b1: 1, s0: 0, s1: 24, w: 0}, B2 = {...B0, w: 2};
  const res = [];let ok = true;
  for (let seed = 0; seed < 40; seed++) {
    const s1 = world(16, {rhi: 2, seed});set(s1, 10, 8, A);                    // A at distance 2, r 1
    const s2 = world(16, {rhi: 2, seed});set(s2, 10, 8, B0);                   // B at distance 2, r 2
    const s3 = world(16, {rhi: 2, seed});set(s3, 10, 8, B0);set(s3, 8, 10, A); // both: only B is a candidate, A counts 0
    const s4 = world(16, {rhi: 2, seed});set(s4, 10, 8, B2);set(s4, 8, 10, A); // as s3 with B.w 2: A counts 2, c2 4 > 2
    const g1 = get(step(s1), 8, 8), g2 = get(step(s2), 8, 8), g3 = get(step(s3), 8, 8), g4 = get(step(s4), 8, 8);
    if (g1 || !same(g2, B0) || !same(g3, B0) || g4) ok = false;
    if (seed === 0) res.push(`A(r1) alone at d2: ${g1 ? 'born' : 'empty'}`, `B(r2) alone at d2: ${g2 ? fmt(g2) : 'empty'}`, `A+B: ${g3 ? fmt(g3) : 'empty'}`, `A+B with B.w 2: ${g4 ? 'born' : 'empty'}`);
  }
  report('(c) candidates are the cells whose own neighbourhood holds p (40 seeds)', ok, res.join('; '));
}
// (c) reservoir: with k candidates each is picked about 1/k of the time; with one it is always picked.
if (mine()) for (const k of [1, 2, 3, 5, 8]) {
  const offs = [[-1, 0], [1, 0], [0, 1], [0, -1], [-1, -1], [1, 1], [-1, 1], [1, -1]].slice(0, k);
  const gs = offs.map((_, i) => ({r: 1, b0: k, b1: k, s0: i, s1: 8, w: 2}));   // c2 = 2k under any parent; distinct by s0
  const cnt = new Array(k).fill(0), T = 4000;let none = 0;
  for (let t = 0; t < T; t++) {
    const st = world(16, {rhi: 1, seed: 31337}, t);
    offs.forEach(([i, j], n) => set(st, 8 + i, 8 + j, gs[n]));
    const g = get(step(st), 8, 8);
    if (!g) none++;else cnt[g.s0]++;
  }
  const exp = T / k, ok = none === 0 && cnt.every(c => (k === 1 ? c === T : Math.abs(c - exp) < 5 * Math.sqrt(exp * (1 - 1 / k))));
  report(`(c) reservoir with ${k} candidate${k > 1 ? 's' : ''} over ${T} generations`, ok, `picks ${cnt.join(' ')}${none ? `, ${none} not born` : ''}`);
}

// (d) determinism: same state and seed -> same result; another seed or generation -> another result.
if (mine()) {
  const N = 64, rand = prng(11), meta = {mu32: 2 ** 30, rlo: 1, rhi: 6, wlo: -2, whi: 2, seed: 4242};
  const st = world(N, meta);const gA = {r: 2, b0: 4, b1: 9, s0: 3, s1: 12, w: -1}, gB = {r: 3, b0: 8, b1: 20, s0: 6, s1: 26, w: 1};
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (rand() < 0.3) set(st, x, y, x < N / 2 ? gA : gB);
  const run = (s, n) => {for (let i = 0; i < n; i++) s = step(s);return s};
  const key = s => Buffer.from(s.alive).toString('hex') + Buffer.from(s.genome.buffer).toString('hex');
  const a = run(st, 10), b = run(st, 10), c = run({...st, meta: {...meta, seed: 4243}}, 10), d = run({...st, gen: 1}, 10);
  report('(d) same state and seed give the same 10 generations', key(a) === key(b));
  report('(d) another seed gives another result', key(a) !== key(c));
  report('(d) another start generation gives another result', key(a) !== key(d));
  const k0 = key(st);run(st, 3);
  report('(d) step leaves its input unchanged', key(st) === k0 && st.gen === 0);
}

// ---- Phase 2b: kin by similarity ----
// (e) d(G, H) on hand-built pairs; expected values worked out by hand from the spec formula.
if (mine()) {
  const g = (r, b0, b1, s0, s1, w) => ({r, b0, b1, s0, s1, w});
  const cases = [
    ['identical', g(5, 34, 45, 33, 57, 1), g(5, 34, 45, 33, 57, 1), 0],
    ['r 5 (step 3), b0 off by 1 -> ceil(1/3) = 1', g(5, 34, 45, 33, 57, 1), g(5, 35, 45, 33, 57, 1), 1],
    ['r 5, b0 off by 3 -> 1', g(5, 34, 45, 33, 57, 1), g(5, 31, 45, 33, 57, 1), 1],
    ['r 5, b0 off by 4 -> 2', g(5, 34, 45, 33, 57, 1), g(5, 38, 45, 33, 57, 1), 2],
    ['r 10 (step 13), s1 off by 13 -> 1', g(10, 150, 250, 120, 280, 0), g(10, 150, 250, 120, 293, 0), 1],
    ['r 10, s1 off by 14 -> 2', g(10, 150, 250, 120, 280, 0), g(10, 150, 250, 120, 266, 0), 2],
    ['r 10, s0 off by 27 -> 3', g(10, 150, 250, 120, 280, 0), g(10, 150, 250, 147, 280, 0), 3],
    ['r 1 (step 1), w -2 vs 2 -> 4', g(1, 3, 3, 2, 3, -2), g(1, 3, 3, 2, 3, 2), 4],
    ['r 1 (step 1), every gene off: 1 + 1 + 2 + 3 + 1 + 1', g(1, 3, 3, 2, 3, 0), g(2, 4, 5, 5, 4, 1), 9],
    ['asymmetric, G r 1 (step 1) sees H r 5: 4 + b1 off 4 -> 4 = 8', g(1, 3, 3, 2, 3, 1), g(5, 3, 7, 2, 3, 1), 8],
    ['asymmetric, G r 5 (step 3) sees H r 1: 4 + ceil(4/3) = 2 -> 6', g(5, 3, 7, 2, 3, 1), g(1, 3, 3, 2, 3, 1), 6],
    ['r 3 (M 48, step 1): b1 off 5 -> 5', g(3, 7, 11, 5, 6, 0), g(3, 7, 16, 5, 6, 0), 5],
    ['r 4 (M 80, step 2): s1 off 5 -> 3', g(4, 9, 30, 25, 60, 0), g(4, 9, 30, 25, 55, 0), 3],
  ];
  const bad = cases.filter(([, G, H, e]) => dist(G, H) !== e);
  report('(e) kin distance d(G, H) on hand-built pairs', !bad.length, bad.length ? bad.map(([n, G, H, e]) => `${n}: got ${dist(G, H)}, want ${e}`).join('; ') : `${cases.length} pairs`);
}
// (e) every single mutation of an interior genome is at distance 1 from its parent, as the parent sees it.
if (mine()) {
  const meta = {rlo: 1, rhi: 10, wlo: -2, whi: 2};let ok = true, n = 0;const out = [];
  // limits within M(r - 1), so a step of r down clamps nothing
  for (const G of [{r: 3, b0: 10, b1: 20, s0: 8, s1: 23, w: 0}, {r: 7, b0: 75, b1: 110, s0: 75, s1: 140, w: 1}, {r: 9, b0: 150, b1: 250, s0: 120, s1: 280, w: -1}])
    for (let gene = 0; gene < 6; gene++) for (const dir of [0, 1]) {
      let h = 0;while (h % 6 !== gene || ((h >>> 8) & 1) !== dir) h++;
      const C = mutate(G, h, meta), d = dist(G, C);n++;
      if (d !== 1) {ok = false;out.push(`${fmt(G)} -> ${fmt(C)}: ${d}`)}
    }
  report('(e) one mutation is one notch: d(parent, child) = 1 (limits inside M(r - 1))', ok, ok ? `${n} mutations` : out.join('; '));
  // r down with limits above M(r - 1): the clamp moves them too, so one mutation can be several notches (spec text says 1).
  let h = 0;while (h % 6 !== 0 || ((h >>> 8) & 1) !== 0) h++;
  const G = {r: 3, b0: 10, b1: 25, s0: 8, s1: 30, w: 0}, C = mutate(G, h, meta);
  report('(e) r down that clamps limits: one mutation, d = 1 + 1 + 6 = 8', fmt(C) === 'R2,B10..24,S8..24,W0' && dist(G, C) === 8, `${fmt(G)} -> ${fmt(C)}, d ${dist(G, C)}`);
}
// (e) kin 0 is the phase 2 step: compare with the reference as committed in b33d125 (before kin), with several species and mutation.
if (mine()) {
  let old = null;
  try {
    const dir = mkdtempSync(join(tmpdir(), 'evo-ref-')), f = join(dir, 'evo-ref-phase2.mjs');
    writeFileSync(f, execSync('git show b33d125:tools/evo-ref.mjs', {cwd: dirname(fileURLToPath(import.meta.url))}));
    old = await import(f);
  } catch (e) {report('(e) kin 0 equals the phase 2 reference (b33d125)', false, 'could not load it from git: ' + e.message)}
  if (old) for (const [label, kinv] of [['kin 0', 0], ['kin absent', undefined]]) {
    const N = 64, rand = prng(21), meta = {mu32: 2 ** 29, rlo: 1, rhi: 8, wlo: -2, whi: 2, seed: 777};
    if (kinv !== undefined) meta.kin = kinv;
    const sp = [{r: 1, b0: 3, b1: 3, s0: 2, s1: 3, w: -1}, {r: 3, b0: 7, b1: 11, s0: 5, s1: 9, w: 1}, {r: 5, b0: 34, b1: 45, s0: 33, s1: 57, w: 0}, {r: 8, b0: 80, b1: 150, s0: 70, s1: 170, w: 2}];
    let a = world(N, meta);
    for (let p = 0; p < N * N; p++) if (rand() < 0.35) {a.alive[p] = 1;a.genome.set(pack(sp[Math.floor(rand() * 4)]), 4 * p)}
    let b = {...a, meta: {...a.meta}}, bad = -1, muts = 0;
    for (let t = 1; t <= 60 && bad < 0; t++) {
      a = step(a);b = old.step(b);muts += a.mutations;
      if (Buffer.compare(Buffer.from(a.alive), Buffer.from(b.alive)) || Buffer.compare(Buffer.from(a.genome.buffer), Buffer.from(b.genome.buffer))) bad = t;
    }
    report(`(e) ${label} equals the phase 2 reference (b33d125): 4 species, mu32 2^29, 60 generations`, bad < 0, bad < 0 ? `${muts} mutations` : `differs at generation ${bad}`);
  }
}
// (e) survival and birth with a one-notch and a two-notch neighbour: own kind when d <= kin, else w.
if (mine()) {
  const A = {r: 1, b0: 2, b1: 2, s0: 2, s1: 2, w: 0};   // survive and born iff c2 == 4
  const notch = n => ({...A, s1: A.s1 + n});           // r 1: limit step 1, so s1 + n is n notches (s1 does not enter these tests)
  let ok = true;const rows = [];
  for (const n of [1, 2]) for (const kinv of [0, 1, 2, 3]) for (const w of [-2, 0, 2]) {
    const a = {...A, w}, b = {...notch(n), w}, want = kinv >= n || w === 2;
    // survival: live a at (5,5), identical neighbour at (6,5), n-notch neighbour at (5,6). c2 = 2 + (own ? 2 : w).
    const s = world(16, {rhi: 1, kin: kinv});set(s, 5, 5, a);set(s, 6, 5, a);set(s, 5, 6, b);
    const lives = !!step(s).alive[5 * 16 + 5];
    // birth: empty (8,8) with a at (7,8) and b at (9,8), both candidates; same radius, so d is symmetric and either parent gives c2 = 2 + (own ? 2 : w).
    let born = 0;
    for (let seed = 0; seed < 20; seed++) {const e = world(16, {rhi: 1, kin: kinv, seed});set(e, 7, 8, a);set(e, 9, 8, b);if (step(e).alive[8 * 16 + 8]) born++}
    if (lives !== want || born !== (want ? 20 : 0)) ok = false;
    if (w === 0) rows.push(`${n}-notch kin ${kinv}: ${lives ? 'lives' : 'dies'}, ${born ? 'born' : 'not born'}`);
  }
  report('(e) a neighbour n notches away counts as own kind iff n <= kin, else w (w 2 always lives)', ok, rows.join('; '));
}
// (e) determinism with kin, and kin changes the outcome on a mutating world.
if (mine()) {
  const N = 64, rand = prng(5), meta = {mu32: 2 ** 30, rlo: 1, rhi: 6, wlo: -2, whi: 2, seed: 99, kin: 2};
  const st = world(N, meta), sp = [{r: 2, b0: 4, b1: 9, s0: 3, s1: 12, w: -1}, {r: 3, b0: 8, b1: 20, s0: 6, s1: 26, w: 0}];
  for (let p = 0; p < N * N; p++) if (rand() < 0.3) set(st, p % N, Math.floor(p / N), sp[p % N < N / 2 ? 0 : 1]);
  const run = (s, n) => {for (let i = 0; i < n; i++) s = step(s);return s};
  const key = s => Buffer.from(s.alive).toString('hex') + Buffer.from(s.genome.buffer).toString('hex');
  const a = run(st, 15), b = run(st, 15), c = run({...st, meta: {...meta, kin: 0}}, 15);
  report('(e) kin 2: same state and seed give the same 15 generations', key(a) === key(b));
  report('(e) kin 2 and kin 0 give different results on a mutating world', key(a) !== key(c));
}

// ---- Phase 2c: age and lifespan L ----
const setA = (st, x, y, g, a) => {set(st, x, y, g);st.age = st.age || new Uint8Array(st.N * st.N);st.age[y * st.N + x] = a};
const ageAt = (st, x, y) => st.alive[y * st.N + x] ? st.age[y * st.N + x] : null;   // null: dead
// (f) L 0 (and L absent) equals the 2b reference as committed in 641c796, on mutating multi-species worlds with kin 0 and 2.
if (mine()) {
  let old = null;
  try {
    const dir = mkdtempSync(join(tmpdir(), 'evo-ref-')), f = join(dir, 'evo-ref-2b.mjs');
    writeFileSync(f, execSync('git show 641c796:tools/evo-ref.mjs', {cwd: dirname(fileURLToPath(import.meta.url))}));
    old = await import(f);
  } catch (e) {report('(f) L 0 equals the 2b reference (641c796)', false, 'could not load it from git: ' + e.message)}
  if (old) for (const [label, Lv, kinv] of [['L 0, kin 0', 0, 0], ['L 0, kin 2', 0, 2], ['L absent, kin 2', undefined, 2]]) {
    const N = 64, rand = prng(33), meta = {mu32: 2 ** 29, rlo: 1, rhi: 8, wlo: -2, whi: 2, seed: 4321, kin: kinv};
    if (Lv !== undefined) meta.L = Lv;
    const sp = [{r: 1, b0: 3, b1: 3, s0: 2, s1: 3, w: -1}, {r: 3, b0: 7, b1: 11, s0: 5, s1: 9, w: 1}, {r: 5, b0: 34, b1: 45, s0: 33, s1: 57, w: 0}, {r: 8, b0: 80, b1: 150, s0: 70, s1: 170, w: 2}];
    let a = world(N, meta);a.age = new Uint8Array(N * N);
    for (let p = 0; p < N * N; p++) if (rand() < 0.35) {a.alive[p] = 1;a.genome.set(pack(sp[Math.floor(rand() * 4)]), 4 * p);a.age[p] = Math.floor(rand() * 256)}
    let b = {...a, meta: {...a.meta}}, bad = -1, muts = 0;
    for (let t = 1; t <= 60 && bad < 0; t++) {
      a = step(a);b = old.step(b);muts += a.mutations;
      if (Buffer.compare(Buffer.from(a.alive), Buffer.from(b.alive)) || Buffer.compare(Buffer.from(a.genome.buffer), Buffer.from(b.genome.buffer))) bad = t;
    }
    report(`(f) ${label} equals the 2b reference (641c796): 4 species, mu32 2^29, random ages, 60 generations`, bad < 0, bad < 0 ? `${muts} mutations` : `differs at generation ${bad}`);
  }
}
// An immortal-by-rule genome: survives on any count, never births (empty birth interval), so only age can kill it.
const IMM = {r: 1, b0: 2, b1: 1, s0: 0, s1: 8, w: 0};
// (f) a cell born at age 0 lives exactly L generations: ages 0 .. L-1, then dead (it dies on the step from age L-1).
if (mine()) for (const Lv of [1, 2, 5]) {
  let st = world(8, {rhi: 1, L: Lv});setA(st, 3, 3, IMM, 0);
  const seq = [ageAt(st, 3, 3)];
  for (let t = 0; t < Lv + 2; t++) {st = step(st);seq.push(ageAt(st, 3, 3))}
  const want = [...Array(Lv).keys(), null, null, null];
  report(`(f) L ${Lv}: age by generation from birth is ${want.map(v => v ?? '-').join(' ')}`, seq.join() === want.join(), `got ${seq.map(v => v ?? '-').join(' ')}`);
}
// (f) table: one step from age a under L (survive iff a + 1 < L), including ages above L (L lowered by setMeta).
if (mine()) {
  let ok = true;const rows = [];
  for (const Lv of [1, 2, 5]) {
    const row = [];
    for (const a of [0, 1, 2, 3, 4, 5, 9, 255]) {
      const st = world(8, {rhi: 1, L: Lv});setA(st, 3, 3, IMM, a);
      const lives = !!step(st).alive[3 * 8 + 3];
      if (lives !== (a + 1 < Lv)) ok = false;
      row.push(`${a}${lives ? '+' : 'x'}`);
    }
    rows.push(`L ${Lv}: ${row.join(' ')}`);
  }
  report('(f) one step from age a: survives iff a + 1 < L (+ lives, x dies)', ok, rows.join('; '));
}
// (f) age caps at 255 with L 0; with L 255 a cell dies on the step from 254 and never shows 255.
if (mine()) {
  let st = world(8, {rhi: 1, L: 0});setA(st, 3, 3, IMM, 250);const seq = [];
  for (let t = 0; t < 8; t++) {st = step(st);seq.push(ageAt(st, 3, 3))}
  report('(f) L 0: age 250 counts up to 255 and stays', seq.join() === '251,252,253,254,255,255,255,255', seq.join(' '));
  st = world(8, {rhi: 1, L: 255});setA(st, 3, 3, IMM, 0);let last = 0, t = 0;
  while (st.alive[27] && t < 300) {last = st.age[27];st = step(st);t++}
  report('(f) L 255: born at 0, last age 254, dead after 255 generations', last === 254 && t === 255, `last age ${last}, dead after ${t}`);
}
// (f) newborns start at 0 under any L, and age 1 one generation later; mutation does not change that.
if (mine()) {
  let ok = true;const rows = [];
  for (const [Lv, mu32] of [[0, 0], [5, 0], [5, 0xffffffff], [2, 0]]) {
    const P = {r: 1, b0: 1, b1: 8, s0: 0, s1: 8, w: 2};
    let st = world(8, {rhi: 1, L: Lv, mu32});setA(st, 3, 3, P, 0);
    st = step(st);
    const born = [[2, 2], [4, 4], [3, 4]].map(([x, y]) => ageAt(st, x, y)), st2 = step(st), next = ageAt(st2, 2, 2);
    const want1 = Lv === 0 || 1 < Lv ? 1 : null;   // a newborn reaches age 1 unless L <= 1
    if (born.some(a => a !== 0) || next !== want1) ok = false;
    rows.push(`L ${Lv} mu32 ${mu32 ? 'max' : 0}: newborn ages ${born.join(',')}, next ${next ?? '-'}`);
  }
  report('(f) newborns start at age 0', ok, rows.join('; '));
}
// (f) rule failure and age death: only a cell whose rule holds and whose age allows it survives; both deaths leave a plain empty cell.
if (mine()) {
  const A1 = {r: 1, b0: 2, b1: 1, s0: 1, s1: 1, w: 0};   // survive iff exactly one like neighbour; never births
  const Lv = 4, rows = [];let ok = true;
  for (const [pair, a] of [[true, 0], [true, 3], [false, 0], [false, 3]]) {
    const st = world(8, {rhi: 1, L: Lv});setA(st, 3, 3, A1, a);if (pair) setA(st, 4, 3, A1, 0);
    const lives = !!step(st).alive[3 * 8 + 3], want = pair && a + 1 < Lv;
    if (lives !== want) ok = false;
    rows.push(`rule ${pair ? 'holds' : 'fails'}, age ${a}: ${lives ? 'lives' : 'dies'}`);
  }
  // a cell that died of age is an empty cell next generation and can be born again (age 0)
  const B = {r: 1, b0: 1, b1: 8, s0: 0, s1: 8, w: 2};
  let st = world(9, {rhi: 1, L: 3});setA(st, 4, 4, B, 0);const seq = [ageAt(st, 4, 4)];
  for (let t = 0; t < 4; t++) {st = step(st);seq.push(ageAt(st, 4, 4))}
  if (seq.map(v => v ?? '-').join(' ') !== '0 1 2 - 0') ok = false;
  rows.push(`L 3, centre age by generation: ${seq.map(v => v ?? '-').join(' ')} (dies of age, then reborn)`);
  report('(f) rule failure versus age death', ok, rows.join('; '));
}
// (f) the aged count: cells whose rule held but whose age ran out
if (mine()) {
  const st = world(8, {rhi: 1, L: 3});
  setA(st, 1, 1, IMM, 2);setA(st, 5, 5, IMM, 1);setA(st, 1, 5, IMM, 7);
  const nx = step(st);
  report('(f) aged count: 2 of 3 immortal-by-rule cells reach L', nx.aged === 2 && nx.alive[5 * 8 + 5] === 1, `aged ${nx.aged}`);
}
// (f) determinism with L; L and starting ages change the outcome.
if (mine()) {
  const N = 64, rand = prng(9), meta = {mu32: 2 ** 29, rlo: 1, rhi: 6, wlo: -2, whi: 2, seed: 5, kin: 2, L: 5};
  const st = world(N, meta);st.age = new Uint8Array(N * N);
  const sp = [{r: 2, b0: 4, b1: 9, s0: 3, s1: 12, w: -1}, {r: 3, b0: 8, b1: 20, s0: 6, s1: 26, w: 0}];
  for (let p = 0; p < N * N; p++) if (rand() < 0.3) {set(st, p % N, Math.floor(p / N), sp[p % N < N / 2 ? 0 : 1]);st.age[p] = Math.floor(rand() * 5)}
  const run = (s, n) => {for (let i = 0; i < n; i++) s = step(s);return s};
  const key = s => Buffer.from(s.alive).toString('hex') + Buffer.from(s.genome.buffer).toString('hex') + Buffer.from(s.age).toString('hex');
  const a = run(st, 15), b = run(st, 15), c = run({...st, meta: {...meta, L: 0}}, 15), d = run({...st, age: new Uint8Array(N * N)}, 15);
  report('(f) L 5: same state and seed give the same 15 generations, ages included', key(a) === key(b));
  report('(f) L 5 and L 0 give different results', key(a) !== key(c));
  report('(f) different starting ages give different results under L 5', key(a) !== key(d));
}

// ---- Phase 2d: air D ----
// (g) D 0 (and D absent) equals the 2c reference as committed in 96c49f7, on a mutating world with kin 2 and L 16.
if (mine()) {
  let old = null;
  try {
    const dir = mkdtempSync(join(tmpdir(), 'evo-ref-')), f = join(dir, 'evo-ref-2c.mjs');
    writeFileSync(f, execSync('git show 96c49f7:tools/evo-ref.mjs', {cwd: dirname(fileURLToPath(import.meta.url))}));
    old = await import(f);
  } catch (e) {report('(g) D 0 equals the 2c reference (96c49f7)', false, 'could not load it from git: ' + e.message)}
  if (old) for (const [label, Dv] of [['D 0', 0], ['D absent', undefined]]) {
    const N = 64, rand = prng(44), meta = {mu32: 2 ** 29, rlo: 1, rhi: 8, wlo: -2, whi: 2, seed: 99, kin: 2, L: 16};
    if (Dv !== undefined) meta.D = Dv;
    const sp = [{r: 1, b0: 3, b1: 3, s0: 2, s1: 3, w: -1}, {r: 3, b0: 7, b1: 11, s0: 5, s1: 9, w: 1}, {r: 5, b0: 31, b1: 45, s0: 30, s1: 57, w: 0}, {r: 8, b0: 80, b1: 150, s0: 70, s1: 170, w: 2}];
    let a = world(N, meta);a.age = new Uint8Array(N * N);
    for (let p = 0; p < N * N; p++) if (rand() < 0.4) {a.alive[p] = 1;a.genome.set(pack(sp[Math.floor(rand() * 4)]), 4 * p);a.age[p] = Math.floor(rand() * 16)}
    let b = {...a, meta: {...a.meta}}, bad = -1;
    for (let t = 1; t <= 60 && bad < 0; t++) {
      a = step(a);b = old.step(b);
      if (Buffer.compare(Buffer.from(a.alive), Buffer.from(b.alive)) || Buffer.compare(Buffer.from(a.genome.buffer), Buffer.from(b.genome.buffer)) || Buffer.compare(Buffer.from(a.age), Buffer.from(b.age))) bad = t;
    }
    report(`(g) ${label} equals the 2c reference (96c49f7): 4 species, kin 2, L 16, mu32 2^29, 60 generations`, bad < 0, bad < 0 ? '' : `differs at generation ${bad}`);
  }
}
// (g) hand-built air table. IMM survives on any count and never births, so only air kills.
if (mine()) {
  const N = 16, rows = [];let ok = true;
  const check = (name, cells, probes) => {
    for (const Dv of [0, 1, 2, 3]) {
      const st = world(N, {rhi: 1, D: Dv});for (const [x, y] of cells) setA(st, x, y, IMM, 0);
      const nx = step(st), got = probes.map(([x, y]) => nx.alive[y * N + x] ? 'L' : '.').join('');
      const want = probes.map(([x, y, need]) => (Dv === 0 || Dv >= need) ? 'L' : '.').join('');   // need: smallest D at which (x, y) has air
      if (got !== want) ok = false;
      rows.push(`${name} D ${Dv}: ${got}${got === want ? '' : ` (want ${want})`}`);
    }
  };
  // solid 7×7 block at 4..10: centre (7,7) is 4 from the nearest dead cell, (5,7) is 2, edge (4,7) is 1
  const block = [];for (let y = 4; y <= 10; y++) for (let x = 4; x <= 10; x++) block.push([x, y]);
  check('block', block, [[7, 7, 4], [5, 7, 2], [4, 7, 1], [6, 6, 3]]);
  // horizontal stripe 4 high (2D wide for D 2), full width of the torus: rows 4..7. Row 5 is 2 from the dead row 3; no air along x.
  const stripe = [];for (let y = 4; y <= 7; y++) for (let x = 0; x < N; x++) stripe.push([x, y]);
  check('stripe', stripe, [[3, 5, 2], [3, 6, 2], [3, 4, 1], [3, 7, 1]]);
  // 5×5 square 3..7 with a hole at (6,6): (5,5) touches the hole only diagonally, so it has no air until D 3 reaches (2,5) and (5,2)
  const diag = [];for (let y = 3; y <= 7; y++) for (let x = 3; x <= 7; x++) if (!(x === 6 && y === 6)) diag.push([x, y]);
  check('diagonal hole', diag, [[5, 5, 3], [6, 5, 1], [5, 6, 1]]);
  report('(g) air: a live cell survives iff a dead cell lies within D along its row or column (L lives, . dies)', ok, rows.join('; '));
}

// ---- Phase 2e: update chance P ----
// (h) P 256 (and P absent) equals the 2d reference as committed in 614255c, on a mutating world with kin 2, L 16, D 2.
if (mine()) {
  let old = null;
  try {
    const dir = mkdtempSync(join(tmpdir(), 'evo-ref-')), f = join(dir, 'evo-ref-2d.mjs');
    writeFileSync(f, execSync('git show 614255c:tools/evo-ref.mjs', {cwd: dirname(fileURLToPath(import.meta.url))}));
    old = await import(f);
  } catch (e) {report('(h) P 256 equals the 2d reference (614255c)', false, 'could not load it from git: ' + e.message)}
  if (old) for (const [label, Pv] of [['P 256', 256], ['P absent', undefined]]) {
    const N = 64, rand = prng(55), meta = {mu32: 2 ** 29, rlo: 1, rhi: 8, wlo: -2, whi: 2, seed: 7, kin: 2, L: 16, D: 2};
    if (Pv !== undefined) meta.P = Pv;
    const sp = [{r: 5, b0: 31, b1: 45, s0: 30, s1: 57, w: 0}, {r: 3, b0: 11, b1: 17, s0: 8, s1: 18, w: 0}];
    let a = world(N, meta);a.age = new Uint8Array(N * N);
    for (let p = 0; p < N * N; p++) if (rand() < 0.5) {a.alive[p] = 1;a.genome.set(pack(sp[p % N < N / 2 ? 0 : 1]), 4 * p);a.age[p] = Math.floor(rand() * 16)}
    let b = {...a, meta: {...a.meta}}, bad = -1;
    for (let t = 1; t <= 60 && bad < 0; t++) {
      a = step(a);b = old.step(b);
      if (Buffer.compare(Buffer.from(a.alive), Buffer.from(b.alive)) || Buffer.compare(Buffer.from(a.genome.buffer), Buffer.from(b.genome.buffer)) || Buffer.compare(Buffer.from(a.age), Buffer.from(b.age))) bad = t;
    }
    report(`(h) ${label} equals the 2d reference (614255c): default pair, kin 2, L 16, D 2, mu32 2^29, 60 generations`, bad < 0, bad < 0 ? '' : `differs at generation ${bad}`);
  }
}
// (h) the share of cells that skip is about 1 - P/256.
if (mine()) for (const Pv of [128, 32, 200]) {
  const N = 128, st = world(N, {P: Pv, rhi: 1});let sk = 0;
  for (let g = 0; g < 4; g++) {st.gen = g;sk += step(st).skipped}
  const share = sk / (4 * N * N), want = 1 - Pv / 256, sd = Math.sqrt(want * (1 - want) / (4 * N * N));
  report(`(h) P ${Pv}: share of cells skipping`, Math.abs(share - want) < 5 * sd, `${share.toFixed(4)} (expected ${want.toFixed(4)})`);
}
// (h) a skipping cell keeps its state. Cells are placed where the draw says skip (gen 0, seed 1, P 128).
if (mine()) {
  const N = 16, Pv = 128, seed = 1, skips = (x, y) => rnd(seed, x, y, 0, 1, 3) % 256 >= Pv;
  const pts = [];for (let y = 2; y < N - 2; y++) for (let x = 2; x < N - 2; x++) pts.push([x, y, skips(x, y)]);
  const sk = pts.filter(p => p[2]), up = pts.filter(p => !p[2]);
  const rows = [];let ok = true;
  // live cell: a lone cell whose rule fails (S2..2 with 0 neighbours), age L - 1 (would die of age), D 1 inside a block (no air)
  const R = {r: 1, b0: 2, b1: 1, s0: 2, s1: 2, w: 0};
  for (const [x, y] of [sk[0], up[0]]) {
    const st = world(N, {rhi: 1, seed, P: Pv, L: 5});setA(st, x, y, R, 4);
    const nx = step(st), lives = !!nx.alive[y * N + x];
    if (lives !== skips(x, y) || (lives && (nx.age[y * N + x] !== 5 || !same(get(nx, x, y), R)))) ok = false;
    rows.push(`live, rule fails, age 4 under L 5, ${skips(x, y) ? 'skips' : 'updates'}: ${lives ? `lives, age ${nx.age[y * N + x]}` : 'dies'}`);
  }
  // a skipping cell keeps age 255 at the cap, and keeps living with no air
  {
    const [x, y] = sk.find(([x, y]) => x > 3 && y > 3 && x < N - 4 && y < N - 4) || sk[0];
    const st = world(N, {rhi: 1, seed, P: Pv, D: 1});
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) setA(st, x + i, y + j, IMM, 255);
    const nx = step(st), lives = !!nx.alive[y * N + x];
    if (!lives || nx.age[y * N + x] !== 255) ok = false;
    rows.push(`live inside a 5×5 block under D 1 (no air), age 255, skips: ${lives ? `lives, age ${nx.age[y * N + x]}` : 'dies'}`);
  }
  // empty cell with one candidate whose rule births it (B1..1, c2 = 2): born iff it updates
  for (const [x, y] of [sk[1], up[1]]) {
    const st = world(N, {rhi: 1, seed, P: Pv});const B = {r: 1, b0: 1, b1: 1, s0: 0, s1: 8, w: 0};
    setA(st, x + 1, y, B, 0);
    const born = !!step(st).alive[y * N + x];
    if (born !== !skips(x, y)) ok = false;
    rows.push(`empty with a parent that births it, ${skips(x, y) ? 'skips' : 'updates'}: ${born ? 'born' : 'empty'}`);
  }
  report('(h) a skipping cell keeps its state (live ages and lives regardless of rule, L and air; empty stays empty)', ok, rows.join('; '));
}

// ---- Phase 2f: window widths bw, sw ----
// (i) bw = sw = 0 (and absent) equals the 2e reference as committed in cedd762, on a mutating world with kin 2, L 16, D 2, P 200.
if (mine()) {
  let old = null;
  try {
    const dir = mkdtempSync(join(tmpdir(), 'evo-ref-')), f = join(dir, 'evo-ref-2e.mjs');
    writeFileSync(f, execSync('git show cedd762:tools/evo-ref.mjs', {cwd: dirname(fileURLToPath(import.meta.url))}));
    old = await import(f);
  } catch (e) {report('(i) bw = sw = 0 equals the 2e reference (cedd762)', false, 'could not load it from git: ' + e.message)}
  if (old) for (const [label, extra] of [['bw 0, sw 0', {bw: 0, sw: 0}], ['bw, sw absent', {}]]) {
    const N = 64, rand = prng(66), meta = {mu32: 2 ** 29, rlo: 1, rhi: 8, wlo: -2, whi: 2, seed: 3, kin: 2, L: 16, D: 2, P: 200, ...extra};
    const sp = [{r: 5, b0: 31, b1: 45, s0: 30, s1: 57, w: 0}, {r: 3, b0: 11, b1: 17, s0: 8, s1: 18, w: 0}];
    let a = world(N, meta);a.age = new Uint8Array(N * N);
    for (let p = 0; p < N * N; p++) if (rand() < 0.5) {a.alive[p] = 1;a.genome.set(pack(sp[p % N < N / 2 ? 0 : 1]), 4 * p);a.age[p] = Math.floor(rand() * 16)}
    let b = {...a, meta: {...a.meta}}, bad = -1;
    for (let t = 1; t <= 60 && bad < 0; t++) {
      a = step(a);b = old.step(b);
      if (Buffer.compare(Buffer.from(a.alive), Buffer.from(b.alive)) || Buffer.compare(Buffer.from(a.genome.buffer), Buffer.from(b.genome.buffer)) || Buffer.compare(Buffer.from(a.age), Buffer.from(b.age))) bad = t;
    }
    report(`(i) ${label} equals the 2e reference (cedd762): default pair, kin 2, L 16, D 2, P 200, mu32 2^29, 60 generations`, bad < 0, bad < 0 ? '' : `differs at generation ${bad}`);
  }
}
// (i) with bw 31, sw 55 every newborn fits, over a mutating run in which radii change.
if (mine()) {
  const N = 64, rand = prng(77), meta = {mu32: 2 ** 30, rlo: 1, rhi: 8, wlo: -2, whi: 2, seed: 12, kin: 2, bw: 31, sw: 55};
  const sp = [{r: 5, b0: 31, b1: 45, s0: 30, s1: 55, w: 0}, {r: 3, b0: 11, b1: 16, s0: 8, s1: 18, w: 0}].map(g => fit(g, meta));
  let st = world(N, meta);
  for (let p = 0; p < N * N; p++) if (rand() < 0.5) set(st, p % N, Math.floor(p / N), sp[p % N < N / 2 ? 0 : 1]);
  let births = 0, muts = 0, bad = null;const radii = new Set();
  for (let t = 0; t < 40 && !bad; t++) {
    const nx = step(st);muts += nx.mutations;
    for (let p = 0; p < N * N; p++) if (!st.alive[p] && nx.alive[p]) {
      births++;const g = unpack(...nx.genome.subarray(4 * p, 4 * p + 4));radii.add(g.r);
      if (g.b1 !== g.b0 + Wb(g.r, 31) || g.s1 !== g.s0 + Wb(g.r, 55) || g.b0 < 1 || g.b1 > M(g.r) || g.s1 > M(g.r)) bad = g;
    }
    st = nx;
  }
  report('(i) bw 31, sw 55: every newborn has b1 = b0 + Wb(r) and s1 = s0 + Ws(r)', !bad && radii.size > 2,
    bad ? `misfit ${fmt(bad)}` : `${births} births, ${muts} mutations, radii ${[...radii].sort((a, b) => a - b).join(',')}`);
}
// (i) a b1 (s1) draw moves the whole window, through b0 (s0); a b0 draw too. r 5: M 120, step 3, Wb 14 at bw 31, Ws 25 at sw 55.
if (mine()) {
  const meta = {rlo: 1, rhi: 10, wlo: -2, whi: 2, bw: 31, sw: 55}, G = fit({r: 5, b0: 31, b1: 45, s0: 30, s1: 55, w: 0}, meta);
  const hFor = (gene, dir) => {let h = 0;while (h % 6 !== gene || ((h >>> 8) & 1) !== dir) h++;return h};
  const cases = [['b1 +', 2, 1, 'R5,B34..48,S30..55,W0'], ['b1 -', 2, 0, 'R5,B28..42,S30..55,W0'], ['b0 +', 1, 1, 'R5,B34..48,S30..55,W0'],
    ['s1 +', 4, 1, 'R5,B31..45,S33..58,W0'], ['s1 -', 4, 0, 'R5,B31..45,S27..52,W0'], ['r +', 0, 1, 'R6,B31..51,S30..66,W0'], ['r -', 0, 0, 'R4,B31..40,S30..47,W0']];
  const bad = cases.filter(([, g, d, want]) => fmt(mutate(G, hFor(g, d), meta)) !== want);
  report('(i) a limit draw moves its window as a whole; a radius change refits the widths', fmt(G) === 'R5,B31..45,S30..55,W0' && !bad.length,
    bad.length ? bad.map(([n, g, d, want]) => `${n}: got ${fmt(mutate(G, hFor(g, d), meta))}, want ${want}`).join('; ') : cases.map(c => `${c[0]} ${c[3]}`).join('; '));
}
// (i) the fit at the top edge: b0 = M − Wb, b1 = M; and b0 >= 1 holds at bw 255.
if (mine()) {
  const rows = [];let ok = true;
  for (const [g, meta, want] of [
    [{r: 5, b0: 118, b1: 120, s0: 115, s1: 120, w: 0}, {bw: 31, sw: 55}, 'R5,B106..120,S95..120,W0'],
    [{r: 1, b0: 8, b1: 8, s0: 8, s1: 8, w: 0}, {bw: 255, sw: 255}, 'R1,B1..8,S1..8,W0'],
    [{r: 10, b0: 1, b1: 3, s0: 0, s1: 5, w: 0}, {bw: 255, sw: 0}, 'R10,B1..439,S0..5,W0'],
  ]) {
    const f = fit(g, meta);if (fmt(f) !== want) ok = false;rows.push(`${fmt(g)} bw ${meta.bw} sw ${meta.sw} -> ${fmt(f)}${fmt(f) === want ? '' : ` (want ${want})`}`);
  }
  report('(i) fit at the top edge', ok, rows.join('; '));
}

// (j) takeover (2g): one step with K 256 leaves alive as with K 0; every cell that changes hands was and stays alive, has age 1 and, with
// mu32 0, carries a kind whose birth test holds there. K absent is K 0. One genome, or kin wide enough, never changes hands.
if (mine()) {
  const N = 64, rand = prng(91), meta = {mu32: 0, rlo: 1, rhi: 6, wlo: -2, whi: 2, seed: 21, kin: 2, D: 3}, sp = [{r: 5, b0: 31, b1: 45, s0: 30, s1: 57, w: 0}, {r: 3, b0: 11, b1: 17, s0: 8, s1: 18, w: 0}];
  const start = m => {const st = world(N, m), rnd = prng(91);for (let p = 0; p < N * N; p++) if (rnd() < 0.5) set(st, p % N, Math.floor(p / N), sp[p % N < N / 2 ? 0 : 1]);return st};
  let st = start({...meta, K: 256}), taken = 0, chal = 0, bad = '';
  const gen = (s, p) => s.genome.slice(4 * p, 4 * p + 4).join();
  for (let t = 0; t < 25 && !bad; t++) {
    const a = step(st), {K, ...rest} = st.meta, b = step({...st, meta: rest});
    taken += a.taken;chal += a.challenged;let moved = 0;
    for (let p = 0; p < N * N && !bad; p++) {
      if (a.alive[p] !== b.alive[p]) bad = 'alive differs from K 0';
      else if (a.alive[p] && gen(a, p) !== gen(b, p)) {
        moved++;const g = unpack(...a.genome.slice(4 * p, 4 * p + 4));let c = 0;
        for (let j = -g.r; j <= g.r; j++) for (let i = -g.r; i <= g.r; i++) {
          const q = (Math.floor(p / N) + j + N) % N * N + (p % N + i + N) % N;
          if ((i || j) && st.alive[q]) c += gen(st, q) === gen(a, p) ? 2 : g.w;       // the two species are further apart than kin 2
        }
        if (!st.alive[p] || a.age[p] !== 1 || c < 2 * g.b0 || c > 2 * g.b1) bad = `cell ${p}: age ${a.age[p]}, ${fmt(g)}, c2 ${c}`;
      }
    }
    if (!bad && moved !== a.taken) bad = `${moved} cells changed hands, ${a.taken} counted`;
    st = a;
  }
  report('(j) K 256: alive as with K absent; taken cells were alive, have age 1 and meet the taker\'s birth test', !bad && taken > 0, bad || `${taken} of ${chal} challenges won`);
  const wide = step(start({...meta, K: 256, kin: 500})), off = step(start({...meta, K: 0}));
  report('(j) no takeover when every genome is kin, nor at K 0', wide.challenged > 0 && wide.taken === 0 && off.challenged === 0, `${wide.challenged} challenged, ${wide.taken} taken; K 0: ${off.challenged} challenged`);
}

// ---- Phase 2h: shape ----
// (k) the cells of each shape: counts as in the table of the text, outlines of the disc drawn by hand, radius 1 the same in both.
if (mine()) {
  const sq = [8, 24, 48, 80, 120, 168, 224, 288, 360, 440], di = [8, 20, 36, 68, 96, 136, 176, 224, 292, 348], rs = [...Array(10).keys()].map(i => i + 1);
  report('(k) M(r) for r 1..10, square and disc', rs.every((r, i) => M(r) === sq[i] && M(r, 0) === sq[i] && M(r, 1) === di[i] && offsets(r, 0).length === sq[i] && offsets(r, 1).length === di[i]), `disc ${rs.map(r => M(r, 1)).join(' ')}`);
  const draw = r => [...Array(2 * r + 1).keys()].map(j => [...Array(2 * r + 1).keys()].map(i => inside(i - r, j - r, r, 1) ? 'o' : '.').join('')).join('/');
  const want = {1: 'ooo/o.o/ooo', 2: '.ooo./ooooo/oo.oo/ooooo/.ooo.', 3: '..ooo../.ooooo./ooooooo/ooo.ooo/ooooooo/.ooooo./..ooo..', 4: '..ooooo../.ooooooo./ooooooooo/ooooooooo/oooo.oooo/ooooooooo/ooooooooo/.ooooooo./..ooooo..'};
  report('(k) the disc at r 1 to 4, against outlines drawn by hand', Object.entries(want).every(([r, w]) => draw(+r) === w), Object.keys(want).map(r => draw(+r)).join('  '));
}
// (k) shape 0 (and absent) equals the 2g reference as committed in ce7c2ec, with every meta-rule on.
if (mine()) {
  let old = null;
  try {
    const dir = mkdtempSync(join(tmpdir(), 'evo-ref-')), f = join(dir, 'evo-ref-2g.mjs');
    writeFileSync(f, execSync('git show ce7c2ec:tools/evo-ref.mjs', {cwd: dirname(fileURLToPath(import.meta.url))}));
    old = await import(f);
  } catch (e) {report('(k) shape 0 equals the 2g reference (ce7c2ec)', false, 'could not load it from git: ' + e.message)}
  if (old) for (const [label, extra] of [['shape 0', {shape: 0}], ['shape absent', {}], ['shape 1 (must differ)', {shape: 1}]]) {
    const N = 64, rand = prng(88), meta = {mu32: 2 ** 29, rlo: 1, rhi: 8, wlo: -2, whi: 2, seed: 17, kin: 2, L: 40, D: 3, P: 200, bw: 31, sw: 55, K: 128, ...extra};
    const sp = [{r: 5, b0: 31, b1: 45, s0: 30, s1: 55, w: 0}, {r: 3, b0: 11, b1: 16, s0: 8, s1: 18, w: 0}];
    let a = world(N, meta);a.age = new Uint8Array(N * N);
    for (let p = 0; p < N * N; p++) if (rand() < 0.5) {a.alive[p] = 1;a.genome.set(pack(sp[p % N < N / 2 ? 0 : 1]), 4 * p);a.age[p] = Math.floor(rand() * 40)}
    let b = {...a, meta: {...a.meta}}, bad = -1, muts = 0, taken = 0;
    for (let t = 1; t <= 60 && bad < 0; t++) {
      a = step(a);b = old.step(b);muts += a.mutations;taken += a.taken;
      if (Buffer.compare(Buffer.from(a.alive), Buffer.from(b.alive)) || Buffer.compare(Buffer.from(a.genome.buffer), Buffer.from(b.genome.buffer)) || Buffer.compare(Buffer.from(a.age), Buffer.from(b.age))) bad = t;
    }
    report(`(k) ${label} against the 2g reference (ce7c2ec): kin 2, L 40, D 3, P 200, bw 31, sw 55, K 128, mu32 2^29`, extra.shape ? bad > 0 : bad < 0, bad < 0 ? `equal for 60 generations, ${muts} mutations, ${taken} takeovers` : `differs at generation ${bad}`);
  }
}
// (k) disc, one genome, mu32 0: equal to the phase 1 rule on the disc.
if (mine()) for (const [rule, N, d, gens] of [
  [{r: 2, b0: 5, b1: 7, s0: 4, s1: 9, w: 0}, 48, 0.4, 40], [{r: 5, b0: 25, b1: 36, s0: 24, s1: 46, w: -1}, 64, 0.5, 40], [{r: 10, b0: 119, b1: 198, s0: 95, s1: 221, w: 2}, 64, 0.3, 30],
]) {
  let st = soup(N, {shape: 1, seed: 3}, rule, d, prng(4)), plain = Uint8Array.from(st.alive), bad = -1;
  for (let t = 1; t <= gens && bad < 0; t++) {st = step(st);plain = stepPlain(plain, N, rule, 1);if (Buffer.compare(Buffer.from(st.alive), Buffer.from(plain))) bad = t}
  const live = plain.reduce((a, c) => a + c, 0);
  report(`(k) disc, one genome ${fmt(rule)}: equals the phase 1 rule on the disc for ${gens} generations`, bad < 0 && live > 0, bad < 0 ? `${live} live` : `differs at generation ${bad}`);
}
// (k) radius 1 only: both shapes give the same world.
if (mine()) {
  const N = 64, rand = prng(6), meta = {mu32: 2 ** 29, rlo: 1, rhi: 1, wlo: -2, whi: 2, seed: 8, kin: 1, L: 30, K: 64};
  let a = world(N, {...meta, shape: 0});for (let p = 0; p < N * N; p++) if (rand() < 0.4) {a.alive[p] = 1;a.genome.set(pack({r: 1, b0: 3, b1: 3 + p % 2, s0: 2, s1: 3, w: 1}), 4 * p)}
  let b = {...a, meta: {...a.meta, shape: 1}}, bad = -1;
  for (let t = 1; t <= 40 && bad < 0; t++) {a = step(a);b = step(b);if (Buffer.compare(Buffer.from(a.genome.buffer), Buffer.from(b.genome.buffer))) bad = t}
  report('(k) radius 1 only: square and disc agree for 40 generations', bad < 0 && a.alive.some(Boolean), bad < 0 ? '' : `differ at generation ${bad}`);
}
// (k) which cells are counted, can be a parent and can take over: one neighbour at (i, j) from the cell, radius 2 (and 5).
if (mine()) {
  const rows = [];let ok = true;
  for (const [r, i, j, disc] of [[2, 2, 1, true], [2, -1, 2, true], [2, 2, 2, false], [2, -2, 2, false], [2, 0, -2, true], [5, 5, 2, true], [5, 5, 3, false], [5, 4, 3, true], [5, -4, -4, false], [5, 3, -4, true]]) for (const shape of [0, 1]) {
    const m = M(r, shape), want = shape ? disc : true, B = {r, b0: 1, b1: 1, s0: 1, s1: 1, w: 0}, C = {r, b0: 0, b1: m, s0: 0, s1: m, w: 0};
    const s = world(16, {shape, K: 256, rhi: 5});set(s, 8, 8, {...B, s0: 1});set(s, 8 + i, 8 + j, B);                      // survives iff the other is counted
    const e = world(16, {shape, rhi: 5});set(e, 8 + i, 8 + j, B);                                                             // born iff it can be the parent
    const k = world(16, {shape, K: 256, rhi: 5});set(k, 8, 8, C);set(k, 8 + i, 8 + j, {...C, w: 2, s1: m - 1});               // taken over iff it can challenge
    k.genome[4 * (8 * 16 + 8) + 2] = 0;
    const got = [!!get(step(s), 8, 8), !!get(step(e), 8, 8), step(k).genome[4 * (8 * 16 + 8) + 3] === m - 1];
    if (got.some(g => g !== want)) ok = false;
    if (shape) rows.push(`r ${r} (${i},${j}) ${got.map(g => g ? 'yes' : 'no').join('/')}`);
  }
  report('(k) counted / parent / takes over: always in the square, on the disc only inside it', ok, rows.join('; '));
}
// (k) the steps and clamps that use M(r): kin distance, mutation, widths. Worked out by hand from the text.
if (mine()) {
  const g = (r, b0, b1, s0, s1, w = 0) => ({r, b0, b1, s0, s1, w}), hFor = (gene, dir) => {let h = 0;while (h % 6 !== gene || ((h >>> 8) & 1) !== dir) h++;return h};
  const R = {rlo: 1, rhi: 10, wlo: -2, whi: 2};
  const d = [dist(g(6, 40, 60, 40, 80), g(6, 45, 60, 40, 80), 0), dist(g(6, 40, 60, 40, 80), g(6, 45, 60, 40, 80), 1), dist(g(8, 40, 60, 40, 80), g(8, 40, 60, 40, 89), 0), dist(g(8, 40, 60, 40, 80), g(8, 40, 60, 40, 89), 1)];
  report('(k) kin distance: limits 5 apart at r 6 (steps 5 and 4) and 9 apart at r 8 (steps 9 and 7)', d.join() === '1,2,1,2', `square ${d[0]}, disc ${d[1]}; square ${d[2]}, disc ${d[3]}`);
  const cases = [
    ['r 6, b0 +: step 4', mutate(g(6, 40, 60, 40, 80), hFor(1, 1), {...R, shape: 1}), 'R6,B44..60,S40..80,W0'],
    ['r 5, s1 + at the top: clamps to 96', mutate(g(5, 25, 36, 24, 95), hFor(4, 1), {...R, shape: 1}), 'R5,B25..36,S24..96,W0'],
    ['r 5 to 4: limits clamp to 68', mutate(g(5, 25, 90, 24, 96), hFor(0, 0), {...R, shape: 1}), 'R4,B25..68,S24..68,W0'],
    ['the same on the square: 80', mutate(g(5, 25, 90, 24, 96), hFor(0, 0), {...R, shape: 0}), 'R4,B25..80,S24..80,W0'],
    ['fit at r 5, bw 47, sw 55: 17 and 20 wide', fit(g(5, 25, 36, 24, 46), {bw: 47, sw: 55, shape: 1}), 'R5,B25..42,S24..44,W0'],
    ['fit at the top edge, r 3, bw 47: B30..36', fit(g(3, 35, 36, 6, 14), {bw: 47, sw: 0, shape: 1}), 'R3,B30..36,S6..14,W0'],
    ['r 5 to 6 with bw 47: 24 wide', mutate(g(5, 25, 42, 24, 46), hFor(0, 1), {...R, bw: 47, shape: 1}), 'R6,B25..49,S24..46,W0'],
  ], bad = cases.filter(([, got, want]) => fmt(got) !== want);
  report('(k) mutation steps, clamps and widths on the disc', !bad.length, bad.length ? bad.map(([n, got, want]) => `${n}: got ${fmt(got)}, want ${want}`).join('; ') : cases.map(c => c[0]).join('; '));
}

// ---- Phase 2i: distance weights (prof 1 near, 2 ring) ----
// (l) the weights at r 3 against a map worked out by hand from the text, and the totals.
if (mine()) {
  const map = prof => [...Array(7).keys()].map(j => [...Array(7).keys()].map(i => inside(i - 3, j - 3, 3, 1) ? weight(i - 3, j - 3, 3, prof) : '.').join('')).join('/');
  const near = '..111../.12221./1224221/124.421/1224221/.12221./..111..', ring = '..333../.31113./3110113/310.013/3110113/.31113./..333..';
  report('(l) weights at r 3 on the disc, against maps worked out by hand', map(1) === near && map(2) === ring && map(0).replace(/[./]/g, '') === '1'.repeat(36) && S(3, 1, 1) === 64 && S(3, 1, 2) === 64, `near ${map(1)}  ring ${map(2)}`);
  report('(l) flat total is M(r); radius 1 has one weight', [0, 1].every(sh => [...Array(10).keys()].every(k => S(k + 1, sh, 0) === M(k + 1, sh))) && S(1, 1, 1) === 8 && S(1, 1, 2) === 24);
}
// (o) the round ring at r 3: the map read off the plan's row 0 4 1 b 9 f 8 8, corners outside the disc empty; whole numbers up to 15 at every radius.
if (mine()) {
  const map = [...Array(7).keys()].map(j => [...Array(7).keys()].map(i => inside(i - 3, j - 3, 3, 1) ? weight(i - 3, j - 3, 3, 3).toString(16) : '.').join('')).join('/');
  const all = [...Array(10).keys()].flatMap(k => offsets(k + 1, 1).map(([i, j]) => [weight(i, j, k + 1, 3), weight(j, -i, k + 1, 3), k + 1]));
  report('(o) round weights at r 3; the same after a quarter turn, 0 to 15', map === '..888../.f9b9f./8914198/8b4.4b8/8914198/.f9b9f./..888..' && all.every(([a, b]) => a === b && a >= 0 && a <= 15) && S(3, 1, 3) === 292, map);
}
// (l) the test reads limits as shares: r 3 near (S 64, M 36), limits 9..18 of 36 are 16..32 of 64, half a cell (of 36) let in on both sides.
if (mine()) {
  const yes = C => holds(C, 9, 18, 3, 1, 1), flat = c => holds(c, 9, 18, 3, 1, 0);          // C is doubled: 16..32 is 32..64; (4*9-1)*64/72 = 31.1, (4*18+1)*64/72 = 64.9
  report('(l) limits are shares of the total weight', !yes(31) && yes(32) && yes(64) && !yes(65) && !flat(17) && flat(18) && flat(36) && !flat(37), 'near r 3, 9..18: passes from C 32 to 64; flat from 18 to 36');
}
// (l) flat equals no prof; radius 1 only: all three agree; near and ring differ from flat at larger radii.
if (mine()) {
  const N = 64, meta = {mu32: 2 ** 29, rlo: 1, wlo: -2, whi: 2, seed: 9, kin: 1, L: 30, K: 64, shape: 1};
  const go = (r, prof) => {const rand = prng(6);let a = world(N, {...meta, rhi: r, ...(prof === undefined ? {} : {prof})});for (let p = 0; p < N * N; p++) if (rand() < 0.4) {a.alive[p] = 1;a.genome.set(pack({r, b0: Math.ceil(M(r, 1) * .3), b1: Math.ceil(M(r, 1) * .45), s0: Math.ceil(M(r, 1) * .2), s1: Math.ceil(M(r, 1) * .5), w: 1}), 4 * p)}for (let t = 0; t < 12; t++) a = step(a);return Buffer.from(a.genome.buffer).toString('base64')};
  report('(l) flat equals no prof; at radius 1 near and ring equal flat; at radius 4 they differ', go(4) === go(4, 0) && go(1, 0) === go(1, 1) && go(1, 0) === go(1, 2) && go(4, 0) !== go(4, 1) && go(4, 0) !== go(4, 2) && go(4, 1) !== go(4, 2));
}

// ---- Phase 2m: fair ----
// (m) with parts 1 and 4, one mutation is at most one step of kin, whatever the gene, the shape and the fixed widths; without them it is not.
if (mine()) {
  const rand = prng(11), int = (a, b) => a + Math.floor(rand() * (b - a + 1));let n = 0, worst = 0, off = 0, top = 0, what = '';
  for (let i = 0; i < 60000; i++) {
    const shape = i & 1, bw = i & 2 ? int(20, 90) : 0, sw = i & 4 ? int(20, 120) : 0, meta = {rlo: 1, rhi: 10, wlo: -2, whi: 2, shape, bw, sw, fair: 5};
    const r = int(1, 10), m = M(r, shape), G = fit({r, b0: int(1, m), b1: int(1, m), s0: int(0, m), s1: int(0, m), w: int(-2, 2)}, meta), h = Math.floor(rand() * 2 ** 32);
    const C = mutate(G, h, meta), d = dist(G, C, shape, meta);n++;
    if (C.b0 === 1 || bw && C.b1 === M(C.r, shape) || sw && C.s1 === M(C.r, shape)) {top = Math.max(top, d);continue}         // the two exceptions of the text
    if (d > worst) {worst = d;what = `${fmt(G)} -> ${fmt(C)} shape ${shape} bw ${bw} sw ${sw}: ${d}`}
    off = Math.max(off, dist(G, mutate(G, h, {...meta, fair: 0}), shape, {...meta, fair: 0}));
  }
  report('(m) fair 1 + 4: one mutation is at most one step', worst <= 1 && top <= 3, `${n} mutations, worst ${what}, at the exceptions up to ${top}; without them up to ${off}`);
}
// (m) part 1 keeps the share: R5 birth 25 of 96 (26%) goes to 35 of 136 (26%), not to 25 (18%).
if (mine()) {
  let h = 0;while (h % 6 !== 0 || ((h >>> 8) & 1) !== 1) h++;
  const G = {r: 5, b0: 25, b1: 42, s0: 24, s1: 46, w: -1}, meta = {rlo: 1, rhi: 6, wlo: -1, whi: -1, shape: 1, bw: 47, sw: 0};
  const a = fmt(mutate(G, h, meta)), b = fmt(mutate(G, h, {...meta, fair: 1}));
  report('(m) fair 1: a radius mutation keeps the shares', a === 'R6,B25..49,S24..46,W-1' && b === 'R6,B35..59,S34..65,W-1', `off ${a}, on ${b}`);
}
// (m) part 2: an empty cell reached by one cell of radius 6 and one of radius 3 takes the first with chance (1/136)/(1/136 + 1/36) = 0.209, not 1/2.
if (mine()) {
  const N = 32, share = fair => {
    let six = 0, all = 0;const meta = {seed: 5, mu32: 0, rlo: 1, rhi: 6, wlo: -2, whi: 2, shape: 1, fair}, a = world(N, meta), at = (x, y, g) => {a.alive[y * N + x] = 1;a.genome.set(pack(g), 4 * (y * N + x))};
    at(15, 16, {r: 6, b0: 1, b1: 136, s0: 0, s1: 136, w: 2});at(17, 16, {r: 3, b0: 1, b1: 36, s0: 0, s1: 36, w: 2});
    for (a.gen = 0; a.gen < 700; a.gen++) {const o = step(a), g = o.genome[4 * (16 * N + 16)];if (g) {all++;if (g >> 9 === 6) six++}}
    return six / all;
  }, off = share(0), on = share(2);
  report('(m) fair 2: a parent weighs the same whatever its radius', Math.abs(off - .5) < .07 && Math.abs(on - .209) < .06, `radius 6 taken in ${off.toFixed(3)} without, ${on.toFixed(3)} with (0.209 expected)`);
}

// ---- Phase 2n: climate ----
// (n) one rich and one poor spot, half the grid apart both ways, and they wander: a quarter of a year on, the peak along x has moved a quarter of the grid to the left. (p) Where they start depends on the seed.
if (mine()) {
  const N = 64, all = (gen, year, seed, clim = 128) => Array.from({length: N * N}, (_, i) => climate(i % N, i / N | 0, gen, N, clim, year, seed)), top = f => f.indexOf(Math.max(...f)), low = f => f.indexOf(Math.min(...f)), far = (a, b) => {const d = Math.abs(a - b);return Math.min(d, N - d)};
  const f = all(0, 0, 5), p = top(f), q = low(f);
  report('(n) one rich and one poor spot, half the grid apart', f[p] > 6130 && f[p] <= 6144 && f[q] < 2062 && f[q] >= 2048 && far(p % N, q % N) >= 31 && far(p >> 6, q >> 6) >= 31 && all(0, 0, 5, 0).every(v => v === 4096), `${f[p]} at ${p % N},${p >> 6}; ${f[q]} at ${q % N},${q >> 6}`);
  const m = top(all(1000, 4000, 5));
  report('(n) it wanders', far(m % N, (p % N + 48) % N) <= 1 && far(m >> 6, ((p >> 6) + 10) % N) <= 1, `${m % N},${m >> 6}`);
  const spots = new Set(Array.from({length: 40}, (_, s) => {const c = top(all(0, 0, s + 1));return (c % N >> 5) + 2 * (c >> 11)}));
  report('(p) the seed says where the climate starts', spots.size === 4, [...spots].join());
}
// (n) an empty cell with ten live neighbours and a kind born from 13 up: born where ten count for fifteen, not where they count for ten or five; survival does not ask the climate.
if (mine()) {
  const N = 64, g = {r: 3, b0: 13, b1: 36, s0: 1, s1: 36, w: 2}, F = Array.from({length: N * N}, (_, i) => climate(i % N, i / N | 0, 0, N, 128, 0, 5)), near = v => F.reduce((a, f, i) => Math.abs(f - v) < Math.abs(F[a] - v) ? i : a, 0);
  const go = (c, clim) => {
    const a = world(N, {seed: 5, mu32: 0, rlo: 1, rhi: 3, wlo: -2, whi: 2, shape: 1, clim}), cx = c % N, cy = c >> 6;
    for (let k = 0; k < 10; k++) {const p = (cy + 1 + (k / 5 | 0)) % N * N + (cx - 2 + k % 5 + N) % N;a.alive[p] = 1;a.genome.set(pack(g), 4 * p)}
    const o = step(a);return [o.alive[c], a.alive.reduce((n, v, i) => n + (v && o.alive[i]), 0)].join('/');
  }, got = [go(near(6144), 128), go(near(4096), 128), go(near(2048), 128), go(near(6144), 0)];
  report('(n) births ask the climate, survival does not', got.join() === '1/10,0/10,0/10,0/10', got.join());
}

// ---- Phase 2p: headings ----
// (p) the slope points to the rich spot: east of it the climate gets richer toward the west (16), west of it toward the east (0), and so on.
if (mine()) {
  const N = 64, F = Array.from({length: N * N}, (_, i) => climate(i % N, i / N | 0, 0, N, 128, 0, 5)), top = F.indexOf(Math.max(...F)), at = (i, j) => slope((top % N + i + N) % N, ((top >> 6) + j + N) % N, 0, N, 0, 5), got = [at(-10, 0), at(0, -10), at(10, 0), at(0, 10), at(-10, -10)];
  report('(p) the slope points to the rich spot', got.every((e, i) => Math.min(Math.abs(e - [0, 8, 16, 24, 4][i]), 32 - Math.abs(e - [0, 8, 16, 24, 4][i])) <= 1), got.join());
  const g = {r: 5, h: 1}, b = [behind(g, 0, 8), behind(g, 8, 8), behind({r: 5, h: 5}, 0, 8), behind({r: 5, h: 0}, 0, 8), behind(g, 0, 0), behind({r: 6, h: 2}, 0, 16)].map(String).join(' ');
  report('(p) the place behind, halves away from 0', b.replace(/-0/g, '0') === '-3,0 0,-3 3,0 0,0 0,0 -4,-4', b);
}
// (p) a kind with heading 1 is born on its side toward the rich spot only. A bar of life, survival for ever, no mutation: new cells may only come ahead of it.
if (mine()) {
  const N = 64, F = Array.from({length: N * N}, (_, i) => climate(i % N, i / N | 0, 0, N, 128, 0, 5)), top = F.indexOf(Math.max(...F)), ty = top >> 6, tx = top % N;
  const go = h => {
    const g = {r: 4, b0: 14, b1: 68, s0: 0, s1: 68, w: 2, h}, a = world(N, {seed: 5, mu32: 0, rlo: 1, rhi: 4, wlo: -2, whi: 2, shape: 1, head: 16});
    for (let j = -2; j <= 2; j++) for (let i = 0; i < 4; i++) {const p = (ty + j + N) % N * N + (tx - 20 + i + N) % N;a.alive[p] = 1;a.genome.set(pack(g), 4 * p)}
    const o = step(a);let ahead = 0, back = 0;for (let i = 1; i < 8; i++) for (let j = -2; j <= 2; j++) {ahead += o.alive[(ty + j + N) % N * N + (tx - 17 + i + N) % N];back += o.alive[(ty + j + N) % N * N + (tx - 20 - i + 2 * N) % N]}
    return [ahead, back];
  }, [a1, b1] = go(1), [a5, b5] = go(5);
  report('(p) life grows the way it is heading', a1 > 0 && b1 === 0 && b5 > 0 && a5 === 0, `heading 1: ${a1} ahead, ${b1} behind; heading 5: ${a5}, ${b5}`);
}
// (p) the mutation draw, and how far apart headings are
if (mine()) {
  const g = {r: 5, b0: 10, b1: 20, s0: 5, s1: 15, w: 0, h: 0}, meta = {rlo: 1, rhi: 10, wlo: -2, whi: 2, shape: 1, head: 5}, seen = new Set(), at = new Map(), off = new Set();
  for (let q = 6; q < 2 ** 27; q += 7 * 1001) {const n = mutate(g, q, meta);seen.add(n.h);for (const h of [1, 8]) {const m = mutate({...g, h}, q, meta);at.set(h + '>' + m.h, 1)}off.add(mutate(g, q, {...meta, head: 0}).h)}
  report('(p) a heading appears in any direction, turns by one step or is lost', [...seen].sort().join('') === '12345678' && [...at.keys()].sort().join(' ') === '1>0 1>2 1>8 8>0 8>1 8>7' && off.size === 1, [...at.keys()].sort().join(' '));
  const d = (a, b) => dist({...g, h: a}, {...g, h: b}, 1);
  report('(p) distance between headings', [d(0, 0), d(0, 5), d(3, 0), d(1, 8), d(1, 5), d(2, 7)].join() === '0,1,1,1,4,3', '');
  report('(p) a heading survives packing', fmt(unpack(...pack({...g, h: 7}))) === 'R5,B10..20,S5..15,W0,H7' && fmt(unpack(...pack(g))) === 'R5,B10..20,S5..15,W0', fmt(unpack(...pack({...g, h: 7}))));
}

if (group !== GROUPS) report('every group of tests was reached', false, `${group} of ${GROUPS}`);
if (fails) console.log(`${fails} test(s) failed`);
process.exit(fails ? 1 : 0);
