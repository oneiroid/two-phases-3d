// Continues a recorded world (tools/evo-record.mjs) from one of its generations under changed conditions, to test causes.
// Usage: NODE_PATH=$(npm root -g) node tools/evo-branch.mjs <record-dir> <out> <gens> <every> <name>|<gen>|<meta json>[|<genome>] ...
//        a genome (R8,B24..169,S92..176,W1) is given to every live cell; G1@0.25+G2 deals G1 to a random quarter and G2 to the rest;
//        cull105=G gives G to the cells with s0 < 105, sham105=G to as many random other cells. The recording has no ages, so live cells start at a random age:
//        compare branches with each other, never with the recording. The loader is added to the page here, not in evo.js.
// Writes <out>/<name>/g<gen>.bin.gz as evo-record does, <out>/<name>.jpg (newest frame) and <out>/index.html.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {gzipSync, gunzipSync} from 'node:zlib';
import {join, extname, dirname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [rec, out, gensS, everyS, ...specs] = process.argv.slice(2), gens = +gensS, every = +everyS;
const info = JSON.parse(readFileSync(join(rec, 'meta.json'), 'utf8')), n = info.n, jobs = specs.map(s => s.split('|')), done = [];
await mkdir(out, {recursive: true});
await writeFile(join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Evo branches</title><body style="font:13px system-ui;background:#0b0d11;color:#cfd6e0;margin:16px"><div id="g" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px"></div><script>const f=async()=>{const d=await fetch('list.json?'+Date.now()).then(r=>r.json()).catch(()=>[]);g.innerHTML=d.map(x=>'<div>'+x+'<img style="width:100%" src="'+x.split(' ')[0]+'.jpg?'+Date.now()+'"></div>').join('')};f();setInterval(f,3000)</script>`);
const LOAD = `
window.__load = ({b64, g, seed, genome}) => {
  const u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), q = new Uint16Array(u.buffer.slice(0, N * N * 8)), a = new Uint8Array(N * N), age = new Uint8Array(N * N), swap = genome && genome.match(/^(cull|sham)(\\d+)=(.+)$/), mix = genome && !swap ? genome.split('+').map(t => {const [q, p] = t.split('@');return [pack(parseRule(q)), p === undefined ? 1 : +p]}) : [];
  const pickOf = i => {let x = rnd(seed, i, g, 0, 0, 10) / 2 ** 32;for (const [q, p] of mix) if ((x -= p) < 0) return q;return mix.at(-1)[0]};
  let top = 1;
  if (swap) {
    const to = pack(parseRule(swap[3])), low = [], rest = [];
    for (let i = 0; i < N * N; i++) if (q[4 * i]) (q[4 * i + 2] < +swap[2] ? low : rest).push(i);
    if (swap[1] === 'sham') rest.sort((i, j) => rnd(seed, i, g, 0, 0, 11) - rnd(seed, j, g, 0, 0, 11));
    for (const i of swap[1] === 'cull' ? low : rest.slice(0, low.length)) q.set(to, 4 * i);
    window.__swapped = low.length / (low.length + rest.length);
  }
  for (let i = 0; i < N * N; i++) if (q[4 * i]) {a[i] = 1;age[i] = rnd(seed, i, g, 0, 0, 9) % Math.max(1, meta.L - 1);if (mix.length) q.set(pickOf(i), 4 * i);top = Math.max(top, q[4 * i] >> 9)}
  upload(0, 0, N, N, a, q, age);gen = g;rcap = top;
};`;
const {chromium} = createRequire(import.meta.url)('playwright');
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css'};
const server = createServer(async (req, res) => {
  try {
    const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(root + sep)) throw 0;
    const body = await readFile(p);
    res.writeHead(200, {'content-type': types[extname(p)] || 'application/octet-stream'});res.end(p.endsWith('evo.js') ? body + LOAD : body);
  } catch {res.writeHead(404);res.end()}
}).listen(0);
const browser = await chromium.launch({args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan']});
const page = await browser.newPage({viewport: {width: 384, height: 384}});
page.on('pageerror', e => {console.log('page error: ' + e.message);process.exit(1)});
await page.goto(`http://localhost:${server.address().port}/evo/index.html?n=${n}#sp=R5,B31..45,S30..57,W0;R3,B11..17,S8..18,W0&r=1..10&w=-2..2&seed=1`);     // the old pair on the square, every meta-rule off
await page.waitForFunction(() => window.__evo && window.__load, null, {timeout: 20000});
await page.evaluate(() => {window.__evo.pause(true);for (const x of document.querySelectorAll('.hud,#hint,#bar')) x.style.display = 'none'});
await page.evaluate(() => window.__evo.flat(true));
for (const [name, g0s, meta, genome] of jobs) {
  const g0 = +g0s, t0 = Date.now(), bin = gunzipSync(readFileSync(join(rec, `g${g0s.padStart(6, '0')}.bin.gz`)));
  await mkdir(join(out, name), {recursive: true});
  await page.evaluate(([m, seed, o]) => {window.__evo.setMeta({...m, seed});window.__load(o)}, [{shape: 0, prof: 0, ...info.meta, ...JSON.parse(meta)}, info.seed, {b64: bin.toString('base64'), g: g0, seed: info.seed, genome}]);
  for (let t = 0; t <= gens; t += every) {
    const b64 = await page.evaluate(g => {
      const e = window.__evo;e.step(g - e.stats().gen);const a = Uint16Array.from(e.state().genome), u8 = new Uint8Array(a.byteLength + e.N * e.N);
      u8.set(new Uint8Array(a.buffer));let s = '';for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768));
      e.cam(e.N / 2, e.N / 2, 384 / e.N);return btoa(s);
    }, g0 + t);
    await writeFile(join(out, name, `g${String(g0 + t).padStart(6, '0')}.bin.gz`), gzipSync(Buffer.from(b64, 'base64'), {level: 4}));
  }
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  await writeFile(join(out, name + '.jpg'), await page.screenshot({type: 'jpeg', quality: 85}));
  done.push(`${name} ${genome || ''} ${meta}`);await writeFile(join(out, 'list.json'), JSON.stringify(done));
  console.log((genome?.match(/^(cull|sham)/) ? `swapped ${(await page.evaluate(() => window.__swapped)).toFixed(3)} ` : '') + `${name} from ${g0} ${meta} ${genome || ''} ${Math.round((Date.now() - t0) / 1000)} s`);
}
await browser.close();server.close();
