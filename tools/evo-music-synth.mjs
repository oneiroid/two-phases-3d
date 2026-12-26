// Writes sound with a known answer for testing evo/music.js: node tools/evo-music-synth.mjs <dir>
// clicks (irregular), four (a kick four to the floor), hats (a kick on every second hat; the kicks are the beats), sweep (30 to 300 Hz, no beats), plucks (overlapping notes, no drums), hiss (steady noise, no beats),
// silence, song (72 s, made here: intro, groove, break, full, stop, full, end) and song-quiet (30 dB down), as 48 kHz stereo WAV; truth.json has the times.
// Music that is not like the song, all but the last two mastered to an even loudness: song-even (the song itself), broken (172 beats a minute, two
// breaks without kick and bass), floor (3 minutes four to the floor, four build-ups without a kick, and short gaps in the kick that mean nothing),
// slow (long pads and sparse notes, no drums), swells (bowed: no note has a clear beginning), speech (syllables of buzz and noise with pauses). truth.moments has the times at which a big moment begins.
// The ones ending in -b are the same kinds with other tempos, keys, kicks and chance: the analysis was not adjusted to them.
import {writeFile, mkdir} from 'node:fs/promises';import {readFileSync} from 'node:fs';import {join} from 'node:path';
export const RATE = 48000;
export function readWav(path) {                             // mono mix of a 16-bit PCM WAV
  const b = readFileSync(path);let p = 12, ch = 2, rate = RATE;
  for (; p < b.length;) {
    const id = b.toString('latin1', p, p + 4), n = b.readUInt32LE(p + 4);
    if (id === 'fmt ') {ch = b.readUInt16LE(p + 10);rate = b.readUInt32LE(p + 12)}
    if (id === 'data') {const m = Math.min(n, b.length - p - 8) / 2 / ch | 0, x = new Float32Array(m);for (let i = 0; i < m; i++) {let s = 0;for (let c = 0; c < ch; c++) s += b.readInt16LE(p + 8 + 2 * (i * ch + c));x[i] = s / ch / 32768}return {x, rate}}
    p += 8 + n + (n & 1);
  }
}
let h = 1;const rnd = () => {h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0;let t = Math.imul(h ^ h >>> 12, 0x297a2d39);return ((t ^ t >>> 15) >>> 0) / 2 ** 32}, noise = () => 2 * rnd() - 1;
const track = s => [new Float32Array(s * RATE), new Float32Array(s * RATE)];
const add = ([l, r], t, len, f, pan = 0) => {const a = Math.round(t * RATE);for (let i = 0; i < len * RATE && a + i < l.length; i++) {const v = f(i / RATE);l[a + i] += v * (1 - Math.max(0, pan));r[a + i] += v * (1 + Math.min(0, pan))}};
const kick = (T, t, g = .8, hz = 48, d = .11) => {let ph = 0;add(T, t, d === .11 ? .28 : 2.55 * d, u => {ph += (hz + 130 * Math.exp(-u / .03)) / RATE;return g * Math.sin(2 * Math.PI * ph) * Math.exp(-u / d) * Math.min(1, u / .001)})};
const snare = (T, t, g = .4) => {let y = 0;add(T, t, .2, u => {const n = noise();y += .5 * (n - y);return g * ((n - y) * .9 + .5 * Math.sin(2 * Math.PI * 190 * u)) * Math.exp(-u / .06)})};
const hat = (T, t, g = .13, d = .025) => {let a = 0;add(T, t, .12, u => {const n = noise(), y = n - a;a = n;return g * y * Math.exp(-u / d)}, .3)};
const note = (T, t, len, m, g, cut, a = .01, pan = 0) => {   // two detuned saws through a one-pole filter that closes
  const f = 440 * 2 ** ((m - 69) / 12);let p = 0, q = .3, y = 0, z = 0;
  add(T, t, len + .1, u => {p = (p + f / RATE) % 1;q = (q + f * 1.006 / RATE) % 1;const k = 1 - Math.exp(-2 * Math.PI * cut * (.35 + .65 * Math.exp(-u / .25)) / RATE);y += k * (p + q - 1 - y);z += k * (y - z);return g * z * Math.min(1, u / a) * clampN((len + .1 - u) / .1)}, pan)};
const clampN = v => Math.max(0, Math.min(1, v));
function song() {
  const B = 60 / 116, T = track(72), at = b => b * B, beats = [], parts = [];
  const chords = [[45, 52, 57, 60, 64], [41, 48, 57, 60, 65], [48, 52, 55, 60, 67], [43, 50, 55, 59, 62]], bar = b => chords[(b / 4 | 0) % 4];
  const part = (name, from, to) => parts.push({name, from: at(from), to: at(to)});
  const pad = (b, g, cut) => bar(b).slice(1).forEach((m, i) => note(T, at(b), 4 * B, m, g, cut, .3, i % 2 ? .4 : -.4));
  const drums = (b, full) => {for (let i = 0; i < 4; i++) {kick(T, at(b + i));beats.push(at(b + i));if (i % 2) snare(T, at(b + i));for (const o of full ? [0, .25, .5, .75] : [.5]) hat(T, at(b + i + o), o === .5 ? .2 : .11, o === .5 ? .05 : .02)}if (full && b % 8 === 4) {kick(T, at(b + 3.5), .6);beats.push(at(b + 3.5))}};
  const bass = (b, g) => {for (const [o, d] of [[0, .7], [.75, .2], [1.5, .4], [2.5, .4], [3.25, .5]]) note(T, at(b + o), d * B, bar(b)[0] - 12, g, 420)};
  const lead = (b, g) => {for (let i = 0; i < 8; i++) if ((b * 5 + i * 3) % 7 < 5) note(T, at(b + i / 2), .3 * B, bar(b)[1 + (i * 3 + b) % 4] + 12, g, 5000, .004, i % 2 ? .3 : -.3)};
  part('intro', 0, 16);for (let b = 0; b < 16; b += 4) {pad(b, .07, 600 + 40 * b);if (b >= 8) for (let i = 0; i < 4; i++) hat(T, at(b + i + .5), .05)}
  part('groove', 16, 48);for (let b = 16; b < 48; b += 4) {drums(b, false);bass(b, .5);if (b >= 32) pad(b, .06, 900)}
  part('break', 48, 64);for (let b = 48; b < 64; b += 4) {pad(b, .1, 1500);if (b >= 56) lead(b, .06)}
  part('full', 64, 96);for (let b = 64; b < 96; b += 4) {drums(b, true);bass(b, .6);pad(b, .09, 2500);lead(b, .16)}
  part('stop', 96, 100);
  part('again', 100, 128);for (let b = 100; b < 128; b += 4) {drums(b, true);bass(b, .6);pad(b, .09, 2500);lead(b, .18)}
  part('end', 128, 139);pad(128, .08, 900);pad(132, .04, 500);
  return {T, beats: beats.sort((a, b) => a - b), parts};
}
// Mastering: every part brought to the same loudness, then a peak limiter (3 ms ahead, 80 ms release). Parts with nothing in them are left alone.
function master([l, r], parts, target = -11) {
  const n = l.length, g = parts.map(() => 1), rms = ([a, b], p) => {let s = 0, k = 0;for (let i = Math.round(p.from * RATE); i < Math.min(n, p.to * RATE); i++, k++) s += (a[i] + b[i]) ** 2 / 4;return 10 * Math.log10(s / k + 1e-12)};
  let out;
  for (let pass = 0; pass < 4; pass++) {
    out = [new Float32Array(n), new Float32Array(n)];
    let q = 0, gain = g[0], hold = 1;const ahead = Math.round(.003 * RATE);
    const at = i => {let k = 0;while (k < parts.length - 1 && i >= parts[k].to * RATE - ahead) k++;return k};
    let k = 0;const pre = new Float32Array(n);for (let i = 0; i < n; i++) {if (i % 64 === 0) k = at(i);gain += (g[k] - gain) * .004;pre[i] = gain}
    for (let i = 0; i < n; i++) {
      const j = Math.min(n - 1, i + ahead), peak = Math.max(Math.abs(l[j]), Math.abs(r[j])) * pre[j], want = Math.min(1, .89 / (peak + 1e-9));
      hold = want < hold ? hold + (want - hold) * .06 : Math.min(1, hold + (want - hold) / (.08 * RATE));q = pre[i] * hold;
      for (const [c, x] of [[0, l], [1, r]]) out[c][i] = Math.max(-.93, Math.min(.93, x[i] * q));
    }
    parts.forEach((p, i) => {const v = rms(out, p);if (v > -60) g[i] *= 10 ** ((target - v) / 20 * .9)});
  }
  return {T: out, levels: parts.map(p => +rms(out, p).toFixed(1))};
}
const saw = (T, t, len, m, g, cut, a) => note(T, t, len, m, g, cut, a);
function broken({bpm = 172, up = 0, hz = 48, d = .11, bars = [16, 8, 16, 8, 16]} = {}) {
  const B = 60 / bpm, at = b => b * B, beats = [], parts = [], T = track(Math.ceil(at(4 * bars.reduce((a, b) => a + b)) + 2)), key = [40, 40, 43, 38].map(m => m + up);
  const part = (name, bars, full) => {
    const from = parts.length ? parts.at(-1).bar : 0;parts.push({name, from: at(4 * from), to: at(4 * (from + bars)), bar: from + bars, full});
    for (let b = from; b < from + bars; b++) {
      const o = 4 * b, root = key[(b >> 1) % 4];
      if (full) for (const k of b % 2 ? [0, 2.5] : [0, 1.75, 2.5]) {kick(T, at(o + k), .8, hz, d);beats.push(at(o + k))}
      if (full || name === 'thin') for (const k of [1, 3]) {snare(T, at(o + k), .5);beats.push(at(o + k))}
      if (name !== 'pads') for (let i = 0; i < 8; i++) hat(T, at(o + i / 2), i % 2 ? .16 : .1);
      if (full) for (const [k, d] of [[0, 1.4], [1.75, .6], [2.5, 1.3]]) saw(T, at(o + k), d * B, root - 12, .55, 300, .006);
      if (b % 2 === 0) for (const m of [12, 19, 24, 27]) note(T, at(o), 8 * B, root + m, .06, full ? 1400 : 2600, .2, m % 2 ? .4 : -.4);
    }
  };
  ['first', 'pads', 'second', 'thin', 'third'].forEach((n, i) => part(n, bars[i], i % 2 === 0));
  return {T, beats: beats.sort((a, b) => a - b), parts, moments: parts.filter((p, i) => i && p.full).map(p => p.from)};
}
function floor({bpm = 126, up = 0, hz = 48, d = .11, builds = [4, 8, 4, 8]} = {}) {
  const B = 60 / bpm, at = b => b * B, beats = [], parts = [], T = track(Math.ceil(at(4 * (16 * builds.length + 16 + builds.reduce((a, b) => a + b))) + 2)), key = [45, 45, 41, 43].map(m => m + up);
  const part = (name, bars) => {
    const from = parts.length ? parts.at(-1).bar : 0, build = name === 'build';parts.push({name, from: at(4 * from), to: at(4 * (from + bars)), bar: from + bars});
    for (let b = from; b < from + bars; b++) {
      const o = 4 * b, root = key[(b >> 2) % 4], k = (b - from) / bars;
      // every eighth bar ends with half a bar without a kick, every sixteenth with a whole one
      if (!build) for (let i = 0; i < 4; i++) {if (b % 16 === 15 || b % 8 === 7 && i > 1) continue;kick(T, at(o + i), .8, hz, d);beats.push(at(o + i))}
      if (!build) for (let i = 0; i < 4; i++) {hat(T, at(o + i + .5), .2, .05);if (i % 2) {snare(T, at(o + i), .25)}saw(T, at(o + i + .5), .4 * B, root - 12, .5, 350, .005)}
      for (let i = 0; i < 8; i++) if ((b * 3 + i * 5) % 8 < 5) note(T, at(o + i / 2), .3 * B, root + [12, 15, 19, 24][(b + i * 3) % 4], .12, build ? 500 + 5000 * k : 1800, .004, i % 2 ? .3 : -.3);
      if (build) {
        let y = 0;add(T, at(o), 4 * B, u => {const n = noise(), c = .05 + .5 * (k + u / (4 * B) / bars);y += c * (n - y);return .12 * (k + .2) * (n - y)});
        const n = k < .5 ? 4 : k < .75 ? 8 : 16;for (let i = 0; i < n; i++) snare(T, at(o + 4 * i / n), .1 + .2 * k);
      }
    }
  };
  for (const bars of builds) {part('floor', 16);part('build', bars)}part('floor', 16);
  return {T, beats: beats.sort((a, b) => a - b), parts, moments: parts.filter((p, i) => i && p.name === 'floor').map(p => p.from)};
}
function slow() {
  const T = track(100), beats = [], chords = [[45, 52, 60, 64], [41, 53, 57, 64], [43, 50, 59, 62], [40, 52, 55, 59]];
  for (let k = 0; k * 8 < 92; k++) for (const [i, m] of chords[k % 4].entries()) note(T, k * 8, 9.5, m, .07, 700, 2.5, i % 2 ? .4 : -.4);
  let k = 0;for (let t = 5; t < 92; t += 1.6 + 3.2 * rnd(), k++) {const g = .1 + .14 * rnd();beats.push(t);note(T, t, 2.5, [69, 72, 64, 76, 67, 71][k * 5 % 6], g, 2200, .012, k % 2 ? .3 : -.3)}
  for (const t of [19, 34, 47, 66, 80]) {beats.push(t);note(T, t, 3, 33, .3, 300, .02)}              // a low note now and then, which is no bass coming back
  return {T, beats: beats.sort((a, b) => a - b), moments: []};
}
function swells() {                                       // bowed: nothing has a clear beginning. beats: the middle of each note's rise
  const T = track(100), beats = [], chords = [[45, 52, 60], [41, 53, 57], [43, 50, 59], [40, 52, 55]];let t = 0, k = 0;
  for (let k = 0; k * 10 < 92; k++) for (const [i, m] of chords[k % 4].entries()) note(T, k * 10, 12, m, .06, 700, 3, i % 2 ? .4 : -.4);
  for (t = 6; t < 90; t += 2.5 + 3 * rnd(), k++) {const a = .25 + .35 * rnd();beats.push(t + a / 2);note(T, t, 3.5, [69, 72, 64, 76, 67, 71][k * 5 % 6], .1 + .1 * rnd(), 2200, a, k % 2 ? .3 : -.3)}
  return {T, beats, moments: []};
}
function speech() {
  const T = track(90);let t = .6, k = 0;
  while (t < 86) {
    const end = t + 1.5 + 2.5 * rnd(), f0 = 105 + 25 * rnd();
    while (t < end) {
      if (rnd() < .45) {let y = 0;const d = .05 + .07 * rnd(), g = .06 + .1 * rnd();add(T, t, d, u => {const n = noise();y += .45 * (n - y);return g * (n - y) * Math.sin(Math.PI * u / d)});t += d * .8}
      const d = .09 + .16 * rnd(), g = .5 + .5 * rnd(), F = [[700, 1200], [300, 2200], [500, 900], [400, 1900]][rnd() * 4 | 0], S = [0, 0, 0, 0];let ph = 0;
      add(T, t, d, u => {ph = (ph + f0 * (1.1 - .25 * u / d) / RATE) % 1;const e = ph < .06 ? 1 : -.06;let v = 0;
        F.forEach((f, i) => {const w = 2 * Math.PI * f / RATE, q = .985, y = e + 2 * q * Math.cos(w) * S[2 * i] - q * q * S[2 * i + 1];S[2 * i + 1] = S[2 * i];S[2 * i] = y;v += y * (i ? .5 : 1)});return .05 * g * v * Math.sin(Math.PI * Math.min(1, u / d)) ** .5});
      t += d + .02 + .05 * rnd();
    }
    t += k++ % 4 === 3 ? 2 + .7 * rnd() : .25 + .7 * rnd();       // every fourth pause is a long one
  }
  return {T, beats: [], moments: []};
}
async function wav(path, [l, r], gain = 1) {
  const b = Buffer.alloc(44 + l.length * 4);b.write('RIFF', 0);b.writeUInt32LE(36 + l.length * 4, 4);b.write('WAVEfmt ', 8);b.writeUInt32LE(16, 16);b.writeUInt16LE(1, 20);b.writeUInt16LE(2, 22);b.writeUInt32LE(RATE, 24);b.writeUInt32LE(RATE * 4, 28);b.writeUInt16LE(4, 32);b.writeUInt16LE(16, 34);b.write('data', 36);b.writeUInt32LE(l.length * 4, 40);
  for (let i = 0; i < l.length; i++) {b.writeInt16LE(Math.round(32767 * Math.tanh(gain * l[i])), 44 + 4 * i);b.writeInt16LE(Math.round(32767 * Math.tanh(gain * r[i])), 46 + 4 * i)}
  await writeFile(path, b);
}
if (process.argv[1]?.endsWith('evo-music-synth.mjs')) {
  const dir = process.argv[2] || 'live/music/sound', truth = {};await mkdir(dir, {recursive: true});
  let T = track(24), t = .5;truth.clicks = [];while (t < 23.5) {truth.clicks.push(t);add(T, t, .02, u => .6 * noise() * Math.exp(-u / .004));t += .25 + .6 * rnd()}await wav(join(dir, 'clicks.wav'), T);
  T = track(20);truth.four = [];for (t = .5; t < 19.5; t += 60 / 126) {truth.four.push(t);kick(T, t)}await wav(join(dir, 'four.wav'), T);
  T = track(20);truth.hats = [];let i = 0;for (t = .5; t < 19.5; t += .25) {hat(T, t, .25);if (i++ % 2) continue;truth.hats.push(t);kick(T, t)}await wav(join(dir, 'hats.wav'), T);
  T = track(20);let ph = 0;truth.sweep = [.5];add(T, .5, 19, u => {ph += 30 * 10 ** (u / 19) / RATE;return .5 * Math.sin(2 * Math.PI * ph) * Math.min(1, u / .02, (19 - u) / .1)});await wav(join(dir, 'sweep.wav'), T);
  T = track(20);truth.hiss = [.5];add(T, .5, 19, u => .1 * noise() * Math.min(1, (19 - u) / .1));await wav(join(dir, 'hiss.wav'), T);
  T = track(24);truth.plucks = [];for (t = .5, i = 0; t < 22; t += .28 + .5 * rnd(), i++) {truth.plucks.push(t);note(T, t, 1.2, [57, 64, 60, 69, 62, 67, 72][i * 3 % 7], .22, 2600, .008)}await wav(join(dir, 'plucks.wav'), T);
  T = track(20);truth.silence = [];await wav(join(dir, 'silence.wav'), T);
  const s = song();truth.song = s.beats;truth['song-quiet'] = s.beats;truth.parts = s.parts;await wav(join(dir, 'song.wav'), s.T, .8);await wav(join(dir, 'song-quiet.wav'), s.T, .8 * 10 ** -1.5);
  // the others, after the song, so that the song keeps its noise. moments: groove, full and again; the groove is the first bass and drums
  truth.moments = {song: [1, 3, 5].map(i => s.parts[i].from)};truth.moments['song-quiet'] = truth.moments['song-even'] = truth.moments.song;truth['song-even'] = s.beats;
  const even = async (name, q) => {const m = master(q.T, q.parts);console.log(`${name}: ${q.parts.map((p, i) => p.name + ' ' + m.levels[i]).join(', ')} dB`);await wav(join(dir, name + '.wav'), m.T.map(c => c.map(v => Math.atanh(v))))};       // atanh: wav() has its own soft limit
  await even('song-even', s);
  for (const [name, q] of [['broken', broken()], ['floor', floor()], ['slow', slow()], ['speech', speech()],
    ['broken-b', broken({bpm: 164, up: 5, hz: 58, d: .07, bars: [12, 12, 12, 4, 12]})], ['floor-b', floor({bpm: 138, up: -4, hz: 42, d: .16, builds: [8, 4]})], ['slow-b', slow()], ['speech-b', speech()], ['swells', swells()], ['swells-b', swells()]]) {truth[name] = q.beats;truth.moments[name] = q.moments;if (q.parts) await even(name, q);else await wav(join(dir, name + '.wav'), q.T)}
  await writeFile(join(dir, 'truth.json'), JSON.stringify(truth));console.log(Object.entries(truth).map(([k, v]) => `${k} ${v.length}`).join(', '));
}
