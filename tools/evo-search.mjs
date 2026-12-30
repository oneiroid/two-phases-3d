// Search with takeover: runs many worlds, records their cells and a few measures of liveliness along the way.
// Usage: NODE_PATH=$(npm root -g) node tools/evo-search.mjs <out> <gens> <every> known <world> [<world> ...]
//        NODE_PATH=$(npm root -g) node tools/evo-search.mjs <out> <gens> <every> sample <search-seed> <from> <count> [shape=1]
//        NODE_PATH=$(npm root -g) node tools/evo-search.mjs <out> <gens> <every> breed <search-seed> <from> <count> <sweep>:<run> [shape=1]
//        a known world is <sweep>:<run>[:<meta>=<value>...], read from live/sweep<sweep>/runs.jsonl; seed=<number> gives another start
//        a sampled world i is drawn from pcg(search-seed, i) alone: even i is a variation of one of PARENTS (new world seed, each
//        meta-rule changed with chance 0.4), odd i a fresh draw from the ranges of evo-sweep.mjs; K is 32, 64, 128 or 256 in both
//        a bred world i is a child of that one run: a new world seed, each meta-rule (K too) nudged with chance 0.4, at least one of them;
//        children 0 and 1 change nothing but the seed, and show how far two runs of the parent differ. <out>/runs.jsonl lists the changes.
//        shape=1 puts every sampled or bred world on the disc (a known world takes it like any meta-rule); it is never drawn, so world i has the
//        same other meta-rules and seed as without it. Left out: the parent's shape, or the square. The founding pair is the shape's own.
// Every <every> generations (even): the genomes at g and who is alive at g + 2 go to <out>/raw/<id>.bin.gz (one gzip stream, per record
// N*N*4 uint16 then N*N uint8), and the measures of tools/evo-measure.mjs to the world's line in <out>/runs.jsonl. A census every 5000.
// A sampled or bred world stops at generation 10 000 if it is dead, frozen, full or plain noise. <out>/index.html shows the worlds as they land.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {createGzip} from 'node:zlib';
import {createWriteStream, readFileSync} from 'node:fs';
import {readFile, writeFile, mkdir, appendFile} from 'node:fs/promises';
import {join, extname, dirname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {frame, pair, lively} from './evo-measure.mjs';
import {founders, shapeArg} from './evo-founders.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [out, gensS, everyS, mode, ...rest] = process.argv.slice(2), gens = +gensS, every = +everyS, given = mode === 'known' ? undefined : shapeArg(rest), n = 256, CENS = 5000, STRIP = 10;
if (!rest.length || every % 2 || gens % every || CENS % every) {console.log('usage: see the top of the file; <every> must be even and divide <gens> and 5000');process.exit(2)}
const PAGE_AT = process.env.EVO_PAGE || 'evo/index.html?';      // another build of the page, for example 'live/lab/index.html?shape=2&'
const PARENTS = [[1, 113], [1, 134], [2, 133], [1, 199], [1, 62]];
const past = (s, i) => {const r = readFileSync(join(root, `live/sweep${s}/runs.jsonl`), 'utf8').trim().split('\n').map(JSON.parse).find(r => r.i === +i);if (!r) throw new Error(`no run ${s}:${i}`);return r};
const pcg = v => {const s = (Math.imul(v >>> 0, 747796405) + 2891336453) >>> 0, t = Math.imul((s >>> ((s >>> 28) + 4)) ^ s, 277803737) >>> 0;return ((t >>> 22) ^ t) >>> 0};
function sample(S, i, parent) {
  let st = pcg(S ^ pcg(i + 0x51ed));
  const u = () => (st = pcg(st + 0x6d2b79f5)) / 2 ** 32, int = (lo, hi) => lo + Math.floor(u() * (hi - lo + 1)), cl = (v, a, b) => Math.max(a, Math.min(b, v));
  const K = [32, 64, 128, 256][int(0, 3)];
  if (i % 2 && !parent) {
    const mu = 10 ** (-5 + 2 * u()), wlo = int(-2, 0);
    return {from: 'fresh', seed: pcg(st ^ 0xa5a5a5a5), meta: {mu32: Math.round(mu * 2 ** 32), rlo: 1, rhi: int(3, 8), wlo, whi: int(wlo, 2), kin: int(0, 4), L: u() < .5 ? 0 : Math.round(8 * 16 ** u()),
      D: u() < 1 / 3 ? 0 : int(1, 8), P: u() < .5 ? 256 : int(128, 255), bw: u() < 1 / 3 ? 0 : int(10, 80), sw: u() < 1 / 3 ? 0 : int(20, 120), K, shape: given ?? 0, prof: 0}};
  }
  const [s, r] = parent || PARENTS[int(0, PARENTS.length - 1)], was = {K: 0, shape: 0, prof: 0, ...past(s, r).meta, ...(given !== undefined && {shape: given})}, m = {...was}, hit = () => u() < .4;
  if (parent && i < 2) return {from: `${s}:${r}`, seed: pcg(st ^ 0xa5a5a5a5), meta: m, changes: {}};
  if (hit()) m.mu32 = Math.round(cl(m.mu32 / 2 ** 32 * 10 ** (u() - .5), 1e-5, 1e-3) * 2 ** 32);
  if (hit()) m.rhi = cl(m.rhi + (u() < .5 ? -1 : 1), 3, 8);
  if (hit()) {m.wlo = cl(m.wlo + int(-1, 1), -2, 1);m.whi = cl(m.whi + int(-1, 1), m.wlo, 2)}
  if (hit()) m.kin = cl(m.kin + (u() < .5 ? -1 : 1), 0, 5);
  if (hit()) m.L = u() < .2 ? 0 : Math.round(cl(m.L * 2 ** (2 * u() - 1), 8, 128));
  if (hit()) m.D = m.D ? cl(m.D + int(-2, 2), 0, 12) : int(0, 8);
  if (hit()) m.P = cl(m.P + int(-40, 40), 96, 256);
  if (hit()) m.bw = m.bw ? Math.round(cl(m.bw * 2 ** (u() - .5), 8, 100)) : (u() < .5 ? 0 : int(15, 80));
  if (hit()) m.sw = m.sw ? Math.round(cl(m.sw * 2 ** (u() - .5), 15, 140)) : (u() < .5 ? 0 : int(30, 120));
  m.whi = Math.max(m.wlo, m.whi);
  if (!parent) m.K = K;else if (hit()) m.K = cl(m.K * (u() < .5 ? .5 : 2), 8, 256);
  const changes = Object.fromEntries(Object.keys(m).filter(k => m[k] !== was[k]).map(k => [k, [was[k], m[k]]]));
  if (parent && !Object.keys(changes).length) return sample(pcg(S + 1), i, parent);
  return {from: `${s}:${r}`, seed: pcg(st ^ 0xa5a5a5a5), meta: m, ...(parent && {changes})};
}
const jobs = mode === 'known' ? rest.map((t, k) => {
  const [s, i, ...o] = t.split(':'), r = past(s, i), set = Object.fromEntries(o.map(x => x.split('=')).map(([k, v]) => [k, +v])), {seed = r.seed, ...m} = set;
  return {i: k, id: `sweep${s}-${i}` + Object.entries(set).map(([k, v]) => '-' + k + v).join(''), from: t, seed, meta: {K: 0, shape: 0, prof: 0, fair: 0, clim: 0, year: 0, ...r.meta, ...m}};
}) : Array.from({length: +rest[2]}, (_, k) => {const i = +rest[1] + k;return {i, id: `w${String(i).padStart(3, '0')}`, ...sample(+rest[0] >>> 0, i, mode === 'breed' && rest[3].split(':').map(Number))}});

const PAGE = `<!doctype html><meta charset="utf-8"><title>Evo search</title>
<style>body{font:13px/1.45 system-ui,sans-serif;margin:16px;background:#0b0d11;color:#cfd6e0}h1{font-size:15px;margin:0 0 12px}section{margin:0 0 16px}h2{font-size:13px;margin:0 0 4px;font-weight:600}small{color:#8a95a5;font-weight:400}
.s{display:grid;grid-template-columns:repeat(10,1fr);gap:3px}.s img{width:100%;aspect-ratio:1;display:block}svg{display:block;width:100%;height:30px;margin-top:3px;background:#11151b}a{color:#7fd1c7}</style>
<h1 id="h"></h1><div id="g"></div><script>
const P = (s, k, lo, hi, c) => '<polyline fill="none" stroke="' + c + '" vector-effect="non-scaling-stroke" points="' + s.map((x, i) => (i / Math.max(1, s.length - 1) * 100).toFixed(2) + ',' + (19 - Math.max(0, Math.min(1, (x[k] - lo) / (hi - lo))) * 18).toFixed(2)).join(' ') + '"/>';
let seen = 0;
async function load() {
  const [t, p] = await Promise.all(['runs.jsonl', 'progress.txt'].map(f => fetch(f + '?' + Date.now()).then(r => r.ok ? r.text() : '')));
  h.textContent = p;
  const runs = t.trim().split('\\n').filter(Boolean).map(JSON.parse);if (runs.length === seen) return;
  g.textContent = '';
  for (const r of runs.sort((a, b) => a.score - b.score)) {const e = document.createElement('section');
    e.innerHTML = '<h2>' + r.id + ' <small>from ' + r.from + ' · ' + 'score ' + r.score + ' · returns ' + r.returns + ' · ' + (r.changes ? 'changed ' + (Object.entries(r.changes).map(([k, [a, b]]) => k === 'mu32' ? 'mu x' + (b / a).toFixed(2) : k + ' ' + a + '→' + b).join(', ') || 'only the seed') + ' · ' : '') + (r.stop ? 'stopped: ' + r.stop + ' · ' : '') + JSON.stringify({...r.meta, mu32: undefined, mu: (r.meta.mu32 / 2 ** 32).toExponential(1)}) + ' · <a href="' + r.link + '">open live</a></small></h2><div class="s">' + r.strip.map(f => '<img loading="lazy" src="' + f + '">').join('')
      + '</div><svg viewBox="0 0 100 20" preserveAspectRatio="none">' + P(r.frames, 'order', 0, .6, '#7fd1c7') + P(r.frames, 'speed', 0, 1, '#ff7a5c') + '</svg><small>teal: structure (bottom = noise) · orange: change in 2 generations (top = everything)</small>';
    g.prepend(e)}
  seen = runs.length;
}
load();setInterval(load, 4000);
</script>`;
for (const d of ['raw', 'frames']) await mkdir(join(out, d), {recursive: true});
await writeFile(join(out, 'index.html'), PAGE);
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
const page = await browser.newPage({viewport: {width: 256, height: 256}});
page.on('pageerror', e => {console.log('page error: ' + e.message);process.exit(1)});
await page.goto(`http://localhost:${server.address().port}/${PAGE_AT}n=${n}#sp=R5,B31..45,S30..57,W0;R3,B11..17,S8..18,W0&r=1..10&w=-2..2&seed=1`);     // the old pair on the square, every meta-rule off
await page.waitForFunction(() => window.__evo, null, {timeout: 20000});
await page.evaluate(() => {window.__evo.pause(true);for (const x of document.querySelectorAll('.hud,#hint,#bar')) x.style.display = 'none'});
await page.evaluate(() => window.__evo.flat(true));       // the two-step view: kinds in flat colour, no birth flash

const T0 = Date.now();
for (const [k, job] of jobs.entries()) {
  const t0 = Date.now(), {id, meta, seed} = job;
  const address = await page.evaluate(([m, seed, sp]) => {const e = window.__evo;e.setMeta({...m, seed});e.seedWorld({seed, species: sp, density: .5, layout: 'patches'});return location.hash}, [meta, seed, founders(meta.shape)]);
  const gz = createGzip({level: 4}), file = createWriteStream(join(out, 'raw', id + '.bin.gz'));gz.pipe(file);
  const frames = [], series = [], strip = [];let prev = null, stop = null;
  for (let g = every; g <= gens && !stop; g += every) {
    if (g % CENS === 0) {
      const c = await page.evaluate(async g => {const e = window.__evo;e.step(g - 1 - e.stats().gen);return e.census()}, g);
      series.push({gen: c.gen, alive: c.alive, aliveMean: c.aliveMean, change: c.change, change2: c.change2, blink: c.blink, structure: c.structure, kinds: c.kinds, kindsEff: c.kindsEff, genomes: c.genomes, lead: c.lead, novelty: c.novelty, top: c.top.slice(0, 3)});
    }
    const pic = g % (gens / STRIP) === 0;
    if (pic) {
      await page.evaluate(([g, n]) => {const e = window.__evo;e.step(g - e.stats().gen);e.cam(n / 2, n / 2, 256 / n);return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))}, [g, n]);
      const f = `frames/${id}-${String(g).padStart(6, '0')}.jpg`;await page.screenshot({path: join(out, f), type: 'jpeg', quality: 88});strip.push(f);
    }
    const buf = Buffer.from(await page.evaluate(g => {
      const e = window.__evo;e.step(g - e.stats().gen);
      const a = Uint16Array.from(e.state().genome);e.step(2);const b = Uint8Array.from(e.grid()), u = new Uint8Array(a.byteLength + b.length);
      u.set(new Uint8Array(a.buffer));u.set(b, a.byteLength);
      let s = '';for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));return btoa(s);
    }, g), 'base64');
    if (!gz.write(buf)) await new Promise(r => gz.once('drain', r));
    const f = frame(buf, n, meta.shape), m = {gen: g, ...f.m, ...(prev ? pair(prev, f) : {})};prev = f;frames.push(m);
    if (g % 5000 === 0) await writeFile(join(out, 'progress.txt'), `${id}, world ${k + 1} of ${jobs.length}, generation ${g} of ${gens}, ${Math.round((Date.now() - T0) / 60000)} min so far`);
    if (!m.alive) stop = 'died';
    else if (mode !== 'known' && g === 10000) {
      const h = frames.slice(-5), av = q => h.reduce((s, x) => s + x[q], 0) / h.length;
      if (av('flips') < .001) stop = 'frozen';else if (av('alive') > .95) stop = 'full';else if (frames.slice(-10).every(x => x.clump < 1.4 && x.speed > .6)) stop = 'noise';
    }
  }
  gz.end();await new Promise(r => file.once('close', r));
  const line = {...job, n, gens, every, address, link: `/${PAGE_AT}n=${n}${address}`, gen: frames.at(-1).gen, stop, ...lively(frames, gens), strip, secs: Math.round((Date.now() - t0) / 1000), frames, series};
  await appendFile(join(out, 'runs.jsonl'), JSON.stringify(line) + '\n');
  console.log(`${id} from ${job.from} ${line.secs} s gen ${line.gen} score ${line.score} (structure ${line.structure} calm ${line.calm} renewal ${line.renewal}) returns ${line.returns}${stop ? ' STOPPED ' + stop : ''}`);
}
await writeFile(join(out, 'progress.txt'), `finished: ${jobs.length} worlds in ${Math.round((Date.now() - T0) / 60000)} min`);
await browser.close();server.close();
