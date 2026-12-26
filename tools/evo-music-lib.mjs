// Shared by the evo-music tools: a server for the repo and a page of Evo on the real GPU (GPU=0: software), with the grid's state savable from outside.
import {createRequire} from 'node:module';import {createServer} from 'node:http';import {readFile} from 'node:fs/promises';import {join, extname, dirname, sep} from 'node:path';import {fileURLToPath} from 'node:url';
export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const HASH = '#sp=R5,B25..42,S24..46,W-1;R3,B8..14,S6..14,W-1&mu32=279429&r=1..6&w=-1..-1&kin=3&L=160&D=0&P=225&bw=47&sw=0&K=32&shape=1&prof=2&start=patches,0.5&seed=2304955781';
export let BASE = '';
// appended to evo.js for the tools only
const LOAD = `
const kept = [];
window.__save = () => {const s = state();kept.push({alive: Uint8Array.from(s.alive), age: Uint8Array.from(s.age), genome: Uint16Array.from(s.genome), gen, rcap});return kept.length};
window.__restore = id => {const k = kept[id - 1];upload(0, 0, N, N, k.alive, k.genome, k.age);gen = k.gen;rcap = k.rcap;snapGen = null};
`;
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wav': 'audio/wav', '.json': 'application/json'};
export async function openEvo({w = 1280, h = 720, extra = '', args = [], n = 256, file = 'evo/index.html', launch = {}, context = {}, hash = HASH} = {}) {
  const {chromium} = createRequire(import.meta.url)('playwright');
  const server = createServer(async (req, res) => {
    try {
      const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
      if (!p.startsWith(root + sep)) throw 0;
      const body = await readFile(p);
      res.writeHead(200, {'content-type': types[extname(p)] || 'application/octet-stream'});res.end(p.endsWith('evo.js') ? body + LOAD + extra : body);
    } catch {res.writeHead(404);res.end()}
  }).listen(0);
  const gpu = process.env.GPU === '0' ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'];
  const browser = await chromium.launch({args: [...gpu, ...args], ...launch});
  const page = await (await browser.newContext({viewport: {width: w, height: h}, ...context})).newPage();
  page.on('pageerror', e => {console.log('page error: ' + e.message);process.exit(1)});
  page.setDefaultTimeout(12000);
  BASE = `http://localhost:${server.address().port}/${file}?n=${n}${hash}`;
  return {page, browser, server, url: BASE, close: async () => {await browser.close();server.close()}};
}
