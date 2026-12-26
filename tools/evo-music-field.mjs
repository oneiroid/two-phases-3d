// The field of the ripples, checked without a graphics card: the shader's own text (chance() in evo/evo.js), compiled as C++ where the
// whole-number arithmetic is the same, against the copy below, and that copy against the plain formula. Also the mapping's drops.
// Usage: node tools/evo-music-field.mjs [dir with song.wav and truth.json]      (needs g++; about 3 s)
import {readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync} from 'node:fs';import {execFileSync} from 'node:child_process';import {join, dirname} from 'node:path';import {tmpdir} from 'node:os';import {fileURLToPath} from 'node:url';
import {mapper, recorder, touchesOf, tuned, lent, RIPPLE} from '../evo/music.js';import {score, placed} from './evo-music-follow.mjs';import {readWav} from './evo-music-synth.mjs';
const text = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../evo/evo.js'), 'utf8'), part = name => text.split(`// <${name}>\n`)[1].split(`// </${name}>`)[0];
export const DROPS = +/const DROPS = (\d+)/.exec(text)[1];
export const field = new Function('DROPS', part('field') + ';return field')(DROPS);
// chance() of the shader, out of 32768; f is what field() gives
export function chance(x, y, N, f) {
  let keep = 32768 - f.all;
  for (let i = 0; i < f.n; i++) {
    const [X, Y, front, w] = f.ring.subarray(4 * i, 4 * i + 4);let dx = Math.abs(x - X), dy = Math.abs(y - Y);dx = Math.min(dx, N - dx);dy = Math.min(dy, N - dy);
    const d = Math.floor(Math.sqrt(256 * (dx * dx + dy * dy))), t = w - Math.abs(d - front);if (t <= 0) continue;
    let v = Math.floor(256 * t / w);v = v * (512 - v) >> 8;keep = keep * (32768 - (f.peak[i] * v >> 8)) >> 15;
  }
  return 32768 - keep;
}
if (process.argv[1]?.endsWith('evo-music-field.mjs')) {
  let bad = 0;const ok = (n, c, i = '') => {if (!c) bad++;console.log((c ? 'pass  ' : 'FAIL  ') + n + (i !== '' ? '  ' + i : ''))};
  let seed = 5;const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
  // 1. shader text = copy, on random fields, grids from 64 to 2048
  const cases = Array.from({length: 60}, () => {
    const N = [64, 100, 256, 512, 2048][rnd() * 5 | 0], g = 1000 + (rnd() * 300 | 0);
    const drops = Array.from({length: rnd() * 10 | 0}, () => ({x: rnd() * 3 * N - N, y: rnd() * N, born: 1000 + (rnd() * 200 | 0), strength: rnd(), width: .3 + rnd() * 20, ...rnd() < .2 ? {speed: 0, life: 20 + rnd() * 300} : {speed: .1 + rnd() * 2, reach: 5 + rnd() * N / 2}}));
    const touch = {drops, all: rnd() < .5 ? 0 : rnd()}, f = field(touch, g, N), pts = Array.from({length: 400}, () => {const k = f.n && rnd() < .8 ? rnd() * f.n | 0 : -1;if (k < 0) return [rnd() * N | 0, rnd() * N | 0];const a = 6.283 * rnd(), r = (f.ring[4 * k + 2] + (2 * rnd() - 1) * f.ring[4 * k + 3]) / 16, w = v => (Math.round(v) % N + N) % N;return [w(f.ring[4 * k] + r * Math.cos(a)), w(f.ring[4 * k + 1] + r * Math.sin(a))]});
    return {N, g, touch, f, pts};
  });
  const dir = mkdtempSync(join(tmpdir(), 'evo-field-'));
  writeFileSync(join(dir, 'f.cpp'), `#include <cmath>\n#include <cstdio>\n#include <cstdlib>\n#include <algorithm>\nusing std::min;using std::abs;\nstruct ivec2{int x,y;};struct ivec4{int x,y,z,w;};\nstatic int N,DA,DN,DP[${DROPS}];static ivec4 DR[${DROPS}];\n${part('chance')}\nint main(){int c;if(scanf("%d",&c)!=1)return 1;while(c--){int m;if(scanf("%d%d%d%d",&N,&DA,&DN,&m)!=4)return 1;for(int i=0;i<DN;i++)if(scanf("%d%d%d%d%d",&DR[i].x,&DR[i].y,&DR[i].z,&DR[i].w,&DP[i])!=5)return 1;while(m--){ivec2 p;if(scanf("%d%d",&p.x,&p.y)!=2)return 1;printf("%d\\n",chance(p));}}}`);
  execFileSync('g++', ['-O1', '-fsanitize=signed-integer-overflow', '-fno-sanitize-recover', '-o', join(dir, 'f'), join(dir, 'f.cpp')]);
  const out = execFileSync(join(dir, 'f'), {input: `${cases.length}\n` + cases.map(({N, f, pts}) => [N, f.all, f.n, pts.length, ...Array.from({length: f.n}, (_, i) => [...f.ring.subarray(4 * i, 4 * i + 4), f.peak[i]]).flat(), ...pts.flat()].join(' ')).join('\n'), encoding: 'utf8'}).trim().split('\n').map(Number);rmSync(dir, {recursive: true});
  const mine = cases.flatMap(({N, f, pts}) => pts.map(([x, y]) => chance(x, y, N, f)));
  ok('the shader text and the copy give the same chance', out.length === mine.length && out.every((v, i) => v === mine[i]), `${mine.length} cells, ${mine.filter(v => v > 0).length} touched, highest ${Math.max(...mine)}`);
  // 2. the copy = 1 - (1 - all) · product(1 - strength · (1 - age/life) · (1 - (1 - t)²)), t from 0 at the edge of the ring to 1 in its middle
  let worst = 0;for (const {N, g, touch, f, pts} of cases) {
    const used = touch.drops.filter(d => {const a = g - d.born, l = d.speed ? d.reach / d.speed : d.life;return a >= 0 && a < l && Math.round(32768 * d.strength * (1 - a / l))}).slice(0, DROPS);
    for (const [x, y] of pts) {
      let keep = 1 - touch.all;for (const d of used) {const a = g - d.born, l = d.speed ? d.reach / d.speed : d.life, c = (u, v) => {const q = Math.abs(u - ((Math.round(v) % N) + N) % N);return Math.min(q, N - q)}, t = Math.max(0, 1 - Math.abs(Math.hypot(c(x, d.x), c(y, d.y)) - d.speed * a) / d.width);keep *= 1 - d.strength * (1 - a / l) * (1 - (1 - t) ** 2)}
      if (Math.min(...used.map(d => d.width), 9) >= 2) worst = Math.max(worst, Math.abs(1 - keep - chance(x, y, N, f) / 32768));
    }
  }
  ok('and the formula in PLAN.md, within rounding', worst < .08, `largest difference ${worst.toFixed(3)}`);
  const none = field({set: {prof: 1}, drops: [], all: 0}, 5, 256), late = field({drops: [{x: 1, y: 1, born: 0, strength: 1, width: 5, speed: .5, reach: 50}]}, 100, 256), full = field({all: 1}, 5, 256);
  ok('nothing asked, nothing picked; a ring is gone at its reach; all 1 picks every cell', !none.n && !none.all && !late.n && chance(9, 9, 256, full) === 32768);
  // 3. the mapping on the song
  const sounds = process.argv[2] || 'live/music/sound';
  if (!existsSync(join(sounds, 'song.wav'))) {console.log('no song.wav: the mapping is not checked');process.exit(bad ? 1 : 0)}
  const song = readWav(join(sounds, 'song.wav')), F = score(song, 'ripples'), truth = JSON.parse(readFileSync(join(sounds, 'truth.json'), 'utf8')).song;
  const born = new Map();F.forEach((f, i) => f.touch?.drops.forEach(d => {const k = JSON.stringify(d);if (!born.has(k)) born.set(k, i)}));const at = [...born.values()], D = [...born.keys()].map(k => JSON.parse(k));
  ok('a drop for the kicks of the song', truth.filter(t => at.some(i => (i + 1) / 60 > t - .02 && (i + 1) / 60 < t + .1)).length >= .9 * truth.length, `${truth.filter(t => at.some(i => (i + 1) / 60 > t - .02 && (i + 1) / 60 < t + .1)).length} of ${truth.length}, ${D.length} drops in all, reach ${Math.min(...D.map(d => d.reach)).toFixed(0)} to ${Math.max(...D.map(d => d.reach)).toFixed(0)}, at most ${Math.max(...F.map(f => f.touch?.drops.length || 0))} at a time`);
  let last = -99, close = 99;D.forEach((d, i) => {if (d.strength >= .95 * RIPPLE.strength[1] * RIPPLE.weak && F[at[i]].f.beat > .6) {close = Math.min(close, at[i] - last);last = at[i]}});
  ok('strong ones never closer than the gap', close >= RIPPLE.gap[0] * 60 - 1, `${close} frames`);
  ok('drops land in view', D.every(d => d.x >= 0 && d.x <= 256 && d.y >= 0 && d.y <= 256));
  const jump = G => {const r = G.map(f => f.rate);return Math.max(...r.slice(1).map((v, i) => Math.log2(v / r[i])))}, B = score(song, 'beats');
  ok('the pace swells instead of jumping', jump(F) < .6 * jump(B), `largest rise in one frame: ${(2 ** jump(F)).toFixed(2)} times, with beats ${(2 ** jump(B)).toFixed(2)} times; ${F.reduce((s, f) => s + f.n, 0)} generations against ${B.reduce((s, f) => s + f.n, 0)}`);
  ok('beats, tone and gentle drop nothing', ['beats', 'tone', 'gentle'].every(m => score({...song, x: song.x.subarray(0, 48000 * 20)}, m).every(f => !f.touch)));
  // 4. overrides, sides, and the record
  const t = tuned('ripples:reach=60/20,strength=.5,set.prof=2,set.P=256');
  ok('overrides are read', JSON.stringify(t) === '{"mode":"ripples","over":{"reach":[60,20],"strength":[0.5,0.5],"set":{"prof":2,"P":256}}}' && ['rippel', 'ripples:reech=3', 'ripples:most=3/4', 'ripples:reach=x'].every(v => {try {tuned(v)} catch {return true}}));
  ok('a set with the world\'s own weights gets others', lent({prof: 2}, {prof: 2}).prof === 1 && lent({prof: 1}, {prof: 1}).prof === 2 && lent({L: 40}, {prof: 2}).prof === undefined);
  const side = pan => {const m = mapper(), own = {seed: 9, L: 160, K: 32, P: 225, prof: 2}, xs = [];for (let i = 0; i < 1200; i++) {const o = m({on: 1, loud: .7, section: .5, bright: .5, pitch: .2, beat: i % 30 ? 0 : 1}, own, 60, 'ripples', 1 / 60, {gen: 4 * i, pan});for (const d of o.touch?.drops || []) if (d.born === 4 * i) xs.push(d.x)}return xs};
  const [l, c, r] = [-1, 0, 1].map(side);ok('a sound on one side lands on that side, one in the middle anywhere', Math.max(...l) < 90 && Math.min(...r) > 166 && Math.max(...c) - Math.min(...c) > 150, `left up to ${Math.max(...l)}, middle ${Math.min(...c)} to ${Math.max(...c)}, right from ${Math.min(...r)}`);
  ok('the same sound and seed give the same drops', JSON.stringify(side(0)) === JSON.stringify(c));
  const rec = recorder(), sent = placed(F, 700);rec.add(0, 700, {});F.forEach((f, i) => rec.add(f.ms, f.n, sent[i][1], sent[i][2]));const p = JSON.parse(JSON.stringify({frames: rec.frames, sets: rec.sets, touches: rec.touches, touched: rec.touched})), get = touchesOf(p);
  ok('a performance gives back every frame\'s ripples', get(0) === undefined && sent.every(([n, s, q], i) => JSON.stringify(get(i + 1)) === JSON.stringify(q) && p.frames[3 * i + 4] === n && JSON.stringify(p.sets[p.frames[3 * i + 5]]) === JSON.stringify(s)), `${JSON.stringify(p).length} bytes for ${(F.length / 60).toFixed(0)} s`);
  ok('one from before the ripples has none', touchesOf({frames: [], sets: []})(5) === undefined);
  console.log(bad ? `${bad} failed` : 'all passed');process.exitCode = bad ? 1 : 0;
}
