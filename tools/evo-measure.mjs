// Measures of one recorded state (tools/evo-search.mjs), and of two states a fixed time apart.
// frame(buf, n, shape = 0): buf holds the genome texels at g (n*n*4 uint16) and who is alive at g + 2 (n*n uint8).
//   alive   share of live cells
//   clump   spread of the alive share in 5 x 5 squares over the spread expected of the same number of cells scattered at random (1 = noise)
//   order   how much of a cell's state its neighbours to the left and above foretell: 1 - H(cell | 10 of them) / H(cell). 0 = noise.
//           Unlike clump it also sees stripes only a cell or two wide.
//   flips   share of cells that differ between g and g + 2; speed: the same over what two unrelated states would give (1 = unrelated)
//   patch   how far a cell's kind agrees with that of cells 8 away beyond chance (0 = mixed cell by cell, 1 = territories)
//   mix     effective number of kind bins (radius x birth centre in twelfths of the neighbourhood x survival centre in sixths)
// pair(a, b): keep = correlation of the 5 x 5 alive shares (1 = the same pattern in the same place); shift = total variation distance
//   of the kind bins (0 = same kinds in the same shares, 1 = no kind in common)
import {M as cells} from './evo-ref.mjs';
const BINS = 11 * 12 * 6;
function box(l, n) {                     // sums over 5 x 5 on the torus
  const t = new Float32Array(n * n), o = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {let s = 0;for (let d = -2; d <= 2; d++) s += l[y * n + (x + d + n) % n];t[y * n + x] = s}
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {let s = 0;for (let d = -2; d <= 2; d++) s += t[(y + d + n) % n * n + x];o[y * n + x] = s / 25}
  return o;
}
const CTX = [[-1, 0], [-2, 0], [-3, 0], [0, -1], [-1, -1], [1, -1], [0, -2], [-2, -1], [2, -1], [0, -3]];
function order(l, n) {
  const c = new Uint32Array(2048), H = (a, b) => {const t = a + b, f = v => v ? -v * Math.log2(v / t) : 0;return f(a) + f(b)};let one = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {let k = 0;for (const [i, j] of CTX) k = k << 1 | l[(y + j + n) % n * n + (x + i + n) % n];const v = l[y * n + x];c[k << 1 | v]++;one += v}
  let h = 0;for (let k = 0; k < 2048; k += 2) h += H(c[k], c[k + 1]);
  const all = H(one, n * n - one);return all ? 1 - h / all : 0;
}
export function frame(buf, n, shape = 0) {
  const N = n * n, g = new Uint16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + N * 8)), later = buf.subarray(N * 8);
  const live = new Uint8Array(N), bin = new Int16Array(N).fill(-1), hist = new Float64Array(BINS);let p = 0, diff = 0;
  for (let i = 0; i < N; i++) {
    const X = g[4 * i];if (X) {
      live[i] = 1;p++;
      const r = X >> 9, M = cells(r, shape), b = ((X & 511) + (g[4 * i + 1] & 511)) / 2 / M, s = ((g[4 * i + 2] & 511) + g[4 * i + 3]) / 2 / M;
      hist[bin[i] = r * 72 + Math.min(11, Math.floor(b * 12)) * 6 + Math.min(5, Math.floor(s * 6))]++;
    }
    if (live[i] !== later[i]) diff++;
  }
  const pop = p;p /= N;
  const d = box(live, n);let v = 0;for (let i = 0; i < N; i++) v += (d[i] - p) ** 2;
  const vr = p * (1 - p);let same = 0, both = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {const a = bin[y * n + x];if (a < 0) continue;
    for (const b of [bin[y * n + (x + 8) % n], bin[(y + 8) % n * n + x]]) if (b >= 0) {both++;if (a === b) same++}}
  let q = 0;if (pop) for (let k = 0; k < BINS; k++) q += (hist[k] /= pop) ** 2;
  const r = x => +x.toFixed(4);
  return {d, p, hist, m: {alive: r(p), order: r(order(live, n)), clump: vr ? r(Math.sqrt(v / N / (vr / 25))) : 0, flips: r(diff / N), speed: vr ? r(diff / N / (2 * vr)) : 0, patch: both && q < .999 ? r((same / both - q) / (1 - q)) : 0, mix: q ? r(1 / q) : 0}};
}
export function pair(a, b) {
  let ab = 0, aa = 0, bb = 0, tv = 0;
  for (let i = 0; i < a.d.length; i++) {const x = a.d[i] - a.p, y = b.d[i] - b.p;ab += x * y;aa += x * x;bb += y * y}
  for (let k = 0; k < BINS; k++) tv += Math.abs(a.hist[k] - b.hist[k]) / 2;
  return {keep: aa && bb ? +(ab / Math.sqrt(aa * bb)).toFixed(4) : 0, shift: +tv.toFixed(4)};
}
// lively(frames, gens): the score of a run from its frames after the first 30%, three factors in [0, 1] multiplied. Set by hand on the
// user's ranking of eight worlds (2026-12-22), so it is a filter for what to look at, not a verdict.
//   structure  mean of (clump - 1.2) / 1.5 and (order - 0.05) / 0.2, averaged       calm  1 - speed / 0.5       renewal  0.4 + 0.6 max(shift / 0.15, spread of clump / 0.3)
// returns: how many times the pattern went from noise (order < 0.07) back to clear structure (> 0.2), over the whole run.
export function lively(frames, gens) {
  const c = v => Math.max(0, Math.min(1, v)), h = frames.filter(f => f.gen > gens * .3), av = f => h.reduce((s, x) => s + f(x), 0) / h.length, r = x => +x.toFixed(3);
  if (!h.length || !h.at(-1).alive) return {score: 0, structure: 0, calm: 0, renewal: 0, returns: 0};
  const m = av(f => f.clump), structure = av(f => (c((f.clump - 1.2) / 1.5) + c((f.order - .05) / .2)) / 2), calm = c(1 - av(f => f.speed) / .5), renewal = .4 + .6 * c(Math.max(av(f => f.shift) / .15, Math.sqrt(av(f => (f.clump - m) ** 2)) / .3));
  let low = false, returns = 0;for (const f of frames) if (f.order < .07) low = true;else if (low && f.order > .2) {returns++;low = false}
  return {score: r(structure * calm * renewal), structure: r(structure), calm: r(calm), renewal: r(renewal), returns};
}
