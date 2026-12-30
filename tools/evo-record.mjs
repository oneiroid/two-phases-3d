// Records a sweep world's cells for offline study: genome of every cell and who is alive one generation later.
// Usage: NODE_PATH=$(npm root -g) node tools/evo-record.mjs <out> <gens> <every> <sweep>:<run>[:<meta>=<value>...] [<from>-<to>:<every> ...]
//        the last arguments add denser stretches. All generations are even.
// Writes <out>/g<gen>.bin.gz: N*N*4 uint16 (the genome texels, zero when dead; index y*N + x), then N*N uint8 (alive at gen + 1);
// <out>/progress.txt is the line to watch, <out>/index.html shows the newest frame.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {join, extname, dirname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {founders} from './evo-founders.mjs';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [out, gensS, everyS, world, ...dense] = process.argv.slice(2), gens = +gensS, n = 256;
const [s, i, ...o] = world.split(':'), set = Object.fromEntries(o.map(x => x.split('=')).map(([k, v]) => [k, +v]));
const run = readFileSync(join(root, `live/sweep${s}/runs.jsonl`), 'utf8').trim().split('\n').map(JSON.parse).find(r => r.i === +i);
const meta = {K: 0, shape: 0, prof: 0, ...run.meta, ...set};
const at = new Set();
for (let g = 0; g <= gens; g += +everyS) at.add(g);
for (const d of dense) {const [, a, b, e] = d.match(/^(\d+)-(\d+):(\d+)$/).map(Number);for (let g = a; g <= b; g += e) at.add(g)}
const list = [...at].sort((a, b) => a - b);
if (list.some(g => g % 2)) {console.log('generations must be even');process.exit(2)}
await mkdir(out, {recursive: true});
await writeFile(join(out, 'meta.json'), JSON.stringify({world, n, meta, seed: run.seed, gens: list}));
await writeFile(join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Evo recording</title><body style="font:14px system-ui;background:#0b0d11;color:#cfd6e0;margin:16px"><p id="p"></p><img id="i" width="512"><script>const f=async()=>{p.textContent=await fetch('progress.txt?'+Date.now()).then(r=>r.text());i.src='now.jpg?'+Date.now()};f();setInterval(f,2000)</script>`);
const {chromium} = createRequire(import.meta.url)('playwright');
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css'};
const server = createServer(async (req, res) => {
  try {
    const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(root + sep)) throw 0;
    res.writeHead(200, {'content-type': types[extname(p)] || 'application/octet-stream'});res.end(await readFile(p));
  } catch {res.writeHead(404);res.end()}
}).listen(0);
const browser = await chromium.launch({args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan']});
const page = await browser.newPage({viewport: {width: 512, height: 512}});
page.on('pageerror', e => {console.log('page error: ' + e.message);process.exit(1)});
await page.goto(`http://localhost:${server.address().port}/evo/index.html?n=${n}#sp=R5,B31..45,S30..57,W0;R3,B11..17,S8..18,W0&r=1..10&w=-2..2&seed=1`);     // the old pair on the square, every meta-rule off
await page.waitForFunction(() => window.__evo, null, {timeout: 20000});
await page.evaluate(([m, seed, sp]) => {
  const e = window.__evo;e.pause(true);for (const x of document.querySelectorAll('.hud,#hint,#bar')) x.style.display = 'none';
  e.setMeta({...m, seed});e.seedWorld({seed, species: sp, density: .5, layout: 'patches'});
}, [meta, run.seed, founders(meta.shape)]);
await page.evaluate(() => window.__evo.flat(true));
const t0 = Date.now();
for (const [k, g] of list.entries()) {
  const b64 = await page.evaluate(g => {
    const e = window.__evo;e.step(g - e.stats().gen);
    const a = Uint16Array.from(e.state().genome);e.step(1);const b = Uint8Array.from(e.state().alive), u = new Uint8Array(a.byteLength + b.length);
    u.set(new Uint8Array(a.buffer));u.set(b, a.byteLength);
    let s = '';for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));return btoa(s);
  }, g);
  await writeFile(join(out, `g${String(g).padStart(6, '0')}.bin.gz`), gzipSync(Buffer.from(b64, 'base64'), {level: 4}));
  if (k % 10 === 0 || k === list.length - 1) {
    await page.evaluate(n => {window.__evo.cam(n / 2, n / 2, 512 / n);return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))}, n);
    await writeFile(join(out, 'now.jpg'), await page.screenshot({type: 'jpeg', quality: 85}));
    const line = `generation ${g} of ${gens}, ${k + 1} of ${list.length} records, ${Math.round((Date.now() - t0) / 1000)} s`;
    await writeFile(join(out, 'progress.txt'), line);if (k % 50 === 0 || k === list.length - 1) console.log(line);
  }
}
await browser.close();server.close();
