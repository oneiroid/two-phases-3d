// Films the base world playing along with a WAV, with its sound: the page's own analysis and mapping, frame by frame, 60 a second.
// Usage: flock /tmp/evo-gpu.lock env NODE_PATH=$(npm root -g) node tools/evo-music-film.mjs <sound.wav> <out.mp4> [from s] [to s] [mode] [W] [H] [seed]
// MIRRORS=1: drawn through the mirrors. EVO_SET changes the world.
// The frames go to <out>.mjpeg first; the command it prints at the end joins them with the sound (no GPU, so it needs no lock).
// Beside the film: <out>.jpg, 24 frames from its middle second on; <out>.mp4.txt, the progress. The sound before <from> is analysed but not filmed.
import {spawn} from 'node:child_process';import {writeFileSync, createWriteStream} from 'node:fs';
import {openEvo, HASH} from './evo-music-lib.mjs';import {readWav} from './evo-music-synth.mjs';import {score, placed} from './evo-music-follow.mjs';
const [wav, out, a = 0, b = 30, mode = 'blooms', W = 1280, H = 720, seed] = process.argv.slice(2), t0 = Date.now();
const sound = readWav(wav), all = score({...sound, x: sound.x.subarray(0, Math.ceil(+b * sound.rate) + 1)}, mode, undefined, 240, {x: 128, y: 128, w: 256 * Math.min(1, W / H), h: 256 * Math.min(1, H / W)}), frames = all.slice(Math.round(a * 60), Math.round(b * 60));
const {page, close, url} = await openEvo({w: +W, h: +H, hash: seed ? HASH.replace(/seed=\d+/, 'seed=' + seed) : HASH, extra: `
window.__shoot = fr => fr.map(([n, set, touch, feel, sown]) => {hearing(feel, sown);play(n, set, __one(touch));draw();return canvas.toDataURL('image/jpeg', .93).slice(23)});`});
await page.goto(url);await page.waitForFunction(() => window.__evo && window.__shoot);
await page.evaluate(([w, m]) => {window.__warm(w);if (m) window.__evo.mirrors(true)}, [+(process.env.WARM || 10000), !!process.env.MIRRORS]);
const send = placed(frames, await page.evaluate(() => window.__evo.stats().gen));
const raw = createWriteStream(out + '.mjpeg'), sheet = [];
for (let i = 0; i < frames.length; i += 20) {
  const im = await page.evaluate(q => window.__shoot(q), send.slice(i, i + 20));let room = true;
  im.forEach((s, k) => {const j = Buffer.from(s, 'base64');if (i + k >= frames.length / 2 && sheet.length < 72) sheet.push(j);room = raw.write(j)});
  if (!room) await new Promise(r => raw.once('drain', r));
  if (i % 200 === 0) writeFileSync(out + '.txt', `${i} of ${frames.length} frames, ${((Date.now() - t0) / 1000).toFixed(0)} s\n`);
}
await new Promise(r => raw.end(r));await close();
const sh = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'mjpeg', '-i', '-', '-vf', "select='not(mod(n,3))',scale=480:-1,tile=4x6", '-frames:v', '1', out + '.jpg'], {stdio: ['pipe', 'inherit', 'inherit']});
sh.stdin.on('error', () => {});for (const j of sheet) sh.stdin.write(j);sh.stdin.end();await new Promise(r => sh.on('close', r));
writeFileSync(out + '.txt', `done: ${frames.length} frames\n`);
console.log(`${frames.length} frames, ${frames.reduce((s, f) => s + f.n, 0)} generations, ${((Date.now() - t0) / 1000).toFixed(0)} s. Now, without the GPU:\nffmpeg -y -r 60 -f mjpeg -i ${out}.mjpeg -ss ${a} -t ${b - a} -i ${wav} -c:v libx264 -preset fast -crf 28 -pix_fmt yuv420p -c:a aac -b:a 160k -shortest -movflags +faststart ${out}`);process.exit(0);
