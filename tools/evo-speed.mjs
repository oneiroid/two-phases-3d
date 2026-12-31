// Is the speed control true? The running page's generations a second at every setting: in silence, after stutters, and with music.
// node tools/evo-speed.mjs [sound.wav, evenly loud] [seconds a setting] [html file]. The computer's sound is not touched: the song goes to the page only.
import {openEvo, root} from './evo-music-lib.mjs';import {join} from 'node:path';import {readWav} from './evo-music-synth.mjs';import {player} from './evo-music-follow.mjs';import {analyser} from '../evo/music.js';
const [wav = join(root, 'live/music/sound/floor.wav'), secs = 3, file = 'evo/index.html'] = process.argv.slice(2);
const {page, close, url} = await openEvo({w: 1280, h: 720, file, helper: ['--play', wav], rev: process.env.REV});
await page.goto(url);await page.waitForFunction(() => window.__evo);
await page.evaluate(() => {window.__evo.pause(true);for (let i = 0; i < 80; i++) {window.__evo.step(100);window.__evo.count()}window.__evo.pause(false)});
const wants = await page.evaluate(() => +document.querySelector('#spd').max + 1);
const run = (i, ms) => page.evaluate(async ([i, ms]) => {
  const s = document.querySelector('#spd');s.value = i;s.dispatchEvent(new Event('input'));const w = window.__evo.music.now, wait = t => new Promise(r => setTimeout(r, t));
  await wait(1200);const g = w().gen, t = performance.now();let f = 0, on = true;let asked = 0, was = t;const c = q => {f++;asked += (window.__music?.last()?.rate || 0) * Math.max(0, q - was) / 1000;was = q;if (on) requestAnimationFrame(c)};requestAnimationFrame(c);await wait(ms);on = false;
  const d = (performance.now() - t) / 1000;return {rate: w().rate, asked: asked / d, got: Math.round(10 * (w().gen - g) / d) / 10, fps: Math.round(f / d), cap: w().cap};
}, [i, ms]);
const all = async (name, ms) => {const r = [];for (let i = 0; i < wants; i++) r.push(await run(i, ms));console.log(name.padEnd(15), r.map(x => `${x.rate}: ${x.got}`).join(' | '), `  (at the end ${r.at(-1).fps} frames a second, up to ${r.at(-1).cap} generations a frame)`);return r};
const quiet = await all('silence', 1000 * secs);
// twenty stutters of 40 ms, a second's worth of frames between two of them
await page.evaluate(async () => {for (let i = 0; i < 20; i++) {const t = performance.now();while (performance.now() - t < 40);await new Promise(r => setTimeout(r, 250))}});
const after = [];for (const i of [wants - 2, wants - 1]) after.push(await run(i, 1000 * secs));console.log('after stutters '.padEnd(15), after.map(x => `${x.rate}: ${x.got} (cap ${x.cap})`).join(' | '));
await page.click('#mus-on');await page.waitForFunction(() => window.__music.last()?.f?.on > .5, null, {timeout: 20000});
const music = await all('music', 1000 * secs * 2);
await close();
// the same sound at every setting, without a page: how far the music moves the pace
const SET = [1, 2, 4, 8, 15, 30, 60, 120, 240, 480], sound = readWav(wav), feed = analyser(sound.rate), b = new Float32Array(2048), heard = [];
for (let f = 1; f / 60 * sound.rate <= sound.x.length; f++) {const e = Math.round(f / 60 * sound.rate);for (let i = 0; i < 2048; i++) b[i] = sound.x[e - 2048 + i] || 0;heard.push({...feed(b, 1 / 60)})}
const moved = SET.map(s => {const next = player('blooms', undefined, s);return heard.reduce((a, f) => a + next(f).n, 0) / heard.length * 60 / s});
console.log('same sound'.padEnd(15), SET.map((s, i) => `${s}: ${(s * moved[i]).toFixed(1)}`).join(' | '));
let bad = 0;const ok = (n, v) => {console.log(v ? 'pass ' : 'FAIL ', n);bad += !v};
ok('in silence every setting gives its speed within 10% (480: 20%, as the graphics card allows)', quiet.every(x => Math.abs(x.got - x.rate) < Math.max(1, (x.rate > 400 ? .2 : .1) * x.rate)));
ok('stutters do not leave it slow', after.every(x => x.got > (x.rate > 400 ? .8 : .9) * x.rate));
ok('with music the page makes the generations asked for, within 15%', music.every(x => Math.abs(x.got - x.asked) < Math.max(2, .15 * x.asked)));
ok('the same sound moves every speed by the same share, up to 240', moved.slice(0, 9).every(v => Math.abs(v / moved[8] - 1) < .1) && moved[9] > .6 * moved[8]);
ok('with music the speed stays between 0.4 and 2 times the setting', music.every(x => x.got > .4 * x.rate - 1 && x.got < 2 * x.rate + 1));
process.exit(bad ? 1 : 0);
