// Checks the published page (dist/evo-artifact.html, after npm run build): it plays a file of the visitor's and the world follows. It runs in a
// sandboxed frame the way a published page does, once where an audio element may be used and once where the file has to be decoded whole.
// Usage: flock /tmp/evo-gpu.lock env NODE_PATH=$(npm root -g) node tools/evo-music-file.mjs [screenshot.png]   (GPU=0: software; silent)
import {createServer} from 'node:http';import {createRequire} from 'node:module';import {readFile, writeFile, mkdtemp} from 'node:fs/promises';import {join, dirname} from 'node:path';import {tmpdir} from 'node:os';import {fileURLToPath} from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), dir = await mkdtemp(join(tmpdir(), 'evo-file-')), {chromium} = createRequire(import.meta.url)('playwright');
let fails = 0;const check = (n, c, i = '') => {if (!c) fails++;console.log((c ? 'pass  ' : 'FAIL  ') + n + (i !== '' ? '  ' + i : ''))};
// kicks twice a second on the left, made here
const rate = 44100, wav = async (name, s, beat) => {
  const b = Buffer.alloc(44 + s * rate * 4);b.write('RIFF');b.writeUInt32LE(36 + s * rate * 4, 4);b.write('WAVEfmt ', 8);b.writeUInt32LE(16, 16);b.writeUInt16LE(1, 20);b.writeUInt16LE(2, 22);b.writeUInt32LE(rate, 24);b.writeUInt32LE(rate * 4, 28);b.writeUInt16LE(4, 32);b.writeUInt16LE(16, 34);b.write('data', 36);b.writeUInt32LE(s * rate * 4, 40);
  for (let i = 0; i < s * rate; i++) {const u = i % (rate * beat) / rate, v = Math.round(24000 * Math.sin(2 * Math.PI * (55 * u + 3 * (1 - Math.exp(-u / .03)))) * Math.exp(-u / .12));b.writeInt16LE(v, 44 + 4 * i);b.writeInt16LE(v / 5 | 0, 46 + 4 * i)}
  const p = join(dir, name);await writeFile(p, b);return p;
};
const long = await wav('kicks.wav', 30, .5), short = await wav('short.wav', 3, .5), bad = join(dir, 'broken.mp3');await writeFile(bad, 'no sound in here');
const part = await readFile(join(root, 'dist/evo-artifact.html'), 'utf8');
const server = createServer((req, res) => {
  const outer = !req.url.endsWith('page');
  res.writeHead(200, {'content-type': 'text/html;charset=utf-8', ...outer ? {} : {'content-security-policy': `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data: blob:; media-src ${req.url === '/none/page' ? "'none'" : 'blob:'}`}});
  res.end(outer ? `<!doctype html><body style="margin:0"><iframe src="page" sandbox="allow-scripts allow-downloads" style="border:0;width:100vw;height:100vh">` : `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${part}</body></html>`);
}).listen(0);
const gpu = process.env.GPU === '0' ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'];
const browser = await chromium.launch({args: [...gpu, '--mute-audio']});
await Promise.all([['streamed: ', '', true], ['decoded: ', 'none/', false]].map(async ([name, path, first]) => {
  const ok = (n, ...a) => check(name + n, ...a);
  const page = await (await browser.newContext({viewport: {width: 1100, height: 780}})).newPage(), errors = [];page.on('pageerror', e => errors.push(e.message));page.setDefaultTimeout(12000);
  await page.goto(`http://evo.localhost:${server.address().port}/${path}`);const f = page.frames()[1];await f.waitForFunction(() => window.__evo && window.__music);
  const E = (g, a) => f.evaluate(g, a), text = s => f.$eval(s, e => e.textContent), until = (g, a, ms = 9000) => f.waitForFunction(g, a, {timeout: ms}).then(() => true, () => false);
  const start = await E(() => ({n: window.__evo.N, m: window.__evo.meta()}));
  ok('starts in the ring world', start.n === 256 && start.m.prof === 2 && start.m.K === 32 && start.m.L === 160 && start.m.seed === 2304955781);
  const choose = async files => {const [c] = await Promise.all([page.waitForEvent('filechooser'), f.click('#mus-on')]);await c.setFiles(files)};
  await choose([long, short]);await E(() => window.__music.young(0));
  ok('the button asks for files and the first one plays', await until(() => window.__music.last().f?.on > .5 && document.getElementById('mus-name').textContent === 'kicks'), await text('#mus-say'));
  const beats = await E(async () => {let n = 0, was = null, blooms = 0;const t = performance.now();while (performance.now() - t < 5000) {const l = window.__music.last();if (l !== was) {was = l;n += l.f.beat ? 1 : 0;if (l.touch?.drops.length) blooms++}await new Promise(requestAnimationFrame)}return {n, blooms}});
  ok('ten kicks in five seconds are heard, and blooms follow', beats.n >= 9 && beats.n <= 11 && beats.blooms > 0, JSON.stringify(beats));
  ok('the time runs', /^0:0[4-9] of 0:30$/.test(await text('#mus-time')), await text('#mus-time'));
  if (process.argv[2] && first) await page.screenshot({path: process.argv[2]});
  await f.click('#mus-hold');await page.waitForTimeout(400);const at = await text('#mus-time');
  ok('pause: silence, and the time stands', await until(() => window.__music.last().f.on < .05) && at === await text('#mus-time') && (await text('#mus-hold')) === 'play', at);
  await f.click('#mus-hold');ok('play goes on from there', await until(() => window.__music.last().f.on > .5), await text('#mus-time'));
  await f.click('#pause');await page.waitForTimeout(400);const at2 = await text('#mus-time');await page.waitForTimeout(1300);
  ok('pausing the world pauses the song', at2 === await text('#mus-time') && (await text('#mus-hold')) === 'play', at2);
  await f.click('#pause');ok('and both go on together', await until(t => document.getElementById('mus-time').textContent !== t && window.__music.last().f.on > .5, at2, 4000), await text('#mus-time'));
  await f.$eval('#mus-seek', e => {e.value = 950;e.dispatchEvent(new Event('change'))});
  ok('the slider moves in the song', await until(() => /^0:2[89] of/.test(document.getElementById('mus-time').textContent), null, 1500), await text('#mus-time'));
  ok('the next file follows', await until(() => document.getElementById('mus-name').textContent === 'short', null, 5000));
  ok('and at the end the music stops', await until(() => document.getElementById('mus-name').textContent === 'off' && /ended/.test(document.getElementById('mus-say').textContent), null, 8000) && !(await f.isVisible('#mus-hold')), await text('#mus-say'));
  await choose([bad]);ok('a file that is no music is named', await until(() => /^broken.mp3 cannot be played/.test(document.getElementById('mus-say').textContent), null, 12000), await text('#mus-say'));
  await choose([long]);await until(() => window.__music.kind() === 'sound');await f.click('#mus-on');
  ok('the button also stops', (await text('#mus-name')) === 'off' && (await E(() => window.__music.kind())) === '');
  ok('no errors on the page', !errors.length, errors.join('; '));await page.context().close();
}));
await browser.close();server.close();console.log(fails ? `${fails} failed` : 'all pass');process.exit(fails ? 1 : 0);
