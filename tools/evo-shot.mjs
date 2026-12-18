// Headless check of Evo (software WebGL unless GPU=1): steps the grid, checks it against a CPU reference, prints the census and saves screenshots.
// Usage: NODE_PATH=$(npm root -g) node tools/evo-shot.mjs <out-prefix> [step ...]
//   n:<size>            grid size for the run (default 256; must come first)
//   rule:<R5,B34..45,S33..57>   set the rule (Golly's M1 strings are read too)
//   fill:<density>      restart with random cells ('none' gives an empty grid)
//   put:<name>,<x>,<y>  place a pattern centred on a cell (glider, r-pentomino, bosco: Bosco's rule period-166 oscillator)
//   run:<gens>          step, printing the census every 2000 generations
//   check:<gens>        step one at a time on the GPU and on a CPU reference from the same cells; print the first generation that differs
//   period:<max>        step one at a time until the grid repeats the current one; print the period
//   bench:<gens>        time the steps (ms per generation)
//   cam:<x>,<y>,<zoom>  centre the view on a cell, at zoom CSS pixels per cell
//   live:<ms>           unpause and let the page run its own loop in real time, then pause again
//   snap:<name>         screenshot to <out-prefix>-<name>.png
// Viewport: VW and VH environment variables (default 1280×800). GPU=1 asks Chromium for the real GPU instead of SwiftShader.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join, extname, dirname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const {chromium} = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css'};
const server = createServer(async (req, res) => {
  try {
    const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(root + sep)) throw 0;
    res.writeHead(200, {'content-type': types[extname(p)] || 'application/octet-stream'});
    res.end(await readFile(p));
  } catch { res.writeHead(404);res.end() }
}).listen(0);

// run-length encoded patterns (b dead, o live, $ end of row)
const rle = s => s.replace(/!.*/, '').split('$').map(r => r.replace(/(\d*)([bo])/g, (_, k, c) => (c === 'o' ? 'O' : '.').repeat(+k || 1)));
const PATTERNS = {
  glider: ['.O.', '..O', 'OOO'],
  'r-pentomino': ['.OO', 'OO.', '.O.'],
  bosco: rle('6bo$4b5o$2b5ob2o$b5o3b2o$b4o5bo$4o5b3o$b4o3b3o$b5ob4o$2b8o$3b7o$4b5o!'),   // LifeWiki, Bosco's rule
};
// One generation of the rule on the CPU: sliding window sums along rows, then along columns, on the torus.
function cpuStep(g, N, {r, b0, b1, s0, s1}) {
  const h = new Int32Array(N * N), out = new Uint8Array(N * N), w = v => (v % N + N) % N;
  for (let y = 0; y < N; y++) {
    const o = y * N;let s = 0;
    for (let i = -r; i <= r; i++) s += g[o + w(i)];
    for (let x = 0; x < N; x++) {h[o + x] = s;s += g[o + w(x + r + 1)] - g[o + w(x - r)]}
  }
  for (let x = 0; x < N; x++) {
    let s = 0;
    for (let j = -r; j <= r; j++) s += h[w(j) * N + x];
    for (let y = 0; y < N; y++) {
      const i = y * N + x, n = s - g[i];
      out[i] = g[i] ? +(n >= s0 && n <= s1) : +(n >= b0 && n <= b1);
      s += h[w(y + r + 1) * N + x] - h[w(y - r) * N + x];
    }
  }
  return out;
}

let [out = 'evo', ...plan] = process.argv.slice(2);
let n = 256;
if (plan[0]?.startsWith('n:')) n = +plan.shift().slice(2);
const args = process.env.GPU ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({args});
const page = await browser.newPage({viewport: {width: +(process.env.VW || 1280), height: +(process.env.VH || 800)}});
const logs = [];
page.on('console', m => {if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('GPU stall')) logs.push(m.type() + ': ' + m.text())});
page.on('pageerror', e => logs.push('error: ' + e.message));
await page.goto(`http://localhost:${server.address().port}/evo/index.html?n=${n}`);
await page.waitForFunction(() => window.__evo, null, {timeout: 20000}).catch(() => {});
if (!(await page.evaluate(() => !!window.__evo))) {console.log(logs.join('\n'));await browser.close();server.close();process.exit(1)}
console.log('renderer:', await page.evaluate(() => {const g = document.createElement('canvas').getContext('webgl2'), e = g.getExtension('WEBGL_debug_renderer_info');return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'}));
await page.evaluate(() => window.__evo.pause(true));
const census = () => page.evaluate(() => {const p = window.__evo;p.count();const s = p.stats();s.alive = +s.alive.toFixed(4);return s});
const grid = () => page.evaluate(() => window.__evo.grid());
let fails = 0;
for (const it of plan.length ? plan : ['run:2000', 'snap:start']) {
  const at = it.indexOf(':'), k = it.slice(0, at), v = it.slice(at + 1);
  if (k === 'run') for (let left = +v; left > 0; left -= 2000) {
    await page.evaluate(s => {for (let i = 0; i < s; i += 50) window.__evo.step(Math.min(50, s - i))}, Math.min(2000, left));
    console.log(JSON.stringify(await census()));
  }
  else if (k === 'check') {
    const q = await page.evaluate(() => window.__evo.rule());
    let g = Uint8Array.from(await grid()), bad = -1, diff = 0;
    const pop0 = g.reduce((a, c) => a + c, 0);
    for (let t = 1; t <= +v && bad < 0; t++) {
      g = cpuStep(g, n, q);
      await page.evaluate(() => window.__evo.step(1));
      const gpu = await grid();
      diff = gpu.reduce((d, c, i) => d + (c !== g[i]), 0);
      if (diff) bad = t;
    }
    if (bad >= 0) fails++;
    console.log(`check R${q.r},B${q.b0}..${q.b1},S${q.s0}..${q.s1}: ${bad < 0 ? `GPU and CPU agree on every cell for ${v} generations (live cells ${pop0} -> ${g.reduce((a, c) => a + c, 0)})` : `FAIL: ${diff} cells differ at generation ${bad}`}`);
  }
  else if (k === 'period') {
    const g0 = (await grid()).join('');let p = -1;
    for (let t = 1; t <= +v; t++) {await page.evaluate(() => window.__evo.step(1));if ((await grid()).join('') === g0) {p = t;break}}
    console.log(p > 0 ? `period ${p}` : `no repeat within ${v} generations`);
  }
  else if (k === 'bench') {
    const ms = await page.evaluate(s => {const L = window.__evo;L.count();const t = performance.now();for (let i = 0; i < s; i += 50) L.step(Math.min(50, s - i));L.count();return (performance.now() - t) / s}, +v);
    const q = await page.evaluate(() => window.__evo.rule());
    console.log(`bench n ${n} R${q.r}: ${ms.toFixed(3)} ms per generation, ${Math.round(1000 / ms)} generations a second`);
  }
  else if (k === 'rule') await page.evaluate(r => window.__evo.setRule(r), v);
  else if (k === 'fill') await page.evaluate(d => window.__evo.reset(d), v === 'none' ? null : +v);
  else if (k === 'put') {const [name, x, y] = v.split(',');await page.evaluate(a => window.__evo.put(...a), [+x, +y, PATTERNS[name]])}
  else if (k === 'live') {await page.evaluate(() => window.__evo.pause(false));await page.waitForTimeout(+v);await page.evaluate(() => window.__evo.pause(true));console.log(JSON.stringify(await census()))}
  else if (k === 'cam') await page.evaluate(a => window.__evo.cam(...a), v.split(',').map(Number));
  else if (k === 'snap') {await page.waitForTimeout(400);await page.screenshot({path: `${out}-${v}.png`})}
  else throw new Error('unknown step ' + it);
}
if (logs.length) console.log(logs.join('\n'));
await browser.close();
server.close();
process.exit(fails ? 1 : 0);
