// Steps an Evo world on the CPU, for machines without a real GPU. Same cells, genomes and ages as evo/evo.js and tools/evo-ref.mjs
// (evo/PLAN.md, phases 2 to 2p); tools/evo-cpufilm.mjs drives it and checks it against both.
// Build: gcc -O3 -march=native -fopenmp -o <bin> tools/evo-fast.c -lm    needs AVX2
// Usage: evo-fast <state file> <from>:<to>:<step> [...] > states          writes the state at each generation named, in order
// A state: 16 little-endian uint32 (N, gen, seed, mu32, rlo, rhi, wlo + 2, whi + 2, kin, L, D, P, bw, sw, K, shape + 2 prof + 8 fair + 64 clim + 65536 head; rlo + 256 year), the genomes
// (N*N*4 uint16, as in the RGBA16UI texture) and the ages (N*N uint8), rows from the bottom.
//
// Shortcuts, none of which changes a result: every genome alive has a small id, and what a cell of id b counts for id a is looked up in W;
// the reservoir's parent is the last candidate k with rnd mod k = 0, so the candidates are counted first and the draws go down from the last.
#include <immintrin.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <omp.h>
#define PAD 24                                                       // a birth counts as far as 10 + 10 cells away (phase 2p)
#ifndef MAXID
#define MAXID 2048
#endif
#define RM 10
typedef struct {int r, b0, b1, s0, s1, w, h;} Gen;
static uint32_t H[16], N, gen, seed, mu32;
static int rhi, rlo, wlo, whi, kin, L, D, P, bw, sw, K, shape, prof, fair, clim, head;static uint32_t year;
static int Sr[RM + 1];static int8_t wt[RM + 1][2 * RM + 1][2 * RM + 1];      // phase 2i: total weight; weight of offset (i - RM, j - RM)
static int Mr[RM + 1], half[RM + 1][2 * RM + 1];                    // cells inside radius r; half-width of row j - RM inside radius r (-1 none)
static uint8_t need[2 * RM + 1][32];                                 // smallest radius that holds offset (i - rhi, j - rhi)
static Gen G[MAXID];static uint64_t T[MAXID];static int8_t W[MAXID][MAXID];static int ids = 1;   // id 0: a dead cell
// What every cell counts for a genome that holds much of the grid, W[a][id[p]] kept as bytes over the whole grid, so that a count is a few
// vector sums. The other genomes look it up cell by cell.
#define MAPS 48
static int8_t *map[MAXID], *pool[MAPS];static int mapped[MAPS], maps;static uint8_t wv[RM + 1][2 * RM + 2][32] __attribute__((aligned(32)));
static uint16_t *id, *nid;static uint8_t *rad, *age, *nage;static int S;

static inline uint32_t pcg(uint32_t v) {uint32_t s = v * 747796405u + 2891336453u, t = ((s >> ((s >> 28) + 4)) ^ s) * 277803737u;return (t >> 22) ^ t;}
static inline int in(int i, int j, int r) {return (i || j) && (shape ? i * i + j * j <= r * r + r : abs(i) <= r && abs(j) <= r);}
static inline int cl(int v, int a, int b) {v = v > a ? v : a;return v < b ? v : b;}
static uint64_t packg(Gen g) {return (uint64_t)(g.b0 + 512 * g.r) | (uint64_t)(g.b1 + 512 * (g.w + 2)) << 16 | (uint64_t)(g.s0 + 4096 * g.h) << 32 | (uint64_t)g.s1 << 48;}
static Gen unpackg(uint64_t t) {int X = t & 65535, Y = t >> 16 & 65535;return (Gen){X >> 9, X & 511, Y & 511, t >> 32 & 511, t >> 48, (Y >> 9) - 2, t >> 44 & 15};}
// phase 2p: turn between two headings; offset from a cell to the place a birth of each genome is counted around, for the 32 directions of the slope
static int turned(int a, int b) {int d = (a - b + 8) % 8;return a == b ? 0 : !a || !b ? 1 : d > 4 ? 8 - d : d;}
static int behind[MAXID][32];static uint8_t *slope;
static void place(int k) {
  for (int e = 0; e < 32; e++) {double f = 2 * M_PI * (e + 4 * (G[k].h - 1)) / 32, u = head * G[k].r / 16.;behind[k][e] = head && G[k].h ? -(int)lround(cos(f) * u) - S * (int)lround(sin(f) * u) : 0;}
}
static int notch(int a, int b, int st) {return (abs(a - b) + st - 1) / st;}
static int resize(int x, int from, int to) {return (2 * x * to + from) / (2 * from);}          // phase 2m: the same share of another size
static int dist(Gen a, Gen b) {
  int st = Mr[a.r] / 32;if (st < 1) st = 1;
  if (fair & 4) {
    int g = Mr[a.r], h = Mr[b.r], e = a.r == b.r ? 0 : (g + h) / (2 * h);
#define N4(k) (e || a.r != b.r ? notch(abs(resize(b.k, h, g) - a.k) > e ? abs(resize(b.k, h, g) - a.k) - e : 0, 0, st) : notch(a.k, b.k, st))
    return turned(a.h, b.h) + abs(a.r - b.r) + abs(a.w - b.w) + N4(b0) + (bw ? 0 : N4(b1)) + N4(s0) + (sw ? 0 : N4(s1));
  }
  return turned(a.h, b.h) + abs(a.r - b.r) + abs(a.w - b.w) + notch(a.b0, b.b0, st) + notch(a.b1, b.b1, st) + notch(a.s0, b.s0, st) + notch(a.s1, b.s1, st);
}
static int intern(uint64_t t) {
  for (int k = 1; k < ids; k++) if (T[k] == t) return k;
  if (ids == MAXID) {fprintf(stderr, "more than %d genomes\n", MAXID);exit(1);}
  int k = ids++;T[k] = t;G[k] = unpackg(t);W[k][0] = 0;place(k);
  for (int h = 1; h < ids; h++) {W[k][h] = dist(G[k], G[h]) <= kin ? 2 : G[k].w;W[h][k] = dist(G[h], G[k]) <= kin ? 2 : G[h].w;}
  return k;
}
static void compact(void) {                                          // keep only the genomes that are alive
  static uint16_t map[MAXID];static uint64_t old[MAXID];memset(map, 0, sizeof map);memcpy(old, T, sizeof T);ids = 1;
  for (uint32_t y = 0; y < N; y++) for (uint32_t x = 0; x < N; x++) {uint16_t *c = &id[(y + PAD) * S + x + PAD];if (*c) *c = map[*c] ? map[*c] : (map[*c] = intern(old[*c]));}
}
static void unmap(void) {for (int k = 0; k < maps; k++) map[mapped[k]] = 0;maps = 0;}
static void choose(void) {                                           // the genomes worth a map: the commonest ones, from 1 cell in 400 on
  static int n[MAXID];memset(n, 0, sizeof n);unmap();
  for (uint32_t y = 0; y < N; y++) for (uint32_t x = 0; x < N; x++) n[id[(y + PAD) * S + x + PAD]]++;
  while (maps < MAPS) {
    int a = 0;for (int k = 1; k < ids; k++) if (!map[k] && n[k] * 400 >= (int)(N * N) && (!a || n[k] > n[a])) a = k;
    if (!a) break;
    if (!pool[maps]) pool[maps] = (int8_t *)calloc((size_t)S * S + 128, 1) + 64;
    mapped[maps] = a;map[a] = pool[maps++];const int8_t *w = W[a];for (int p = 0; p < S * S; p++) map[a][p] = w[id[p]];
  }
}
static void margins(int8_t *m) {
  for (uint32_t y = PAD; y < N + PAD; y++) {int8_t *r = m + y * S;memcpy(r, r + N, PAD);memcpy(r + PAD + N, r + PAD, PAD);}
  memcpy(m, m + N * S, PAD * S);memcpy(m + (PAD + N) * S, m + PAD * S, PAD * S);
}
// Where every live cell within reach has one genome, that genome is the parent, whatever is drawn. only[]: per square of 8 x 8 cells, the one
// genome in it and the eight squares around it (0: none lives there, 65535: several, or a grid the squares do not fit).
static uint16_t *only;
static void squares(void) {
  int n = S / 8;static uint16_t *lo, *hi;if (!only) {only = malloc(2 * n * n + 2);lo = malloc(2 * n * n + 2);hi = malloc(2 * n * n + 2);}
  for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) {
    __m128i a = _mm_set1_epi16(-1), b = _mm_setzero_si128(), one = _mm_set1_epi16(1);const uint16_t *q = id + 8 * y * S + 8 * x;
    for (int j = 0; j < 8; j++, q += S) {__m128i v = _mm_loadu_si128((const void *)q);a = _mm_min_epu16(a, _mm_sub_epi16(v, one));b = _mm_max_epu16(b, v);}
    lo[y * n + x] = _mm_extract_epi16(_mm_minpos_epu16(a), 0);hi[y * n + x] = 65535 - _mm_extract_epi16(_mm_minpos_epu16(_mm_xor_si128(b, _mm_set1_epi16(-1))), 0);
  }
  for (int y = 1; y < n - 1; y++) for (int x = 1; x < n - 1; x++) {
    int a = 65535, b = 0;for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) {int k = (y + j) * n + x + i;if (lo[k] < a) a = lo[k];if (hi[k] > b) b = hi[k];}
    only[y * n + x] = !b ? 0 : a + 1 == b ? b : 65535;                // lo holds the id less one, 65535 for a dead cell
  }
}
static Gen mutate(Gen g, uint32_t h) {
  int e = h % (head ? 7 : 6), was = g.r, d = h >> 8 & 1 ? 1 : -1, st = Mr[g.r] / 32;if (st < 1) st = 1;
  if (bw && e == 2) e = 1;
  if (sw && e == 4) e = 3;
  switch (e) {case 0: g.r += d;break;case 1: g.b0 += d * st;break;case 2: g.b1 += d * st;break;case 3: g.s0 += d * st;break;case 4: g.s1 += d * st;break;case 5: g.w += d;break;default: g.h = !g.h ? 1 + (h >> 17) % 8 : (h >> 20) % 16 == 0 ? 0 : (g.h - 1 + d + 8) % 8 + 1;}
  g.r = cl(g.r, rlo, rhi);int m = Mr[g.r];
  if (fair & 1 && g.r != was) {int f = Mr[was];g.b0 = resize(g.b0, f, m);g.b1 = resize(g.b1, f, m);g.s0 = resize(g.s0, f, m);g.s1 = resize(g.s1, f, m);}
  g.b0 = cl(g.b0, 0, m);g.b1 = cl(g.b1, 0, m);g.s0 = cl(g.s0, 0, m);g.s1 = cl(g.s1, 0, m);if (g.b0 < 1) g.b0 = 1;g.w = cl(g.w, wlo, whi);
  if (bw) {int w = bw * m / 256;if (g.b0 > m - w) g.b0 = m - w;g.b1 = g.b0 + w;}
  if (sw) {int w = sw * m / 256;if (g.s0 > m - w) g.s0 = m - w;g.s1 = g.s0 + w;}
  return g;
}
static void border(void) {                                           // copies the torus into the margins and sets the radii
  for (int y = 0; y < S; y++) {
    int sy = ((y - PAD) % (int)N + N) % N + PAD;if (sy != y) continue;
    uint16_t *r = id + y * S;for (int x = 0; x < PAD; x++) r[x] = r[PAD + (x - PAD + PAD * N) % N], r[PAD + N + x] = r[PAD + x % N];
    for (int x = 0; x < S; x++) rad[y * S + x] = G[r[x]].r;
  }
  for (int y = 0; y < S; y++) {int sy = ((y - PAD) % (int)N + N) % N + PAD;if (sy != y) {memcpy(id + y * S, id + sy * S, S * 2);memcpy(rad + y * S, rad + sy * S, S);}}
}
static inline int holds(int c, int lo, int hi, int r) {int v = 2 * c * Mr[r];return v >= (4 * lo - 1) * Sr[r] && v <= (4 * hi + 1) * Sr[r];}
static inline int c2(int p, int a) {
  const int8_t *w = W[a];int r = G[a].r, c = 0;
  if (map[a]) {
    const int8_t *m = map[a] + p - r * S - r;const __m256i one = _mm256_set1_epi16(1);__m256i t = _mm256_setzero_si256();
    if (r < 8) for (int j = 0; j <= 2 * r; j += 2)                   // two rows at a time; the row after the last weighs nothing
      t = _mm256_add_epi16(t, _mm256_maddubs_epi16(_mm256_loadu2_m128i((const void *)wv[r][j + 1], (const void *)wv[r][j]), _mm256_loadu2_m128i((const void *)(m + (j + 1) * S), (const void *)(m + j * S))));
    else for (int j = 0; j <= 2 * r; j++) t = _mm256_add_epi16(t, _mm256_maddubs_epi16(_mm256_load_si256((const void *)wv[r][j]), _mm256_loadu_si256((const void *)(m + j * S))));
    t = _mm256_madd_epi16(t, one);__m128i u = _mm_add_epi32(_mm256_castsi256_si128(t), _mm256_extracti128_si256(t, 1));
    u = _mm_add_epi32(u, _mm_shuffle_epi32(u, 0x4e));u = _mm_add_epi32(u, _mm_shuffle_epi32(u, 0xb1));return _mm_cvtsi128_si32(u);
  }
  if (prof) {
    for (int j = -r; j <= r; j++) {int h = half[r][j + RM];const uint16_t *q = id + p + j * S;const int8_t *u = wt[r][j + RM] + RM;for (int i = -h; i <= h; i++) c += w[q[i]] * u[i];}
    return c;                                                        // the centre weighs 0 in wt
  }
  for (int j = -r; j <= r; j++) {int h = half[r][j + RM];const uint16_t *q = id + p + j * S;for (int i = -h; i <= h; i++) c += w[q[i]];}
  return c - w[id[p]];
}
static inline int air(int p) {
  for (int t = 1; t <= D; t++) if (!id[p + t] || !id[p - t] || !id[p + t * S] || !id[p - t * S]) return 1;
  return !D;
}
#define KM 448
static uint32_t inv[KM + 1], lim[KM + 1], tz[KM + 1], Tk[KM + 1];   // h mod k = 0 iff rotr(h * inv[k], tz[k]) <= lim[k]
static inline int pick(int p, uint32_t x, const uint32_t *row) {
  uint32_t m[2 * RM + 1];int n = 0, w = 2 * rhi + 1;uint32_t all = (1u << w) - 1;
  for (int j = 0; j < w; j++) {
    __m256i v = _mm256_loadu_si256((const void *)(rad + p + (j - rhi) * S - rhi)), q = _mm256_load_si256((const void *)need[j]);
    m[j] = _mm256_movemask_epi8(_mm256_cmpeq_epi8(_mm256_max_epu8(v, q), v)) & all;n += __builtin_popcount(m[j]);
  }
  if (fair & 2) {                                                    // phase 2m: weighted draws, one candidate after the other
    int best = -1, k = 0;uint32_t t = 0;
    for (int j = 0; j < w; j++) for (uint32_t e = m[j]; e; e &= e - 1) {
      int q = p + (j - rhi) * S + __builtin_ctz(e) - rhi;uint32_t v = 65536 / Mr[rad[q]];t += v;
      if (pcg(x ^ row[++k]) % t < v) best = q;
    }
    return best;
  }
  for (int k = n; k > 0; k -= 16) {
    int a = k > 16 ? k - 15 : 1, len = k - a + 1;uint32_t ok[16];
    for (int t = 0; t < 16; t++) {uint32_t h = pcg(x ^ row[a + t]) * inv[a + t], z = tz[a + t];ok[t] = ((h >> z) | (h << ((32 - z) & 31))) <= lim[a + t];}
    for (int t = len - 1; t >= 0; t--) if (ok[t]) {
      int c = a + t;
      for (int j = 0; j < w; j++) {int b = __builtin_popcount(m[j]);if (c > b) {c -= b;continue;}uint32_t e = m[j];while (--c) e &= e - 1;return p + (j - rhi) * S + __builtin_ctz(e) - rhi;}
    }
  }
  return -1;
}
typedef struct {int p;uint64_t t;} New;
#include "evo-round.h"      // phase 2o: ROUND, the weights of the round ring (tools/evo-round.py)
// phase 2n: the climate
static int arch(uint32_t u) {int q = u & 32767, v = q * (32768 - q) >> 13;return u & 32768 ? -v : v;}
static uint32_t turn(uint32_t Y, uint32_t g) {return Y ? (uint32_t)((uint64_t)(g % Y) * 65536 / Y) : 0;}
static double rise(uint32_t u) {return u & 32768 ? (int)(u & 32767) - 16384 : 16384 - (int)u;}
static void slopes(uint32_t t1, uint32_t t2) {                       // phase 2p: which way the climate gets richer, in 32nds of a turn
  if (!slope) slope = malloc(N * N);
  for (uint32_t y = 0; y < N; y++) for (uint32_t x = 0; x < N; x++) {
    double a = rise((65536 * x / N + t1) & 65535), b = rise((65536 * y / N - t2) & 65535);slope[y * N + x] = a == 0 && b == 0 ? 0 : (int)floor(atan2(b, a) * 16 / M_PI + 32.5) & 31;
  }
}
static void step(void) {
  if (ids > MAXID / 2) {unmap();compact();}
  border();
  if (gen % 64 == 0 || !maps) choose();else for (int k = 0; k < maps; k++) margins(map[mapped[k]]);
  for (int k = 1; k <= KM; k++) Tk[k] = pcg(gen ^ pcg(seed ^ pcg(k * 8)));
#define T0(k, salt) pcg(gen ^ pcg(seed ^ pcg((k) * 8 + (salt))))
  const uint32_t tm = T0(0, 1), th = T0(0, 2), tp = T0(1, 3), tc = T0(2, 3);
  const uint32_t from0 = pcg(pcg(pcg(pcg(seed ^ pcg(9))))), y2 = (uint64_t)year * 207 / 128;       // rnd(0, 0, 0, 1, 1): where the climate starts
  const uint32_t t1 = turn(year, gen) + (from0 & 65535), t2 = turn(y2, gen) + (from0 >> 16), g32 = gen - gen % 32;
  if (head && (gen == g32 || !slope)) slopes(turn(year, g32) + (from0 & 65535), turn(y2, g32) + (from0 >> 16));
  const int sq = S % 8 == 0 && rhi <= 8;if (sq) squares();
  static New *born[64];static int nb[64];static int *was[64], nw[64];     // cells whose genome changes
#pragma omp parallel
  {
    int me = omp_get_thread_num();if (!born[me]) {born[me] = malloc(N * N * sizeof(New));was[me] = malloc(N * N * sizeof(int));}nb[me] = nw[me] = 0;
    uint32_t row[KM + 17];
#pragma omp for schedule(dynamic, 8)
    for (uint32_t y = 0; y < N; y++) {
      for (int k = 1; k <= KM; k++) row[k] = pcg(y ^ Tk[k]);
      uint32_t rm = pcg(y ^ tm), rh = pcg(y ^ th), rp = pcg(y ^ tp), rc = pcg(y ^ tc);
      static __thread uint8_t act[4096], dare[4096];               // the row's draws of phases 2e and 2g, made together
      for (uint32_t x = 0; x < N; x++) act[x] = (int)(pcg(x ^ rp) & 255) < P;
      if (K) for (uint32_t x = 0; x < N; x++) dare[x] = (int)(pcg(x ^ rc) & 255) < K;
      for (uint32_t x = 0; x < N; x++) {
        int p = (y + PAD) * S + x + PAD, a = id[p], g = age[p], o = g < 255 ? g + 1 : 255, from = 0;
        nid[p] = a;nage[p] = o;                                      // what a cell does that skips, survives or stays empty
        if (!act[x]) continue;
        if (a) {
          int c = c2(p, a);
          if (!holds(c, G[a].s0, G[a].s1, G[a].r) || (L && g + 1 >= L) || !air(p)) {nid[p] = 0;nage[p] = 0;was[me][nw[me]++] = p;continue;}
          if (!K || !dare[x]) continue;
        }
        from = sq ? only[(y + PAD) / 8 * (S / 8) + (x + PAD) / 8] : 65535;
        if (!from) continue;
        if (from == 65535) {int q = pick(p, x, row);if (q < 0) continue;from = id[q];}
        if (a && (from == a || dist(G[from], G[a]) <= kin)) continue;
        int c = c2(p + (head ? behind[from][slope[y * N + x]] : 0), from);
        if (clim) c = (c * (4096 + (clim * (arch((65536 * x / N + t1) & 65535) + arch((65536 * y / N - t2) & 65535)) >> 12)) + 2048) >> 12;
        if (!holds(c, G[from].b0, G[from].b1, G[from].r)) continue;
        if (head && sq && !a && only[(y + PAD) / 8 * (S / 8) + (x + PAD) / 8] != 65535 && pick(p, x, row) < 0) continue;   // counted elsewhere, but no parent reaches it
        nid[p] = from;nage[p] = a ? 1 : 0;was[me][nw[me]++] = p;
        if (pcg(x ^ rm) < mu32) born[me][nb[me]++] = (New){p, packg(mutate(G[from], pcg(x ^ rh)))};
      }
    }
  }
  uint16_t *t = id;id = nid;nid = t;uint8_t *u = age;age = nage;nage = u;
  for (int k = 0; k < 64; k++) if (born[k]) for (int i = 0; i < nb[k]; i++) {
    if (ids == MAXID) {unmap();compact();}                                     // the new cells not yet named still hold their parent's id
    id[born[k][i].p] = intern(born[k][i].t);
  }
  for (int k = 0; k < maps; k++) {int8_t *m = map[mapped[k]];const int8_t *w = W[mapped[k]];for (int t = 0; t < 64; t++) if (was[t]) for (int i = 0; i < nw[t]; i++) m[was[t][i]] = w[id[was[t][i]]];}
  gen++;
}
int main(int c, char **v) {
  FILE *f = c > 2 ? fopen(v[1], "rb") : 0;if (!f || fread(H, 4, 16, f) != 16) {fprintf(stderr, "usage: evo-fast <state file> <from>:<to>:<step> ...\n");return 2;}
  N = H[0];gen = H[1];seed = H[2];mu32 = H[3];rlo = H[4] & 255;year = H[4] >> 8;rhi = H[5];wlo = (int)H[6] - 2;whi = (int)H[7] - 2;kin = H[8];L = H[9];D = H[10];P = H[11];bw = H[12];sw = H[13];K = H[14];shape = H[15] & 1;prof = H[15] >> 1 & 3;fair = H[15] >> 3 & 7;clim = H[15] >> 6 & 255;head = H[15] >> 16;
  S = N + 2 * PAD;if (D > PAD || N < 32 || N > 4096) {fprintf(stderr, "D above %d or a grid under 32 or over 4096 is not supported\n", PAD);return 2;}
  // 32 spare cells before and after: a scan loads 32 cells of a row whatever its radius
  size_t A = (size_t)S * S + 64;id = (uint16_t *)calloc(A, 2) + 32;nid = (uint16_t *)calloc(A, 2) + 32;rad = (uint8_t *)calloc(A, 1) + 32;age = (uint8_t *)calloc(A, 1) + 32;nage = (uint8_t *)calloc(A, 1) + 32;
  for (int r = 1; r <= RM; r++) for (int j = -RM; j <= RM; j++) {half[r][j + RM] = -1;for (int i = 0; i <= RM; i++) if (in(i, j, r)) half[r][j + RM] = i;for (int i = -RM; i <= RM; i++) Mr[r] += in(i, j, r);}
  static const int Z[4][3] = {{1, 1, 1}, {4, 2, 1}, {0, 1, 3}, {0, 1, 3}};
  for (int r = 1; r <= RM; r++) for (int j = -r; j <= r; j++) for (int i = -r; i <= r; i++) if (in(i, j, r)) {int e = 9 * (i * i + j * j), q = r * r + r;Sr[r] += wt[r][j + RM][i + RM] = Z[prof][(e >= q) + (e >= 4 * q)];}
  if (prof == 3) for (int r = 1; r <= RM; r++) {Sr[r] = 0;for (int j = -r; j <= r; j++) for (int i = -r; i <= r; i++) {int a = abs(i), b = abs(j), t = a > b ? a : b;Sr[r] += wt[r][j + RM][i + RM] = in(i, j, r) ? ROUND[r - 1][t * (t + 1) / 2 + a + b - t] : 0;}}
  for (int r = 1; r <= RM; r++) for (int j = -r; j <= r; j++) for (int i = -r; i <= r; i++) wv[r][j + r][i + r] = wt[r][j + RM][i + RM];
  memset(need, 255, sizeof need);
  for (int j = -rhi; j <= rhi; j++) for (int i = -rhi; i <= rhi; i++) if (i || j) for (int r = RM; r; r--) if (in(i, j, r)) need[j + rhi][i + rhi] = r;
  for (uint32_t k = 1; k <= KM; k++) {uint32_t z = __builtin_ctz(k), d = k >> z, i = d;for (int t = 0; t < 5; t++) i *= 2 - d * i;tz[k] = z;inv[k] = i;lim[k] = 0xffffffffu / k;}
  uint16_t *g = malloc(N * N * 8);uint8_t *e = malloc(N * N);
  if (fread(g, 8, N * N, f) != N * N || fread(e, 1, N * N, f) != N * N) {fprintf(stderr, "short state file\n");return 2;}
  for (uint32_t i = 0; i < N * N; i++) {int p = (i / N + PAD) * S + i % N + PAD;uint64_t t;memcpy(&t, g + 4 * i, 8);id[p] = t ? intern(t) : 0;age[p] = e[i];}
  uint32_t end = 0;for (int i = 2; i < c; i++) {uint32_t a, b, s;if (sscanf(v[i], "%u:%u:%u", &a, &b, &s) != 3 || !s) return 2;if (b > end) end = b;}
  for (;;) {
    int want = 0;for (int i = 2; i < c; i++) {uint32_t a, b, s;sscanf(v[i], "%u:%u:%u", &a, &b, &s);want |= gen >= a && gen <= b && (gen - a) % s == 0;}
    if (want) {
      H[1] = gen;for (uint32_t i = 0; i < N * N; i++) {int p = (i / N + PAD) * S + i % N + PAD;uint64_t t = id[p] ? T[id[p]] : 0;memcpy(g + 4 * i, &t, 8);e[i] = age[p];}
      if (fwrite(H, 4, 16, stdout) != 16 || fwrite(g, 8, N * N, stdout) != N * N || fwrite(e, 1, N * N, stdout) != N * N || fflush(stdout)) return 1;
    }
    if (gen >= end) return 0;
    step();
  }
}
