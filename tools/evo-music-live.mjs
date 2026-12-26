// The page in real time on the real GPU: plays a WAV through the file button and measures frames, pace, and how late a beat reaches the picture.
// Usage: flock /tmp/evo-gpu.lock env NODE_PATH=$(npm root -g) node tools/evo-music-live.mjs <sound.wav> [seconds] [mode] [W] [H]
// Late is counted from the beat in the sound (the player's clock) to the frame whose settings it changed; the screen adds a frame or two.
import {readFileSync} from 'node:fs';import {join, dirname, basename} from 'node:path';
import {openEvo} from './evo-music-lib.mjs';
const [wav, secs = 25, mode = 'beats', W = 1920, H = 1080] = process.argv.slice(2), truth = JSON.parse(readFileSync(join(dirname(wav), 'truth.json'), 'utf8'))[basename(wav, '.wav')].filter(t => t < secs - .2);
const {page, close, url} = await openEvo({w: +W, h: +H, args: ['--autoplay-policy=no-user-gesture-required']});
await page.goto(url);await page.waitForFunction(() => window.__music);
await page.evaluate(() => {
  const a = document.getElementById('mus-audio'), M = window.__evo.music, play = M.play, rows = window.__rows = [];
  let was = 0;const loop = () => {const l = window.__music.last(), g = window.__evo.stats().gen;if (l.f && window.__music.kind()) rows.push([a.currentTime, l.f.beat, l.rate, g, performance.now(), l.set.prof === 1 ? 1 : 0]);requestAnimationFrame(loop)};requestAnimationFrame(loop);
});
page.setDefaultTimeout(4000);await page.click('#mus summary');await page.selectOption('#mus-moves', mode);await page.setInputFiles('#mus-pick', wav);
await page.waitForTimeout(secs * 1000);
const r = await page.evaluate(() => window.__rows), heard = await page.evaluate(() => window.__music.heard());await close();
const dt = r.slice(1).map((x, i) => x[4] - r[i][4]).sort((a, b) => a - b), q = p => dt[Math.floor(p * (dt.length - 1))].toFixed(1), found = r.filter((x, i) => x[1] && (!i || r[i - 1][0] !== x[0])).map(x => x[0]);
const late = truth.map(t => found.find(u => u > t - .01 && u < t + .2)).map((u, i) => u === undefined ? null : 1000 * (u - truth[i])), ok = late.filter(v => v !== null).sort((a, b) => a - b);
let want = 0;for (let i = 1; i < r.length; i++) want += r[i][2] * (r[i][4] - r[i - 1][4]) / 1000;
console.log(`${basename(wav)} ${mode} ${W}x${H}: ${r.length} frames in ${((r[r.length - 1][4] - r[0][4]) / 1000).toFixed(1)} s; frame ms median ${q(.5)}, 95% ${q(.95)}, worst ${q(1)}\n  beats ${ok.length} of ${truth.length} found, late by ${ok[ok.length >> 1]?.toFixed(0)} ms (median), ${ok[ok.length - 1]?.toFixed(0)} ms (worst)\n  generations ${r[r.length - 1][3] - r[0][3]} of ${Math.round(want)} asked for; output latency ${JSON.stringify(heard)}`);
