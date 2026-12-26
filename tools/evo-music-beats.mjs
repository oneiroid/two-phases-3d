// Checks the analysis in evo/music.js against sound with a known answer, frame by frame at 60 a second as the page does it.
// Usage: node tools/evo-music-beats.mjs [dir made by evo-music-synth.mjs]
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
  process.exitCode = bad ? 1 : 0;console.log(bad ? bad + ' failed' : 'all passed');
}
