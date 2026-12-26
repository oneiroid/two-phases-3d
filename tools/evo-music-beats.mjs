// Checks the analysis in evo/music.js against sound with a known answer, frame by frame at 60 a second as the page does it.
// Usage: node tools/evo-music-beats.mjs [dir made by evo-music-synth.mjs]. The table at the end: beats, big moments and swells on every track.
import {readFileSync} from 'node:fs';import {join} from 'node:path';
import {analyser} from '../evo/music.js';import {readWav} from './evo-music-synth.mjs';
const dir = process.argv[2] || 'live/music/sound', truth = JSON.parse(readFileSync(join(dir, 'truth.json'), 'utf8'));
let bad = 0;const ok = (n, c, i) => {if (!c) bad++;console.log((c ? 'pass  ' : 'FAIL  ') + n + '  ' + i)};
export function run({x, rate}, fps = 60, each) {
  const feed = analyser(rate), buf = new Float32Array(2048), out = [];
  for (let f = 1; f / fps * rate <= x.length; f++) {const end = Math.round(f / fps * rate);buf.fill(0);for (let i = Math.max(0, 2048 - end); i < 2048; i++) buf[i] = x[end - 2048 + i];out.push({t: f / fps, ...feed(buf, 1 / fps)});each?.(out[out.length - 1])}
  return out;
}
// matches each true time to the first detection from 10 ms before it to 100 ms after it
function match(found, want) {const left = [...found], late = [];for (const t of want) {const i = left.findIndex(u => u > t - .01 && u < t + .1);if (i >= 0) late.push(1000 * (left.splice(i, 1)[0] - t))}late.sort((a, b) => a - b);return {hit: late.length, extra: left, mid: late[late.length >> 1], worst: late[late.length - 1]}}
if (process.argv[1]?.endsWith('evo-music-beats.mjs')) {
  for (const [k, need, spare] of [['clicks', .95, .05], ['four', .95, .05], ['hats', .95, 38], ['plucks', .75, .1], ['song', .9, 9], ['song-quiet', .9, 9], ['sweep', 0, 1], ['hiss', 0, 3], ['silence', 0, 0]]) {
    const r = run(readWav(join(dir, k + '.wav'))), found = r.filter(f => f.beat).map(f => f.t), m = match(found, truth[k]);
    const info = `${m.hit} of ${truth[k].length} found, ${m.extra.length} others` + (m.hit ? `, late by ${m.mid.toFixed(0)} ms (median), ${m.worst.toFixed(0)} ms (worst)` : '');
    ok(k, m.hit >= need * truth[k].length && m.extra.length <= (spare < 1 ? spare * truth[k].length : spare === 9 ? 1e9 : spare), info + (k === 'sweep' || k === 'hiss' ? '  at ' + m.extra.map(v => v.toFixed(2)) : ''));
    if (k.startsWith('song')) for (const p of truth.parts) {const s = r.filter(f => f.t > p.from + .5 && f.t < p.to), a = q => (s.reduce((c, f) => c + f[q], 0) / s.length).toFixed(2);console.log(`      ${p.name.padEnd(7)} ${p.from.toFixed(0)}-${p.to.toFixed(0)} s: on ${a('on')} loud ${a('loud')} section ${a('section')} bass ${a('bass')} mid ${a('mid')} treble ${a('treble')} bright ${a('bright')} beats ${s.filter(f => f.beat).length}`)}
    if (k === 'silence') ok('silence is off', r.every(f => f.on < .01), '');
    if (k === 'sweep') {const a = (q, u, v) => r.filter(f => f.t > u && f.t < v).reduce((c, f) => c + f[q], 0) / r.filter(f => f.t > u && f.t < v).length;ok('bass falls and mid rises along the sweep', a('bass', 3, 9) > a('bass', 17, 19) + .3 && a('mid', 17, 19) > a('mid', 3, 9) + .3, `bass ${a('bass', 3, 9).toFixed(2)} -> ${a('bass', 17, 19).toFixed(2)}, mid ${a('mid', 3, 9).toFixed(2)} -> ${a('mid', 17, 19).toFixed(2)}`)}
  }
  // Every track: the big moments (found: within 0.12 s), the beats, the swells (found: 0.35 s before to 0.6 s after the middle of the rise; by
  // chance: the same count with the times shifted). A drum track's other beats are its hats, snares and notes, which are really there.
  const rows = [['track', 'moments', 'found', 'late ms', 'false/min', 'beats', 'found', 'others/min', 'swells', 'found', 'by chance']];let missed = 0, wrong = 0, far = 0;
  for (const k of ['song', 'song-quiet', 'song-even', 'broken', 'broken-b', 'floor', 'floor-b', 'slow', 'slow-b', 'swells', 'swells-b', 'speech', 'speech-b', 'four', 'hats', 'plucks']) {
    const w = readWav(join(dir, k + '.wav')), r = run(w), min = w.x.length / w.rate / 60, times = q => r.filter(f => f[q]).map(f => f.t), want = truth.moments[k] || [], bowed = k.startsWith('swells');
    const open = times('opens'), late = want.map(t => open.find(u => u > t - .02 && u < t + .12) - t).filter(v => v === v), b = match(times('beat'), bowed ? [] : truth[k]), s = times('swell');
    const near = shift => bowed ? truth[k].filter(t => s.some(u => {const v = (u + shift) % 94;return v > t - .35 && v < t + .6})).length : 0;let luck = 0;for (let i = 0; i < 100; i++) luck += near((i + .5) * .9) / 100;
    missed += want.length - late.length;wrong = Math.max(wrong, (open.length - late.length) / min);if (bowed && near(0) < 2 * luck) far++;
    rows.push([k, want.length, late.length, late.length ? (1000 * Math.max(...late)).toFixed(0) : '-', ((open.length - late.length) / min).toFixed(1), bowed ? 0 : truth[k].length, b.hit, (b.extra.length / min).toFixed(0), s.length, bowed ? near(0) + ' of ' + truth[k].length : '-', bowed ? luck.toFixed(1) : '-']);
  }
  console.log('\n' + rows.map(r => r.map((v, i) => i ? String(v).padStart(11) : v.padEnd(11)).join('')).join('\n') + '\n');
  ok('every big moment is found', !missed, missed + ' missed');ok('false ones are rare', wrong <= 1, `at most ${wrong.toFixed(1)} a minute`);ok('swells are found at least twice as often as by chance', !far, '');
  process.exitCode = bad ? 1 : 0;console.log(bad ? bad + ' failed' : 'all passed');
}
