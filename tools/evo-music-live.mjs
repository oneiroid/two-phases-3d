// The page in real time on the real GPU, with a WAV as the computer's sound (tools/evo-music.py --play): measures frames, pace, and how late a beat reaches the picture.
// Usage: flock /tmp/evo-gpu.lock env NODE_PATH=$(npm root -g) node tools/evo-music-live.mjs <sound.wav> [seconds] [mode] [W] [H]
// Late is counted from the beat in the sound (the helper's clock: a block counts as played when an output would have played it) to the frame whose settings it changed; the screen adds a frame or two.
import {readFileSync} from 'node:fs';import {join, dirname, basename} from 'node:path';
import {openEvo} from './evo-music-lib.mjs';import {tuned} from '../evo/music.js';
const [wav, secs = 25, mode = 'blooms', W = 1920, H = 1080] = process.argv.slice(2), truth = JSON.parse(readFileSync(join(dirname(wav), 'truth.json'), 'utf8'))[basename(wav, '.wav')].filter(t => t < secs - .2);
const {page, close, url} = await openEvo({rev: process.env.REV, w: +W, h: +H, helper: ['--play', wav]});
await page.goto(url);await page.waitForFunction(() => window.__music);
console.log(`page: ${process.env.REV || 'this one'}, calm light ${await page.evaluate(() => window.__evo.calm ? 'on' : 'not there')}`);
await page.evaluate(() => {
  const rows = window.__rows = [];
  const loop = () => {const l = window.__music.last(), c = window.__music.clock();if (l.f && window.__music.kind()) rows.push([(performance.timeOrigin + performance.now() - c.start) / 1000, l.f.beat, l.rate, window.__evo.stats().gen, performance.now(), l.growing ? 1 : 0]);requestAnimationFrame(loop)};requestAnimationFrame(loop);
});
page.setDefaultTimeout(4000);await page.click('#mus summary');await page.evaluate(() => {document.querySelector('#mus .fold').open = true});await page.selectOption('#mus-moves', mode.split(':')[0]);await page.evaluate(o => window.__music.tune(o), tuned(mode).over);await page.click('#mus-on');
await page.waitForTimeout(secs * 1000);
const all = await page.evaluate(() => window.__rows);await close();
// Frames and pace are those of the grown world: before that it steps as fast as it can. Beats count from the start.
const r = all.filter(x => !x[5]), grew = (r[0][4] - all[0][4]) / 1000;
const dt = r.slice(1).map((x, i) => x[4] - r[i][4]).sort((a, b) => a - b), q = p => dt[Math.floor(p * (dt.length - 1))].toFixed(1), found = all.filter((x, i) => x[1] && (!i || all[i - 1][0] !== x[0])).map(x => x[0]);
const late = truth.map(t => found.find(u => u > t - .01 && u < t + .2)).map((u, i) => u === undefined ? null : 1000 * (u - truth[i])), ok = late.filter(v => v !== null).sort((a, b) => a - b);
let want = 0;for (let i = 1; i < r.length; i++) want += r[i][2] * (r[i][4] - r[i - 1][4]) / 1000;
console.log(`${basename(wav)} ${mode} ${W}x${H}: grown in ${grew.toFixed(1)} s, then ${r.length} frames in ${((r[r.length - 1][4] - r[0][4]) / 1000).toFixed(1)} s; frame ms median ${q(.5)}, 95% ${q(.95)}, worst ${q(1)}, over 26 ms ${(100 * dt.filter(v => v > 26).length / dt.length).toFixed(1)}%\n  beats ${ok.length} of ${truth.length} found, late by ${ok[ok.length >> 1]?.toFixed(0)} ms (median), ${ok[ok.length - 1]?.toFixed(0)} ms (worst)\n  generations ${r[r.length - 1][3] - r[0][3]} of ${Math.round(want)} asked for, ${Math.round((r[r.length - 1][3] - r[0][3]) / (r[r.length - 1][4] - r[0][4]) * 1000)} a second`);
