// CPU reference for Evo. No DOM, runs in Node.
// step() follows evo/PLAN.md, sections "Phase 2 rule, exact", "Phase 2b amendment, exact" (kin) and "Phase 2c amendment, exact" (age, lifespan L) "Phase 2d amendment, exact" (air D) "Phase 2e amendment, exact" (update chance P) "Phase 2f amendment, exact" (window widths bw, sw) "Phase 2g amendment, exact" (takeover K) and "Phase 2h amendment, exact" (shape) "Phase 2i amendment, exact" (weights), and the amendments after it to 2p, written from that text alone (not from evo/evo.js),
// so that comparing it with the GPU world cell for cell catches bugs on either side.
// stepPlain() is the phase 1 rule (one rule, no genomes) used by `check:` in tools/evo-shot.mjs.

// uint32 hash (PCG output function). All arithmetic wraps at 2^32.
export function pcg(v) {
  const s = (Math.imul(v, 747796405) + 2891336453) >>> 0;
  const t = Math.imul((s >>> ((s >>> 28) + 4)) ^ s, 277803737) >>> 0;
  return ((t >>> 22) ^ t) >>> 0;
}
// rnd(x, y, gen, k, salt) of the spec, with the seed meta-rule passed first.
export const rnd = (seed, x, y, gen, k, salt) =>
  pcg(x ^ pcg(y ^ pcg(gen ^ pcg(seed ^ pcg((Math.imul(k, 8) + salt) >>> 0)))));

// Phase 2h: whether offset (i, j) is inside radius r. shape 0 is the square, 1 the disc. The cell itself never is.
export const inside = (i, j, r, shape = 0) => (i !== 0 || j !== 0) && (shape === 1 ? i * i + j * j <= r * r + r : Math.max(Math.abs(i), Math.abs(j)) <= r);
// All offsets inside radius r, and their number M(r).
export function offsets(r, shape = 0) {
  const o = [];
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (inside(i, j, r, shape)) o.push([i, j]);
  return o;
}
// Phase 2o: the weights of the round ring, a row per radius (the table in the plan).
const ROUND = ['0c5', '02bdb', '041b9f88', '003469bcfdfd7', '000443558fddef0cb7', '000234654978cefdeff80cda', '0000146543655bfabefeedeffd00cdc', '000002344365449447bdecdeeed6cceed000bba', '0000012355555555556bf78aefffffffffd0fffffa000fec8', '00000001345554555555a6557dffbbdeffffefeeeff00feeeeb0000dda7'];
// Phase 2i: weight of offset (i, j) in a count with radius r (zones: thirds of the disc's radius), and the total S(r).
export function weight(i, j, r, prof = 0) {
  if (prof === 0) return 1;
  if (prof === 3) {const t = Math.max(Math.abs(i), Math.abs(j)), u = Math.min(Math.abs(i), Math.abs(j));return parseInt(ROUND[r - 1]?.[t * (t + 1) / 2 + u] || '0', 16)}      // phase 2o
  const d2 = i * i + j * j, R2 = r * (r + 1), zone = d2 < R2 / 9 ? 'inner' : d2 < 4 * R2 / 9 ? 'middle' : 'outer';
  return prof === 1 ? {inner: 4, middle: 2, outer: 1}[zone] : {inner: 0, middle: 1, outer: 3}[zone];
}
const totals = new Map();
export function S(r, shape = 0, prof = 0) {
  const k = [r, shape, prof].join();
  if (!totals.has(k)) totals.set(k, offsets(r, shape).reduce((a, [i, j]) => a + weight(i, j, r, prof), 0));
  return totals.get(k);
}
// Whether the count C (doubled and weighted) lies within lo..hi, read as shares of the total weight.
export function holds(C, lo, hi, r, shape = 0, prof = 0) {
  const s = S(r, shape, prof), v = 2 * C * M(r, shape);
  return (4 * lo - 1) * s <= v && v <= (4 * hi + 1) * s;
}
// Phase 2n: how much a birth at (x, y) counts its neighbours for, in 4096ths, and the count so read.
const arch = u => {const q = u % 32768, v = Math.floor(q * (32768 - q) / 8192);return u < 32768 ? v : -v};
// a and b: where the cell is on the climate's two circles. Phase 2p: they start from the seed.
function around(x, y, gen, N, year, seed) {
  const turn = Y => Y ? Math.floor(gen % Y * 65536 / Y) : 0, m = v => ((v % 65536) + 65536) % 65536, o = rnd(seed, 0, 0, 0, 1, 1);
  return [m(Math.floor(65536 * x / N) + turn(year) + o % 65536), m(Math.floor(65536 * y / N) - turn(Math.floor(year * 207 / 128)) - Math.floor(o / 65536))];
}
export function climate(x, y, gen, N, clim, year, seed) {
  const [a, b] = around(x, y, gen, N, year, seed);
  return 4096 + Math.floor(clim * (arch(a) + arch(b)) / 4096);
}
// Phase 2p: which way the climate gets richer, in 32nds of a turn, and the offset from a cell to the place a birth of genome g is counted around.
export function slope(x, y, gen, N, year, seed) {
  const rise = u => u < 32768 ? 16384 - u : u - 32768 - 16384, [a, b] = around(x, y, gen - gen % 32, N, year, seed).map(rise);
  return a === 0 && b === 0 ? 0 : Math.floor(Math.atan2(b, a) * 16 / Math.PI + 32.5) % 32;
}
export function behind(g, e, head) {
  if (!g.h || !head) return [0, 0];
  const f = 2 * Math.PI * (e + 4 * (g.h - 1)) / 32, u = head * g.r / 16, near = v => v < 0 ? -Math.floor(.5 - v) : Math.floor(v + .5);
  return [-near(Math.cos(f) * u), -near(Math.sin(f) * u)];
}
const turned = (a = 0, b = 0) => a === b ? 0 : !a || !b ? 1 : Math.min((a - b + 8) % 8, (b - a + 8) % 8);
export const felt = (C, F) => Math.floor((C * F + 2048) / 4096);
const COUNTS = [0, 1].map(shape => Array.from({length: 11}, (_, r) => offsets(r, shape).length));
export const M = (r, shape = 0) => COUNTS[shape][r];

// Genome {r, b0, b1, s0, s1, w, h} <-> one RGBA16UI texel [X, Y, Z, W].
export const pack = g => [g.b0 + 512 * g.r, g.b1 + 512 * (g.w + 2), g.s0 + 4096 * (g.h ?? 0), g.s1];
export const unpack = (X, Y, Z, W) => ({r: Math.floor(X / 512), b0: X % 512, b1: Y % 512, s0: Z % 512, s1: W, w: Math.floor(Y / 512) - 2, h: Math.floor(Z / 4096)});
export const fmt = g => `R${g.r},B${g.b0}..${g.b1},S${g.s0}..${g.s1},W${g.w}${g.h ? `,H${g.h}` : ''}`;

const GENES = ['r', 'b0', 'b1', 's0', 's1', 'w', 'h'];

// Phase 2m: a limit x out of `from` cells as the same share of `to` cells, rounded to the nearest
export const resize = (x, from, to) => Math.floor((2 * x * to + from) / (2 * from));

// Phase 2b kin distance: mutation notches from G to H as G sees them (G's limit step). Not symmetric when the radii differ.
// Phase 2m, part 4 of fair: H's limits read in G's size, less what rounding can add; a limit that a fixed width sets does not count.
export function dist(G, H, shape = 0, {fair = 0, bw = 0, sw = 0} = {}) {
  const st = Math.max(1, Math.floor(M(G.r, shape) / 32)), c = a => Math.floor((a + st - 1) / st);
  if (fair & 4) {
    const g = M(G.r, shape), h = M(H.r, shape), same = G.r === H.r, e = same ? 0 : Math.floor((g + h) / (2 * h));
    const n = k => c(Math.max(0, Math.abs((same ? H[k] : resize(H[k], h, g)) - G[k]) - e));
    return turned(G.h, H.h) + Math.abs(G.r - H.r) + Math.abs(G.w - H.w) + n('b0') + (bw > 0 ? 0 : n('b1')) + n('s0') + (sw > 0 ? 0 : n('s1'));
  }
  return turned(G.h, H.h) + Math.abs(G.r - H.r) + Math.abs(G.w - H.w) + c(Math.abs(G.b0 - H.b0)) + c(Math.abs(G.b1 - H.b1)) + c(Math.abs(G.s0 - H.s0)) + c(Math.abs(G.s1 - H.s1));
}

// Mutation of a newborn genome g, given h = rnd(x, y, gen, 0, 2). Returns a new genome.
// Phase 2f: with bw > 0 (sw > 0) a b1 (s1) mutation acts on b0 (s0), and the result is fitted to the fixed widths.
export function mutate(g, h, meta) {
  const {rlo, rhi, wlo, whi} = meta, bw = meta.bw ?? 0, sw = meta.sw ?? 0, shape = meta.shape ?? 0;
  let gene = GENES[h % ((meta.head ?? 0) > 0 ? 7 : 6)];
  if (bw > 0 && gene === 'b1') gene = 'b0';
  if (sw > 0 && gene === 's1') gene = 's0';
  const n = {...g}, d = (h >>> 8) & 1 ? 1 : -1;
  const step = gene === 'r' || gene === 'w' ? 1 : Math.max(1, Math.floor(M(g.r, shape) / 32));
  if (gene === 'h') n.h = !g.h ? 1 + Math.floor(h / 2 ** 17) % 8 : Math.floor(h / 2 ** 20) % 16 === 0 ? 0 : (g.h - 1 + d + 8) % 8 + 1;     // 2p
  else n[gene] += d * step;
  const cl = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  n.r = cl(n.r, rlo, rhi);
  if ((meta.fair ?? 0) & 1 && n.r !== g.r) for (const k of ['b0', 'b1', 's0', 's1']) n[k] = resize(n[k], M(g.r, shape), M(n.r, shape));     // 2m
  const m = M(n.r, shape);
  for (const k of ['b0', 'b1', 's0', 's1']) n[k] = cl(n[k], 0, m);
  n.b0 = Math.max(1, n.b0);
  n.w = cl(n.w, wlo, whi);
  return fit(n, meta);
}

// Window widths (2f): Wb(r) = floor(bw·M(r)/256), Ws(r) = floor(sw·M(r)/256); 0 means free.
export const Wb = (r, bw, shape = 0) => Math.floor(bw * M(r, shape) / 256);
// Fit a (clamped) genome to the fixed widths. Returns a new genome.
export function fit(g, meta) {
  const n = {...g}, shape = meta.shape ?? 0, m = M(n.r, shape), bw = meta.bw ?? 0, sw = meta.sw ?? 0;
  if (bw > 0) {const W = Wb(n.r, bw, shape);n.b0 = Math.min(n.b0, m - W);n.b1 = n.b0 + W}
  if (sw > 0) {const W = Wb(n.r, sw, shape);n.s0 = Math.min(n.s0, m - W);n.s1 = n.s0 + W}
  return n;
}

// One generation. state = {N, gen, meta: {seed, mu32, rlo, rhi, wlo, whi, kin, L, D, P, bw, sw, K, shape}, alive: [N·N 0/1], genome: [4·N·N], age: [N·N]}
// (arrays or typed arrays, index y·N + x; kin, L, D, bw, sw, K and shape default to 0, P to 256, a missing age to all 0). Returns the next state with typed arrays and gen + 1,
// plus counts of this step: births, mutations (newborns whose mutation draw fired, a no-op after clamping included),
// aged (cells whose rule held but whose age ran out), smothered (rule and age held, no air), skipped (cells that did not update),
// challenged and taken (2g: survivors challenged, and those another kind took over).
// With trace = {x, y}, fills trace.log with how that cell was decided.
export function step(state, trace) {
  const {N, gen, meta} = state, {seed, mu32, rhi} = meta, kin = meta.kin ?? 0, L = meta.L ?? 0, D = meta.D ?? 0, P = meta.P ?? 256, K = meta.K ?? 0, shape = meta.shape ?? 0, prof = meta.prof ?? 0, fair = meta.fair ?? 0, clim = meta.clim ?? 0, year = meta.year ?? 0, head = meta.head ?? 0;
  const A = state.alive, GN = state.genome, NN = N * N, AG = state.age || new Uint8Array(NN);
  // Species id per live cell: equal ids exactly when all four channels are equal.
  const sp = new Int32Array(NN).fill(-1), ids = new Map(), G = [];
  for (let i = 0; i < NN; i++) if (A[i]) {
    const key = `${GN[4 * i]},${GN[4 * i + 1]},${GN[4 * i + 2]},${GN[4 * i + 3]}`;
    let id = ids.get(key);
    if (id === undefined) {id = G.length;ids.set(key, id);G.push(unpack(GN[4 * i], GN[4 * i + 1], GN[4 * i + 2], GN[4 * i + 3]))}
    sp[i] = id;
  }
  const wrap = v => ((v % N) + N) % N;
  // kinOf(id, s): whether species s counts as own kind for species id (phase 2b: d(G, H) <= kin; kin 0 is identity)
  const kinMemo = new Map(), kinOf = (id, s) => {
    if (id === s) return true;
    const key = id * NN + s;let v = kinMemo.get(key);
    if (v === undefined) kinMemo.set(key, v = dist(G[id], G[s], shape, meta) <= kin);
    return v;
  };
  const WT = Array.from({length: 11}, (_, r) => Array.from({length: 21}, (_, j) => Array.from({length: 21}, (_, i) => weight(i - 10, j - 10, r, prof))));
  // c2(p, G) (C with weights, 2i): twice the weighted count of live neighbours of p inside radius G.r.
  const c2 = (x, y, id) => {
    const g = G[id];let c = 0;
    for (let j = -g.r; j <= g.r; j++) {
      const row = wrap(y + j) * N;
      for (let i = -g.r; i <= g.r; i++) {
        if (!inside(i, j, g.r, shape)) continue;
        const q = row + wrap(x + i);
        if (A[q]) c += (kinOf(id, sp[q]) ? 2 : g.w) * WT[g.r][j + 10][i + 10];
      }
    }
    return c;
  };
  // age: a survivor's grows by one up to 255, a newborn's is 0. Dead cells keep the display age (0 when the cell flips, then +1 up to 255); not part of the rule.
  const alive = new Uint8Array(NN), genome = new Uint16Array(4 * NN), age = new Uint8Array(NN);let births = 0, mutations = 0, aged = 0, smothered = 0, skipped = 0, challenged = 0, taken = 0;
  // air (2d): a dead cell within D along the row or column, in the state being read
  const air = (x, y) => {
    if (D === 0) return true;
    for (let t = 1; t <= D; t++)
      if (!A[y * N + wrap(x + t)] || !A[y * N + wrap(x - t)] || !A[wrap(y + t) * N + x] || !A[wrap(y - t) * N + x]) return true;
    return false;
  };
  for (let i = 0; i < NN; i++) age[i] = A[i] ? 0 : Math.min(AG[i] + 1, 255);
  const here = (x, y, C) => clim ? felt(C, climate(x, y, gen, N, clim, year, seed)) : C;          // a birth's count as the climate has it (2n)
  const back = (x, y, id) => {                             // twice the weighted count for a birth of genome id at (x, y), taken around the place behind it (2p)
    const [i, j] = head && G[id].h ? behind(G[id], slope(x, y, gen, N, year, seed), head) : [0, 0];
    return c2(wrap(x + i), wrap(y + j), id);
  };
  const put = (p, g) => {alive[p] = 1;genome.set(pack(g), 4 * p);age[p] = 0};   // a survivor then sets its age
  // The reservoir pick: the live cells q != p whose own neighbourhood holds p, in scan order. Returns the index of the picked cell, or -1.
  const pickParent = (x, y, tr) => {
    let k = 0, parent = -1, t = 0;
    for (let j = -rhi; j <= rhi; j++) for (let i = -rhi; i <= rhi; i++) {
      if (i === 0 && j === 0) continue;
      const q = wrap(y + j) * N + wrap(x + i);
      if (!A[q] || !inside(i, j, G[sp[q]].r, shape)) continue;
      k++;
      const h = rnd(seed, x, y, gen, k, 0), v = Math.floor(65536 / M(G[sp[q]].r, shape));t += v;
      const takes = fair & 2 ? h % t < v : h % k === 0;       // 2m: a cell's weight over all the places it reaches is the same for every radius
      if (takes) parent = q;
      if (tr) tr.push(`candidate ${k} at (${i},${j}) ${fmt(G[sp[q]])}, rnd ${h}${takes ? ' taken' : ''}`);
    }
    return parent;
  };
  const child = (x, y, g, tr) => {       // the genome a newborn (or a taken cell) gets from parent genome g
    const u = rnd(seed, x, y, gen, 0, 1);
    if (u >= mu32) return g;
    const h = rnd(seed, x, y, gen, 0, 2), m = mutate(g, h, meta);
    if (tr) tr.push(`mutates: rnd1 ${u} < mu32 ${mu32}, h ${h}, gene ${GENES[h % (head ? 7 : 6)]}, dir ${(h >>> 8) & 1 ? '+' : '-'} -> ${fmt(m)}`);
    mutations++;return m;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const p = y * N + x, tr = trace && trace.x === x && trace.y === y ? (trace.log = []) : null;
    // update draw (2e): a skipping cell keeps its state; a live one ages like a survivor, unchecked for rule, lifespan and air
    if (P < 256) {
      const u = rnd(seed, x, y, gen, 1, 3) % 256;
      if (u >= P) {
        skipped++;
        if (tr) tr.push(`skips: rnd(x, y, gen, 1, 3) mod 256 = ${u} >= P ${P}`);
        if (A[p]) {put(p, G[sp[p]]);age[p] = Math.min(AG[p] + 1, 255)}
        continue;
      }
    }
    if (A[p]) {
      const g = G[sp[p]], c = c2(x, y, sp[p]), a = AG[p], byRule = holds(c, g.s0, g.s1, g.r, shape, prof), byAge = L === 0 || a + 1 < L, byAir = air(x, y);
      if (tr) tr.push(`live ${fmt(g)}, age ${a}, c2 ${c}, rule ${byRule ? 'holds' : 'fails'} (${2 * g.s0} <= c2 <= ${2 * g.s1}), age ${byAge ? 'holds' : 'ends'} (L ${L}), air ${byAir ? 'yes' : 'no'} (D ${D})`);
      if (byRule && byAge && byAir) {
        put(p, g);age[p] = Math.min(a + 1, 255);
        if (K > 0 && rnd(seed, x, y, gen, 2, 3) % 256 < K) {       // challenged (2g)
          challenged++;
          const q = pickParent(x, y, tr);
          if (q >= 0 && !kinOf(sp[q], sp[p])) {
            const h = G[sp[q]], ch = here(x, y, back(x, y, sp[q])), won = holds(ch, h.b0, h.b1, h.r, shape, prof);
            if (tr) tr.push(`challenged by ${fmt(h)}, c2 ${ch}, ${won ? 'taken' : 'holds'}`);
            if (won) {put(p, child(x, y, h, tr));age[p] = 1;taken++}
          }
        }
      }
      else if (byRule && !byAge) aged++;
      else if (byRule) smothered++;
      continue;
    }
    const parent = pickParent(x, y, tr);
    if (parent < 0) continue;
    const g = G[sp[parent]], c = here(x, y, back(x, y, sp[parent]));
    if (tr) tr.push(`empty, parent ${fmt(g)}, c2 ${c}, born iff ${2 * g.b0} <= c2 <= ${2 * g.b1}`);
    if (!holds(c, g.b0, g.b1, g.r, shape, prof)) continue;
    births++;
    put(p, child(x, y, g, tr));
  }
  return {N, gen: gen + 1, meta: {...meta}, alive, genome, age, births, mutations, aged, smothered, skipped, challenged, taken};
}

// Phase 1: one generation of one rule {r, b0, b1, s0, s1}, alive cells only (sliding window sums along rows, then columns, on the torus).
// On the disc (2h) it adds up the offsets one by one.
export function stepPlain(g, N, {r, b0, b1, s0, s1}, shape = 0) {
  if (shape === 1) {
    const o = offsets(r, 1), out = new Uint8Array(N * N), at = Array.from({length: N + 2 * r}, (_, v) => (v - r + r * N) % N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let n = 0;for (const [i, j] of o) n += g[at[y + j + r] * N + at[x + i + r]];
      out[y * N + x] = g[y * N + x] ? +(n >= s0 && n <= s1) : +(n >= b0 && n <= b1);
    }
    return out;
  }
  const h = new Int32Array(N * N), out = new Uint8Array(N * N), w = v => (v % N + N) % N;
  for (let y = 0; y < N; y++) {
    const o = y * N;let s = 0;
    for (let i = -r; i <= r; i++) s += g[o + w(i)];
    for (let x = 0; x < N; x++) {h[o + x] = s;s += g[o + w(x + r + 1)] - g[o + w(x - r)]}
  }
  for (let x = 0; x < N; x++) {
    let s = 0;
    for (let j = -r; j <= r; j++) s += h[w(j) * N + x];
    for (let y = 0; y < N; y++) {
      const i = y * N + x, n = s - g[i];
      out[i] = g[i] ? +(n >= s0 && n <= s1) : +(n >= b0 && n <= b1);
      s += h[w(y + r + 1) * N + x] - h[w(y - r) * N + x];
    }
  }
  return out;
}
