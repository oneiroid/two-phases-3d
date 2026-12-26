// The field of the local passes, checked without a graphics card: the shader's own text (part() in evo/evo.js), compiled as C++ where the
// whole-number arithmetic is the same, against the copy below, and that copy against the plain formula. Also the choice of a
// sown genome, and the mapping's blooms.
// Usage: node tools/evo-music-field.mjs [dir with song.wav and truth.json]      (needs g++; about 3 s)
import {readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync} from 'node:fs';import {execFileSync} from 'node:child_process';import {join, dirname} from 'node:path';import {tmpdir} from 'node:os';import {fileURLToPath} from 'node:url';
import {mapper, recorder, touchesOf, tuned, due, BLOOM} from '../evo/music.js';import {score, placed} from './evo-music-follow.mjs';import {readWav} from './evo-music-synth.mjs';import {pcg} from './evo-ref.mjs';
const text = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../evo/evo.js'), 'utf8'), piece = name => text.split(`// <${name}>\n`)[1].split(`// </${name}>`)[0];
export const DROPS = +/const DROPS = (\d+)/.exec(text)[1];
export const field = new Function('DROPS', piece('field') + ';return field')(DROPS);
// part() of the shaders, out of 32768: the chance that drop i of the field f picks the cell; f is what field() gives
export function part(x, y, N, f, i) {
  const [X, Y, front, w] = f.ring.subarray(4 * i, 4 * i + 4), edge = f.peak[2 * i + 1];let dx = Math.abs(x - X), dy = Math.abs(y - Y);dx = Math.min(dx, N - dx);dy = Math.min(dy, N - dy);
  const d = Math.floor(Math.sqrt(256 * (dx * dx + dy * dy))), t = Math.min(w - Math.abs(d - front), edge);if (t <= 0) return 0;
  const v = Math.floor(256 * t / edge);return f.peak[2 * i] * (v * (512 - v) >> 8) >> 8;
}
// chance() of the local step, for all the drops that lend settings
export function chance(x, y, N, f) {
  let keep = 32768 - f.all;
  for (let i = 0; i < f.n; i++) keep = keep * (32768 - part(x, y, N, f, i)) >> 15;
  return 32768 - keep;
}
// The sowing pass: cells = {alive, age, genome} after the step, was = the same before it; f = field(touch, gen, N, true) with the drops' genomes settled.
// fitted(genome): the four channels as the world's meta-rules have them. Changes cells and returns for every cell the drop that has it, or -1.
export function sown(cells, was, f, N, seed, gen, fitted = g => g) {
  const tag = (k, salt) => pcg(gen ^ pcg(seed ^ pcg(8 * k + salt))), F = tag(513, 4), S = f.used.map((_, i) => tag(513 + i, 3)), Q = f.used.map(d => fitted(d.sow.genome)), who = new Int8Array(N * N).fill(-1);
  for (let y = 0, o = 0; y < N; y++) for (let x = 0; x < N; x++, o++) {
    let k = -1;for (let i = 0; i < f.n; i++) if (pcg(x ^ pcg(y ^ S[i])) >>> 17 < part(x, y, N, f, i)) k = i;
    if (k < 0) continue;
    const a = f.used[k].sow.fill, lived = was.genome[4 * o] > 0, live = a > 0 ? pcg(x ^ pcg(y ^ F)) >>> 17 < Math.round(32768 * Math.min(1, a)) : lived;
    who[o] = k;cells.alive[o] = +live;cells.age[o] = live || lived ? 0 : Math.min(was.age[o] + 1, 255);for (let c = 0; c < 4; c++) cells.genome[4 * o + c] = live ? Q[k][c] : 0;
  }
  return who;
}
if (process.argv[1]?.endsWith('evo-music-field.mjs')) {
  let bad = 0;const ok = (n, c, i = '') => {if (!c) bad++;console.log((c ? 'pass  ' : 'FAIL  ') + n + (i !== '' ? '  ' + i : ''))};
  let seed = 5;const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
  // 1. shader text = copy, on random fields, grids from 64 to 2048
  const cases = Array.from({length: 60}, () => {
    const N = [64, 100, 256, 512, 2048][rnd() * 5 | 0], g = 1000 + (rnd() * 300 | 0);
    const drops = Array.from({length: rnd() * 10 | 0}, () => ({x: rnd() * 3 * N - N, y: rnd() * N, born: 1000 + (rnd() * 200 | 0), strength: rnd(), width: .3 + rnd() * 20, ...rnd() < .5 ? {edge: rnd() * 12} : {}, ...rnd() < .2 ? {speed: 0, life: 20 + rnd() * 300} : {speed: .1 + rnd() * 2, reach: 5 + rnd() * N / 2}}));
    const touch = {drops, all: rnd() < .5 ? 0 : rnd()}, f = field(touch, g, N), pts = Array.from({length: 400}, () => {const k = f.n && rnd() < .8 ? rnd() * f.n | 0 : -1;if (k < 0) return [rnd() * N | 0, rnd() * N | 0];const a = 6.283 * rnd(), r = (f.ring[4 * k + 2] + (2 * rnd() - 1) * f.ring[4 * k + 3]) / 16, w = v => (Math.round(v) % N + N) % N;return [w(f.ring[4 * k] + r * Math.cos(a)), w(f.ring[4 * k + 1] + r * Math.sin(a))]});
    return {N, g, touch, f, pts};
  });
  const dir = mkdtempSync(join(tmpdir(), 'evo-field-'));
  writeFileSync(join(dir, 'f.cpp'), `#include <cmath>\n#include <cstdio>\n#include <cstdlib>\n#include <algorithm>\nusing std::min;using std::abs;\nstruct ivec2{int x,y;};struct ivec4{int x,y,z,w;};\nstatic int N,DN;static ivec2 DP[${DROPS}];static ivec4 DR[${DROPS}];\n${piece('chance')}\nint main(){int c;if(scanf("%d",&c)!=1)return 1;while(c--){int m;if(scanf("%d%d%d",&N,&DN,&m)!=3)return 1;for(int i=0;i<DN;i++)if(scanf("%d%d%d%d%d%d",&DR[i].x,&DR[i].y,&DR[i].z,&DR[i].w,&DP[i].x,&DP[i].y)!=6)return 1;while(m--){ivec2 p;if(scanf("%d%d",&p.x,&p.y)!=2)return 1;for(int i=0;i<DN;i++)printf("%d\\n",part(p,i));}}}`);
  execFileSync('g++', ['-O1', '-fsanitize=signed-integer-overflow', '-fno-sanitize-recover', '-o', join(dir, 'f'), join(dir, 'f.cpp')]);
  const out = execFileSync(join(dir, 'f'), {input: `${cases.length}\n` + cases.map(({N, f, pts}) => [N, f.n, pts.length, ...Array.from({length: f.n}, (_, i) => [...f.ring.subarray(4 * i, 4 * i + 4), ...f.peak.subarray(2 * i, 2 * i + 2)]).flat(), ...pts.flat()].join(' ')).join('\n'), encoding: 'utf8'}).trim().split('\n').map(Number);rmSync(dir, {recursive: true});
  const mine = cases.flatMap(({N, f, pts}) => pts.flatMap(([x, y]) => Array.from({length: f.n}, (_, i) => part(x, y, N, f, i))));
  ok('the shader text and the copy give the same chance', out.length === mine.length && out.every((v, i) => v === mine[i]), `${mine.length} cells and drops, ${mine.filter(v => v > 0).length} touched, highest ${Math.max(...mine)}`);
  // 2. the copy = 1 - (1 - all) · product(1 - strength · (1 - age/life) · (1 - (1 - t)²)), t from 0 at the side of the front to 1 at `edge` cells inside it
  let worst = 0;for (const {N, g, touch, f, pts} of cases) {
    const used = touch.drops.filter(d => {const a = g - d.born, l = d.speed ? d.reach / d.speed : d.life;return a >= 0 && a < l && Math.round(32768 * d.strength * (1 - a / l))}).slice(0, DROPS);
    for (const [x, y] of pts) {
      let keep = 1 - touch.all;for (const d of used) {const a = g - d.born, l = d.speed ? d.reach / d.speed : d.life, c = (u, v) => {const q = Math.abs(u - ((Math.round(v) % N) + N) % N);return Math.min(q, N - q)}, e = Math.min(d.width, d.edge ?? d.width), t = Math.max(0, Math.min(1, (d.width - Math.abs(Math.hypot(c(x, d.x), c(y, d.y)) - d.speed * a)) / e));keep *= 1 - d.strength * (1 - a / l) * (1 - (1 - t) ** 2)}
      if (Math.min(...used.map(d => Math.min(d.width, d.edge ?? d.width)), 9) >= 2) worst = Math.max(worst, Math.abs(1 - keep - chance(x, y, N, f) / 32768));
    }
  }
  ok('and the formula in PLAN.md, within rounding', worst < .08, `largest difference ${worst.toFixed(3)}`);
  const none = field({set: {prof: 1}, drops: [], all: 0}, 5, 256), late = field({drops: [{x: 1, y: 1, born: 0, strength: 1, width: 5, speed: .5, reach: 50}]}, 100, 256), full = field({all: 1}, 5, 256);
  ok('nothing asked, nothing picked; a ring is gone at its reach; all 1 picks every cell', !none.n && !none.all && !late.n && chance(9, 9, 256, full) === 32768);
  // 3. the genome of a bloom: evo.js' own code with the base world's meta-rules, among residents of many kinds
  const base = {rlo: 1, rhi: 6, wlo: -1, whi: -1, bw: 47, sw: 0, shape: 1}, code = part_ => text.split(`// <${part_}>\n`)[1].split(`// </${part_}>`)[0], fn = (from, to) => text.slice(text.indexOf(from), text.indexOf(to));
  const env = new Function('meta', 'RMAX', fn('const DISC = ', '\n\n// Genome texel') + ';' + fn('const size = ', '// The same rule for another shape') + code('colour') + code('stranger') + ';return {stranger, gcolor, fit, size}')(base, 10);
  const share = q => q.b0 / env.size(q.r), apart = (a, b) => Math.hypot(...env.gcolor(a).map((v, i) => v - env.gcolor(b)[i])), seenBy = {kin: [], strangers: []};let greedy = 0, off = 0, same = 0;
  for (let i = 0; i < 300; i++) {
    const r = 2 + (rnd() * 5 | 0), m = env.size(r), g = env.fit({r, b0: (.1 + .3 * rnd()) * m, b1: 0, s0: (.1 + .25 * rnd()) * m, s1: (.45 + .25 * rnd()) * m, w: -1}, base);
    for (const kin of [0, 6]) {const wish = {r: rnd() < .5 ? 6 : 2, kin}, three = [0, 1, 2].map(turn => env.stranger({...wish, turn}, [[g, 100]], env.gcolor));
      for (const q of three) {greedy += share(q) < share(g) - .021 && kin === 6;off += JSON.stringify(env.fit(q, base)) !== JSON.stringify(q) || (kin ? Math.abs(q.r - r) > 1 : q.r !== wish.r)}
      same += new Set(three.map(q => JSON.stringify(q))).size < 3;seenBy[kin ? 'kin' : 'strangers'].push(apart(three[0], g))}
  }
  const low = v => v.sort((a, b) => a - b)[Math.floor(v.length * .1)];
  ok('sown genomes fit the world, three turns give three (nearly always), kin are not born more easily than the residents', !off && same <= 12 && !greedy, `${off} off, ${same} of 600 repeated, ${greedy} greedier`);
  ok('and their colour stands out', low(seenBy.kin) > 60 && low(seenBy.strangers) > 60, `distance in red, green, blue to the residents, nine in ten over: kin ${low(seenBy.kin).toFixed(0)}, strangers ${low(seenBy.strangers).toFixed(0)}`);
  // 4. the mapping on the song
  const sounds = process.argv[2] || 'live/music/sound';
  if (!existsSync(join(sounds, 'song.wav'))) {console.log('no song.wav: the mapping is not checked');process.exit(bad ? 1 : 0)}
  const song = readWav(join(sounds, 'song.wav')), F = score(song, 'blooms'), truth = JSON.parse(readFileSync(join(sounds, 'truth.json'), 'utf8')).song;
  const D = F.flatMap((f, i) => (f.touch?.drops || []).filter(d => d.sow && d.born === f.gen).map(d => ({...d, i, n: f.n, beat: f.f.beat}))), hit = truth.filter(t => D.some(d => (d.i + 1) / 60 > t - .02 && (d.i + 1) / 60 < t + .1)).length, view = 65536;
  ok('a bloom for the kicks of the song', hit >= .95 * truth.length, `${hit} of ${truth.length}, ${D.length} in all, at most ${Math.max(...F.map(f => new Set(f.touch?.drops.map(d => d.born)).size || 0))} at a time`);
  ok('each is sown in the frame of its beat', D.every(d => d.beat > 0 && d.n >= 2) && D.length === new Set(F.flatMap(f => (f.touch?.drops || []).filter(d => d.sow).map(d => d.born + ',' + d.x))).size);
  const size = D.map(d => 100 * Math.PI * d.width ** 2 / view).sort((a, b) => a - b);ok('their area is 0.4 to 3% of the view', size[0] > .4 && size.at(-1) <= 3.01, `${size[0].toFixed(1)} to ${size.at(-1).toFixed(1)}%, half of them under ${size[size.length >> 1].toFixed(1)}%`);
  const lows = D.filter(d => d.sow.r === 6).length, highs = D.filter(d => d.sow.r <= 3).length;ok('low sounds ask for wide neighbourhoods, high ones for small', lows > 20 && highs > 0, `radius 6: ${lows}, 2 or 3: ${highs}`);
  let last = -99, close = 99;for (const d of D) if (d.beat > .6) {close = Math.min(close, d.i - last);last = d.i}
  ok('strong ones never closer than the gap', close >= BLOOM.gap[0] * 60 - 1, `${close} frames`);
  ok('they land in view', D.every(d => d.x >= 0 && d.x <= 256 && d.y >= 0 && d.y <= 256));
  const ways = ['blooms', 'beats', 'tone', 'gentle'].map(m => [m, m === 'blooms' ? F : score(song, m)]), jump = G => Math.max(...G.slice(1).map((v, i) => v.rate / G[i].rate));
  ok('no way to move touches L, mu32 or kin', ways.every(([, G]) => G.every(f => ['L', 'mu32', 'kin'].every(k => f.set[k] === undefined && f.touch?.set[k] === undefined))));
  ok('the other ways drop nothing', ways.slice(1).every(([, G]) => G.every(f => !f.touch)));
  ok('the pace does not jump', jump(F) < 1.5, ways.map(([m, G]) => `${m}: at most ${jump(G).toFixed(2)} times in a frame, ${(G.reduce((s, f) => s + f.n, 0) / G.length * 60).toFixed(0)} generations a second`).join('; '));
  ok('generations a frame stay even, and one is there for a bloom', due(.4, 32, true) === 2 && due(.4) === 0 && due(9.7) === 8 && due(99, 7) === 6 && F.every(f => f.n % 2 === 0));
  // 5. overrides, sides, and the record
  const t = tuned('blooms:area=.04/.02,kin=0,gap=.2');
  ok('overrides are read', JSON.stringify(t) === '{"mode":"blooms","over":{"area":[0.04,0.02],"kin":0,"gap":[0.2,0.2]}}' && ['bloom', 'blooms:aera=3', 'blooms:many=3/4', 'blooms:area=x', 'blooms:area'].every(v => {try {tuned(v)} catch {return true}}));
  const side = pan => {const m = mapper(), own = {seed: 9, L: 160, K: 32, P: 225, prof: 2}, xs = [];for (let i = 0; i < 1200; i++) {const o = m({on: 1, loud: .7, section: .5, bright: .5, pitch: .2, beat: i % 30 ? 0 : 1}, own, 60, 'blooms', 1 / 60, {gen: 4 * i, pan});for (const d of o.touch?.drops || []) if (d.sow && d.born === 4 * i) xs.push(d.x)}return xs};
  const [l, c, r] = [-1, 0, 1].map(side);ok('a sound on one side lands on that side, one in the middle anywhere', Math.max(...l) < 90 && Math.min(...r) > 166 && Math.max(...c) - Math.min(...c) > 150, `left up to ${Math.max(...l)}, middle ${Math.min(...c)} to ${Math.max(...c)}, right from ${Math.min(...r)}`);
  ok('the same sound and seed give the same blooms', JSON.stringify(side(0)) === JSON.stringify(c));
  const rec = recorder(), sent = placed(F, 700);rec.add(0, 700, {});F.forEach((f, i) => rec.add(f.ms, f.n, sent[i][1], sent[i][2]));const p = JSON.parse(JSON.stringify({frames: rec.frames, sets: rec.sets, touches: rec.touches, touched: rec.touched})), get = touchesOf(p);
  ok('a performance gives back every frame\'s drops', get(0) === undefined && sent.every(([n, s, q], i) => JSON.stringify(get(i + 1)) === JSON.stringify(q) && p.frames[3 * i + 4] === n && JSON.stringify(p.sets[p.frames[3 * i + 5]]) === JSON.stringify(s)), `${JSON.stringify(p).length} bytes for ${(F.length / 60).toFixed(0)} s`);
  ok('one from before has none', touchesOf({frames: [], sets: []})(5) === undefined);
  console.log(bad ? `${bad} failed` : 'all passed');process.exitCode = bad ? 1 : 0;
}
