// One Evo world, headless, logging the page's census (__evo.census(), PLAN.md "Phase 3 census") every few generations.
// Usage: NODE_PATH=$(npm root -g) node tools/evo-census.mjs <out-dir> <name> '<seedWorld json>' '<setMeta json>' <gens> [every=500] [n=512]
// Steps every − 1 generations, then the census steps one more so it sees two consecutive states. Prints one line per census and appends
// the census as JSON to <out-dir>/<name>.jsonl, with the older fields kept for the live pages: changed (all flips, change + blink),
// species (share of each starting genome), mutants (all other live cells), top (the top genome). Saves <out-dir>/<name>-<gen>.png at
// every fifth census (and copies it to <name>-latest.png). GPU=1 uses the real GPU.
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
await page.goto(`http://localhost:${server.address().port}/evo/index.html?n=${n}#sp=R5,B31..45,S30..57,W0;R3,B11..17,S8..18,W0&r=1..10&w=-2..2&seed=1`);     // the old pair on the square, every meta-rule off
await page.waitForFunction(() => window.__evo, null, {timeout: 20000});
await page.evaluate(([w, m]) => {
  const e = window.__evo;e.pause(true);e.setMeta(m);e.seedWorld(w);
  window.__start = e.species();
}, [JSON.parse(worldJ), JSON.parse(metaJ)]);
const census = () => page.evaluate(async () => {
  const c = await window.__evo.census({of: window.__start});
  const sum = c.of.reduce((a, v) => a + v, 0);
  return {...c, changed: +(c.change + c.blink).toFixed(4), species: c.of, mutants: +(c.alive - sum).toFixed(4), tops: c.top, top: c.top[0]?.[0] || '-'};
});
const t0 = Date.now();
let i = 0;
for (let g = 0; g <= gens; g += every, i++) {
  if (g) await page.evaluate(g => window.__evo.step(g - 1 - window.__evo.stats().gen), g);   // the census steps the last one
  const c = await census();
  c.s = +((Date.now() - t0) / 1000).toFixed(1);
  console.log(`${name} gen ${c.gen} alive ${c.alive} (mean ${c.aliveMean}) change ${c.change} blink ${c.blink} struct ${c.structure} genomes ${c.genomes} (eff ${c.genomesEff}) kinds ${c.kinds} (eff ${c.kindsEff}) new ${c.novelty} bodies ${c.bodies} (max ${c.bodyMax}) top ${c.top} (${c.s} s, census ${c.ms} ms)`);
  await appendFile(jl, JSON.stringify(c) + '\n');
  if (i % 5 === 0 || g + every > gens) {
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const shot = join(out, `${name}-${String(c.gen).padStart(6, '0')}.png`);
    await page.screenshot({path: shot});await copyFile(shot, join(out, name + '-latest.png'));
  }
  if (!c.alive) break;
}
await browser.close();server.close();
