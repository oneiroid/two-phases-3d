// Evo, phase 2: Larger than Life where every live cell carries its own rule (its genome), inherited at birth and mutated now and then.
// The update rule is written out exactly in PLAN.md, section "Phase 2 rule, exact"; this file follows that text, and so does the CPU
// reference in tools/evo-ref.mjs, so the two can be compared cell for cell. In short:
//   a genome is (r, b0, b1, s0, s1, w). A cell counts the live cells within radius r around it (a square or a disc), without itself; a neighbour with
//   another genome counts w/2 instead of 1 (all counts are kept doubled, so they stay integers).
//   A live cell stays by its own genome when the count is in [s0, s1]. An empty cell picks one of the live cells whose neighbourhood reaches it,
//   at random, and is born by that cell's genome when the count is in [b0, b1]; it inherits the genome, which mutates with chance μ.
// With one genome and μ = 0 this is the phase 1 rule. State: an RG8 texture (alive, age) and an RGBA16UI texture (the genome, zero when dead),
// stepped together in one fragment shader with two outputs. Age feeds the display and the census, and (phase 2c) the lifespan L: with L > 0
// a live cell of age a survives only if also a + 1 < L. Phase 2d: with air D > 0 it also needs a dead cell within D along its row or
// column. Phase 2e: with P < 256 a cell updates with chance P/256 and otherwise keeps its state. Phase 2f: meta-rules bw, sw can fix
// the birth and survival window widths; mutation then moves a window as a whole. Phase 2g: with K > 0 a surviving cell can be taken over
// by a cell of another kind whose birth test holds there. Phase 2h: the meta-rule shape makes every neighbourhood a square (0) or a disc
// (1: i² + j² <= r² + r). Phase 2i: the meta-rule prof weights a neighbour by its distance (flat, near, ring), the limits being shares of the
// total weight. Phase 2m: the meta-rule fair (three switches: a radius mutation keeps the limits' shares, a cell's weight as a parent does not
// grow with its radius, one mutation is one step of kin). Phase 2n: the meta-rules clim and year, a climate that wanders. The shaders are compiled once per shape, prof, fair and with or without a climate. No libraries.

const $ = id => document.getElementById(id);
const canvas = $('c');
// a published page carries its first world in START, {n, address}, because its own address cannot (scripts/build.mjs)
const START = window.EVO_START || {};
const N = Math.max(64, Math.min(2048, +(new URLSearchParams(location.search).get('n') || START.n || 256) | 0));
const DROPS = 8;                                  // most drops at a time in the local pass (see play())
const RMAX = 10, KMAX = (2 * RMAX + 1) ** 2 - 1;    // most candidates an empty cell can have
const gl = canvas.getContext('webgl2', {antialias: false, alpha: false, powerPreference: 'high-performance'});
if (!gl) {$('fail').hidden = false;throw new Error('WebGL 2 unavailable')}

const VS = `#version 300 es
void main(){gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1)*4. - 1., 0., 1.);}`;

// Phase 2h: M(r), the cells inside radius r, is (2r+1)² - 1 for the square; for the disc it is counted here.
const DISC = Array.from({length: RMAX + 1}, (_, r) => {let c = -1;for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) c += i * i + j * j <= r * r + r;return c});

// Genome texel: X = b0 + 512·r, Y = b1 + 512·(w + 2), Z = s0, W = s1; (0, 0, 0, 0) is a dead cell, so X != 0 means alive.
// SHAPE is defined by prog(): 0 square, 1 disc. inside(i, row(j), r): whether offset (i, j) is inside radius r (the centre included);
// row(j) is taken out so that a scan works it out once per row.
// PROF (phase 2i): 0 flat, 1 near, 2 ring; 3 round (phase 2o). wt(line(j, r), i, j, r): weight of the cell at offset (i, j); SW: the total weight S(r); CW: what wt gives the
// centre, for callers that take it out; holds(c, lo, hi, r): whether the count c, twice the weighted sum, lies in lo..hi as a share.
const GLSL_COMMON = `
#if HEAD
#define S0(g) ((g).z & 511u)     // phase 2p: bits 12 to 15 of Z hold the heading
#else
#define S0(g) ((g).z)
#endif
uint pcg(uint v){uint s = v*747796405u + 2891336453u, t = ((s >> ((s >> 28u) + 4u)) ^ s)*277803737u; return (t >> 22u) ^ t;}
int wx(int x){return x < 0 ? x + N : x >= N ? x - N : x;}   // offsets are at most 20 < N, so one fold wraps the torus (cheaper than %)
#if SHAPE == 1
const int DISC[${RMAX + 1}] = int[](${DISC.join(', ')});
int M(int r){return DISC[r];}
int row(int j){return j*j;}
bool inside(int i, int a, int r){return i*i + a <= r*r + r;}
// the largest |i| inside radius r on row j; r² + r - j² <= 110, where a root below a whole number is at least 0.05 below it
int reach(int r, int j){return int(sqrt(float(r*r + r - j*j)) + 1e-2);}
#else
int M(int r){return (2*r + 1)*(2*r + 1) - 1;}
int row(int j){return abs(j);}
bool inside(int i, int a, int r){return max(abs(i), a) <= r;}
int reach(int r, int j){return r;}
#endif
#if PROF == 0
const int CW = 1;
uvec2 line(int j, int r){return uvec2(0u);}
int wt(uvec2 l, int i, int j, int r){return 1;}
bool holds(int c, uint lo, uint hi, int r){return c >= 2*int(lo) && c <= 2*int(hi);}
#else
const int SW[${RMAX + 1}] = int[](TOTALS);
#if PROF == 3
const int CW = 0;
// LINES[11r + |j|]: the weights of row j at radius r, four bits for each |i|; line() takes a row out once per scan of it
const uvec2 LINES[121] = uvec2[](LINETABLE);
uvec2 line(int j, int r){return LINES[11*r + abs(j)];}
int wt(uvec2 l, int i, int j, int r){int a = abs(i); return int((a < 8 ? l.x >> uint(4*a) : l.y >> uint(4*a - 32)) & 15u);}
#else
const ivec3 Z = PROF == 1 ? ivec3(4, 2, 1) : ivec3(0, 1, 3);
const int CW = Z.x;
uvec2 line(int j, int r){return uvec2(0u);}
int wt(uvec2 l, int i, int j, int r){int e = i*i + j*j, q = r*r + r; return 9*e < q ? Z.x : 9*e < 4*q ? Z.y : Z.z;}
#endif
bool holds(int c, uint lo, uint hi, int r){int s = SW[r], v = 2*c*M(r); return v >= (4*int(lo) - 1)*s && v <= (4*int(hi) + 1)*s;}
#endif`;
// the weights again, for the totals (phase 2i)
const ZONES = [[1, 1, 1], [4, 2, 1], [0, 1, 3]];
// phase 2o: the round ring; digit t(t + 1)/2 + u of the row for r is the weight at (t, u), t >= u (tools/evo-round.py makes them)
const ROUND = ['0c5', '02bdb', '041b9f88', '003469bcfdfd7', '000443558fddef0cb7', '000234654978cefdeff80cda', '0000146543655bfabefeedeffd00cdc', '000002344365449447bdecdeeed6cceed000bba', '0000012355555555556bf78aefffffffffd0fffffa000fec8', '00000001345554555555a6557dffbbdeffffefeeeff00feeeeb0000dda7'];
const round = (r, i, j) => {const t = Math.max(Math.abs(i), Math.abs(j)), u = Math.min(Math.abs(i), Math.abs(j));return parseInt(ROUND[r - 1]?.[t * (t + 1) / 2 + u] || '0', 16)};
function totals(shape, prof) {
  return Array.from({length: RMAX + 1}, (_, r) => {
    const q = r * r + r;let s = 0;
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {const e = i * i + j * j;if (e && (!shape || e <= q)) s += prof === 3 ? round(r, i, j) : ZONES[prof][9 * e < q ? 0 : 9 * e < 4 * q ? 1 : 2]}
    return s;
  });
}

// The field of the local passes (PLAN.md, "Local settings, exact"), in whole numbers, so that every graphics card picks the same cells.
// part(p, i): the chance, of 32768, that drop i picks cell p
const FIELD = `
uniform int DN;
uniform ivec4 DR[${DROPS}];     // a drop: x, y in cells; the front's distance and half its width in sixteenths of a cell
uniform ivec2 DP[${DROPS}];     // its chance on the front, of 32768, and over how many sixteenths of a cell that falls off at the front's sides
// <chance>
int part(ivec2 p, int i){
  int dx = abs(p.x - DR[i].x), dy = abs(p.y - DR[i].y);
  dx = min(dx, N - dx); dy = min(dy, N - dy);
  int e = 256*(dx*dx + dy*dy), d = int(sqrt(float(e)));
  if(d*d > e) d--;                                         // the root may round to either side of a whole number
  if((d + 1)*(d + 1) <= e) d++;
  int t = min(DR[i].w - abs(d - DR[i].z), DP[i].y);
  if(t <= 0) return 0;
  int v = 256*t/DP[i].y;
  v = v*(512 - v) >> 8;                                    // 0 at the side of the front, 256 where the fall ends, level there
  return DP[i].x*v >> 8;
}
// </chance>`;

const SIM = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
uniform sampler2D A;      // r alive, g generations in the current state /255
uniform usampler2D G;     // genome
uniform int N;
uniform int RS;           // scan radius for parents: rhi, or less when no genome on the grid reaches that far (same result)
uniform ivec4 rng;        // rlo, rhi, wlo, whi
uniform uint mu32;
uniform int kin;          // phase 2b: neighbours within kin mutation notches count as the counting genome's own kind
uniform int L;            // phase 2c: lifespan; 0 is none
uniform int D;            // phase 2d: air; 0 is off
uniform int P;            // phase 2e: a cell updates with chance P/256 (256: always)
uniform int K;            // phase 2g: a surviving cell is challenged with chance K/256; 0 is off
uniform ivec2 wid;        // phase 2f: bw, sw; > 0 fixes the birth / survival window width at floor(bw·M(r)/256)
// T[k] = pcg(gen ^ pcg(seed ^ pcg(8k))) for k = 0..440, T[441] and T[442] the same with k = 0 and salts 1 and 2, T[443] with k = 1
// and salt 3 (the update draw), T[444] with k = 2 and salt 3 (the challenge draw),
// so that rnd(x, y, gen, k, salt) = pcg(x ^ pcg(y ^ T[...])). Filled on the CPU every generation.
uniform uvec4 T[112];
layout(location = 0) out vec4 o;
layout(location = 1) out uvec4 og;
${GLSL_COMMON}
uint tab(uint k){return T[int(k >> 2u)][int(k & 3u)];}
// air (phase 2d): a dead cell within D steps along the row or column of p
bool air(ivec2 p){
  if(D == 0) return true;
  for(int t = 1; t <= D; t++)
    if(texelFetch(G, ivec2(wx(p.x + t), p.y), 0).x == 0u || texelFetch(G, ivec2(wx(p.x - t), p.y), 0).x == 0u ||
       texelFetch(G, ivec2(p.x, wx(p.y + t)), 0).x == 0u || texelFetch(G, ivec2(p.x, wx(p.y - t)), 0).x == 0u) return true;
  return false;
}
// phase 2p: the turn between two headings
#if HEAD
int turned(uvec4 g, uvec4 q){int a = int(g.z >> 12u), b = int(q.z >> 12u), d = abs(a - b); return a == b ? 0 : a == 0 || b == 0 ? 1 : d > 4 ? 8 - d : d;}
#else
int turned(uvec4 g, uvec4 q){return 0;}
#endif
#if (FAIR & 4) != 0
// d(g, q) of phase 2m: q's limits read in g's size, less what rounding can add; a limit that a fixed width sets does not count
int steps(uvec4 g, uvec4 q){
  int r = int(g.x >> 9u), h = int(q.x >> 9u), m = M(r), st = max(1, m/32), e = 0;
  ivec4 a = ivec4(g.x & 511u, g.y & 511u, S0(g), g.w), b = ivec4(q.x & 511u, q.y & 511u, S0(q), q.w);
  if(h != r){int n = M(h); b = (2*b*m + n)/(2*n); e = (m + n)/(2*n);}
  ivec4 n = (max(abs(b - a) - e, 0) + (st - 1))/st;
  return turned(g, q) + abs(h - r) + abs(int(q.y >> 9u) - int(g.y >> 9u)) + n.x + (wid.x > 0 ? 0 : n.y) + n.z + (wid.y > 0 ? 0 : n.w);
}
#endif
#if HEAD
uniform highp isampler2D FT;    // phase 2p, behind(): (direction of the slope, 11·heading + radius) -> the place a birth is counted around, from the cell
uniform usampler2D SL;    // which way the climate gets richer, 0 to 31
ivec2 behind(ivec2 p, uvec4 g){return texelFetch(FT, ivec2(int(texelFetch(SL, p, 0).x), int((g.z >> 12u)*11u + (g.x >> 9u))), 0).xy;}
#endif
// Twice the weighted count over the cells inside radius g.r around p, the centre included (the caller takes it out):
// 2 for a live cell of g's kin, w for any other live cell. Kin (phase 2b): d(g, q) <= kin, where d counts mutation notches
// as g sees them; kin = 0 is the same genome, the phase 2 rule, and keeps its own cheaper loop.
int count2(ivec2 p, uvec4 g){
  int r = int(g.x >> 9u), w = int(g.y >> 9u) - 2, c = 0;
  if(kin == 0){
    for(int j = -r; j <= r; j++){
      int y = p.y + j, e = reach(r, j); y += y < 0 ? N : y >= N ? -N : 0;
    uvec2 l = line(j, r);
      for(int i = -e; i <= e; i++){
        uvec4 q = texelFetch(G, ivec2(wx(p.x + i), y), 0);
        if(q.x != 0u) c += wt(l, i, j, r)*(q == g ? 2 : w);
      }
    }
    return c;
  }
  // ceil(a/st) = floor((a + st - 1)/st), here with a float reciprocal: a + st - 1 <= 452 and st <= 13, so the true quotient's
  // fraction is a multiple of 1/st, at most 12/13, and 1e-3 covers the rounding without reaching the next integer.
  int st = max(1, M(r)/32);
  float ist = 1./float(st);
  ivec4 lim = ivec4(uvec4(g.x & 511u, g.y & 511u, S0(g), g.w));
  for(int j = -r; j <= r; j++){
    int y = p.y + j, e = reach(r, j); y += y < 0 ? N : y >= N ? -N : 0;
    uvec2 l = line(j, r);
    for(int i = -e; i <= e; i++){
      uvec4 q = texelFetch(G, ivec2(wx(p.x + i), y), 0);
      if(q.x == 0u) continue;
      int d = 0;
      if(q != g){
#if (FAIR & 4) != 0
        d = steps(g, q);
#else
        vec4 n = floor(vec4(abs(ivec4(uvec4(q.x & 511u, q.y & 511u, S0(q), q.w)) - lim) + (st - 1))*ist + 1e-3);
        d = turned(g, q) + abs(int(q.x >> 9u) - r) + abs(int(q.y >> 9u) - 2 - w) + int(n.x + n.y + n.z + n.w);
#endif
      }
      c += wt(l, i, j, r)*(d <= kin ? 2 : w);
    }
  }
  return c;
}
#if (FAIR & 5) != 0
ivec4 resize(ivec4 x, int a, int b){return (2*x*b + a)/(2*a);}      // phase 2m: limits out of a cells as the same shares of b
#endif
uvec4 mutate(uvec4 g, uint h){
  int r = int(g.x >> 9u), b0 = int(g.x & 511u), b1 = int(g.y & 511u), w = int(g.y >> 9u) - 2, s0 = int(S0(g)), s1 = int(g.w);
  int gene = int(h % (HEAD == 1 ? 7u : 6u)), d = ((h >> 8u) & 1u) == 1u ? 1 : -1, st = max(1, M(r)/32);
  if(wid.x > 0 && gene == 2) gene = 1;               // a fixed-width window moves as a whole: b1 acts on b0, s1 on s0
  if(wid.y > 0 && gene == 4) gene = 3;
  if(gene == 0) r += d; else if(gene == 1) b0 += d*st; else if(gene == 2) b1 += d*st;
  else if(gene == 3) s0 += d*st; else if(gene == 4) s1 += d*st; else if(gene == 5) w += d;
#if HEAD
  int hd = int(g.z >> 12u);
  if(gene == 6) hd = hd == 0 ? 1 + int((h >> 17u) % 8u) : (h >> 20u) % 16u == 0u ? 0 : (hd - 1 + d + 8) % 8 + 1;
#else
  const int hd = 0;
#endif
  r = clamp(r, rng.x, rng.y);
#if (FAIR & 1) != 0
  int was = int(g.x >> 9u);
  if(r != was){ivec4 n = resize(ivec4(b0, b1, s0, s1), M(was), M(r)); b0 = n.x; b1 = n.y; s0 = n.z; s1 = n.w;}
#endif
  int m = M(r);
  b0 = max(clamp(b0, 0, m), 1); b1 = clamp(b1, 0, m); s0 = clamp(s0, 0, m); s1 = clamp(s1, 0, m);
  w = clamp(w, rng.z, rng.w);
  if(wid.x > 0){int wb = wid.x*m/256; b0 = min(b0, m - wb); b1 = b0 + wb;}
  if(wid.y > 0){int ws = wid.y*m/256; s0 = min(s0, m - ws); s1 = s0 + ws;}
  return uvec4(uint(b0 + 512*r), uint(b1 + 512*(w + 2)), uint(s0 + 4096*hd), uint(s1));
}
// d(g, q) <= kin: whether q is g's own kind, as g sees it (phase 2b)
bool own(uvec4 g, uvec4 q){
  if(g == q) return true;
  if(kin == 0) return false;
#if (FAIR & 4) != 0
  return steps(g, q) <= kin;
#endif
  int r = int(g.x >> 9u), st = max(1, M(r)/32);
  ivec4 n = (abs(ivec4(q.x & 511u, q.y & 511u, S0(q), q.w) - ivec4(g.x & 511u, g.y & 511u, S0(g), g.w)) + (st - 1))/st;
  return turned(g, q) + abs(int(q.x >> 9u) - r) + abs(int(q.y >> 9u) - int(g.y >> 9u)) + n.x + n.y + n.z + n.w <= kin;
}
// Reservoir pick over the live cells whose own neighbourhood holds p (p itself left out), rows from the bottom, cells left to right.
// k is the number of candidates (0: none, par stays zero).
// While every candidate so far has the same genome, which of them holds the pick does not matter, so the draws start
// at the first candidate that differs; from there on every candidate draws, exactly as the rule says.
// And while every live cell in the scanned square has one genome (uni), the candidates are exactly the live cells in that
// genome's own neighbourhood (if its radius is within the scan), so its weighted count is 2k and needs no second pass
// (with any kin, since a genome is at distance 0 from itself).
void pick(ivec2 p, uvec2 u, out uvec4 par, out uint k, out bool uni){
  uvec4 first = uvec4(0u), seen = uvec4(0u);
  bool mixed = false;
  par = uvec4(0u); k = 0u; uni = true;
#if (FAIR & 2) != 0
  uint t = 0u;            // phase 2m: the candidates' weights so far, 65536/M(r) each
#endif
  for(int j = -RS; j <= RS; j++){
    int y = p.y + j, a = row(j); y += y < 0 ? N : y >= N ? -N : 0;
    for(int i = -RS; i <= RS; i++){
      uvec4 q = texelFetch(G, ivec2(wx(p.x + i), y), 0);
      if(q.x == 0u || (i == 0 && j == 0)) continue;
      if(seen.x == 0u) seen = q; else if(q != seen) uni = false;
      if(inside(i, a, int(q.x >> 9u))){
        k++;
#if (FAIR & 2) != 0
        uint v = uint(65536/M(int(q.x >> 9u))); t += v;
#endif
        if(k == 1u) par = first = q;
        else if(mixed || q != first){
          mixed = true;
#if (FAIR & 2) != 0
          if(pcg(u.x ^ pcg(u.y ^ tab(k))) % t < v) par = q;
#else
          if(pcg(u.x ^ pcg(u.y ^ tab(k))) % k == 0u) par = q;
#endif
        }
      }
    }
  }
}
#ifdef TOUCH
// The local pass (PLAN.md, "Local settings, exact"): this program runs after the plain step, over the same source into the same target, with
// other settings, and leaves out every cell its field does not pick. All in whole numbers, so that every graphics card picks the same cells.
uniform int DA;                 // the chance everywhere, of 32768
uniform uint TF;                // rnd(x, y, gen, 512, 3) = pcg(x ^ pcg(y ^ TF))
${FIELD}
int chance(ivec2 p){
  int keep = 32768 - DA;
  for(int i = 0; i < DN; i++) keep = keep*(32768 - part(p, i)) >> 15;
  return 32768 - keep;
}
#endif
#if CLIM
// phase 2n: the climate, how much a birth here counts its neighbours for (4096: as they are)
uniform int CL;
uniform ivec2 CT;
int arch(int u){int q = u & 32767, v = q*(32768 - q) >> 13; return u < 32768 ? v : -v;}
int felt(int c){
  ivec2 p = 65536*ivec2(gl_FragCoord.xy)/N, u = ivec2(p.x + CT.x, p.y - CT.y) & 65535;
  return (c*(4096 + (CL*(arch(u.x) + arch(u.y)) >> 12)) + 2048) >> 12;
}
#else
int felt(int c){return c;}
#endif
#if HEAD
// phase 2p: the count for a birth of kind g at p, around the place behind it, without the cell in the middle there
int birth(ivec2 p, uvec4 g){
  ivec2 a = p + behind(p, g); a = ivec2(wx(a.x), wx(a.y));
  uvec4 q = texelFetch(G, a, 0);
  return count2(a, g) - (CW == 0 || q.x == 0u ? 0 : CW*(own(g, q) ? 2 : int(g.y >> 9u) - 2));
}
#endif
uvec4 child(uvec2 u, uvec4 par){                       // a newborn's genome
  return mu32 != 0u && pcg(u.x ^ pcg(u.y ^ tab(441u))) < mu32 ? mutate(par, pcg(u.x ^ pcg(u.y ^ tab(442u)))) : par;
}
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  uvec2 u = uvec2(p);
#ifdef TOUCH
  if(int(pcg(u.x ^ pcg(u.y ^ TF)) >> 17u) >= chance(p)) discard;
#endif
  uvec4 g = texelFetch(G, p, 0), ng = uvec4(0u);
  int age = int(texelFetch(A, p, 0).g*255. + .5);
  bool live = g.x != 0u, next = false;
  if(P < 256 && (pcg(u.x ^ pcg(u.y ^ tab(443u))) & 255u) >= uint(P)){   // skips this generation: keeps its state, ages
    o = vec4(live ? 1. : 0., float(min(age + 1, 255))/255., 0., 1.);
    og = g;
    return;
  }
  if(live){
    if((L == 0 || age + 1 < L) && air(p)){             // a cell at the end of its lifespan or without air dies whatever its count
      int c = count2(p, g) - 2*CW;                     // without itself
      next = holds(c, S0(g), g.w, int(g.x >> 9u));
    }
    if(next){
      ng = g;
      if(K > 0 && int(pcg(u.x ^ pcg(u.y ^ tab(444u))) & 255u) < K){      // challenged (phase 2g)
        uvec4 par; uint k; bool uni;
        pick(p, u, par, k, uni);
        if(k > 0u && !own(par, g)){
#if HEAD
          int c = birth(p, par);
#else
          int c = count2(p, par) - CW*(int(par.y >> 9u) - 2);               // without p, which counts w here
#endif
          if(holds(felt(c), par.x & 511u, par.y & 511u, int(par.x >> 9u))){ng = child(u, par); age = 0;}   // taken: its age becomes 1
        }
      }
    }
  } else {
    uvec4 par; uint k; bool uni;
    pick(p, u, par, k, uni);
    if(k > 0u){
#if HEAD
      int c = birth(p, par);
#else
      int c = PROF == 0 && uni && int(par.x >> 9u) <= RS ? 2*int(k) : count2(p, par);   // the centre is dead and adds nothing
#endif
      next = holds(felt(c), par.x & 511u, par.y & 511u, int(par.x >> 9u));
      if(next) ng = child(u, par);
    }
  }
  o = vec4(next ? 1. : 0., next == live ? float(min(age + 1, 255))/255. : 0., 0., 1.);
  og = ng;
}`;

// Sowing (PLAN.md, "Sowing, exact"): after the step, a cell that a drop picks becomes a newborn cell of the drop's genome, alive with the drop's
// chance, or dead. It reads no neighbours. Where several drops pick a cell, the last one has it.
const SOW = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
uniform sampler2D A;
uniform usampler2D G;
uniform int N;
uniform uint SF[${DROPS}];      // rnd(x, y, gen, 513 + i, 3) = pcg(x ^ pcg(y ^ SF[i])): whether drop i picks the cell
uniform uint FF;                // rnd(x, y, gen, 513, 4), the same way: whether a picked cell is alive
uniform uvec4 SG[${DROPS}];     // genomes
uniform int SA[${DROPS}];       // chance of being alive, of 32768; below 0: alive where a cell lived before the step
layout(location = 0) out vec4 o;
layout(location = 1) out uvec4 og;
${GLSL_COMMON}
${FIELD}
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  uvec2 u = uvec2(p);
  int k = -1;
  for(int i = 0; i < DN; i++) if(int(pcg(u.x ^ pcg(u.y ^ SF[i])) >> 17u) < part(p, i)) k = i;
  if(k < 0) discard;
  bool was = texelFetch(G, p, 0).x != 0u, live = SA[k] < 0 ? was : int(pcg(u.x ^ pcg(u.y ^ FF)) >> 17u) < SA[k];
  int age = live || was ? 0 : min(int(texelFetch(A, p, 0).g*255. + .5) + 1, 255);
  o = vec4(live ? 1. : 0., float(age)/255., 0., 1.);
  og = live ? SG[k] : uvec4(0u);
}`;

const TILES = 16;                // areas along each side of the grid whose light is kept calm
const CELL = `
// Colour of a genome, a fixed smooth function of it, so related genomes look alike (kept in step with gcol() in the script):
// hue from the centre of the birth range, then the survival range, radius and w; survival width sets saturation, survival centre lightness.
vec3 gcol(uvec4 g){
  float r = float(g.x >> 9u), m = float(M(int(r))), w = float(int(g.y >> 9u) - 2);
  float bc = .5*(float(g.x & 511u) + float(g.y & 511u))/m, sc = .5*(float(S0(g)) + float(g.w))/m, sw = (float(g.w) - float(S0(g)))/m;
  vec3 c = .5 + .5*cos(6.2832*(4.*bc + 2.*sc + .06*r + .16*w + vec3(0., -.3333, .3333)));
  c = mix(vec3(dot(c, vec3(.3, .55, .15))), c, .55 + .45*smoothstep(.04, .3, sw));
  return c*(.7 + .4*smoothstep(.1, .7, sc));
}
// Chosen colours. While a starting kind has one (KN > 0), a genome is drawn in the colour of the starting kinds it is nearest to, their hue
// turned by as much as gcol() turns it from them to it; a starting kind itself comes out exactly in its colour (kept in step with shade() in the script).
uniform int KN;
uniform vec4 KG[6];      // place(): birth centre, survival centre and width as shares, radius/10
uniform vec4 KC[6];      // colour, and the hue gcol() gives it
vec4 place(uvec4 g, out float hue){
  float r = float(g.x >> 9u), m = float(M(int(r)));
  vec4 q = vec4(.5*(float(g.x & 511u) + float(g.y & 511u))/m, .5*(float(S0(g)) + float(g.w))/m, (float(g.w) - float(S0(g)))/m, .1*r);
  hue = 4.*q.x + 2.*q.y + .06*r + .16*float(int(g.y >> 9u) - 2);
  return q;
}
vec3 shade(uvec4 g){
  if(KN == 0) return gcol(g);
  float h, t = 0.;
  vec4 q = place(g, h);
  vec3 c = vec3(0.);
  for(int i = 0; i < KN; i++){
    vec4 d = q - KG[i];
    float v = dot(d, d) + 1e-4, f = 1./(v*v*v), a = 6.2832*(h - KC[i].w);
    vec3 k = KC[i].rgb;
    c += f*(k*cos(a) + cross(vec3(.57735), k)*sin(a) + vec3((k.r + k.g + k.b)/3.*(1. - cos(a))));
    t += f;
  }
  return clamp(c/t, 0., 1.);
}
// The music (evo/music.js) turns the hues with the middle notes and makes them fuller or paler with the high ones; both 0 without it.
uniform float hue, full;
uniform vec4 fresh[8];   // blooms the music has just sown: middle, radius and how much they are drawn solid from the start
uniform int freshN;
uniform float fade;      // generations in which a cell gets two thirds of the way from transparent to solid; 0: the older picture
vec3 tinted(vec3 c){if(hue == 0. && full == 0.) return c; c = clamp(mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, 1. + full), 0., 1.); float a = 6.2832*hue, k = cos(a); return clamp(c*k + cross(vec3(.57735), c)*sin(a) + vec3((c.r + c.g + c.b)/3.*(1. - k)), 0., 1.);}
// A cell is born nearly transparent and becomes solid as it lives, so what lasts stands out and what comes and goes stays faint. A dead cell
// leaves a short grey trail. With fade 0 a newborn flashes toward white instead and a cell darkens as it ages.
vec3 cell(ivec2 p){
  p = (p % N + N) % N;
  vec2 c = texelFetch(A, p, 0).rg;
  float age = c.g*255.;
  if(two) return c.r < .5 ? vec3(0.) : shade(texelFetch(G, p, 0));
  if(c.r < .5) return vec3(.15, .16, .18)*exp(-age/9.);
  if(fade > 0.){
    float solid = 1. - .9*exp(-age/fade);
    for(int i = 0; i < freshN; i++){vec2 d = abs(vec2(p) - fresh[i].xy);solid = max(solid, fresh[i].w*(1. - smoothstep(.75, 1.1, length(min(d, float(N) - d))/fresh[i].z)));}
    return mix(vec3(.045, .048, .054), tinted(shade(texelFetch(G, p, 0))), solid);
  }
  return mix(tinted(shade(texelFetch(G, p, 0)))*mix(1., .55, smoothstep(10., 160., age)), vec3(1.), .4*(1. - smoothstep(0., 3., age)));
}
`;
// Large flashes are kept away from the eye: colours and pattern are drawn as they are, but the light of an area changes only over some
// tenths of a second. E holds, for each of TILES x TILES areas, the light it is drawn with (r) and the light its cells have now (g), of 65535.
// The first follows the second; a cell is drawn with the ratio of the two, blended between the areas around it.
const LIGHT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
uniform sampler2D A;
uniform usampler2D G, E;
uniform int N;
uniform bool two;
uniform vec3 follow;     // how far r goes toward g in this frame, up and down (1: all the way), and how much of b is forgotten
out uvec4 o;
${GLSL_COMMON}
${CELL}
void main(){
  ivec2 t = ivec2(gl_FragCoord.xy), a = t*N/${TILES}, b = (t + 1)*N/${TILES};
  int st = max(1, N/256);
  float l = 0., n = 0.;
  for(int y = a.y; y < b.y; y += st) for(int x = a.x; x < b.x; x += st){l += dot(pow(cell(ivec2(x, y)), vec3(2.2)), vec3(.2126, .7152, .0722));n += 1.;}
  l = l/max(n, 1.)*65535.;
  uvec4 e = texelFetch(E, t, 0);
  float was = float(e.r), stir = float(e.b)*(1. - follow.z);        // b: how lately the light of this area fell by a third at once. While it does so again and again, it rises slowly
  if(follow.y < 1. && l < .67*float(e.g)) stir = 65535.;
  o = uvec4(uint(mix(was, l, l > was ? follow.x*(1. - .93*stir/65535.) : follow.y) + .5), uint(l + .5), uint(stir + .5), 0u);
}`;

const SHOW = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
uniform sampler2D A;
uniform usampler2D G;
uniform int N;
uniform vec2 res, ctr;
uniform float zoom;      // device pixels per cell
uniform bool two;        // flat colours: no birth flash, darkening or trails
uniform usampler2D E;
const int TILES = ${TILES};
out vec4 o;
${GLSL_COMMON}
${CELL}
// how much brighter or darker the area around x (in cells) is drawn than its cells are, see LIGHT
float gain(vec2 x){
  vec2 q = x*float(TILES)/float(N) - .5, f = fract(q);
  ivec2 a = ivec2(floor(q));
  float g[4];
  for(int i = 0; i < 4; i++){
    uvec2 l = texelFetch(E, (a + ivec2(i & 1, i >> 1) + TILES) % TILES, 0).rg;
    g[i] = clamp(float(l.x)/max(float(l.y), 1.), .12, 2.);
  }
  return pow(mix(mix(g[0], g[1], f.x), mix(g[2], g[3], f.x), f.y), 1./2.2);
}
void main(){
  vec2 x = ctr + (gl_FragCoord.xy - .5*res)/zoom;
  vec3 col;
  if(x.x < 0. || x.y < 0. || x.x >= float(N) || x.y >= float(N)) col = vec3(.075, .085, .105);
  else if(zoom < 1.){
    // more than one cell per pixel: add up the nearest k x k so thin structures do not flicker out
    int k = clamp(int(ceil(1./zoom)), 2, 8);
    ivec2 s = ivec2(floor(x - .5*float(k - 1)));
    col = vec3(0.);
    for(int j = 0; j < k; j++) for(int i = 0; i < k; i++) col += cell(s + ivec2(i, j));
    col = min(vec3(1.), col*2./float(k*k));
  } else {
    col = cell(ivec2(floor(x)));
    vec2 f = fract(x)*zoom;
    if(min(f.x, f.y) < 1.) col = mix(col, col*.12 + .028*smoothstep(8., 16., zoom), smoothstep(3., 7., zoom));   // a gap between cells once they are large enough
  }
  if(!two && x.x >= 0. && x.y >= 0. && x.x < float(N) && x.y < float(N)) col = min(vec3(1.), col*gain(x));
  vec2 v = gl_FragCoord.xy/res - .5;
  o = vec4(col*(1. - .45*dot(v, v)), 1.);
}`;

const lines = () => Array.from({length: 121}, (_, k) => {const r = k / 11 | 0, j = k % 11, v = a => a <= 10 && r ? round(r, a, j) : 0, u = (from, n) => Array.from({length: n}, (_, a) => v(from + a)).reduce((s, x, a) => (s | x << 4 * a) >>> 0, 0);return `uvec2(${u(0, 8)}u, ${u(8, 3)}u)`});
function prog(fs, shape, prof, fair, clim, touch, head = +(meta.head > 0)) {
  fs = fs.replace('#version 300 es', `#version 300 es\n#define SHAPE ${shape}\n#define PROF ${prof}\n#define FAIR ${fair}\n#define CLIM ${clim}\n#define HEAD ${head}${touch ? '\n#define TOUCH' : ''}`).replace('TOTALS', totals(shape, prof).join(', ')).replace('LINETABLE', () => lines().join(', '));
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
    const sh = gl.createShader(t);
    gl.shaderSource(sh, s);gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    gl.attachShader(p, sh);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
    const name = gl.getActiveUniform(p, i).name;
    u[name.replace('[0]', '')] = gl.getUniformLocation(p, name);
  }
  return {p, u};
}
let two = false;                 // flat colours, for the film tools (__evo.flat)
gl.bindVertexArray(gl.createVertexArray());
gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
// The step and display programs for the shape and the weights in force, compiled when first used.
const built = [];
function programs() {
  const clim = +(meta.clim > 0), key = meta.shape + 2 * meta.prof + 8 * meta.fair + 64 * clim + 128 * (meta.head > 0);
  if (built[key]) return built[key];
  const b = {sim: prog(SIM, meta.shape, meta.prof, meta.fair, clim), show: prog(SHOW, meta.shape, meta.prof, 0, 0), light: prog(LIGHT, meta.shape, meta.prof, 0, 0)};
  for (const q of [b.sim, b.show, b.light]) {gl.useProgram(q.p);gl.uniform1i(q.u.N, N);gl.uniform1i(q.u.A, 0);gl.uniform1i(q.u.G, 1);if (q !== b.sim) gl.uniform1i(q.u.E, 2);else if (q.u.FT) {gl.uniform1i(q.u.FT, 3);gl.uniform1i(q.u.SL, 4)}}
  return built[key] = b;
}
// the step again, for the cells a field picks; compiled when first used
const builtTouch = [];
function touchProgram() {
  const clim = +(meta.clim > 0), key = meta.shape + 2 * meta.prof + 8 * meta.fair + 64 * clim + 128 * (meta.head > 0);
  if (builtTouch[key]) return builtTouch[key];
  const q = prog(SIM, meta.shape, meta.prof, meta.fair, clim, true);
  gl.useProgram(q.p);if (q.u.FT) {gl.uniform1i(q.u.FT, 3);gl.uniform1i(q.u.SL, 4)}gl.uniform1i(q.u.N, N);gl.uniform1i(q.u.A, 0);gl.uniform1i(q.u.G, 1);
  return builtTouch[key] = q;
}
function tex(format) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, 1, format, N, N);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
  return t;
}
function target() {
  const t = tex(gl.RG8), g = tex(gl.RGBA16UI), fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, g, 0);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  return {t, g, fbo};
}
let src = target(), dst = target();
function bindState() {
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D, src.g);
  gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D, src.t);
}

// ---- hash, as in PLAN.md: uint32 with wrap-around ----
function pcg(v) {
  const s = (Math.imul(v, 747796405) + 2891336453) >>> 0, t = Math.imul((s >>> ((s >>> 28) + 4)) ^ s, 277803737) >>> 0;
  return ((t >>> 22) ^ t) >>> 0;
}
const rnd = (seed, x, y, gen, k, salt) => pcg(x ^ pcg(y ^ pcg(gen ^ pcg(seed ^ pcg((k * 8 + salt) >>> 0)))));

// ---- genomes ----
// A genome is {r, b0, b1, s0, s1, w}. Text form: R5,B34..45,S33..57,W-1 (outer totalistic, the centre never counts; W omitted means 2,
// a neighbour of another genome counts in full). Named rules from Golly's Larger than Life list, converted from M1 where needed;
// the number is the density of the starting soup.
const PRESETS = [
  ['Life', 'R1,B3..3,S2..3', .35], ['Bosco', 'R5,B34..45,S33..57', .5], ['Majority', 'R4,B41..80,S40..80', .5],
  ['Majorly', 'R7,B113..225,S112..224', .5], ['Waffle', 'R7,B75..170,S99..199', .5], ['Globe', 'R8,B74..252,S163..223', .5],
  ['Bugsmovie', 'R10,B123..170,S122..211', .5],
];
const size = (r, shape = meta.shape) => shape ? DISC[r] : (2 * r + 1) ** 2 - 1;       // M(r)
const lim = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(+v) || 0));
// a valid genome (fits the packing); with meta, also inside the meta-rules' radius and w ranges
function fit({r, b0, b1, s0, s1, w = 2, h = 0, c}, m) {
  r = lim(r, m ? m.rlo : 1, m ? m.rhi : RMAX);
  const k = size(r);
  const q = {r, b0: lim(b0, 1, k), b1: lim(b1, 0, k), s0: lim(s0, 0, k), s1: lim(s1, 0, k), w: lim(w, m ? m.wlo : -2, m ? m.whi : 2), h: m && !m.head ? 0 : lim(h, 0, 8), ...(c && {c})};
  if (m?.bw) {const wb = Math.floor(m.bw * k / 256);q.b0 = Math.min(q.b0, k - wb);q.b1 = q.b0 + wb}   // phase 2f: fixed window widths
  if (m?.sw) {const ws = Math.floor(m.sw * k / 256);q.s0 = Math.min(q.s0, k - ws);q.s1 = q.s0 + ws}
  return q;
}
// Reads R5,B34..45,S33..57,W-1 and Golly's forms (R5,C0,M1,S34..58,B34..45,NM, or with '-' for '..'). M1 counts a live centre, so its survival limits drop by one.
const parseRule = t => {const q = readRule(t);return q && fit(q)};
function readRule(t) {
  t = String(t);
  const g = k => new RegExp(k + '(\\d+)(?:\\.\\.|-)(\\d+)', 'i').exec(t), r = /R(\d+)/i.exec(t), b = g('B'), s = g('S'), w = /(?:^|,)W(-?\d+)/i.exec(t), h = /(?:^|,)H(\d)/i.exec(t);
  if (!r || !b || !s) return null;
  const m1 = /M1/i.test(t) ? 1 : 0;
  return {r: +r[1], b0: +b[1], b1: +b[2], s0: s[1] - m1, s1: s[2] - m1, w: w ? +w[1] : 2, h: h ? +h[1] : 0};
}
const ruleText = q => `R${q.r},B${q.b0}..${q.b1},S${q.s0}..${q.s1}`;
const gText = q => ruleText(q) + `,W${q.w}` + (q.h ? `,H${q.h}` : '');
const pack = q => [q.b0 + 512 * q.r, q.b1 + 512 * (q.w + 2), q.s0 + 4096 * (q.h || 0), q.s1];
const unpack = ([X, Y, Z, W]) => ({r: X >> 9, b0: X & 511, b1: Y & 511, s0: Z & 511, s1: W, w: (Y >> 9) - 2, h: Z >> 12});
// the same colour as gcol() in the display shader, as [red, green, blue] to 255 and as a CSS colour
// <colour>
function gcolor(q) {
  const m = size(q.r), bc = (q.b0 + q.b1) / 2 / m, sc = (q.s0 + q.s1) / 2 / m, sw = (q.s1 - q.s0) / m, ss = (a, b, x) => {const t = Math.max(0, Math.min(1, (x - a) / (b - a)));return t * t * (3 - 2 * t)};
  const h = 4 * bc + 2 * sc + .06 * q.r + .16 * q.w;
  let c = [0, -1 / 3, 1 / 3].map(o => .5 + .5 * Math.cos(2 * Math.PI * (h + o)));
  const grey = .3 * c[0] + .55 * c[1] + .15 * c[2], k = .55 + .45 * ss(.04, .3, sw), v = .7 + .4 * ss(.1, .7, sc);
  return c.map(x => Math.round(255 * Math.min(1, (grey + (x - grey) * k) * v)));
}
// </colour>
// a starting kind's own colour (q.c, '#rrggbb', if one was chosen), and the colour any genome is drawn in, as shade() in the shader
const hex = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join(''), rgb = t => [1, 3, 5].map(i => parseInt(t.slice(i, i + 2), 16));
const ownColour = q => q.c ? rgb(q.c) : gcolor(q);
function place(q) {const m = size(q.r), b = (q.b0 + q.b1) / 2 / m, s = (q.s0 + q.s1) / 2 / m;return {at: [b, s, (q.s1 - q.s0) / m, q.r / 10], hue: 4 * b + 2 * s + .06 * q.r + .16 * q.w}}
function shade(g) {
  if (!species.some(q => q.c)) return gcolor(g);
  const {at, hue} = place(g), sum = [0, 0, 0];let t = 0;
  for (const q of species) {
    const p = place(q), v = p.at.reduce((s, x, i) => s + (x - at[i]) ** 2, 1e-4), f = v ** -3, a = 2 * Math.PI * (hue - p.hue), k = ownColour(q), c = Math.cos(a), n = Math.sin(a) / Math.sqrt(3), grey = (k[0] + k[1] + k[2]) / 3 * (1 - c);
    [k[2] - k[1], k[0] - k[2], k[1] - k[0]].forEach((x, i) => {sum[i] += f * (k[i] * c + x * n + grey)});t += f;
  }
  return sum.map(x => Math.round(Math.max(0, Math.min(255, x / t))));
}
// the two programs that draw get the chosen colours
function colours(u) {
  const on = species.some(q => q.c), G = new Float32Array(24), C = new Float32Array(24);
  if (on) species.forEach((q, i) => {const p = place(q);G.set(p.at, 4 * i);C.set([...ownColour(q).map(v => v / 255), p.hue], 4 * i)});
  gl.uniform1i(u.KN, on ? species.length : 0);if (on) {gl.uniform4fv(u.KG, G);gl.uniform4fv(u.KC, C)}
}
// Gives a kind a colour unlike those of the others, if its own is close to one of them.
function distinct(q, others) {
  const seen = others.map(ownColour), far = c => Math.min(1e9, ...seen.map(s => Math.hypot(...s.map((v, i) => v - c[i]))));
  if (far(gcolor(q)) >= 150) return q;
  const list = Array.from({length: 24}, (_, i) => [0, 1, 2].map(k => {const x = Math.cos(2 * Math.PI * (i / 12 - k / 3));return Math.round(255 * Math.max(.08, Math.min(1, i < 12 ? .5 + .62 * x : .72 + .3 * x)))}));
  return {...q, c: hex(list.reduce((a, b) => far(b) > far(a) ? b : a))};
}

// ---- meta-rules and the world's starting settings ----
const meta = {seed: 1, mu32: 0, rlo: 1, rhi: RMAX, wlo: -2, whi: 2, kin: 0, L: 0, D: 0, P: 256, bw: 0, sw: 0, K: 0, shape: 0, prof: 0, fair: 0, clim: 0, year: 0, head: 0};
const DEFAULT = ['R5,B31..45,S30..57,W0', 'R3,B11..17,S8..18,W0'];   // they coexist: the first holds about 90% of the grid, the second keeps moving pockets
let species = DEFAULT.map(parseRule), start = {density: .5, layout: 'patches'};
function setMeta(o = {}) {
  if (o.seed !== undefined) meta.seed = (+o.seed >>> 0);
  if (o.mu !== undefined) o.mu32 = Math.round(Math.max(0, Math.min(1, +o.mu)) * 2 ** 32);
  if (o.mu32 !== undefined) meta.mu32 = Math.max(0, Math.min(2 ** 32 - 1, Math.round(+o.mu32) || 0));
  if (o.rlo !== undefined) meta.rlo = lim(o.rlo, 1, RMAX);
  if (o.rhi !== undefined) meta.rhi = lim(o.rhi, 1, RMAX);
  if (meta.rlo > meta.rhi) o.rhi !== undefined ? meta.rlo = meta.rhi : meta.rhi = meta.rlo;
  if (o.wlo !== undefined) meta.wlo = lim(o.wlo, -2, 2);
  if (o.whi !== undefined) meta.whi = lim(o.whi, -2, 2);
  if (meta.wlo > meta.whi) o.whi !== undefined ? meta.wlo = meta.whi : meta.whi = meta.wlo;
  if (o.kin !== undefined) meta.kin = lim(o.kin, 0, 15);
  if (o.L !== undefined) meta.L = lim(o.L, 0, 255);
  if (o.D !== undefined) meta.D = lim(o.D, 0, 20);
  if (o.P !== undefined) meta.P = lim(o.P, 1, 256);
  if (o.bw !== undefined) meta.bw = lim(o.bw, 0, 255);
  if (o.K !== undefined) meta.K = lim(o.K, 0, 256);
  if (o.sw !== undefined) meta.sw = lim(o.sw, 0, 255);
  if (o.shape !== undefined) meta.shape = lim(o.shape, 0, 1);
  if (o.prof !== undefined) meta.prof = lim(o.prof, 0, 3);
  if (o.fair !== undefined) meta.fair = lim(o.fair, 0, 7);
  if (o.clim !== undefined) meta.clim = lim(o.clim, 0, 128);
  if (o.year !== undefined) meta.year = lim(o.year, 0, 1e7);
  if (o.head !== undefined) meta.head = lim(o.head, 0, 16);
  showWorld();
}

// ---- world ----
let gen = 0, paused = false;
// Largest radius a genome on the grid can have. The parent scan only needs to reach that far, so it runs to min(rhi, rcap):
// no cell further away can be a candidate, and the order of those that can is unchanged.
let rcap = 1;
// Writes a block of cells: alive (0/1 per cell) and genomes (4 per cell, ignored where dead). ages: one per cell for live cells, or
// true for age 0 (they flash); otherwise 255. Dead cells get 255 (no trail).
function upload(x0, y0, w, h, alive, genomes, ages) {
  const a = new Uint8Array(w * h * 2), g = new Uint16Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    a[2 * i] = alive[i] ? 255 : 0;a[2 * i + 1] = !alive[i] ? 255 : ages === true ? 0 : ages ? ages[i] : 255;
    if (alive[i]) for (let c = 0; c < 4; c++) g[4 * i + c] = genomes[4 * i + c];
  }
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, src.t);gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, gl.RG, gl.UNSIGNED_BYTE, a);
  gl.bindTexture(gl.TEXTURE_2D, src.g);gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, gl.RGBA_INTEGER, gl.UNSIGNED_SHORT, g);
  stir();
}
const genomeOf = q => Array.isArray(q) || ArrayBuffer.isView(q) ? fit(unpack(q)) : typeof q === 'string' ? parseRule(q) : q ? fit(q) : null;
// Starts a world, deterministic from the seed: live cells where rnd(x, y, 0, 0, 3) < density·2³². 'patches' gives each species the
// Voronoi regions of `points` seeded points (default three per species, dealt in turn); 'mixed' picks a species per cell with rnd(x, y, 0, 0, 4).
// Salts 3 to 6 keep these draws apart from the update's (0 to 2). With a lifespan L, live cells start at age rnd(x, y, 0, 0, 7) mod L,
// so the soup does not die all at once; without one at 255 (no birth flash). Sets the seed meta-rule; options left out keep their values.
function seedWorld(o = {}) {
  if (o.seed !== undefined) meta.seed = +o.seed >>> 0;
  if (o.species) {const s = o.species.map(genomeOf).filter(Boolean);if (s.length) species = s}
  species = species.map(q => fit(q, meta));
  if (o.density !== undefined) start.density = Math.max(0, Math.min(1, +o.density || 0));
  if (o.layout === 'patches' || o.layout === 'mixed') start.layout = o.layout;
  const S = species.length, seed = meta.seed, cut = Math.round(start.density * 2 ** 32), P = Math.max(S, o.points | 0 || 3 * S);
  const packs = species.map(pack), px = [], py = [];
  for (let m = 0; m < P; m++) {px.push(rnd(seed, m, 0, 0, 0, 5) % N);py.push(rnd(seed, m, 0, 0, 0, 6) % N)}
  const alive = new Uint8Array(N * N), genomes = new Uint16Array(4 * N * N), ages = new Uint8Array(N * N).fill(255);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    if (rnd(seed, x, y, 0, 0, 3) >= cut) continue;
    let s = 0;
    if (start.layout === 'mixed') s = rnd(seed, x, y, 0, 0, 4) % S;
    else {
      let best = Infinity;
      for (let m = 0; m < P; m++) {
        const dx = Math.min(Math.abs(x - px[m]), N - Math.abs(x - px[m])), dy = Math.min(Math.abs(y - py[m]), N - Math.abs(y - py[m])), d = dx * dx + dy * dy;
        if (d < best) {best = d;s = m % S}
      }
    }
    alive[i] = 1;genomes.set(packs[s], 4 * i);
    if (meta.L) ages[i] = rnd(seed, x, y, 0, 0, 7) % meta.L;
  }
  upload(0, 0, N, N, alive, genomes, ages);fromSeed = true;
  rcap = Math.max(...species.map(q => q.r));
  gen = 0;hist.length = 0;censusReset(species.map(pack));if (glass) glass.t = glass.owed = 0;
  showWorld();
}
// start: a density of random cells (a new seed), or null for an empty grid
function reset(d = start.density) {
  if (d === null) {upload(0, 0, N, N, new Uint8Array(N * N), new Uint16Array(4 * N * N));gen = 0;hist.length = 0;rcap = 1;censusReset([]);return}
  seedWorld({seed: (Math.random() * 2 ** 32) >>> 0, density: d});
}
// Writes live cells given as rows of 'O' (live) and anything else (dead), top row first, centred on a cell, all with one genome
// (rule text, {r, b0, b1, s0, s1, w}, or the four packed channels; default the first species). Used by the test tools.
function put(wx, wy, rows, genome) {
  let q = genomeOf(genome) || species[0];
  if (meta.bw || meta.sw) q = fit(q, meta);          // phase 2f: put fits the widths (with bw = sw = 0 it writes the genome as given)
  const p = pack(q);
  const h = rows.length, w = Math.max(...rows.map(r => r.length)), alive = new Uint8Array(w * h), genomes = new Uint16Array(4 * w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const o = j * w + i;                 // texture rows run upward
    alive[o] = rows[h - 1 - j][i] === 'O' ? 1 : 0;genomes.set(p, 4 * o);
  }
  upload(Math.min(N - w, Math.max(0, Math.round(wx - w / 2))), Math.min(N - h, Math.max(0, Math.round(wy - h / 2))), w, h, alive, genomes, true);
  rcap = Math.max(rcap, q.r);
}
// Phase 1: one rule for every cell. Gives every live cell that genome and leaves the cells where they are.
function setRule(q) {
  if (!q) return showWorld();
  q = fit(q, meta);
  if (species.length === 1 && gText(q) === gText(species[0])) return showWorld();
  species = [q];
  count();
  const genomes = new Uint16Array(4 * N * N), p = pack(q), alive = Uint8Array.from(px, v => v & 1);
  for (let i = 0; i < N * N; i++) genomes.set(p, 4 * i);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, src.g);gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, N, gl.RGBA_INTEGER, gl.UNSIGNED_SHORT, genomes.map((v, i) => alive[i >> 2] ? v : 0));
  rcap = q.r;stir();showWorld();
}
const inner = new Uint32Array(448), T = new Uint32Array(448);     // 445 used, rounded up to whole uvec4s
let innerSeed = -1;
function table(g) {
  if (innerSeed !== meta.seed) {
    innerSeed = meta.seed;
    for (let k = 0; k <= KMAX; k++) inner[k] = pcg((meta.seed ^ pcg(k * 8)) >>> 0);
    inner[441] = pcg((meta.seed ^ pcg(1)) >>> 0);inner[442] = pcg((meta.seed ^ pcg(2)) >>> 0);inner[443] = pcg((meta.seed ^ pcg(11)) >>> 0);inner[444] = pcg((meta.seed ^ pcg(19)) >>> 0);
  }
  for (let k = 0; k < 445; k++) T[k] = pcg((g ^ inner[k]) >>> 0);
}
// the settings in force, for one of the two programs
function settings(u) {
  gl.uniform1i(u.RS, Math.min(meta.rhi, rcap));
  gl.uniform4i(u.rng, meta.rlo, meta.rhi, meta.wlo, meta.whi);
  gl.uniform1ui(u.mu32, meta.mu32);
  gl.uniform1i(u.kin, meta.kin);
  gl.uniform1i(u.L, meta.L);
  gl.uniform1i(u.D, meta.D);
  gl.uniform1i(u.P, meta.P);
  gl.uniform2i(u.wid, meta.bw, meta.sw);
  gl.uniform1i(u.K, meta.K);
}
// phase 2n: how far the climate has gone around, along x and along y
const round32 = g => g - g % 32, turn = (Y, g = gen) => Y ? Math.floor(g % Y * 65536 / Y) : 0;
// how far along x and along y; phase 2p: they start from the seed, rnd(0, 0, 0, 1, 1)
function turns(g) {const o = pcg(pcg(pcg(pcg((meta.seed ^ pcg(9)) >>> 0))));return [turn(meta.year, g) + o % 65536 & 65535, turn(Math.floor(meta.year * 207 / 128), g) + Math.floor(o / 65536) & 65535]}
function climate(u) {if (u.CT) {gl.uniform1i(u.CL, meta.clim);gl.uniform2i(u.CT, ...turns(gen))}}
// phase 2p: the two small tables of behind() in the shader. Which way the climate gets richer is worked out anew every 32 generations.
const tables = [0, 1].map(k => {
  const t = gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D, t);
  k ? gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8UI, N, N) : gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8I, 32, 99);
  for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.NEAREST);
  return t;
});
let tabled = [];
function headings() {
  if (!meta.head) return;
  const [t1, t2] = turns(round32(gen));
  gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D, tables[1]);
  if (tabled[1] !== t1 + ',' + t2) {
    tabled[1] = t1 + ',' + t2;
    const rise = u => u < 32768 ? 16384 - u : u - 49152, a = new Uint8Array(N * N), X = Float64Array.from({length: N}, (_, x) => rise(Math.floor(65536 * x / N) + t1 & 65535));
    for (let y = 0; y < N; y++) {const v = rise(Math.floor(65536 * y / N) - t2 & 65535);for (let x = 0; x < N; x++) a[y * N + x] = v === 0 && X[x] === 0 ? 0 : Math.floor(Math.atan2(v, X[x]) * 16 / Math.PI + 32.5) & 31}
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, N, gl.RED_INTEGER, gl.UNSIGNED_BYTE, a);
  }
  gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D, tables[0]);
  if (tabled[0] !== meta.head) {
    tabled[0] = meta.head;
    const a = new Int8Array(2 * 32 * 99), near = v => Math.sign(v) * Math.round(Math.abs(v));
    for (let h = 1; h < 9; h++) for (let r = 1; r <= RMAX; r++) for (let d = 0; d < 32; d++) {
      const v = 2 * Math.PI * (d + 4 * (h - 1)) / 32, u = meta.head * r / 16;a.set([-near(Math.cos(v) * u), -near(Math.sin(v) * u)], 2 * ((11 * h + r) * 32 + d));
    }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 32, 99, gl.RG_INTEGER, gl.BYTE, a);
  }
  gl.activeTexture(gl.TEXTURE0);
}
// touch: other settings for some of the cells (play() below); without it, or while its field is empty, there is one pass and nothing else.
function step(n, touch) {
  if (n <= 0) return;
  const own = {...meta}, there = touch && {...meta, ...touch.set};
  if (meta.mu32) rcap = Math.max(rcap, meta.rhi);       // mutation can raise a radius up to rhi
  if (there?.mu32) rcap = Math.max(rcap, there.rhi);
  const {sim} = programs();let local = null;
  gl.useProgram(sim.p);
  gl.viewport(0, 0, N, N);
  settings(sim.u);
  for (let i = 0; i < n; i++) {
    const s = touch && field(touch, gen, N, true);
    if (s && s.n && settle(s.used)) {gl.useProgram(sim.p);settings(sim.u);local = null}       // a larger radius on the grid from now on
    table(gen >>> 0);gl.uniform4uiv(sim.u.T, T);climate(sim.u);headings();
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
    bindState();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const f = touch && field(touch, gen, N);
    if (f && (f.all || f.n)) {
      if (local) gl.useProgram(local.p);
      else {Object.assign(meta, there);local = touchProgram();gl.useProgram(local.p);settings(local.u);Object.assign(meta, own)}
      const u = local.u;
      gl.uniform4uiv(u.T, T);climate(u);gl.uniform1ui(u.TF, pcg((gen ^ pcg((meta.seed ^ pcg(4099)) >>> 0)) >>> 0));       // 4099 = 8·512 + 3
      gl.uniform1i(u.DA, f.all);gl.uniform1i(u.DN, f.n);gl.uniform4iv(u.DR, f.ring);gl.uniform2iv(u.DP, f.peak);
      const parts = f.all ? null : boxes(f, N);
      if (!parts) gl.drawArrays(gl.TRIANGLES, 0, 3);
      else {gl.enable(gl.SCISSOR_TEST);for (const b of parts) {gl.scissor(...b);gl.drawArrays(gl.TRIANGLES, 0, 3)}gl.disable(gl.SCISSOR_TEST)}
      gl.useProgram(sim.p);
    }
    if (s && s.n) {sow(s);gl.useProgram(sim.p)}
    [src, dst] = [dst, src];
    gen++;
  }
}
// draws the cells the field s sows, over the step just made; compiled when first used
let sower = null;
function sow(s) {
  if (!sower) {sower = prog(SOW, 0, 0, 0, 0, false, 0);gl.useProgram(sower.p);gl.uniform1i(sower.u.N, N);gl.uniform1i(sower.u.A, 0);gl.uniform1i(sower.u.G, 1)}
  const u = sower.u, tag = (k, salt) => pcg((gen ^ pcg((meta.seed ^ pcg(8 * k + salt)) >>> 0)) >>> 0), G = new Uint32Array(4 * DROPS), A = new Int32Array(DROPS);
  s.used.forEach((d, i) => {G.set(pack(fit(unpack(d.sow.genome), meta)), 4 * i);A[i] = d.sow.fill > 0 ? Math.round(32768 * Math.min(1, d.sow.fill)) : -1});
  gl.useProgram(sower.p);
  gl.uniform1i(u.DN, s.n);gl.uniform4iv(u.DR, s.ring);gl.uniform2iv(u.DP, s.peak);
  gl.uniform1uiv(u.SF, Uint32Array.from({length: DROPS}, (_, i) => tag(513 + i, 3)));gl.uniform1ui(u.FF, tag(513, 4));gl.uniform4uiv(u.SG, G);gl.uniform1iv(u.SA, A);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
// <stranger>
// The genome a drop sows, chosen by what lives around it. wish: {r, turn} for a stranger with neighbourhood radius r, or {kin, r, turn} for the
// most common genome there, its radius one step nearer to r (limits as the same shares) and its limits moved by `kin` mutation notches. here: [[genome, cells], ...], most common first; colour(genome): its [red, green, blue].
// Of the candidates the first is the one whose colour is furthest from the residents', the second the furthest from those and the first, and so on;
// `turn` takes the first, second or third, so that drops that follow each other differ. The same world and wish give the same genome.
// None is born from fewer neighbours (as a share) than the most common genome there: a stranger that is sweeps the grid within a second.
const BORN = [.12, .2, .28, .36, .44], LIVES = [[.15, .5], [.24, .48], [.3, .58]];         // birth from, survival from and to, as shares of M(r)
function stranger({r, kin = 0, turn = 0}, here, colour) {
  let list = [];
  if (kin > 0 && here.length) {
    const h0 = here[0][0], to = Math.max(meta.rlo, Math.min(meta.rhi, h0.r + Math.sign((r || h0.r) - h0.r))), part = size(to) / size(h0.r);
    const g = {...h0, r: to, b0: h0.b0 * part, b1: h0.b1 * part, s0: h0.s0 * part, s1: h0.s1 * part}, st = Math.max(1, Math.floor(size(to) / 32)), a = kin * st, h = Math.ceil(kin / 2) * st;
    list = [[a, 0, 0], [-a, 0, 0], [0, h, h], [0, -h, -h], [h, -h, 0], [-h, h, 0]].map(([b, s, t]) => ({...g, b0: g.b0 + b, b1: g.b1 + b, s0: g.s0 + s, s1: g.s1 + t}));
  } else {
    const m = size(r = Math.max(meta.rlo, Math.min(meta.rhi, Math.round(r || 4))));
    list = BORN.flatMap(b => LIVES.map(([s, t]) => ({r, b0: b * m, b1: (b + .18) * m, s0: s * m, s1: t * m, w: Math.max(meta.wlo, Math.min(meta.whi, -1))})));
  }
  const from = q => q.b0 / size(q.r), least = here.length ? from(here[0][0]) - .02 : 0, fits = list.map(q => fit(q, meta)), calm = fits.filter(q => from(q) >= least);
  list = calm.length ? calm : [...fits].sort((a, b) => from(b) - from(a)).slice(0, 3);
  const all = here.reduce((s, h) => s + h[1], 0), seen = here.filter((h, i) => !i || h[1] > .1 * all).map(h => colour(h[0]));
  const far = q => {const c = colour(q);return Math.min(1e9, ...seen.map(s => Math.hypot(s[0] - c[0], s[1] - c[1], s[2] - c[2])))};
  for (let k = turn % 3; ; k--) {
    const best = list.reduce((a, b) => far(b) > far(a) ? b : a);
    if (k <= 0) return best;
    seen.push(colour(best));
  }
}
// </stranger>
// Gives the drops about to sow the genome they sow (d.sow.genome, four channels), if they have none, and makes room for its radius in the parent
// scan (true when that grew). It reads a small square of the grid back, in the first generation in which the drop sows: that generation decides,
// however the generations are cut into frames, so a replay that has to choose again chooses the same.
function settle(sowing) {
  const was = rcap;
  for (const d of sowing) {
    if (!d.sow.genome) {
      const R = Math.min(N, Math.max(8, Math.ceil(d.width))), w = Math.min(N, 2 * R + 1), at = v => Math.max(0, Math.min(N - w, (Math.round(v) % N + N) % N - R)), b = new Uint32Array(4 * w * w), n = new Map();
      gl.bindFramebuffer(gl.FRAMEBUFFER, src.fbo);gl.readBuffer(gl.COLOR_ATTACHMENT1);
      gl.readPixels(at(d.x), at(d.y), w, w, gl.RGBA_INTEGER, gl.UNSIGNED_INT, b);gl.readBuffer(gl.COLOR_ATTACHMENT0);
      for (let i = 0; i < b.length; i += 4) if (b[i]) {const k = b.slice(i, i + 4).join();n.set(k, (n.get(k) || 0) + 1)}
      d.sow.genome = pack(stranger(d.sow, [...n].sort((x, y) => y[1] - x[1]).slice(0, 8).map(([k, c]) => [unpack(k.split(',')), c]), shade));
    }
    rcap = Math.max(rcap, fit(unpack(d.sow.genome), meta).r);
  }
  return rcap > was;
}
// <field>
// The field of a touch in generation g, as the shader takes it. A drop is {x, y, born, strength, width, speed, reach}: a ring that leaves
// (x, y) in generation `born`, runs `speed` cells a generation, is 2·width cells wide, has the chance `strength` in its middle and fades evenly
// to nothing at `reach` cells. With speed 0 it is a spot of radius `width` that fades over `life` generations instead.
// `edge` cells inside its sides the chance has risen to its full height (left out: in the middle). sown: the drops that sow, or the others.
function field(touch, g, N, sown = false) {
  const unit = v => Math.max(0, Math.min(1, +v || 0)), wrap = v => ((Math.round(v) % N) + N) % N;
  const ring = new Int32Array(4 * DROPS), peak = new Int32Array(2 * DROPS), used = [];
  for (const d of touch.drops || []) {
    if (!!d.sow !== sown) continue;
    const age = g - d.born, life = d.speed > 0 ? d.reach / d.speed : d.life;
    if (!(age >= 0 && age < life)) continue;
    const c = Math.round(32768 * unit(d.strength) * (1 - age / life)), n = used.length;
    if (!c || n === DROPS) continue;
    const w = Math.max(1, Math.round(16 * d.width));
    ring.set([wrap(d.x), wrap(d.y), Math.round(16 * (d.speed || 0) * age), w], 4 * n);
    peak.set([c, Math.max(1, Math.min(w, Math.round(16 * (d.edge ?? d.width))))], 2 * n);
    used.push(d);
  }
  return {n: used.length, all: sown ? 0 : Math.round(32768 * unit(touch.all)), ring, peak, used};
}
// The rectangles [x, y, w, h] that hold every cell a drop of the field can pick, cut where they cross the grid's edge; null: the whole grid is
// no more work. A cell in two of them is worked out twice, from the same state, with the same result.
function boxes(f, N) {
  const out = [];let area = 0;
  const cut = (c, h) => 2 * h + 1 >= N ? [[0, N]] : c - h < 0 ? [[c - h + N, h - c], [0, c + h + 1]] : c + h >= N ? [[c - h, N - c + h], [0, c + h + 1 - N]] : [[c - h, 2 * h + 1]];
  for (let i = 0; i < f.n; i++) {
    const h = Math.ceil((f.ring[4 * i + 2] + f.ring[4 * i + 3]) / 16) + 1;
    for (const [x, w] of cut(f.ring[4 * i], h)) for (const [y, v] of cut(f.ring[4 * i + 1], h)) {out.push([x, y, w, v]);area += w * v}
  }
  return area < N * N ? out : null;
}
// </field>
const gbuf = new Uint32Array(4 * N * N);
function readGenomes() {
  gl.bindFramebuffer(gl.FRAMEBUFFER, src.fbo);
  gl.readBuffer(gl.COLOR_ATTACHMENT1);
  gl.readPixels(0, 0, N, N, gl.RGBA_INTEGER, gl.UNSIGNED_INT, gbuf);
  gl.readBuffer(gl.COLOR_ATTACHMENT0);
  return gbuf;
}
function state() {
  count();readGenomes();
  return {N, gen, meta: {...meta}, alive: Array.from(px, v => v & 1), age: Array.from(px, v => v >> 8 & 255), genome: Array.from(gbuf)};
}

// ---- camera: centre in cells, zoom in device pixels per cell. The grid is drawn once: past its edges there is only the backdrop. ----
let cx = N / 2, cy = N / 2, zoom = 1, dpr = 1, W = 1, H = 1;
const home = () => Math.max(Math.max(W, H) / N, 3 * dpr);
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr), first = W === 1;
  if (w === W && h === H) return;
  const k = first ? 1 : Math.max(w, h) / Math.max(W, H);
  W = canvas.width = w;H = canvas.height = h;
  zoom = first ? home() : zclamp(zoom * k);hold();
}
// Zooming out stops where the grid covers SMALLEST of the screen's area (or, on a very long screen, spans its shorter side).
const SMALLEST = .3, zmin = () => Math.min(Math.sqrt(SMALLEST * W * H), W, H) / N, zclamp = z => Math.min(Math.max(48 * dpr, zmin()), Math.max(zmin(), z));
function zoomAt(px, py, k) {
  const ox = px * dpr - W / 2, oy = H / 2 - py * dpr, z = zclamp(zoom * k);
  cx += ox / zoom - ox / z;cy += oy / zoom - oy / z;zoom = z;hold();
}
// Along each axis: a grid longer than the screen always fills it, a shorter one stays wholly on it.
const within = (c, px) => {const h = px / 2 / zoom;return Math.max(Math.min(h, N - h), Math.min(Math.max(h, N - h), c))};
function hold() {cx = within(cx, W);cy = within(cy, H)}
const pan = (dx, dy) => {cx -= dx * dpr / zoom;cy += dy * dpr / zoom;hold()};
// ---- mirrors ----
// Another way to draw the same cells; the world does not know of it. Related cells that touch form a body, and every body is a mirror: it shows
// the whole picture, itself included, turned, zoomed and folded into arms around the place where the body was founded. A body founded on the
// ground of another inherits its mirror, a little changed. BODY says which cell belongs to which body (F: genome of the founder; C: place, time
// of founding, number; K: turn, zoom, arms + brightness, tint), GLASS draws the next picture from the last, SEE puts it on the screen.
// What the music does here: bass zooms, the middle turns, treble sharpens, and where a beat sows a bloom it founds a mirror.
const MS = `
uint pc(uint v){uint s = v*747796405u + 2891336453u, t = ((s >> ((s >> 28u) + 4u)) ^ s)*277803737u; return (t >> 22u) ^ t;}
uint sd; float rnd(){sd = pc(sd); return float(sd >> 8u)/16777216.;}
vec2 fold(vec2 d){return d - float(N)*round(d/float(N));}
vec2 cam(vec4 c, vec4 k, vec2 p, vec2 sway){            // where the mirror of a body shows place p from; in cells
  vec2 d = fold(p - c.xy); float m = floor(k.z), t = k.x + sway.y;
  if(m > 1.){float w = 6.2831853/m, f = atan(d.y, d.x) - k.x*3., g = abs(mod(f, w) - .5*w) + k.x*3.; d = length(d)*vec2(cos(g), sin(g));}
  float a = cos(t), b = sin(t); return c.xy + mat2(a, b, -b, a)*d*exp(k.y + sway.x);
}`;
const FS = body => `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D;
uniform sampler2D A, C, K, P; uniform usampler2D G, F; uniform int N, t; uniform vec2 sway, res, ctr; uniform float zoom, SC, crisp, lit, quick; uniform bool two;
const float EMIT = .1;
${GLSL_COMMON}
${CELL}
${MS}
${body}`;
const BODY = FS(`layout(location=0) out uvec4 oF; layout(location=1) out vec4 oC; layout(location=2) out vec4 oK; const float KB = .2, NEW = .0004, LIFE = 2400., WIDE = .22;
uniform int HN; uniform vec4 HIT[8];      // mirrors a beat founds now: place, radius, a number of its own
vec4 any4(){float a = rnd(), b = rnd(), m = rnd() < .6 ? 2. + floor(rnd()*6.) : 0., e = rnd(); return vec4((a - .5)*2.2, (b - .35)*.9, m + .8 + .18*e, (rnd() - .5)*.05);}      // a mirror like no other: turn, zoom, arms + brightness, tint
bool keeps(ivec2 p, vec4 c){return length(fold(vec2(p) + .5 - c.xy)) < WIDE*float(N) && float(t) - c.z < LIFE*(.6 + .8*fract(c.w*.0618034));}   // a body reaches so far and lives so long
float apart(uvec4 g, uvec4 q){float a, b; vec4 d = place(g, a) - place(q, b); return length(d*vec4(3., 2., 1., .5)) + (g.z >> 12u == q.z >> 12u ? 0. : .04);}
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy); sd = pc(uint(p.x) ^ pc(uint(p.y) ^ pc(uint(t))));
  uvec4 g = texelFetch(G, p, 0), f = texelFetch(F, p, 0); vec4 c = texelFetch(C, p, 0), k = texelFetch(K, p, 0);
  if(t == 0){f = uvec4(0u); c = vec4(vec2(p) + .5, 0., 0.); k = vec4(0.);}
  oF = f; oC = c; oK = k;
  uvec4 bf; vec4 bc, bk; float own = 0., other = 0.;
  for(int i = 0; i < 12; i++){
    float a = 6.2831853*rnd(), r = 1. + 4.*rnd(); ivec2 q = (p + ivec2(round(r*vec2(cos(a), sin(a)))) + N)%N; vec4 d = texelFetch(C, q, 0);
    if(d.w == c.w) own += 1.; else if(d.w > 0. && (other == 0. || d.w == bc.w)){bc = d; bf = texelFetch(F, q, 0); bk = texelFetch(K, q, 0); other += 1.;}
  }
  bool fits = c.w > 0. && keeps(p, c) && (g.x == 0u || apart(g, f) < KB);
  if(other > 0. && keeps(p, bc) && (!fits && c.w > 0. && !keeps(p, c) || (g.x == 0u ? other > own + 2. : apart(g, bf) < KB && (!fits || other > own)))){oF = bf; oC = bc; oK = bk;}
  else if(!fits && g.x != 0u && rnd() < (keeps(p, c) ? NEW : .1*NEW)){            // a new body: founded here, its mirror inherited from the one that stood here, a little wrong
    float n = rnd() + rnd() - 1., m = floor(k.z), e = fract(k.z); bool wild = c.w == 0. || rnd() < .15;
    oF = g; oC = vec4(vec2(p) + .5, float(t), 1. + floor(rnd()*8e6));
    if(wild) oK = any4();
    else {if(rnd() < .25) m = rnd() < .3 ? 0. : 2. + floor(rnd()*6.); oK = vec4(k.x + n*.5, clamp(k.y + (rnd() - .5)*.4, -.5, .7), m + clamp(e + (rnd() - .5)*.06, .75, .98), clamp(k.w + (rnd() - .5)*.03, -.05, .05));}
  }
  for(int i = 0; i < HN; i++) if(length(fold(vec2(p) + .5 - HIT[i].xy)) < HIT[i].z){
    uvec4 h = uvec4(0u); for(int q = 0; q < 25 && h.x == 0u; q++) h = texelFetch(G, (ivec2(HIT[i].xy) + ivec2(q%5, q/5) - 2 + N)%N, 0);
    if(h.x != 0u){sd = pc(uint(HIT[i].w)); oF = h; oC = vec4(HIT[i].xy, float(t), 1. + floor(rnd()*8e6)); oK = any4();}
  }
}`);
const GLASS = FS(`out vec4 o; const float GAIN = 1.02, DEAD = .9, GLOW = .75, VARY = .7, SHARP = .5, TW = 1.5, LOCAL = .06, LEVEL = .2;
vec3 at(vec2 p){return textureLod(P, p/float(N), 0.).rgb;}
vec3 tint(vec3 c, float h){float a = 6.2831853*h, k = cos(a), s = sin(a); return clamp(c*k + cross(vec3(.57735), c)*s + vec3(.57735)*dot(vec3(.57735), c)*(1. - k), 0., 4.);}
void main(){
  vec2 p = gl_FragCoord.xy/SC; ivec2 I = ivec2(p); vec4 c = texelFetch(C, I, 0), k = texelFetch(K, I, 0);
  float edge = 0.; for(int j = -1; j <= 1; j++) for(int i = -1; i <= 1; i++) edge += texelFetch(C, (I + ivec2(i, j) + N)%N, 0).w == c.w ? 0. : .125;
  vec3 v = vec3(0.);
  if(c.w > 0.){
    float u = .6; vec2 q = cam(c, k, p, sway); v = at(q); vec3 w = (at(q + vec2(u, 0)) + at(q - vec2(u, 0)) + at(q + vec2(0, u)) + at(q - vec2(0, u)))*.25;
    v = max(vec3(0.), v + (v - w)*SHARP*crisp); v = tint(v, k.w*TW)*fract(k.z); float l = dot(v, vec3(.3333)); v += (v - textureLod(P, q/float(N), 6.).rgb)*LOCAL; v = max(vec3(0.), v)*clamp(LEVEL/max(.01, dot(textureLod(P, vec2(.5), 12.).rgb, vec3(.3333))), .9, 1.06)/(1. + .5*l*l);
  }
  uvec4 g = texelFetch(G, I, 0); float age = texelFetch(A, I, 0).g*255.;
  if(t == 0){o = vec4(g.x != 0u ? shade(g)*mix(.6, .3, smoothstep(10., 160., age)) : vec3(0.), 1.); return;}      // it begins as the plain picture
  v = g.x != 0u ? mix(v*GAIN, shade(g)*mix(1.5, .7, smoothstep(3., 90., age)), EMIT) : v*GAIN*DEAD;
  if(c.w > 0.) v += tint(shade(texelFetch(F, I, 0)), VARY*(fract(c.w*.0618034) - .5))*GLOW*lit*smoothstep(.1, .5, edge);
  o = vec4(mix(texelFetch(P, ivec2(gl_FragCoord.xy), 0).rgb, v, quick), 1.);
}`);
const SEE = FS(`out vec4 o; const float SAT = 1.25, BR = 1.6;
void main(){
  vec2 x = ctr + (gl_FragCoord.xy - .5*res)/zoom;
  if(x.x < 0. || x.y < 0. || x.x >= float(N) || x.y >= float(N)){o = vec4(.075, .085, .105, 1.); return;}
  vec3 c = texture(P, x/float(N)).rgb*BR; float l = dot(c, vec3(.3333)); c = max(vec3(0.), l + (c - l)*SAT); c = c*c*1.5/(.35 + c*c*1.05 + .45*c); o = vec4(pow(c, vec3(.72)), 1.);
}`);
const MIRRORS = !!gl.getExtension('EXT_color_buffer_float');        // the bodies need float textures to draw into
const PASSES = 60;                                                  // a second, whatever the screen's rate
let glass = null, mirrors = false, hits = [];
function mirrored(dt) {
  const SC = Math.max(1, Math.min(4, Math.floor(2048 / N))), PN = N * SC, key = meta.shape + 2 * meta.prof + 8 * (meta.head > 0);
  if (!glass) {
    const T = (f, n, lin) => {
      const x = gl.createTexture(), P = (k, v) => gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.activeTexture(gl.TEXTURE9);gl.bindTexture(gl.TEXTURE_2D, x);gl.texStorage2D(gl.TEXTURE_2D, lin ? 1 + Math.floor(Math.log2(n)) : 1, f, n, n);
      P(gl.TEXTURE_MIN_FILTER, lin ? gl.LINEAR_MIPMAP_NEAREST : gl.NEAREST);P(gl.TEXTURE_MAG_FILTER, lin ? gl.LINEAR : gl.NEAREST);P(gl.TEXTURE_WRAP_S, gl.REPEAT);P(gl.TEXTURE_WRAP_T, gl.REPEAT);
      return x;
    };
    const target = xs => {
      const f = gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      xs.forEach((x, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x, 0));gl.drawBuffers(xs.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
      return {f, xs};
    };
    glass = {t: 0, owed: 0, spin: 0, progs: {}, b: [0, 1].map(() => target([T(gl.RGBA16UI, N), T(gl.RGBA32F, N), T(gl.RGBA32F, N)])), p: [0, 1].map(() => target([T(gl.RGBA16F, PN, true)]))};
  }
  const q = glass.progs[key] ||= [BODY, GLASS, SEE].map(s => prog(s, meta.shape, meta.prof, 0, 0));
  const go = ({p, u}, to, w, h) => {
    gl.useProgram(p);gl.bindFramebuffer(gl.FRAMEBUFFER, to);gl.viewport(0, 0, w, h);bindState();
    [...glass.b[0].xs, glass.p[0].xs[0]].forEach((x, i) => {gl.activeTexture(gl.TEXTURE5 + i);gl.bindTexture(gl.TEXTURE_2D, x);gl.uniform1i(u['FCKP'[i]] ?? null, 5 + i)});gl.activeTexture(gl.TEXTURE0);
    const f = (k, ...v) => u[k] && gl['uniform' + v.length + 'f'](u[k], ...v), i = (k, v) => u[k] && gl.uniform1i(u[k], v);
    i('A', 0);i('G', 1);i('N', N);i('t', glass.t);f('SC', SC);f('res', W, H);f('ctr', cx, cy);f('zoom', zoom);
    f('sway', .022 * Math.sin(glass.t * .0062) + FEEL.breath * mood.bass, .02 * Math.sin(glass.t * .0046 + 1) + FEEL.swing * Math.sin(glass.spin));f('crisp', 1 + FEEL.crisp * mood.treble);f('lit', 1 + FEEL.lit * mood.bass);f('quick', .12 + FEEL.quick * mood.on);
    i('HN', hits.length);if (u.HIT && hits.length) gl.uniform4fv(u.HIT, hits.flat());
    if (u.KN) colours(u);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  // the first pictures after it is switched on in a paused world are made at once, or there would be nothing to see
  glass.owed = glass.t || !paused ? Math.min(4, glass.owed + (paused && dt ? 4 : dt * PASSES)) : 150;      // a single step is shown in full
  for (; glass.owed >= 1; glass.owed--) {
    glass.spin += mood.turn / PASSES;
    go(q[0], glass.b[1].f, N, N);glass.b.reverse();hits = [];
    go(q[1], glass.p[1].f, PN, PN);glass.p.reverse();
    gl.activeTexture(gl.TEXTURE8);gl.bindTexture(gl.TEXTURE_2D, glass.p[0].xs[0]);gl.generateMipmap(gl.TEXTURE_2D);gl.activeTexture(gl.TEXTURE0);
    glass.t++;
  }
  go(q[2], null, W, H);
}
function setMirrors(v) {
  if (v && !MIRRORS) {say('This device cannot draw the mirrors');v = false}
  if (v && !mirrors && glass) glass.t = glass.owed = 0;           // from the cells as they are now
  mirrors = v;$('mir').setAttribute('aria-pressed', v);hits = [];
  try {history.replaceState(null, '', '#' + address() + looks())} catch {}
}
// What the music does to the drawing alone, eased: 0 is no music. bass, treble: -1 to 1, around what is usual in this music; hue: turns; turn: radians a second.
const mood = {on: 0, bass: 0, treble: 0, hue: 0, turn: 0};
const FEEL = {hue: .2, full: .5, breath: .25, swing: .6, crisp: 1, lit: 1, quick: .2};      // how much of it: hue in turns, fuller colours; zoom, turn and sharpness of the mirrors, light of their borders, how fast the picture follows
let sound = null;
// feel: {bass, mid, treble}, -1 to 1, as mapper() in evo/music.js gives them, or null; sown: [x, y, radius] of the blooms of this frame
function hearing(feel, sown = []) {
  sound = feel && {on: feel.on, bass: feel.bass, treble: feel.treble, hue: FEEL.hue * feel.mid, turn: 1.2 * feel.on * (1 + feel.mid)};
  for (const [x, y, w] of sown) fresh.push([(x % N + N) % N, (y % N + N) % N, w, 0]);
  if (mirrors) for (const [x, y, w] of sown) if (hits.length < 8) hits.push([x, y, 1.3 * w, 1 + (gen * 31 + hits.length * 7919) % 1e6]);
}

// The light of the areas (LIGHT above), two small textures in turn.
const CALM = .35;                // seconds in which the drawn light goes two thirds of the way up; down seven times as fast, so an area that comes and goes stays dim
const lamps = [0, 1].map(() => {
  const t = gl.createTexture(), fbo = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, t);gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16UI, TILES, TILES);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  return {t, fbo};
});
let lampGen = -1e9, soften = CALM;
// dt: seconds since the last frame. After a jump (a new world, many generations at once) the light starts from what there is.
const FADE = 40;let fade = FADE;
// how the picture is drawn, for the address
const looks = () => (mirrors ? '&mirrors=1' : '') + (fade === FADE ? '' : '&fade=' + fade);
let fresh = [];                  // blooms: [x, y, radius, seconds since they were sown]
const tone = u => {gl.uniform1f(u.fade, fade);gl.uniform1i(u.freshN, fresh.length);if (fresh.length) gl.uniform4fv(u.fresh, fresh.flatMap(([x, y, w, t]) => [x, y, w, Math.min(1, Math.max(0, 1.6 - 2 * t))]));gl.uniform1f(u.hue, mood.hue);gl.uniform1f(u.full, FEEL.full * mood.treble)};
function draw(dt = 1 / 60) {
  for (const k in mood) mood[k] += ((sound?.[k] ?? 0) - mood[k]) * (1 - Math.exp(-dt / (k === 'hue' ? .18 : .06)));
  fresh = fresh.filter(b => (b[3] += dt) < .8).slice(-8);
  if (mirrors) return mirrored(dt);
  const {show, light} = programs(), jump = gen < lampGen || gen - lampGen > 96;
  bindState();
  const use = k => {gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D, lamps[k].t);gl.activeTexture(gl.TEXTURE0)};
  use(0);gl.bindFramebuffer(gl.FRAMEBUFFER, lamps[1].fbo);gl.viewport(0, 0, TILES, TILES);gl.useProgram(light.p);
  gl.uniform1i(light.u.two, two);tone(light.u);colours(light.u);const k = tau => jump || !soften ? 1 : 1 - Math.exp(-dt / tau);gl.uniform3f(light.u.follow, k(soften), k(soften / 7), k(2 * soften));
  gl.drawArrays(gl.TRIANGLES, 0, 3);lamps.reverse();lampGen = gen;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, W, H);
  gl.useProgram(show.p);
  use(0);
  gl.uniform2f(show.u.res, W, H);gl.uniform2f(show.u.ctr, cx, cy);gl.uniform1f(show.u.zoom, zoom);gl.uniform1i(show.u.two, two);tone(show.u);colours(show.u);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

// ---- census and readout ----
const hist = [];                 // {gen, pop, act}, one per census
// Read back as RG when the driver offers it: converting to RGBA costs far more than the read itself.
gl.bindFramebuffer(gl.FRAMEBUFFER, src.fbo);
const readRG = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT) === gl.RG && gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) === gl.UNSIGNED_BYTE;
const px = readRG ? new Uint16Array(N * N) : new Uint32Array(N * N), bytes = new Uint8Array(px.buffer);
let pop = 0, act = 0, calm = 0, settledAt = -1, lastSay = 0;
let stirs = 0, fromSeed = false;    // how often, and whether the grid is what its seed made of it
function stir() {calm = 0;settledAt = -1;stirs++;fromSeed = false}                     // the grid was disturbed: any earlier verdict is void
function count() {
  gl.bindFramebuffer(gl.FRAMEBUFFER, src.fbo);
  gl.readPixels(0, 0, N, N, readRG ? gl.RG : gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  let p = 0, a = 0;
  for (let i = 0; i < px.length; i++) {const v = px[i];p += v & 1;a += (v & 0xff00) === 0}   // byte 0 alive (255 or 0), byte 1 age: 0 means it changed last generation
  pop = p;act = a;
  const prev = hist[hist.length - 1];
  if (prev?.gen === gen) return;                              // no time has passed (paused): nothing to add to the history
  calm = prev && Math.abs(prev.pop - pop) <= 2 && Math.abs(prev.act - act) <= 4 ? calm + 1 : 0;
  hist.push({gen, pop, act});if (hist.length > 170) hist.shift();
}
function phase() {
  if (!pop) return ['empty', '#6f7d8f'];
  if (calm >= 8) return act ? ['settled', '#3fb8a5'] : ['still', '#6f7d8f'];
  const then = hist[Math.max(0, hist.length - 9)], d = then ? (pop - then.pop) / Math.max(pop, then.pop) : 0;
  if (d > .06) return ['growing', '#ffd166'];
  if (d < -.06) return ['dying back', '#ff5a45'];
  return [act > .2 * pop ? 'burning' : 'smouldering', '#ff9a4d'];
}
function say(t) {const e = $('ev');e.textContent = t;e.classList.add('on');lastSay = performance.now()}
const fmt = n => n < 1e4 ? '' + n : (n / 1000).toFixed(1) + 'k';
function hud() {
  const [name, colr] = phase();
  $('ph').textContent = name;$('dot').style.background = colr;$('dot').style.color = colr;
  const a = 100 * pop / (N * N);
  $('cnt').textContent = `gen ${fmt(gen)} · alive ${a < 10 ? a.toFixed(1) : Math.round(a)}%`;
  if (calm === 8 && settledAt < 0 && !paused && pop) {settledAt = gen;say(`${name} by generation ${fmt(gen)}`)}
  if (performance.now() - lastSay > 4000) $('ev').classList.remove('on');
}

// ---- census (PLAN.md, "Phase 3 census") ----
// Reads two consecutive states, t − 1 and t. Their ages give three: age 0 at t − 1 means the cell flipped from t − 2, so the state at
// t − 2 is the one at t − 1 with those cells flipped back (change2 compares it with t). If the page has
// no snapshot of t − 1, census() takes one and steps one generation on the spot.
const snapPx = new px.constructor(N * N);
let snapGen = null;
function snap() {count();snapPx.set(px);snapGen = gen}
const firstSeen = new Map(), leadHist = [];        // genome key -> generation first seen; leading kind per census
function censusReset(start) {chist.length = 0;if (typeof sparks === 'function' && $('cens')) sparks();firstSeen.clear();for (const p of start) firstSeen.set(gkey(p), -Infinity);leadHist.length = 0;snapGen = null}
const gkey = p => ((p[0] * 4096 + p[1]) * 65536 + p[2]) * 512 + p[3];
const keyPack = k => [Math.floor(k / 2 ** 37), Math.floor(k / 2 ** 25) % 4096, Math.floor(k / 512) % 65536, k % 512];
const kdist = (g, h) => {
  const st = Math.max(1, Math.floor(size(g.r) / 32)), c = a => Math.floor((Math.abs(a) + st - 1) / st);
  if (meta.fair & 4) {                                      // phase 2m, as steps() in the shader
    const m = size(g.r), n = size(h.r), same = g.r === h.r, e = same ? 0 : Math.floor((m + n) / (2 * n));
    const k = q => c(Math.max(0, Math.abs((same ? h[q] : Math.floor((2 * h[q] * m + n) / (2 * n))) - g[q]) - e));
    return Math.abs(g.r - h.r) + Math.abs(g.w - h.w) + k('b0') + (meta.bw ? 0 : k('b1')) + k('s0') + (meta.sw ? 0 : k('s1'));
  }
  const d = Math.abs(g.h - h.h), t = !d ? 0 : !g.h || !h.h ? 1 : Math.min(d, 8 - d);
  return t + Math.abs(g.r - h.r) + Math.abs(g.w - h.w) + c(g.b0 - h.b0) + c(g.b1 - h.b1) + c(g.s0 - h.s0) + c(g.s1 - h.s1);
};
const deflated = b => new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer().then(a => a.byteLength);
const KCAP = 1500;   // kinds are formed over the most common KCAP genomes; rarer ones count as kinds of their own
// The readout: one sparkline per measure over the last CH censuses (one every few seconds while running).
const CH = 160, chist = [], pc = v => (v * 100 < 10 ? (v * 100).toFixed(1) : Math.round(v * 100)) + '%';
const SPARK = [['alive', c => c.aliveMean, pc], ['change', c => c.change, pc], ['blink', c => c.blink, pc], ['struct', c => c.structure, v => v.toFixed(2)],
  ['genomes', c => c.genomesEff, v => v.toFixed(1)], ['kinds', c => c.kindsEff, v => v.toFixed(1)], ['new', c => c.novelty, v => '' + v], ['bodies', c => c.bodies, fmt]];
function sparks() {
  for (const [k, f, t] of SPARK) {
    const cv = $('cs-' + k), g = cv.getContext('2d'), v = chist.map(f), last = v[v.length - 1];
    $('cv-' + k).textContent = v.length ? t(last) : '';
    g.clearRect(0, 0, 140, 24);
    if (v.length < 2) continue;
    let lo = Math.min(...v), hi = Math.max(...v);if (hi - lo < 1e-9) {lo -= 1;hi += 1}
    g.beginPath();v.forEach((y, i) => {const X = 1 + i * 138 / (v.length - 1), Y = 22 - (y - lo) / (hi - lo) * 20;i ? g.lineTo(X, Y) : g.moveTo(X, Y)});
    g.strokeStyle = k === 'blink' ? '#ff5a45' : k === 'alive' ? '#ffd166' : '#3fb8a5';g.lineWidth = 2;g.stroke();
  }
}
let cbusy = false, clast = 0;
function pageCensus() {
  cbusy = true;clast = performance.now();
  census().finally(() => {cbusy = false});
}
// o.of: genomes (text or packed) whose shares to report (the runner's starting species); o.window: generations for novelty (default 5000)
async function census(o = {}) {
  count();                                           // waits for any queued steps, so ms is the census alone
  const t0 = performance.now();
  if (snapGen !== gen - 1) {snap();step(1)}
  count();readGenomes();
  const NN = N * N, W = Math.ceil(N / 8), bits = new Uint8Array(W * N), cnt = new Map();
  let alive = 0, prev = 0, flip = 0, blink = 0, change2 = 0;
  for (let i = 0; i < NN; i++) {
    const a = px[i] & 1, b = snapPx[i] & 1, f = (snapPx[i] & 0xff00) === 0;
    alive += a;prev += b;
    if (a !== b) {flip++;if (f) blink++}
    if (a !== (f ? 1 - b : b)) change2++;
    if (!a) continue;
    bits[(i / N | 0) * W + ((i % N) >> 3)] |= 1 << (i & 7);
    const k = gkey([gbuf[4 * i], gbuf[4 * i + 1], gbuf[4 * i + 2], gbuf[4 * i + 3]]);
    cnt.set(k, (cnt.get(k) || 0) + 1);
  }
  // structure: deflate of the alive bitmap against a hashed random bitmap at the same density
  const cut = Math.round(alive / NN * 2 ** 32), rb = new Uint8Array(W * N);
  for (let i = 0; i < NN; i++) if (pcg((i ^ 0x5bd1e995) >>> 0) < cut) rb[(i / N | 0) * W + ((i % N) >> 3)] |= 1 << (i & 7);
  const sizes = Promise.all([deflated(bits), deflated(rb)]);
  // diversity: genomes, and kinds. A kind is founded by its most common genome and holds the genomes within max(kin, 1) of the founder
  // (founder's view); genomes are taken most common first, each joins the first kind whose founder is close enough. Single-link
  // chained whole mutant lines into one kind.
  const gs = [...cnt].sort((a, b) => b[1] - a[1]), K = Math.min(gs.length, KCAP), kmax = Math.max(meta.kin, 1);
  const un = gs.slice(0, K).map(([k]) => unpack(keyPack(k)));
  const founders = [], kc = new Map();
  for (let i = 0; i < gs.length; i++) {
    let r = i;
    if (i < K) {for (const f of founders) if (kdist(un[f], un[i]) <= kmax) {r = f;break}if (r === i) founders.push(i)}
    kc.set(r, (kc.get(r) || 0) + gs[i][1]);
  }
  const eff = m => {let h = 0;for (const c of m) {const p = c / alive;h -= p * Math.log(p)}return alive ? Math.exp(h) : 0};
  const kinds = [...kc].sort((a, b) => b[1] - a[1]), lead = kinds.length ? gText(unpack(keyPack(gs[kinds[0][0]][0]))) : '-';
  // turnover
  const win = o.window ?? 5000;
  for (const [k] of gs) if (!firstSeen.has(k)) firstSeen.set(k, gen);
  let novelty = 0;
  for (const [k, c] of gs) if (c >= .01 * NN && firstSeen.get(k) >= gen - win) novelty++;
  if (!leadHist.length || leadHist[leadHist.length - 1].gen !== gen) leadHist.push({gen, lead});
  if (leadHist.length > 400) leadHist.shift();
  let leadChanges = 0;for (let i = 1; i < leadHist.length; i++) if (leadHist[i].lead !== leadHist[i - 1].lead && leadHist[i].gen >= gen - win) leadChanges++;
  // bodies: 4-neighbour components of live cells on the torus
  const bp = new Int32Array(NN).fill(-1), bf = i => {while (bp[i] !== i) i = bp[i] = bp[bp[i]];return i};
  for (let i = 0; i < NN; i++) if (px[i] & 1) bp[i] = i;
  const join = (a, b) => {a = bf(a);b = bf(b);if (a !== b) bp[Math.max(a, b)] = Math.min(a, b)};
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;if (bp[i] < 0) continue;
    const r = y * N + (x + 1) % N, u = ((y + 1) % N) * N + x;
    if (bp[r] >= 0) join(i, r);if (bp[u] >= 0) join(i, u);
  }
  const bs = new Map();for (let i = 0; i < NN; i++) if (bp[i] >= 0) {const r = bf(i);bs.set(r, (bs.get(r) || 0) + 1)}
  const [db, dr] = await sizes, sh = c => +(c / NN).toFixed(4);
  const c = {gen, alive: sh(alive), aliveMean: sh((alive + prev) / 2), change: sh(flip - blink), blink: sh(blink), change2: sh(change2),
    structure: +(dr ? db / dr : 1).toFixed(3), genomes: gs.length, genomesEff: +eff(gs.map(g => g[1])).toFixed(2), kinds: kinds.length, kindsEff: +eff(kinds.map(k => k[1])).toFixed(2),
    top: gs.slice(0, 5).map(([k, c]) => [gText(unpack(keyPack(k))), sh(c)]), lead, leadChanges, novelty,
    bodies: bs.size, bodyMean: bs.size ? +(alive / bs.size).toFixed(1) : 0, bodyMax: bs.size ? Math.max(...bs.values()) : 0,
    of: (o.of || []).map(q => sh(cnt.get(gkey(Array.isArray(q) ? q : pack(genomeOf(q)))) || 0)), ms: Math.round(performance.now() - t0)};
  chist.push(c);if (chist.length > CH) chist.shift();sparks();                // every census feeds the readout, the runner's too
  return c;
}

// ---- the world panel and the address ----
// μ slider: 0, then 1e-7 to 1e-1 in quarter decades
const MU_STEPS = 25, muAt = i => i ? 10 ** (-7 + (i - 1) / 4) : 0;
const muNow = () => meta.mu32 / 2 ** 32;
// "1 in 15 000", two digits
function muText(m) {
  if (!m) return 'none';
  const v = 1 / m, u = 10 ** Math.max(0, Math.floor(Math.log10(v) + 1e-9) - 1), n = Math.round(v / u) * u;
  return '1 in ' + (n >= 1e6 ? +(n / 1e6).toFixed(1) + ' million' : String(n).replace(/\B(?=(\d{3})+$)/g, '\u202f'));
}
// The panel shows shares of 256 in per cent, and w, which counts halves, as what a stranger counts.
// Everything else (area, strangers, family, breathing room, update chance, survival range, the climate's year, layout and density) is the same
// in every good world, so it has no control; an address can still set it.
const share = v => v ? Math.round(v) + '%' : 'none';
const pct = v => +(v / 2.56).toFixed(v < 13 ? 1 : 0), PANEL = ['rlo', 'rhi', 'prof', 'clim', 'head', 'bw', 'K', 'L', 'seed'], SHOWN = {K: pct, clim: pct, bw: pct, head: v => 6.25 * v}, READ = {head: v => Math.round(v / 6.25)}, YEAR = 50000;
for (const k of ['K', 'bw', 'clim']) READ[k] = v => Math.round(2.56 * v);
// The worlds to start from, as addresses. Found and compared with tools/evo-try.py ("Presets" in PLAN.md).
// The two ring worlds have the old weights, whose stripes run along the diagonals.
const WORLDS = [
  ['islands', 'sp=R5,B25..38,S24..46,W-1;R3,B8..13,S6..14,W-1&mu32=558860&r=3..6&w=-1..-1&kin=3&L=250&D=6&P=225&bw=36&sw=0&K=4&shape=1&prof=3&clim=128&year=50000&start=patches,0.5'],
  ['whirls', 'sp=R5,B25..34,S24..46,W-1,H1;R3,B8..11,S6..14,W-1,H3&mu32=558860&r=3..6&w=-1..-1&kin=3&L=250&D=6&P=225&bw=24&sw=0&K=4&shape=1&prof=3&clim=128&year=50000&head=5&start=patches,0.5'],
  ['labyrinth', 'sp=R5,B25..42,S24..46,W-1;R3,B8..14,S6..14,W-1&mu32=558860&r=3..6&w=-1..-1&kin=3&L=250&D=0&P=225&bw=47&sw=0&K=32&shape=1&prof=3&start=patches,0.5'],
  ['worms', 'sp=R5,B25..34,S24..46,W-1;R3,B8..11,S6..14,W-1&mu32=558860&r=3..8&w=-1..-1&kin=3&L=250&D=0&P=225&bw=24&sw=0&K=8&shape=1&prof=3&clim=128&year=50000&start=patches,0.5'],
  ['slow stripes', 'sp=R5,B25..42,S24..46,W-1;R3,B8..14,S6..14,W-1&mu32=139715&r=1..6&w=-1..-1&kin=3&L=250&D=0&P=225&bw=47&sw=0&K=32&shape=1&prof=3&clim=64&year=50000&start=patches,0.5'],
  ['cells', 'sp=R5,B25..34,S24..46,W-1;R3,B8..11,S6..14,W-1&mu32=279430&r=3..6&w=-1..-1&kin=3&L=250&D=0&P=225&bw=24&sw=0&K=8&shape=1&prof=1&clim=128&year=50000&start=patches,0.5'],
  ['mosaic', 'sp=R5,B25..38,S24..46,W-1;R3,B8..13,S6..14,W-1&mu32=558860&r=3..6&w=-1..-1&kin=3&L=250&D=0&P=225&bw=36&sw=0&K=32&shape=1&prof=1&start=patches,0.5'],
  ['ring world', 'sp=R5,B25..42,S24..46,W-1;R3,B8..14,S6..14,W-1&mu32=279429&r=1..6&w=-1..-1&kin=3&L=160&D=0&P=225&bw=47&sw=0&K=32&shape=1&prof=2&start=patches,0.5'],
  ['ring world, slower', 'sp=R5,B25..42,S24..46,W-1;R3,B8..14,S6..14,W-1&mu32=139715&r=1..6&w=-1..-1&kin=3&L=160&D=0&P=225&bw=47&sw=0&K=32&shape=1&prof=2&clim=64&year=50000&start=patches,0.5']
];
// whether the settings in force are those of an address, whatever the seed and the colours
const bare = h => h.replace(/&(seed|col)=[^&]*/g, '');
const sameWorld = h => bare(h) === bare(address());
// presets are rules for the square; at radius 1 the disc is the same cells
const nameOf = q => meta.shape && q.r > 1 ? undefined : (PRESETS.find(p => p[1] === ruleText(q)) || [])[0];
// a rule with another reach: every limit keeps its share of the neighbourhood
const sized = (q, r) => {const f = v => Math.round(v * size(r) / size(q.r));return {...q, r, b0: f(q.b0), b1: f(q.b1), s0: f(q.s0), s1: f(q.s1)}};
const heading = i => 1 + 2 * i % 8;       // for the i-th starting kind: toward the rich spot, around it, away from it, around it the other way
// A rule for one more kind: of those that live in such a world, the one least like the kinds there are, in a colour unlike theirs.
function another() {
  const list = [];
  for (let r = meta.rlo; r <= meta.rhi; r++) for (const b of BORN) for (const [s, t] of LIVES) if (b >= .2 && r > 1) list.push(fit({r, b0: b * size(r), b1: (b + .18) * size(r), s0: s * size(r), s1: t * size(r), w: species[0]?.w ?? -1}, meta));
  if (!list.length) list.push(fit({...sized(species[0], meta.rlo), b0: species[0].b0 + 1}, meta));
  const far = q => Math.min(...species.map(k => Math.hypot(...place(k).at.map((v, i) => (v - place(q).at[i]) * [1, 1, .5, .6][i]))));
  return distinct({...list.reduce((a, b) => far(b) > far(a) ? b : a), h: meta.head ? heading(species.length) : 0}, species);
}
const FIELDS = ['r', 'w', 'b0', 'b1', 's0', 's1'];
function speciesRows() {
  const box = $('sp');box.textContent = '';
  species.forEach((q, n) => {
    const d = document.createElement('div');d.className = 'sp';
    const fixed = k => k === 'b1' && meta.bw || k === 's1' && meta.sw;   // set by the window width
    const half = k => k === 'w' ? 2 : 1, inp = (k, lab, min, max) => `<input id="sp${n}-${k}" type="number" step="${1 / half(k)}" min="${min / half(k)}" max="${max / half(k)}" value="${q[k] / half(k)}" aria-label="kind ${n + 1} ${lab}"${fixed(k) ? ' disabled' : ''}>`;
    const m = size(q.r);
    d.innerHTML = `<div class="row"><input type="color" class="sw" id="sp${n}-c" value="${hex(ownColour(q))}" title="Colour" aria-label="kind ${n + 1} colour"><label class="lab" for="sp${n}-r">reach</label>${inp('r', 'reach', meta.rlo, meta.rhi)}`
      + (meta.whi > meta.wlo ? `<label class="lab w" for="sp${n}-w">strangers</label>${inp('w', 'strangers count', meta.wlo, meta.whi)}` : '')
      + (species.length > 1 ? `<button type="button" class="x" id="sp${n}-x" aria-label="Remove kind ${n + 1}" title="Remove">×</button>` : '') + '</div>'
      + `<div class="row"><label class="lab" for="sp${n}-b0">born</label>${inp('b0', 'born from', 1, m)}<span>to</span>${inp('b1', 'born up to', 0, m)}</div>`
      + `<div class="row"><label class="lab" for="sp${n}-s0">stays</label>${inp('s0', 'stays from', 0, m)}<span>to</span>${inp('s1', 'stays up to', 0, m)}<span class="of">of ${m}</span></div>`;
    box.append(d);
    // a new reach keeps the limits' shares of the neighbourhood
    for (const k of FIELDS) if ($(`sp${n}-${k}`)) $(`sp${n}-${k}`).onchange = e => {const v = Math.round(half(k) * e.target.value);species[n] = fit(k === 'r' ? sized(species[n], lim(v, meta.rlo, meta.rhi)) : {...species[n], [k]: v}, meta);seedWorld()};
    // a colour changes only the drawing: the world goes on, and the row stays while the picker is open
    $(`sp${n}-c`).oninput = e => {species[n] = {...species[n], c: e.target.value}};
    $(`sp${n}-c`).onchange = showWorld;
    if (species.length > 1) $(`sp${n}-x`).onclick = () => {species.splice(n, 1);seedWorld()};
  });
  $('add').disabled = species.length >= 6;
}
function address() {
  return `sp=${species.map(gText).join(';')}&mu32=${meta.mu32}&r=${meta.rlo}..${meta.rhi}&w=${meta.wlo}..${meta.whi}&kin=${meta.kin}&L=${meta.L}&D=${meta.D}&P=${meta.P}&bw=${meta.bw}&sw=${meta.sw}&K=${meta.K}&shape=${meta.shape}&prof=${meta.prof}${['fair', 'clim', 'year', 'head'].map(k => meta[k] ? `&${k}=${meta[k]}` : '').join('')}${species.some(q => q.c) ? '&col=' + species.map(q => q.c ? q.c.slice(1) : '').join(',') : ''}&start=${start.layout},${start.density}&seed=${meta.seed}`;
}
function readAddress(h) {
  h = decodeURIComponent(h.replace(/^#/, ''));
  if (!h.includes('=')) {const q = parseRule(h);if (q) species = [q];return}     // a phase 1 address: one rule
  const a = Object.fromEntries(h.split('&').map(kv => {const i = kv.indexOf('=');return [kv.slice(0, i), kv.slice(i + 1)]}));
  const pair = (t, lo, hi) => {const m = /(-?\d+)\.\.(-?\d+)/.exec(t || '');return m ? {[lo]: +m[1], [hi]: +m[2]} : {}};
  setMeta({...pair(a.r, 'rlo', 'rhi'), ...pair(a.w, 'wlo', 'whi'), ...(a.mu32 ? {mu32: +a.mu32} : {}), kin: +a.kin || 0, L: +a.L || 0, D: +a.D || 0, P: +a.P || 256, bw: +a.bw || 0, sw: +a.sw || 0, K: +a.K || 0, shape: +a.shape || 0, prof: +a.prof || 0, fair: +a.fair || 0, clim: +a.clim || 0, year: +a.year || 0, head: +a.head || 0, ...(a.seed ? {seed: +a.seed} : {})});
  const sp = (a.sp || '').split(';').map(parseRule).filter(Boolean);
  const col = (a.col || '').split(',');
  if (sp.length) species = sp.map((q, i) => /^[0-9a-f]{6}$/i.test(col[i] || '') ? {...q, c: '#' + col[i].toLowerCase()} : q);
  const [lay, d] = (a.start || '').split(',');
  if (lay) start.layout = lay === 'mixed' ? 'mixed' : 'patches';
  if (d !== undefined && isFinite(+d)) start.density = Math.max(0, Math.min(1, +d));
  return !!a.seed;
}
let shown = '';
function showWorld() {
  const one = species.length === 1, nm = one && nameOf(species[0]);
  $('wname').textContent = (one ? (species[0].w === 2 ? ruleText(species[0]) : gText(species[0])) + (nm ? ' · ' + nm : '') : `${species.length} kinds at the start`);
  const key = address() + '|' + JSON.stringify(meta);
  if (key !== shown) {
    shown = key;
    const f = document.activeElement?.id;
    speciesRows();
    if (f?.startsWith('sp') && $(f)) $(f).focus();          // rebuilt rows keep keyboard focus
    const m = muNow();
    $('mu').value = m ? Math.max(1, Math.min(MU_STEPS, Math.round(4 * (Math.log10(m) + 7)) + 1)) : 0;
    $('muv').textContent = muText(m);
    // weights that are no longer offered show only while a world from an address has them
    for (const o of [...$('prof').options]) if (o.dataset.old) o.remove();
    if (meta.prof === 0 || meta.prof === 2) {const o = new Option(meta.prof ? 'bold, old weights' : 'all alike', meta.prof);o.dataset.old = 1;$('prof').add(o)}
    for (const k of PANEL) $(k).value = SHOWN[k] ? SHOWN[k](meta[k]) : meta[k];
    for (const k of ['clim', 'head']) $(k + 'v').textContent = share(SHOWN[k](meta[k]));
    const w = WORLDS.findIndex(w => sameWorld(w[1]));
    for (const o of [...$('preset').options]) if (!o.value) o.remove();
    if (w < 0) $('preset').add(new Option('a world of your own', ''), 0);
    $('preset').value = w < 0 ? '' : w;
    try {history.replaceState(null, '', '#' + address() + looks())} catch {}
  }
}

// ---- controls ----
let onpause = null;
function setPaused(v) {paused = v;onpause?.(v);$('pause').setAttribute('aria-pressed', v);$('pause').textContent = v ? 'play' : 'pause'}
$('pause').onclick = () => setPaused(!paused);
$('mir').onclick = () => setMirrors(!mirrors);
function setFade(v) {fade = Math.min(100, Math.max(0, Math.round(v) || 0));$('fade').value = fade;$('fadev').textContent = fade || 'off'}
$('fade').oninput = e => setFade(+e.target.value);
$('fade').onchange = () => {try {history.replaceState(null, '', '#' + address() + looks())} catch {}};
const one = () => {setPaused(true);step(1)};
$('one').onclick = one;
const SPEEDS = [1, 2, 4, 8, 15, 30, 60, 120, 240, 480];       // generations per second
let rate = 0, chosen = false;                          // chosen: by a person, so the music does not change it
function setSpeed(i) {$('spd').value = i;rate = SPEEDS[i];$('spdv').textContent = rate + '/s'}
setSpeed(+$('spd').value);
$('spd').oninput = e => {chosen = true;setSpeed(+e.target.value)};
const CALMLY = SPEEDS.indexOf(60), LIVELY = SPEEDS.indexOf(240);                // where the control stands without and with music until someone moves it
const restart = () => {seedWorld();say('restarted from seed ' + meta.seed)};
$('restart').onclick = restart;
const reseed = () => {seedWorld({seed: (Math.random() * 2 ** 32) >>> 0});say('seed ' + meta.seed)};
$('reseed').onclick = reseed;
const clear = () => {reset(null);say('cleared')};
$('add').onclick = () => {if (species.length < 6) {species.push(another());seedWorld();say('added a kind')}};
$('mu').oninput = e => {$('muv').textContent = muText(muAt(+e.target.value))};
$('mu').onchange = e => {setMeta({mu: muAt(+e.target.value)});seedWorld()};
for (const k of PANEL) if (k !== 'seed') $(k).onchange = e => {
  const v = +e.target.value;setMeta({[k]: READ[k] ? READ[k](v) : v, ...((k === 'clim' || k === 'head') && v && !meta.year && {year: YEAR})});
  if (k === 'head' && v && !species.some(q => q.h)) species = species.map((q, i) => ({...q, h: heading(i)}));         // so that it shows from the start
  e.target.value = SHOWN[k] ? SHOWN[k](meta[k]) : meta[k];seedWorld();              // shows the clamped value even when nothing changed
};
for (const k of ['clim', 'head']) $(k).oninput = e => {$(k + 'v').textContent = share(+e.target.value)};
WORLDS.forEach((w, i) => $('preset').add(new Option(w[0], i)));
$('preset').onchange = e => {const w = WORLDS[e.target.value];if (w) {readAddress(w[1]);seedWorld();say(w[0])}};
$('seed').onchange = e => seedWorld({seed: +e.target.value});
$('tr').open = innerWidth > 640;
// on a narrow screen there is room for one panel at a time
for (const [a, b] of [['tr', 'mus'], ['mus', 'tr']]) $(a).addEventListener('toggle', () => {if ($(a).open && innerWidth <= 640) $(b).open = false});
// data-help: what a control does, behind a "?" at the end of its row
for (const [i, row] of [...document.querySelectorAll('[data-help]')].entries()) {
  const b = document.createElement('button'), p = document.createElement('p'), of = row.querySelector('label')?.textContent || row.querySelector('button').textContent;
  p.className = 'help';p.id = 'help' + i;p.textContent = row.dataset.help;p.hidden = true;
  b.type = 'button';b.className = 'q';b.textContent = '?';b.setAttribute('aria-label', `About “${of}”`);b.setAttribute('aria-controls', p.id);b.setAttribute('aria-expanded', false);
  b.onclick = () => {p.hidden = !p.hidden;b.setAttribute('aria-expanded', !p.hidden)};
  row.append(b);row.after(p);
}

// One pointer pans; two pan by their midpoint and zoom by their spread.
const pts = new Map();
let hintGone = false;
const hideHint = () => {if (!hintGone) {hintGone = true;$('hint').style.opacity = 0}};
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {canvas.setPointerCapture(e.pointerId);hideHint();pts.set(e.pointerId, {x: e.clientX, y: e.clientY})});
canvas.addEventListener('pointermove', e => {
  const p = pts.get(e.pointerId);
  if (!p) return;
  if (pts.size === 1) {pan(e.clientX - p.x, e.clientY - p.y);p.x = e.clientX;p.y = e.clientY;return}
  const [u, v] = pts.values(), mid = () => [(u.x + v.x) / 2, (u.y + v.y) / 2, Math.hypot(u.x - v.x, u.y - v.y)];
  const [x0, y0, d0] = mid();
  p.x = e.clientX;p.y = e.clientY;
  const [x1, y1, d1] = mid();
  pan(x1 - x0, y1 - y0);zoomAt(x1, y1, d1 / Math.max(1, d0));
});
const up = e => pts.delete(e.pointerId);
canvas.addEventListener('pointerup', up);canvas.addEventListener('pointercancel', up);
canvas.addEventListener('wheel', e => {e.preventDefault();zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0015)))}, {passive: false});
addEventListener('keydown', e => {
  if (/^(INPUT|SELECT)$/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === ' ') {if (e.target.tagName === 'BUTTON' || e.target.tagName === 'SUMMARY') return;setPaused(!paused);e.preventDefault()}
  else if (k === 'p') setPaused(!paused); else if (k === '.') one();
  else if (k === 'n') reseed(); else if (k === 'b') restart(); else if (k === 'c') clear(); else if (k === 'v') setMirrors(!mirrors);
  else if (k === 'r') {cx = cy = N / 2;zoom = home();hold()}
});

// ---- music (evo/music.js) ----
// While drive is set the loop calls it with the frame's ms instead of stepping, and it steps through play(n, settings): settings other than
// the world's own, lent for those n generations only, so the panel and the address keep showing the world's own.
// touch = {set, drops, all} lends further settings to some cells only: a cell uses touch.set on top with the chance its place has in that
// generation, 1 - (1 - all)·(1 - each drop's), see field(). Drops count in generations, so a performance needs no clock.
let drive = null;
function play(n, set, touch) {const own = {...meta};Object.assign(meta, set);step(n, touch);Object.assign(meta, own)}
// Draws one generation with these settings and drops it, so that their shader is ready before it is needed; touched: the same for the local pass
function prepare(set, touched) {play(1, set, touched && {set: touched, all: 1});[src, dst] = [dst, src];gen--;bindState();sow(field({}, 0, N, true))}

// ---- loop ----
// cap: the most generations a frame, so that the picture stays smooth on a slow graphics card. It gives way only when several frames running
// are late with many generations in them, not for a stutter now and then, and comes back within a second or two; later each time it was too much.
const CAP = 32;
let drawn = [], last = performance.now(), late = 0, calmly = 0, rest = 20, made = 0, before = 0, tick = 0, cap = CAP, owed = 0;
function pacing(dt) {
  const n = gen - before;before = gen;made = n < 0 ? 0 : Math.max(n, .8 * made);
  late = .8 * late + (dt > 26 ? 1 : 0);calmly = dt > 26 ? 0 : calmly + 1;
  if (late > 2.9 && made > 2) {cap = Math.max(2, Math.floor(.75 * Math.min(cap, made)));late = 0;rest = Math.min(320, 2 * rest)}
  else if (cap < CAP && calmly >= rest) {cap = Math.min(CAP, cap + Math.max(2, cap >> 2));calmly = 0}
  if (cap === CAP && calmly > 600) rest = 20;
}
function loop(now) {
  resize();
  const dt = Math.min(100, now - last);last = now;
  pacing(dt);
  if (!paused && drive) drive(dt);
  else if (!paused) {
    // Two generations at a time: a patch that flips every generation, as in every young world, would flicker at up to 30 a second
    const by = rate > 6 ? 2 : 1;owed = Math.min(owed + dt * rate / 1000, Math.max(by, cap));
    const n = by * Math.floor(owed / by);owed -= n;
    if (n && !cbusy && now - clast > 3000) {step(n - 1);snap();step(1);pageCensus()} else step(n);
  }
  if (tick++ % 12 === 0) {count();hud()}
  const still = paused && gen === drawn[0] && stirs === drawn[1];      // paused: the light, the mirrors and the colours stand still too, only the view can move
  drawn = [gen, stirs];draw(still ? 0 : dt / 1000);
  requestAnimationFrame(loop);
}
resize();
const opened = location.hash, seeded = readAddress(location.hash.length > 1 ? location.hash : START.address || WORLDS[0][1]);
programs();                                            // a shader that does not compile fails here, before the page reports itself ready
seedWorld(seeded ? {} : {seed: (Math.random() * 2 ** 32) >>> 0});
setTimeout(hideHint, 16000);
window.__evo = {N, fade: v => {if (v !== undefined) setFade(v);return fade}, flat: v => {two = !!v}, calm: v => {soften = v}, step, count, reset, put, setMeta, seedWorld, state, census,
  setRule: t => setRule(parseRule(t)), rule: () => ({...species[0]}), species: () => species.map(gText), meta: () => ({...meta}),
  grid: () => {count();return Array.from(px, v => v & 1)},        // alive cells, row by row from the bottom
  stats: () => ({gen, pop, alive: pop / (N * N), act, phase: phase()[0]}), pause: setPaused,
  cam: (x, y, z) => {cx = x;cy = y;zoom = zclamp(z * dpr);hold()}, camera: () => ({cx, cy, zoom, zmin: zmin(), W, H, dpr}),
  mirrors: v => {if (v !== undefined) setMirrors(!!v);return mirrors}, music: {drive: f => {if (!chosen && !f !== !drive) setSpeed(f ? LIVELY : CALMLY);drive = f;if (!f) sound = null}, hearing, onpause: f => {onpause = f}, play, prepare, open: h => {readAddress(h);seedWorld()}, now: () => ({gen, rate, cap, stirs, seeded: fromSeed, address: '#' + address(), view: {x: cx, y: cy, w: Math.min(N, W / zoom), h: Math.min(N, H / zoom)}})}};
if (/[#&]mirrors=1\b/.test(opened)) setMirrors(true);
setFade(+(/[#&]fade=(\d+)\b/.exec(opened)?.[1] ?? FADE));
requestAnimationFrame(loop);
