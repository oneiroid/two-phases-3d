// Shared by the evo-music tools: a server for the repo and a page of Evo on the real GPU (GPU=0: software), with the grid's state savable from outside.
// rev: a commit whose evo.js is used instead of this one, to compare.
// helper: arguments for tools/evo-music.py, which then serves the page (['--play', 'x.wav']: that WAV is what the computer plays; []: its real output).
import {spawn, execFileSync} from 'node:child_process';import {createRequire} from 'node:module';import {createServer} from 'node:http';import {readFile} from 'node:fs/promises';import {join, extname, dirname, basename, sep} from 'node:path';import {fileURLToPath} from 'node:url';
export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const RING = '#sp=R5,B25..42,S24..46,W-1;R3,B8..14,S6..14,W-1&mu32=279429&r=1..6&w=-1..-1&kin=3&L=160&D=0&P=225&bw=47&sw=0&K=32&shape=1&prof=2&start=patches,0.5&seed=2304955781';
// The ring world; EVO_SET='mu32=139715&clim=64&year=50000' changes it for one run of a tool
export const HASH = (process.env.EVO_SET || '').split('&').filter(Boolean).reduce((h, kv) => {const k = kv.split('=')[0], at = new RegExp(`([#&])${k}=[^&]*`);return at.test(h) ? h.replace(at, `$1${kv}`) : h.replace('&start=', `&${kv}&start=`)}, RING);
export let BASE = '';
// appended to evo.js for the tools only
const LOAD = `
const kept = [];
window.__save = () => {const s = state();kept.push({alive: Uint8Array.from(s.alive), age: Uint8Array.from(s.age), genome: Uint16Array.from(s.genome), gen, rcap});return kept.length};
// Frames made in Node carry copies of their drops. A drop that sows gets its genome when it is first played, so all its copies must be one object.
const drops = new Map();window.__fresh = () => drops.clear();
window.__one = touch => touch && {...touch, drops: touch.drops.map(d => {if (!d.sow || d.sow.genome) return d;const k = JSON.stringify(d);if (!drops.has(k)) drops.set(k, d);return drops.get(k)})};
// grows the world to g generations (paused, from its seed) with every shader the music needs ready
window.__warm = g => {const e = window.__evo;e.pause(true);e.seedWorld();for (const prof of [0, 1, 2]) e.music.prepare({prof});e.music.prepare({}, {P: 40});for (let i = 0; i < g; i += 100) {e.step(100);e.count()}return e.stats().gen};
window.__restore = id => {window.__fresh();const k = kept[id - 1];upload(0, 0, N, N, k.alive, k.genome, k.age);gen = k.gen;rcap = k.rcap;snapGen = null};
`;
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wav': 'audio/wav', '.json': 'application/json'};
export async function openEvo({w = 1280, h = 720, extra = '', args = [], n = 256, file = 'evo/index.html', launch = {}, context = {}, hash = HASH, helper, rev} = {}) {
  const {chromium} = createRequire(import.meta.url)('playwright');
  const older = f => execFileSync('git', ['show', `${rev}:evo/${f}`], {cwd: root, encoding: 'utf8', maxBuffer: 1 << 24});
  const server = createServer(async (req, res) => {
    try {
      const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
      if (!p.startsWith(root + sep)) throw 0;
      const body = rev && dirname(p) === join(root, 'evo') ? older(basename(p)) : await readFile(p)       /* the whole page of that commit */;
      res.writeHead(200, {'content-type': types[extname(p)] || 'application/octet-stream'});res.end(p.endsWith('evo.js') ? body + LOAD + extra : body);
    } catch {res.writeHead(404);res.end()}
  }).listen(0);
  const own = helper && spawn('python3', [join(root, 'tools/evo-music.py'), '0', ...helper], {stdio: ['ignore', 'pipe', 'inherit']});
  const port = own ? await new Promise((ok, no) => {own.on('exit', no);own.stdout.once('data', d => ok(+/:(\d+)\//.exec(d)[1]))}) : server.address().port;
  const gpu = process.env.GPU === '0' ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'];
  const browser = await chromium.launch({args: [...gpu, ...args], ...launch});
  const page = await (await browser.newContext({viewport: {width: w, height: h}, ...context})).newPage();
  page.on('pageerror', e => {console.log('page error: ' + e.message);process.exit(1)});
  page.setDefaultTimeout(12000);
  if (own) await page.route('**/evo.js', async q => {const a = await q.fetch();q.fulfill({response: a, body: (rev ? older('evo.js') : await a.text()) + LOAD + extra})});
  BASE = `http://localhost:${port}/${file}?n=${n}${hash}`;
  return {page, browser, server, helper: own, url: BASE, close: async () => {await browser.close();server.close();own?.kill()}};
}
