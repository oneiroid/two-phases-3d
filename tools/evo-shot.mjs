// Headless check of Evo (software WebGL unless GPU=1): steps the grid, checks it against a CPU reference, prints the census and saves screenshots.
// Usage: NODE_PATH=$(npm root -g) node tools/evo-shot.mjs <out-prefix> [step ...]
//   n:<size>            grid size for the run (default 256; must come first)
//   rule:<R5,B34..45,S33..57>   set the rule (Golly's M1 strings are read too)
//   fill:<density>      restart with random cells ('none' gives an empty grid)
//   put:<name>,<x>,<y>  place a pattern centred on a cell (glider, r-pentomino, bosco: Bosco's rule period-166 oscillator)
//   run:<gens>          step, printing the census every 2000 generations
//   check:<gens>        step one at a time on the GPU and on a CPU reference from the same cells; print the first generation that differs
//   meta:<json>         __evo.setMeta(json), e.g. meta:{"seed":7,"mu32":42949673,"rlo":1,"rhi":10,"wlo":-2,"whi":2,"kin":1,"shape":1}
//   world:<json>        __evo.seedWorld(json): start a phase 2 world (options as the page defines them)
//   check2:<gens>       phase 2: from __evo.state(), step the GPU and the CPU reference (tools/evo-ref.mjs) one generation at a time and compare
//                       alive and genome on every cell; on the first difference print the generation, the cell, both values and how the
//                       reference decided that cell. The reference takes every meta-rule from state() (kin, L included); live cells' ages
//                       from state().age are compared too.
//                       With one genome and mu32 0 it also compares with the phase 1 rule.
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
import {step as refStep, stepPlain, unpack, fmt} from './evo-ref.mjs';

const {chromium} = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const types = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css'};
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
let [out = 'evo', ...plan] = process.argv.slice(2);
let n = 256;
if (plan[0]?.startsWith('n:')) n = +plan.shift().slice(2);
const args = process.env.GPU ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({args});
const page = await browser.newPage({viewport: {width: +(process.env.VW || 1280), height: +(process.env.VH || 800)}});
const logs = [];
page.on('console', m => {if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('GPU stall')) logs.push(m.type() + ': ' + m.text())});
page.on('pageerror', e => logs.push('error: ' + e.message));
await page.goto(`http://localhost:${server.address().port}/evo/index.html?n=${n}#sp=R5,B31..45,S30..57,W0;R3,B11..17,S8..18,W0&r=1..10&w=-2..2&seed=1`);     // the old pair on the square, every meta-rule off
await page.waitForFunction(() => window.__evo, null, {timeout: 20000}).catch(() => {});
if (!(await page.evaluate(() => !!window.__evo))) {console.log(logs.join('\n'));await browser.close();server.close();process.exit(1)}
console.log('renderer:', await page.evaluate(() => {const g = document.createElement('canvas').getContext('webgl2'), e = g.getExtension('WEBGL_debug_renderer_info');return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'}));
await page.evaluate(() => window.__evo.pause(true));
const census = () => page.evaluate(() => {const p = window.__evo;p.count();const s = p.stats();s.alive = +s.alive.toFixed(4);return s});
const grid = () => page.evaluate(() => window.__evo.grid());
const state = () => page.evaluate(() => {const s = window.__evo.state();return {...s, meta: {...s.meta}, alive: Array.from(s.alive), genome: Array.from(s.genome), age: s.age ? Array.from(s.age) : null}});
// a decision trace with many candidates: keep the taken ones and the last three
const trim = log => {const c = log.filter(l => l.startsWith('candidate'));return c.length <= 12 ? log : [`${c.length} candidates; taken ones and the last three:`, ...c.filter((l, i) => l.endsWith('taken') || i >= c.length - 3), ...log.filter(l => !l.startsWith('candidate'))]};
const radii = st => {let a = 99, b = 0;for (const k of kinds(st)) {const r = +k.split(',')[0] >> 9;a = Math.min(a, r);b = Math.max(b, r)}return b ? `radii ${a}..${b}` : 'no live cells'};
const kinds = st => {const k = new Set();for (let p = 0; p < st.N * st.N; p++) if (st.alive[p]) k.add(Array.from(st.genome.slice(4 * p, 4 * p + 4)).join());return k};
let fails = 0;
for (const it of plan.length ? plan : ['run:2000', 'snap:start']) {
  const at = it.indexOf(':'), k = it.slice(0, at), v = it.slice(at + 1);
  if (k === 'run') for (let left = +v; left > 0; left -= 2000) {
    await page.evaluate(s => {for (let i = 0; i < s; i += 50) window.__evo.step(Math.min(50, s - i))}, Math.min(2000, left));
    console.log(JSON.stringify(await census()));
  }
  else if (k === 'check') {
    const [q, shape] = await page.evaluate(() => [window.__evo.rule(), window.__evo.meta().shape]);
    let g = Uint8Array.from(await grid()), bad = -1, diff = 0;
    const pop0 = g.reduce((a, c) => a + c, 0);
    for (let t = 1; t <= +v && bad < 0; t++) {
      g = stepPlain(g, n, q, shape);
      await page.evaluate(() => window.__evo.step(1));
      const gpu = await grid();
      diff = gpu.reduce((d, c, i) => d + (c !== g[i]), 0);
      if (diff) bad = t;
    }
    if (bad >= 0) fails++;
    console.log(`check R${q.r},B${q.b0}..${q.b1},S${q.s0}..${q.s1}${shape ? ' disc' : ''}: ${bad < 0 ? `GPU and CPU agree on every cell for ${v} generations (live cells ${pop0} -> ${g.reduce((a, c) => a + c, 0)})` : `FAIL: ${diff} cells differ at generation ${bad}`}`);
  }
  else if (k === 'check2') {
    const s0 = await state(), N = s0.N, m = s0.meta;
    let ref = {N, gen: s0.gen, meta: m, alive: Uint8Array.from(s0.alive), genome: Uint16Array.from(s0.genome), age: s0.age ? Uint8Array.from(s0.age) : undefined};
    if (!s0.age) console.log('  note: state() has no age; the reference starts every cell at age 0 and ages are not compared');
    if (m.L === undefined) console.log('  note: state().meta has no L; the reference uses L 0');
    if (m.kin === undefined) console.log('  note: state().meta has no kin; the reference uses kin 0');
    const k0 = kinds(ref), one = k0.size === 1 && !m.mu32 && !m.L ? unpack(...[...k0][0].split(',').map(Number)) : null;
    let plain = one ? Uint8Array.from(ref.alive) : null, bad = null, births = 0, muts = 0, aged = 0, smo = 0, skp = 0, chal = 0, took = 0, plainOk = !!one;
    const pop = st => st.alive.reduce((a, c) => a + c, 0), pop0 = pop(ref), t0 = Date.now();
    console.log(`check2 n ${N} gen ${s0.gen} meta ${JSON.stringify(m)}: ${pop0} live, ${k0.size} genome${k0.size === 1 ? '' : 's'}, ${radii(ref)}${one ? ` (${fmt(one)}; also checked against phase 1)` : ''}`);
    for (let t = 1; t <= +v && !bad; t++) {
      const prev = ref;
      ref = refStep(prev);births += ref.births;muts += ref.mutations;aged += ref.aged;smo += ref.smothered || 0;skp += ref.skipped || 0;chal += ref.challenged || 0;took += ref.taken || 0;
      await page.evaluate(() => window.__evo.step(1));
      const g = await state();
      if (g.gen !== ref.gen) {bad = {t, msg: `GPU reports gen ${g.gen}, reference ${ref.gen}`};break}
      let first = -1, diff = 0;
      for (let p = 0; p < N * N; p++) {
        let d = g.alive[p] !== ref.alive[p];
        for (let c = 0; c < 4 && !d; c++) d = g.genome[4 * p + c] !== ref.genome[4 * p + c];
        if (!d && g.age && ref.alive[p]) d = g.age[p] !== ref.age[p];   // age is part of the rule only where alive
        if (d) {diff++;if (first < 0) first = p}
      }
      if (plain) {
        plain = stepPlain(plain, N, one, m.shape);
        if (plainOk && plain.some((a, p) => a !== ref.alive[p])) {plainOk = false;console.log(`  reference differs from the phase 1 rule at generation ${ref.gen}`)}
      }
      if (first >= 0) {
        const x = first % N, y = Math.floor(first / N), ch = st => Array.from(st.genome.slice(4 * first, 4 * first + 4));
        const gg = ch(g), rg = ch(ref), was = prev.alive[first], tr = {x, y};
        refStep(prev, tr);
        bad = {t, msg: `${diff} cells differ at generation ${ref.gen} (step ${t}); first at cell (${x}, ${y}), index ${first}, alive before ${was}` +
          `\n  GPU:       alive ${g.alive[first]}, age ${g.age ? g.age[first] : '?'}, genome [${gg}]${g.alive[first] ? ' ' + fmt(unpack(...gg)) : ''}` +
          `\n  reference: alive ${ref.alive[first]}, age ${ref.age[first]}, genome [${rg}]${ref.alive[first] ? ' ' + fmt(unpack(...rg)) : ''}` +
          (was ? `\n  before: age ${prev.age ? prev.age[first] : 0}, genome [${ch(prev)}] ${fmt(unpack(...ch(prev)))}` : '') +
          `\n  reference decision at generation ${prev.gen}:\n    ` + trim(tr.log || []).join('\n    ')};
      }
      if (t % 50 === 0 || t === +v) console.log(`  gen ${ref.gen}: ${pop(ref)} live, ${kinds(ref).size} genomes, ${radii(ref)}, ${births} births, ${muts} mutations, ${aged} age deaths, ${smo} air deaths, ${skp} skips, ${took} of ${chal} challenges won so far, ${((Date.now() - t0) / t).toFixed(0)} ms per generation`);
    }
    if (bad || (one && !plainOk)) fails++;
    console.log(bad ? `check2 FAIL: ${bad.msg}` : `check2: GPU and reference agree on alive, genome${s0.age ? ' and age (live)' : ''} of every cell for ${v} generations (live ${pop0} -> ${pop(ref)}, ${kinds(ref).size} genomes, ${radii(ref)}, ${births} births, ${muts} mutations, ${aged} age deaths, ${smo} air deaths, ${skp} skips, ${took} of ${chal} challenges won)${one ? (plainOk ? '; equal to phase 1 throughout' : '; but NOT equal to phase 1') : ''}`);
  }
  else if (k === 'meta') await page.evaluate(m => window.__evo.setMeta(m), JSON.parse(v));
  else if (k === 'world') await page.evaluate(o => window.__evo.seedWorld(o), JSON.parse(v));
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
