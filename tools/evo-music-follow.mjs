// Does the world follow the music? Plays a WAV into the base world offline (the page's own analysis and mapping, 60 frames a second), measures the
// drawn picture every frame, and compares it with the sound: once as it is, then shifted in time by random amounts.
// Usage: flock /tmp/evo-gpu.lock env NODE_PATH=$(npm root -g) node tools/evo-music-follow.mjs <sound.wav> <out> [mode] [from s] [to s] [turn s] [warm gens, default 10000]
//        turn: the world hears the track turned by that many seconds and is compared with the unturned one (a control that must fail).
//        mode: blooms, beats, tone or gentle, with changes to BLOOM in evo/music.js if wanted: 'blooms:kin=0,area=.04/.02'.
//        MIRRORS=1: drawn through the mirrors.
//        mode off: no music, the world at 480 a second (another control). truth.json beside the WAV gives the beat times, if there is one.
// Writes <out>.json (series) and <out>.log. The loudness it compares with is computed here from the samples, not taken from evo/music.js.
import {writeFile} from 'node:fs/promises';import {readFileSync} from 'node:fs';import {dirname, join, basename} from 'node:path';
import {openEvo} from './evo-music-lib.mjs';import {readWav} from './evo-music-synth.mjs';import {analyser, mapper, due, tuned, sownIn} from '../evo/music.js';
const FPS = 60, OWN = {seed: 2304955781, mu32: 279429, kin: 3, L: 160, D: 0, P: 225, bw: 47, sw: 0, K: 32, shape: 1, prof: 2};
export const VIEW = {x: 128, y: 128, w: 256, h: 256};         // the whole grid
// What a live page would do frame by frame: give it what the analyser heard, it returns {ms, n, gen, set, touch, f, rate}; gen counts from 0.
export function player(text, own = OWN, rest = 240, view = VIEW, whole = due) {
  const {mode, over} = tuned(text), map = mapper(over);let owed = 0, gen = 0;
  return f => {
    const m = map(f, own, rest, mode, 1 / FPS, {gen, view});
    owed = Math.min(owed + m.rate / FPS, 32);const n = whole(owed, 32, m.now);owed -= n;gen += n;
    return {ms: 1000 / FPS, n, gen: gen - n, set: {...m.set}, touch: m.touch, f: {...f}, rate: m.rate, feel: m.feel, sown: sownIn(m, gen - n)};
  };
}
// these frames as the world's page takes them, [n, set, touch], when the first of them starts in generation `gen` of the world
export const placed = (frames, gen) => {const by = gen - (frames[0]?.gen || 0);return frames.map(({n, set, touch, feel, sown}) => touch ? [n, set, {...touch, drops: touch.drops.map(d => ({...d, born: d.born + by}))}, feel, sown] : [n, set, undefined, feel, sown])};
// the frames a live page would make of this sound
export function score({x, rate}, mode, own = OWN, rest = 240, view = VIEW) {
  const feed = analyser(rate), next = player(mode, own, rest, view), buf = new Float32Array(2048), out = [];
  for (let f = 1; f / FPS * rate <= x.length; f++) {
    const end = Math.round(f / FPS * rate);for (let i = 0; i < 2048; i++) buf[i] = x[end - 2048 + i] || 0;
    out.push(next(feed(buf, 1 / FPS)));
  }
  return out;
}
export const MEASURE = `
window.__watch = (frames, w = 256) => {
  const LIN = Float32Array.from({length: 256}, (_, i) => {const c = i / 255;return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4}), T = 16, C = w / T;
  const buf = window.__wb ||= new Uint8Array(4 * w * w), out = {move: [], light: [], grain: [], alive: [], tiles: []};
  cx = cy = N / 2;zoom = w / N;
  for (const [n, set, touch, feel, sown] of frames) {
    hearing(feel, sown);play(n, set, __one(touch));draw();gl.readPixels(0, 0, w, w, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    const p = new Float32Array(w * w), t = new Float32Array(C * C);let l = 0, m = 0, g = 0, a = 0;const was = window.__was;
    for (let y = 0, i = 0; y < w; y++) for (let x = 0; x < w; x++, i++) {
      const v = p[i] = .2126 * LIN[buf[4 * i]] + .7152 * LIN[buf[4 * i + 1]] + .0722 * LIN[buf[4 * i + 2]];
      l += v;a += v > .04;if (was) m += Math.abs(v - was[i]);if (x) g += Math.abs(v - p[i - 1]);t[(y / T | 0) * C + (x / T | 0)] += v / T / T;
    }
    window.__was = p;const k = w * w;
    out.move.push(+(m / k).toFixed(5));out.light.push(+(l / k).toFixed(5));out.grain.push(+(g / l).toFixed(4));out.alive.push(+(a / k).toFixed(4));out.tiles.push(Array.from(t, v => +v.toFixed(3)));
  }
  return out;
};`;
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
export function corr(a, b) {const ma = mean(a), mb = mean(b);let s = 0, u = 0, v = 0;for (let i = 0; i < a.length; i++) {s += (a[i] - ma) * (b[i] - mb);u += (a[i] - ma) ** 2;v += (b[i] - mb) ** 2}return s / Math.sqrt(u * v || 1)}
// loudness of the sound per frame, in dB over the last 100 ms, with a floor
export function loudness({x, rate}, frames) {return Array.from({length: frames}, (_, f) => {const e = Math.round((f + 1) / FPS * rate), b = Math.max(0, e - rate / 10);let s = 0;for (let i = b; i < e; i++) s += x[i] * x[i];return Math.max(-55, 10 * Math.log10(s / (rate / 10) + 1e-9))})}
// how much a series rises from the 100 ms before a beat to the 100 ms after it (from one frame after), over all beats
export function lift(a, beats, from = 0) {const d = [];for (const t of beats) {const f = Math.round((t - from) * FPS);if (f < 7 || f + 8 > a.length) continue;d.push(mean(a.slice(f + 1, f + 7)) - mean(a.slice(f - 6, f)))}return d.length ? mean(d) : 0}
// flashes (WCAG 2.3.1): a pair of opposite changes of a tile's luminance of 0.1 or more. The most within any second, for each tile of 16 cells.
export function flashes(tiles) {
  return tiles[0].map((_, k) => {
    let lo = tiles[0][k], hi = lo, dir = 0;const turns = [];                   // lo, hi: the extremes since the last turn
    for (let f = 1; f < tiles.length; f++) {
      const v = tiles[f][k];lo = Math.min(lo, v);hi = Math.max(hi, v);
      if (dir <= 0 && v - lo >= .1) {turns.push(f);dir = 1;hi = v} else if (dir >= 0 && hi - v >= .1) {turns.push(f);dir = -1;lo = v}
    }
    let most = 0;for (let i = 0, j = 0; i < turns.length; i++) {while (turns[i] - turns[j] >= FPS) j++;most = Math.max(most, i - j + 1)}
    return most / 2;
  });
}
export function compare(S, truth, a, say) {
  // the real track against 400 shifts of it, at least 2 s away
  let seed = 7;const rnd = () => (seed = Math.imul(seed, 48271) % 2147483647, (seed & 0x7fffffff) / 0x7fffffff), len = S.move.length, turnBy = (x, k) => x.map((_, i) => x[(i + k) % len]);
  const table = (name, real, shifted) => {shifted.sort((x, y) => x - y);const m = mean(shifted), sd = Math.sqrt(mean(shifted.map(v => (v - m) ** 2)));say(`  ${name.padEnd(34)} real ${real.toFixed(3).padStart(7)}   shifted ${m.toFixed(3).padStart(7)} ± ${sd.toFixed(3)}, highest ${shifted[shifted.length - 1].toFixed(3)}   ${shifted.filter(v => v >= real).length} of ${shifted.length} as high`)};
  const shifts = Array.from({length: 400}, () => Math.round(2 * FPS + rnd() * (len - 4 * FPS)));
  table('motion with loudness (correlation)', corr(S.move, S.loud), shifts.map(k => corr(S.move, turnBy(S.loud, k))));
  // the world drifts by itself over seconds, and two slow curves agree by chance; so again with everything slower than 2 s taken out
  const quick = v => v.map((x, i) => x - mean(v.slice(Math.max(0, i - 60), i + 61))), m2 = quick(S.move), l2 = quick(S.loud);
  table('the same without slow drift', corr(m2, l2), shifts.map(k => corr(m2, turnBy(l2, k))));
  if (truth.length) for (const [k, t] of [['move', 'motion rises at a beat by'], ['grain', 'grain changes at a beat by'], ['light', 'light changes at a beat by']]) {
    const s = shifts.map(q => {const m = truth.map(b => a + ((b - a) + q / FPS) % (len / FPS));return lift(S[k], m, a)});
    table(t, lift(S[k], truth, a), s);
  }
  const fl = flashes(S.tiles), more = fl.filter(v => v > 3).length;
  say(`  light ${Math.min(...S.light).toFixed(3)} to ${Math.max(...S.light).toFixed(3)}; whole picture ${flashes(S.light.map(v => [v]))[0]} flashes in the worst second; tiles of 16 cells: worst ${Math.max(...fl)}, ${more} of ${fl.length} over 3`);
}
if (process.argv[2] === 'again') {                      // again <out.json> <sound.wav> <from s> [to s]: the comparison from a saved run
  const S = JSON.parse(readFileSync(process.argv[3], 'utf8')), a = +process.argv[5], truth = JSON.parse(readFileSync(join(dirname(process.argv[4]), 'truth.json'), 'utf8'))[basename(process.argv[4], '.wav')];
  console.log(process.argv[3]);compare(S, truth.filter(t => t > a && t < a + S.move.length / FPS), a, console.log);
} else if (process.argv[1]?.endsWith('evo-music-follow.mjs')) {
  const [wavPath, out, mode = 'blooms', a = 0, b = 1e9, turn = 0, warm = 10000] = process.argv.slice(2), t0 = Date.now(), log = [];
  const say = t => {log.push(t);console.log(t)};
  const sound = readWav(wavPath), n = Math.min(Math.floor(sound.x.length / sound.rate * FPS), Math.round(b * FPS)), first = Math.round(a * FPS);
  const heard = +turn ? {rate: sound.rate, x: Float32Array.from(sound.x, (_, i) => sound.x[(i + Math.round(turn * sound.rate)) % sound.x.length])} : sound;
  const frames = (mode === 'off' ? Array.from({length: n}, (_, i) => ({ms: 1000 / FPS, n: 8, gen: 8 * i, set: {}, f: {}, rate: 480})) : score(heard, mode)).slice(first, n);
  let truth = [];try {truth = JSON.parse(readFileSync(join(dirname(wavPath), 'truth.json'), 'utf8'))[basename(wavPath, '.wav')].filter(t => t > a && t < n / FPS)} catch {}
  const {page, close, url} = await openEvo({w: 256, h: 256, extra: MEASURE});
  await page.goto(url);await page.waitForFunction(() => window.__evo && window.__watch);
  await page.evaluate(([w, m]) => {window.__warm(w);if (m) window.__evo.mirrors(true)}, [+warm, !!process.env.MIRRORS]);
  const send = placed(frames, +warm);
  const t1 = Date.now(), S = {move: [], light: [], grain: [], alive: [], tiles: []};
  for (let i = 0; i < frames.length; i += 120) {const r = await page.evaluate(q => window.__watch(q), send.slice(i, i + 120));for (const k in S) S[k].push(...r[k])}
  say(`  picture work ${((Date.now() - t1) / 1000).toFixed(1)} s, before it ${((t1 - t0) / 1000).toFixed(1)} s`);
  await close();
  const gens = frames.reduce((s, f) => s + f.n, 0), loud = loudness(sound, n).slice(first);
  say(`${basename(wavPath)} ${mode}${+turn ? ' turned by ' + turn + ' s' : ''}: ${frames.length} frames, ${gens} generations, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  await writeFile(out + '.json', JSON.stringify({wav: basename(wavPath), mode, frames: frames.map(f => ({n: f.n, set: f.set, rate: Math.round(f.rate), loud: f.f.loud, beat: f.f.beat, on: f.f.on, section: f.f.section})), loud, ...S}));
  compare({...S, loud}, truth, +a, say);
  await writeFile(out + '.log', log.join('\n') + '\n');
}
