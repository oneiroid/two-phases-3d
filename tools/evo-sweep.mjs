// Evo sweep runner (PLAN.md, "Phases 4 and 5: runner and first sweep"). One Chromium, one page, many runs in a row.
// Usage: NODE_PATH=$(npm root -g) node tools/evo-sweep.mjs <out> <sweep-seed> <from> <count> [gens=20000] [every=1000] [n=256] [shape=1]
//        node tools/evo-sweep.mjs --rescore <out>   (recomputes gates and score from <out>/runs.jsonl into <out>/runs-v2.jsonl, no stepping;
//        the live page reads it as index.html?runs=runs-v2.jsonl)
// Run i (from .. from + count − 1) draws its meta-rules and world seed from pcg(sweep-seed, i) alone, so any batch can be regenerated.
// shape=1 (last argument) runs the whole batch on the disc, with the default pair's limits for the disc; it is not drawn, so run i has the
// same other meta-rules and seed in both shapes. Left out: the square.
// Each run: setMeta (every meta-rule) + seedWorld (the default pair in patches at 0.5), census() every `every` generations, a final
// frame to <out>/frames/run-<i>.jpg (two-step runs also run-<i>-two.jpg, the two-step view of the same generation), and one line in <out>/runs.jsonl: i, meta, seed, replay address, census series, gates, score.
// A run whose grid dies stops early. Writes <out>/index.html, the live page (it rereads runs.jsonl every few seconds).
// GPU=0 uses SwiftShader; anything else the real GPU.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile, writeFile, mkdir, appendFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join, extname, dirname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {founders, shapeArg} from './evo-founders.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const rescore = process.argv[2] === '--rescore';
const argv = process.argv.slice(rescore ? 3 : 2), shape = shapeArg(argv) ?? 0;
const [out, sweepS, fromS, countS, gensS = '20000', everyS = '1000', nS = '256'] = argv;
if (rescore ? !out : !countS) {console.log('usage: evo-sweep.mjs <out> <sweep-seed> <from> <count> [gens] [every] [n] [shape=1]\n       evo-sweep.mjs --rescore <out>');process.exit(2)}
const sweep = +sweepS >>> 0, from = +fromS, count = +countS, gens = +gensS, every = +everyS, n = +nS;
if (!rescore && every % 2) {console.log('every must be even: census generations are the even phase (score v2)');process.exit(2)}

// ---- sampling: a small PRNG seeded from pcg(sweep, i) ----
const pcg = v => {const s = (Math.imul(v >>> 0, 747796405) + 2891336453) >>> 0, t = Math.imul((s >>> ((s >>> 28) + 4)) ^ s, 277803737) >>> 0;return ((t >>> 22) ^ t) >>> 0};
function sample(i) {
  let st = pcg(sweep ^ pcg(i + 0x9e37));
  const u = () => (st = pcg(st + 0x6d2b79f5)) / 2 ** 32, int = (lo, hi) => lo + Math.floor(u() * (hi - lo + 1));
  const mu = 10 ** (-5 + 2 * u()), wlo = int(-2, 0);
  const meta = {mu32: Math.round(mu * 2 ** 32), rlo: 1, rhi: int(3, 8), wlo, whi: int(wlo, 2), kin: int(0, 4),
    L: u() < .5 ? 0 : Math.round(8 * 16 ** u()), D: u() < 1 / 3 ? 0 : int(1, 8), P: u() < .5 ? 256 : int(128, 255),
    bw: u() < 1 / 3 ? 0 : int(10, 80), sw: u() < 1 / 3 ? 0 : int(20, 120), shape, prof: 0};
  return {meta, seed: pcg(st ^ 0xa5a5a5a5)};
}

// ---- score v2 over the second half (PLAN.md, "Score v2: two-step worlds"): five gates in [0, 1], multiplied ----
// Census generations are even, so alive is the even phase and 2·aliveMean − alive the odd one; the alive gate takes the worse phase.
// The change gate reads change2 (t − 2 to t). A series without change2 (sweep 1) keeps the old change gate, marked in changeGate.
// Runs with second-half blink >= 10% are labelled two-step.
const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0, cl = v => Math.max(0, Math.min(1, v));
const galive = a => a < .05 ? a / .05 : a <= .6 ? 1 : cl((.9 - a) / .3);
function score(series, gens) {
  const h = series.filter(c => c.gen > gens / 2), m = k => mean(h.map(c => c[k]));
  const has2 = h.length > 0 && h.every(c => c.change2 !== undefined), changeGate = has2 ? 'change2' : 'change (no change2 stored)';
  if (!h.length || h[h.length - 1].alive === 0) return {gates: {alive: 0, change: 0, structure: 0, diversity: 0, turnover: 0}, score: 0, means: {}, label: '', changeGate, version: 2};
  const A = m('alive'), B = mean(h.map(c => 2 * c.aliveMean - c.alive)), change = m(has2 ? 'change2' : 'change'), structure = m('structure'), kindsEff = m('kindsEff'), blink = m('blink');
  let leadChanges = 0;for (let k = 1; k < h.length; k++) if (h[k].lead !== h[k - 1].lead) leadChanges++;
  const novel = h[h.length - 1].novelty || 0;
  const gates = {alive: Math.min(galive(A), galive(B)), change: cl(change / .02), structure: cl((1 - structure) / .15), diversity: cl((kindsEff - 1) / 4), turnover: cl((leadChanges + novel) / 3)};
  for (const k in gates) gates[k] = +gates[k].toFixed(3);
  const s = Object.values(gates).reduce((a, v) => a * v, 1);
  return {gates, score: +s.toFixed(4), label: blink >= .1 ? 'two-step' : '', changeGate, version: 2,
    means: {aliveEven: +A.toFixed(4), aliveOdd: +B.toFixed(4), [has2 ? 'change2' : 'change']: +change.toFixed(4), blink: +blink.toFixed(4), structure: +structure.toFixed(3), kindsEff: +kindsEff.toFixed(2), leadChanges, novel}};
}

// ---- the live page ----
const PAGE = `<!doctype html><meta charset="utf-8"><title>Evo sweep</title>
<style>body{font:12px/1.4 system-ui,sans-serif;margin:12px;background:#0b0d11;color:#cfd6e0}a{color:#7fd1c7}
h1{font-size:14px;margin:0 0 6px}#sc{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}#sc figure{margin:0}#sc figcaption{font-size:11px;color:#8a95a5}
table{border-collapse:collapse}td,th{padding:3px 6px;border-bottom:1px solid #222a35;text-align:right;vertical-align:middle}th{color:#8a95a5;font-weight:400}
td.m{text-align:left;font:11px ui-monospace,monospace;color:#9aa6b6}img{display:block;width:96px;height:96px;image-rendering:pixelated}
.g{display:inline-block;width:30px}.g i{display:block;height:4px;background:#3fb8a5}.z{color:#ff5a45}</style>
<h1>Evo sweep <span id="st"></span></h1><div id="sc"></div><table><thead><tr><th>#</th><th></th><th>×2</th><th>score</th><th></th><th>alive</th><th>change</th><th>struct</th><th>kinds</th><th>turnover</th><th>means</th><th>meta-rules</th><th></th></tr></thead><tbody id="tb"></tbody></table>
<script>
const FILE = new URLSearchParams(location.search).get('runs') || 'runs.jsonl';
const KEYS = [['μ', r => r.meta.mu32 / 2 ** 32, true], ['rhi', r => r.meta.rhi], ['wlo', r => r.meta.wlo], ['whi', r => r.meta.whi], ['kin', r => r.meta.kin], ['L', r => r.meta.L], ['D', r => r.meta.D], ['P', r => r.meta.P], ['bw', r => r.meta.bw], ['sw', r => r.meta.sw]];
const gate = v => '<span class="g" title="' + v + '"><i style="width:' + Math.round(v * 100) + '%"></i></span> ' + v.toFixed(2);
function scatter(name, f, log, runs) {
  const W = 150, H = 90, xs = runs.map(f), lo = Math.min(...xs), hi = Math.max(...xs), sx = v => 6 + (log ? Math.log(v / lo) / Math.log(hi / lo || 2) : (v - lo) / ((hi - lo) || 1)) * (W - 12);
  const top = Math.max(1e-6, ...runs.map(r => r.score)), sy = s => H - 6 - s / top * (H - 12);
  return '<figure><svg width="' + W + '" height="' + H + '" style="background:#11151b">' + runs.map((r, i) => '<circle cx="' + sx(xs[i]).toFixed(1) + '" cy="' + sy(r.score).toFixed(1) + '" r="2.5" fill="' + (r.score ? '#ffd166' : '#56606e') + '"><title>run ' + r.i + ' ' + name + ' ' + xs[i] + ' score ' + r.score + '</title></circle>').join('') + '</svg><figcaption>' + name + ' ' + (log ? lo.toExponential(0) + '…' + hi.toExponential(0) : lo + '…' + hi) + '</figcaption></figure>';
}
async function load() {
  const t = await fetch(FILE + '?' + Date.now()).then(r => r.ok ? r.text() : '').catch(() => '');
  const runs = t.trim().split('\\n').filter(Boolean).map(JSON.parse).sort((a, b) => b.score - a.score);
  document.getElementById('st').textContent = FILE + ' · ' + (runs[0]?.changeGate ? 'change gate: ' + runs[0].changeGate + ' · ' : '') + runs.length + ' runs · ' + runs.filter(r => r.label === 'two-step').length + ' two-step · ' + runs.filter(r => r.score > 0).length + ' score above 0 · ' + new Date().toLocaleTimeString();
  if (runs.length) document.getElementById('sc').innerHTML = KEYS.map(([k, f, l]) => scatter(k, f, l, runs)).join('');
  document.getElementById('tb').innerHTML = runs.map((r, k) => {const m = r.meta, g = r.gates, e = r.means;
    return '<tr><td>' + (k + 1) + '</td><td><a href="' + r.link + '"><img loading="lazy" src="' + r.frame + '"></a></td><td>' + (r.frame2 ? '<a href="' + r.link + '"><img loading="lazy" src="' + r.frame2 + '" title="two-step view"></a>' : '') + '</td><td>' + r.score.toFixed(3) + '</td><td class="m">' + (r.label || '') + '</td><td>' + gate(g.alive) + '</td><td>' + gate(g.change) + '</td><td>' + gate(g.structure) + '</td><td>' + gate(g.diversity) + '</td><td>' + gate(g.turnover)
      + '</td><td class="m">' + (e.structure !== undefined ? (e.aliveEven !== undefined ? 'alive ' + (e.aliveEven * 100).toFixed(0) + '/' + (e.aliveOdd * 100).toFixed(0) + '% chg' + (e.change2 !== undefined ? '2 ' + (e.change2 * 100).toFixed(1) : ' ' + (e.change * 100).toFixed(1)) + '% blink ' + (e.blink * 100).toFixed(0) + '%' : 'alive ' + (e.alive * 100).toFixed(0) + '% chg ' + (e.change * 100).toFixed(1) + '%') + ' str ' + e.structure + ' kinds ' + e.kindsEff + ' lead× ' + e.leadChanges + ' new ' + e.novel : '<span class="z">died at ' + r.gen + '</span>')
      + '</td><td class="m">μ ' + (m.mu32 / 2 ** 32).toExponential(1) + ' r 1..' + m.rhi + ' w ' + m.wlo + '..' + m.whi + ' kin ' + m.kin + ' L ' + m.L + ' D ' + m.D + ' P ' + m.P + ' bw ' + m.bw + ' sw ' + m.sw + (m.shape ? ' disc' : '') + '</td><td><a href="' + r.link + '">replay</a> · run ' + r.i + '</td></tr>'}).join('');
}
load();setInterval(load, 5000);
</script>`;

await mkdir(join(out, 'frames'), {recursive: true});
await writeFile(join(out, 'index.html'), PAGE);
if (rescore) {
  const src = join(out, 'runs.jsonl'), dst = join(out, 'runs-v2.jsonl');
  if (!existsSync(src)) {console.log('no ' + src);process.exit(1)}
  const runs = (await readFile(src, 'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse);
  const lines = runs.map(r => {const {gates, score: old, means, label, changeGate, version, ...rest} = r;return {...rest, ...score(r.series, r.gens), v1: {score: old, gates}}});
  await writeFile(dst, lines.map(l => JSON.stringify(l)).join('\n') + '\n');
  const gates = new Set(lines.map(l => l.changeGate));
  console.log(`rescored ${lines.length} runs into ${dst}; change gate: ${[...gates].join(', ')}; ${lines.filter(l => l.score > 0).length} score above 0 (v1: ${runs.filter(r => r.score > 0).length}); ${lines.filter(l => l.label).length} two-step`);
  for (const l of lines.sort((a, b) => b.score - a.score).slice(0, 10)) console.log(`run ${l.i} score ${l.score} ${l.label || '-'} gates ${Object.values(l.gates).join('/')} v1 ${l.v1.score}`);
  process.exit(0);
}
const {chromium} = createRequire(import.meta.url)('playwright');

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
await page.goto(`http://localhost:${server.address().port}/evo/index.html?n=${n}#sp=R5,B31..45,S30..57,W0;R3,B11..17,S8..18,W0&r=1..10&w=-2..2&seed=1`);     // the old pair on the square, every meta-rule off
await page.waitForFunction(() => window.__evo, null, {timeout: 20000});
await page.evaluate(() => {window.__evo.pause(true);for (const e of document.querySelectorAll('.hud,#hint,#bar')) e.style.display = 'none'});

for (let i = from; i < from + count; i++) {
  const {meta, seed} = sample(i), t0 = Date.now();
  const address = await page.evaluate(([m, seed, sp]) => {
    const e = window.__evo;e.setMeta({...m, seed});e.seedWorld({seed, species: sp, density: .5, layout: 'patches'});
    return location.hash;
  }, [meta, seed, founders(shape)]);
  const series = [];let cms = 0;
  for (let g = every; g <= gens; g += every) {
    const c = await page.evaluate(async g => {const e = window.__evo;e.step(g - 1 - e.stats().gen);return e.census()}, g);
    cms += c.ms;
    series.push({gen: c.gen, alive: c.alive, aliveMean: c.aliveMean, change: c.change, change2: c.change2, blink: c.blink, structure: c.structure, genomes: c.genomes, genomesEff: c.genomesEff,
      kinds: c.kinds, kindsEff: c.kindsEff, lead: c.lead, novelty: c.novelty, bodies: c.bodies, bodyMax: c.bodyMax, top: c.top.slice(0, 3)});
    if (!c.alive) break;
  }
  await page.evaluate(n => {window.__evo.cam(n / 2, n / 2, 512 / n);return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))}, n);
  const frame = `frames/run-${String(i).padStart(4, '0')}.jpg`;
  await page.screenshot({path: join(out, frame), type: 'jpeg', quality: 85});
  const sc = score(series, gens), last = series[series.length - 1];
  let frame2;
  if (sc.label === 'two-step') {         // the same generation in the two-step view (even: census generations are even)
    frame2 = frame.replace('.jpg', '-two.jpg');
    await page.evaluate(() => window.__evo.flat(true));
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.screenshot({path: join(out, frame2), type: 'jpeg', quality: 85});
    await page.evaluate(() => window.__evo.flat(false));
  }
  const secs = (Date.now() - t0) / 1000;
  const line = {i, sweep, n, gens, every, meta, seed, address, link: `/evo/index.html?n=${n}${address}`, frame, ...(frame2 ? {frame2} : {}), gen: last.gen, ...sc, secs: +secs.toFixed(1), censusMs: cms, series};
  await appendFile(join(out, 'runs.jsonl'), JSON.stringify(line) + '\n');
  console.log(`run ${i} score ${sc.score}${sc.label ? ' two-step' : ''} gates ${Object.values(sc.gates).join('/')} alive ${sc.means.aliveEven ?? 0}/${sc.means.aliveOdd ?? 0} gen ${last.gen} ${secs.toFixed(1)} s (census ${(cms / 1000).toFixed(1)} s) ${JSON.stringify(meta)}`);
}
await browser.close();server.close();
