// Evo sweep runner (PLAN.md, "Phases 4 and 5: runner and first sweep"). One Chromium, one page, many runs in a row.
// Usage: NODE_PATH=$(npm root -g) node tools/evo-sweep.mjs <out> <sweep-seed> <from> <count> [gens=20000] [every=1000] [n=256]
// Run i (from .. from + count − 1) draws its meta-rules and world seed from pcg(sweep-seed, i) alone, so any batch can be regenerated.
// Each run: setMeta (every meta-rule) + seedWorld (the default pair in patches at 0.5), census() every `every` generations, a final
// frame to <out>/frames/run-<i>.jpg, and one line in <out>/runs.jsonl: i, meta, seed, replay address, census series, gates, score.
// A run whose grid dies stops early. Writes <out>/index.html, the live page (it rereads runs.jsonl every few seconds).
// GPU=0 uses SwiftShader; anything else the real GPU.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile, writeFile, mkdir, appendFile} from 'node:fs/promises';
import {join, extname, dirname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const {chromium} = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [out, sweepS, fromS, countS, gensS = '20000', everyS = '1000', nS = '256'] = process.argv.slice(2);
if (!countS) {console.log('usage: evo-sweep.mjs <out> <sweep-seed> <from> <count> [gens] [every] [n]');process.exit(2)}
const sweep = +sweepS >>> 0, from = +fromS, count = +countS, gens = +gensS, every = +everyS, n = +nS;
const SPECIES = ['R5,B31..45,S30..57,W0', 'R3,B11..17,S8..18,W0'];

// ---- sampling: a small PRNG seeded from pcg(sweep, i) ----
const pcg = v => {const s = (Math.imul(v >>> 0, 747796405) + 2891336453) >>> 0, t = Math.imul((s >>> ((s >>> 28) + 4)) ^ s, 277803737) >>> 0;return ((t >>> 22) ^ t) >>> 0};
function sample(i) {
  let st = pcg(sweep ^ pcg(i + 0x9e37));
  const u = () => (st = pcg(st + 0x6d2b79f5)) / 2 ** 32, int = (lo, hi) => lo + Math.floor(u() * (hi - lo + 1));
  const mu = 10 ** (-5 + 2 * u()), wlo = int(-2, 0);
  const meta = {mu32: Math.round(mu * 2 ** 32), rlo: 1, rhi: int(3, 8), wlo, whi: int(wlo, 2), kin: int(0, 4),
    L: u() < .5 ? 0 : Math.round(8 * 16 ** u()), D: u() < 1 / 3 ? 0 : int(1, 8), P: u() < .5 ? 256 : int(128, 255),
    bw: u() < 1 / 3 ? 0 : int(10, 80), sw: u() < 1 / 3 ? 0 : int(20, 120)};
  return {meta, seed: pcg(st ^ 0xa5a5a5a5)};
}

// ---- score over the second half (PLAN.md): five gates in [0, 1], multiplied ----
const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0, cl = v => Math.max(0, Math.min(1, v));
function score(series, gens) {
  const h = series.filter(c => c.gen > gens / 2), m = k => mean(h.map(c => c[k]));
  if (!h.length || h[h.length - 1].alive === 0) return {gates: {alive: 0, change: 0, structure: 0, diversity: 0, turnover: 0}, score: 0, means: {}};
  const alive = m('aliveMean'), change = m('change'), structure = m('structure'), kindsEff = m('kindsEff');
  let leadChanges = 0;for (let k = 1; k < h.length; k++) if (h[k].lead !== h[k - 1].lead) leadChanges++;
  const novel = h[h.length - 1].novelty || 0;
  const gates = {
    alive: alive < .05 ? alive / .05 : alive <= .6 ? 1 : cl((.9 - alive) / .3),
    change: cl(change / .02), structure: cl((1 - structure) / .15), diversity: cl((kindsEff - 1) / 4), turnover: cl((leadChanges + novel) / 3)};
  for (const k in gates) gates[k] = +gates[k].toFixed(3);
  const s = Object.values(gates).reduce((a, v) => a * v, 1);
  return {gates, score: +s.toFixed(4), means: {alive: +alive.toFixed(4), change: +change.toFixed(4), structure: +structure.toFixed(3), kindsEff: +kindsEff.toFixed(2), leadChanges, novel}};
}

// ---- the live page ----
const PAGE = `<!doctype html><meta charset="utf-8"><title>Evo sweep</title>
<style>body{font:12px/1.4 system-ui,sans-serif;margin:12px;background:#0b0d11;color:#cfd6e0}a{color:#7fd1c7}
h1{font-size:14px;margin:0 0 6px}#sc{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}#sc figure{margin:0}#sc figcaption{font-size:11px;color:#8a95a5}
table{border-collapse:collapse}td,th{padding:3px 6px;border-bottom:1px solid #222a35;text-align:right;vertical-align:middle}th{color:#8a95a5;font-weight:400}
td.m{text-align:left;font:11px ui-monospace,monospace;color:#9aa6b6}img{display:block;width:96px;height:96px;image-rendering:pixelated}
.g{display:inline-block;width:30px}.g i{display:block;height:4px;background:#3fb8a5}.z{color:#ff5a45}</style>
<h1>Evo sweep <span id="st"></span></h1><div id="sc"></div><table><thead><tr><th>#</th><th></th><th>score</th><th>alive</th><th>change</th><th>struct</th><th>kinds</th><th>turnover</th><th>means</th><th>meta-rules</th><th></th></tr></thead><tbody id="tb"></tbody></table>
<script>
const KEYS = [['μ', r => r.meta.mu32 / 2 ** 32, true], ['rhi', r => r.meta.rhi], ['wlo', r => r.meta.wlo], ['whi', r => r.meta.whi], ['kin', r => r.meta.kin], ['L', r => r.meta.L], ['D', r => r.meta.D], ['P', r => r.meta.P], ['bw', r => r.meta.bw], ['sw', r => r.meta.sw]];
const gate = v => '<span class="g" title="' + v + '"><i style="width:' + Math.round(v * 100) + '%"></i></span> ' + v.toFixed(2);
function scatter(name, f, log, runs) {
  const W = 150, H = 90, xs = runs.map(f), lo = Math.min(...xs), hi = Math.max(...xs), sx = v => 6 + (log ? Math.log(v / lo) / Math.log(hi / lo || 2) : (v - lo) / ((hi - lo) || 1)) * (W - 12);
  const top = Math.max(1e-6, ...runs.map(r => r.score)), sy = s => H - 6 - s / top * (H - 12);
  return '<figure><svg width="' + W + '" height="' + H + '" style="background:#11151b">' + runs.map((r, i) => '<circle cx="' + sx(xs[i]).toFixed(1) + '" cy="' + sy(r.score).toFixed(1) + '" r="2.5" fill="' + (r.score ? '#ffd166' : '#56606e') + '"><title>run ' + r.i + ' ' + name + ' ' + xs[i] + ' score ' + r.score + '</title></circle>').join('') + '</svg><figcaption>' + name + ' ' + (log ? lo.toExponential(0) + '…' + hi.toExponential(0) : lo + '…' + hi) + '</figcaption></figure>';
}
async function load() {
  const t = await fetch('runs.jsonl?' + Date.now()).then(r => r.ok ? r.text() : '').catch(() => '');
  const runs = t.trim().split('\\n').filter(Boolean).map(JSON.parse).sort((a, b) => b.score - a.score);
  document.getElementById('st').textContent = runs.length + ' runs · ' + runs.filter(r => r.score > 0).length + ' score above 0 · ' + new Date().toLocaleTimeString();
  if (runs.length) document.getElementById('sc').innerHTML = KEYS.map(([k, f, l]) => scatter(k, f, l, runs)).join('');
  document.getElementById('tb').innerHTML = runs.map((r, k) => {const m = r.meta, g = r.gates, e = r.means;
    return '<tr><td>' + (k + 1) + '</td><td><a href="' + r.link + '"><img loading="lazy" src="' + r.frame + '"></a></td><td>' + r.score.toFixed(3) + '</td><td>' + gate(g.alive) + '</td><td>' + gate(g.change) + '</td><td>' + gate(g.structure) + '</td><td>' + gate(g.diversity) + '</td><td>' + gate(g.turnover)
      + '</td><td class="m">' + (e.alive !== undefined ? 'alive ' + (e.alive * 100).toFixed(0) + '% chg ' + (e.change * 100).toFixed(1) + '% str ' + e.structure + ' kinds ' + e.kindsEff + ' lead× ' + e.leadChanges + ' new ' + e.novel : '<span class="z">died at ' + r.gen + '</span>')
      + '</td><td class="m">μ ' + (m.mu32 / 2 ** 32).toExponential(1) + ' r 1..' + m.rhi + ' w ' + m.wlo + '..' + m.whi + ' kin ' + m.kin + ' L ' + m.L + ' D ' + m.D + ' P ' + m.P + ' bw ' + m.bw + ' sw ' + m.sw + '</td><td><a href="' + r.link + '">replay</a> · run ' + r.i + '</td></tr>'}).join('');
}
load();setInterval(load, 5000);
</script>`;

await mkdir(join(out, 'frames'), {recursive: true});
await writeFile(join(out, 'index.html'), PAGE);

const types = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css'};
const server = createServer(async (req, res) => {
  try {
    const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(root + sep)) throw 0;
    res.writeHead(200, {'content-type': types[extname(p)] || 'application/octet-stream'});res.end(await readFile(p));
  } catch { res.writeHead(404);res.end() }
}).listen(0);
const args = process.env.GPU === '0' ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  : ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'];
const browser = await chromium.launch({args});
const page = await browser.newPage({viewport: {width: 512, height: 512}});
page.on('pageerror', e => console.log('page error: ' + e.message));
await page.goto(`http://localhost:${server.address().port}/evo/index.html?n=${n}`);
await page.waitForFunction(() => window.__evo, null, {timeout: 20000});
await page.evaluate(() => {window.__evo.pause(true);for (const e of document.querySelectorAll('.hud,#hint,#bar')) e.style.display = 'none'});

for (let i = from; i < from + count; i++) {
  const {meta, seed} = sample(i), t0 = Date.now();
  const address = await page.evaluate(([m, seed, sp]) => {
    const e = window.__evo;e.setMeta({...m, seed});e.seedWorld({seed, species: sp, density: .5, layout: 'patches'});
    return location.hash;
  }, [meta, seed, SPECIES]);
  const series = [];let cms = 0;
  for (let g = every; g <= gens; g += every) {
    const c = await page.evaluate(async g => {const e = window.__evo;e.step(g - 1 - e.stats().gen);return e.census()}, g);
    cms += c.ms;
    series.push({gen: c.gen, alive: c.alive, aliveMean: c.aliveMean, change: c.change, blink: c.blink, structure: c.structure, genomes: c.genomes, genomesEff: c.genomesEff,
      kinds: c.kinds, kindsEff: c.kindsEff, lead: c.lead, novelty: c.novelty, bodies: c.bodies, bodyMax: c.bodyMax, top: c.top.slice(0, 3)});
    if (!c.alive) break;
  }
  await page.evaluate(n => {window.__evo.cam(n / 2, n / 2, 512 / n);return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))}, n);
  const frame = `frames/run-${String(i).padStart(4, '0')}.jpg`;
  await page.screenshot({path: join(out, frame), type: 'jpeg', quality: 85});
  const sc = score(series, gens), secs = (Date.now() - t0) / 1000, last = series[series.length - 1];
  const line = {i, sweep, n, gens, every, meta, seed, address, link: `/evo/index.html?n=${n}${address}`, frame, gen: last.gen, ...sc, secs: +secs.toFixed(1), censusMs: cms, series};
  await appendFile(join(out, 'runs.jsonl'), JSON.stringify(line) + '\n');
  console.log(`run ${i} score ${sc.score} gates ${Object.values(sc.gates).join('/')} alive ${sc.means.alive ?? 0} gen ${last.gen} ${secs.toFixed(1)} s (census ${(cms / 1000).toFixed(1)} s) ${JSON.stringify(meta)}`);
}
await browser.close();server.close();
