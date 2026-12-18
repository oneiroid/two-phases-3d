// One Evo world, headless, with a species census every few generations (a stopgap until phase 3 builds the census into the page).
// Usage: NODE_PATH=$(npm root -g) node tools/evo-census.mjs <out-dir> <name> '<seedWorld json>' '<setMeta json>' <gens> [every=500] [n=512]
// Prints one line per census: gen, alive share, share of cells changed since the last census, distinct genomes, the share of each
// starting species and of all other genomes (mutants), and the top genome (the JSON lists the top five with their shares). Appends the same as JSON to <out-dir>/<name>.jsonl and
// saves <out-dir>/<name>-<gen>.png at every fifth census (and copies it to <name>-latest.png). GPU=1 uses the real GPU.
// With phase 2c (state() has age), the line ends with the mean age of live cells, and the JSON has it as `age`.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile, mkdir, appendFile, writeFile, copyFile} from 'node:fs/promises';
import {join, extname, dirname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const {chromium} = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [out, name, worldJ, metaJ, gensS, everyS = '500', nS = '512'] = process.argv.slice(2);
if (!gensS) {console.log('usage: evo-census.mjs <out-dir> <name> <world json> <meta json> <gens> [every] [n]');process.exit(2)}
const gens = +gensS, every = +everyS, n = +nS;
await mkdir(out, {recursive: true});
const jl = join(out, name + '.jsonl');
await writeFile(jl, '');

const types = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css'};
const server = createServer(async (req, res) => {
  try {
    const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(root + sep)) throw 0;
    res.writeHead(200, {'content-type': types[extname(p)] || 'application/octet-stream'});
    res.end(await readFile(p));
  } catch { res.writeHead(404);res.end() }
}).listen(0);
const args = process.env.GPU ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({args});
const page = await browser.newPage({viewport: {width: 800, height: 800}});
page.on('pageerror', e => console.log('page error: ' + e.message));
await page.goto(`http://localhost:${server.address().port}/evo/index.html?n=${n}`);
await page.waitForFunction(() => window.__evo, null, {timeout: 20000});
await page.evaluate(([w, m]) => {
  const e = window.__evo;e.pause(true);e.setMeta(m);e.seedWorld(w);
  const s = e.state(), k = [];
  for (let i = 0; i < s.N * s.N; i++) if (s.alive[i]) {const g = s.genome.slice(4 * i, 4 * i + 4).join(',');if (!k.includes(g)) k.push(g)}
  window.__start = k;window.__prev = null;
}, [JSON.parse(worldJ), JSON.parse(metaJ)]);
const census = () => page.evaluate(() => {
  const s = window.__evo.state(), NN = s.N * s.N, cnt = new Map();
  let alive = 0, changed = 0, ages = 0;
  for (let i = 0; i < NN; i++) {
    if (window.__prev && window.__prev[i] !== s.alive[i]) changed++;
    if (!s.alive[i]) continue;
    alive++;if (s.age) ages += s.age[i];
    const g = s.genome[4 * i] + ',' + s.genome[4 * i + 1] + ',' + s.genome[4 * i + 2] + ',' + s.genome[4 * i + 3];
    cnt.set(g, (cnt.get(g) || 0) + 1);
  }
  window.__prev = Uint8Array.from(s.alive);
  const sp = window.__start.map(g => +((cnt.get(g) || 0) / NN).toFixed(4));
  const mut = +((alive - window.__start.reduce((a, g) => a + (cnt.get(g) || 0), 0)) / NN).toFixed(4);
  const txt = g => {const u = g.split(',').map(Number);return `R${u[0] >> 9},B${u[0] & 511}..${u[1] & 511},S${u[2]}..${u[3]},W${(u[1] >> 9) - 2}`};
  const tops = [...cnt].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([g, c]) => [txt(g), +(c / NN).toFixed(4)]);
  return {gen: s.gen, alive: +(alive / NN).toFixed(4), changed: +(changed / NN).toFixed(4), genomes: cnt.size, species: sp, mutants: mut, top: tops[0]?.[0] || '-', tops, ...(s.age ? {age: alive ? +(ages / alive).toFixed(1) : 0} : {})};
});
const t0 = Date.now();
let i = 0;
for (let g = 0; g <= gens; g += every, i++) {
  if (g) await page.evaluate(k => window.__evo.step(k), every);
  const c = await census();
  c.s = +((Date.now() - t0) / 1000).toFixed(1);
  console.log(`${name} gen ${c.gen} alive ${c.alive} changed ${c.changed} genomes ${c.genomes} species ${c.species.join('/')} mutants ${c.mutants} top ${c.top} (${c.s} s)${c.age !== undefined ? ' age ' + c.age : ''}`);
  await appendFile(jl, JSON.stringify(c) + '\n');
  if (i % 5 === 0 || g + every > gens) {
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const shot = join(out, `${name}-${String(c.gen).padStart(6, '0')}.png`);
    await page.screenshot({path: shot});await copyFile(shot, join(out, name + '-latest.png'));
  }
  if (!c.alive) break;
}
await browser.close();server.close();
