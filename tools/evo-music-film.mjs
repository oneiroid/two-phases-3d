// Films the base world playing along with a WAV, with its sound: the page's own analysis and mapping, frame by frame, 60 a second.
// Usage: flock /tmp/evo-gpu.lock env NODE_PATH=$(npm root -g) node tools/evo-music-film.mjs <sound.wav> <out.mp4> [from s] [to s] [mode] [W] [H] [seed]
// Beside the film: <out>.jpg, 24 frames from its middle second on; <out>.mp4.txt, the progress. The sound before <from> is analysed but not filmed.
import {spawn} from 'node:child_process';import {writeFileSync} from 'node:fs';
import {openEvo, HASH} from './evo-music-lib.mjs';import {readWav} from './evo-music-synth.mjs';import {score} from './evo-music-follow.mjs';
const [wav, out, a = 0, b = 30, mode = 'beats', W = 1280, H = 720, seed] = process.argv.slice(2), t0 = Date.now();
const sound = readWav(wav), all = score({...sound, x: sound.x.subarray(0, Math.ceil(+b * sound.rate) + 1)}, mode), frames = all.slice(Math.round(a * 60), Math.round(b * 60));
const {page, close, url} = await openEvo({w: +W, h: +H, hash: seed ? HASH.replace(/seed=\d+/, 'seed=' + seed) : HASH, extra: `
window.__shoot = fr => fr.map(([n, set]) => {play(n, set);draw();return canvas.toDataURL('image/jpeg', .93).slice(23)});`});
await page.goto(url);await page.waitForFunction(() => window.__evo && window.__shoot);
await page.evaluate(() => {const e = window.__evo;e.pause(true);e.seedWorld();for (const prof of [0, 1, 2]) e.music.prepare({prof});for (let i = 0; i < 20; i++) {e.step(100);e.count()}});
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'mjpeg', '-r', '60', '-i', '-', '-ss', '' + a, '-t', '' + (b - a), '-i', wav, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', out], {stdio: ['pipe', 'inherit', 'inherit']});
const done = new Promise(r => ff.on('close', r)), sheet = [];
for (let i = 0; i < frames.length; i += 20) {
  const im = await page.evaluate(q => window.__shoot(q), frames.slice(i, i + 20).map(f => [f.n, f.set]));
  im.forEach((s, k) => {const j = Buffer.from(s, 'base64');if (i + k >= frames.length / 2 && sheet.length < 72) sheet.push(j);if (!ff.stdin.write(j)) return});
  if (ff.stdin.writableNeedDrain) await new Promise(r => ff.stdin.once('drain', r));
  if (i % 200 === 0) writeFileSync(out + '.txt', `${i} of ${frames.length} frames, ${((Date.now() - t0) / 1000).toFixed(0)} s\n`);
}
ff.stdin.end();const code = await done;await close();
const sh = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'mjpeg', '-i', '-', '-vf', "select='not(mod(n,3))',scale=480:-1,tile=4x6", '-frames:v', '1', out + '.jpg'], {stdio: ['pipe', 'inherit', 'inherit']});
sh.stdin.on('error', () => {});for (const j of sheet) sh.stdin.write(j);sh.stdin.end();await new Promise(r => sh.on('close', r));
writeFileSync(out + '.txt', `done: ${frames.length} frames\n`);console.log(`${out}: ${frames.length} frames, ${frames.reduce((s, f) => s + f.n, 0)} generations, ${((Date.now() - t0) / 1000).toFixed(0)} s, ffmpeg ${code}`);process.exit(code);
