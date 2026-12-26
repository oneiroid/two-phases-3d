// Writes sound with a known answer for testing evo/music.js: node tools/evo-music-synth.mjs <dir>
// clicks (irregular), four (a kick four to the floor), hats (a kick on every second hat; the kicks are the beats), sweep (30 to 300 Hz, no beats), plucks (overlapping notes, no drums), hiss (steady noise, no beats),
// silence, song (72 s, made here: intro, groove, break, full, stop, full, end) and song-quiet (30 dB down), as 48 kHz stereo WAV; truth.json has the times.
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
const kick = (T, t, g = .8) => {let ph = 0;add(T, t, .28, u => {ph += (48 + 130 * Math.exp(-u / .03)) / RATE;return g * Math.sin(2 * Math.PI * ph) * Math.exp(-u / .11) * Math.min(1, u / .001)})};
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
  await writeFile(join(dir, 'truth.json'), JSON.stringify(truth));console.log(Object.entries(truth).map(([k, v]) => `${k} ${v.length}`).join(', '));
}
