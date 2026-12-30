// Time-lapse videos of sweep worlds, with the census along the way.
// Usage: NODE_PATH=$(npm root -g) node tools/evo-timelapse.mjs <out> <gens> <world> [<world> ...]
//        a world is <sweep>:<run>[:two][:<meta>=<value>...], read from live/sweep<sweep>/runs.jsonl: two = the two-step view,
//        K=64, shape=1 and the like change a meta-rule (shape=1 also takes the default pair's limits for the disc), seed=1 the start (the clip is then <id>-K64, and there is no replay check)
// Each world is replayed as the sweep runner starts it (setMeta + seedWorld). Two clips at 20 frames a second:
//   <id>.mp4        the whole run, FRAMES frames (default 400) spread evenly over <gens>
//   <id>-close.mp4  CLOSE frames (default 200) from <gens> on, CSTEP (default 2) generations apart
// <out>/worlds.json holds, per world, the meta-rules, the census series and whether the replay matches the sweep's census at its last
// generation (check). <out>/index.html rereads it every 3 s and shows <id>.jpg, the newest frame, until the clip exists.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {join, extname, dirname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {founders} from './evo-founders.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [out, gensS, ...ids] = process.argv.slice(2);
if (!ids.length) {console.log('usage: evo-timelapse.mjs <out> <gens> <sweep>:<run>[:two] ...');process.exit(2)}
const gens = +gensS, FRAMES = +(process.env.FRAMES || 400), CLOSE = +(process.env.CLOSE || 200), CSTEP = +(process.env.CSTEP || 2), FPS = 20, n = 256;
const every = gens / FRAMES, cens = +(process.env.CENSUS || 2500);
if (every % 2 || cens % every || CSTEP % 2) {console.log('gens / FRAMES must be even and divide CENSUS, and CSTEP must be even');process.exit(2)}
const jobs = ids.map(t => {
  const [s, i, ...o] = t.split(':'), set = o.filter(x => x.includes('=')).map(x => x.split('='));
  const run = readFileSync(join(root, `live/sweep${s}/runs.jsonl`), 'utf8').trim().split('\n').map(JSON.parse).find(r => r.i === +i);
  if (!run) throw new Error('no run ' + t);
  const {seed = run.seed, ...meta} = Object.fromEntries(set.map(([k, v]) => [k, +v]));
  return {id: `sweep${s}-${i}` + set.map(([k, v]) => '-' + k + v).join(''), two: o.includes('two'), changed: set.length > 0,
    run: {...run, seed, meta: {K: 0, shape: 0, prof: 0, fair: 0, clim: 0, year: 0, ...run.meta, ...meta}}};
});

const PAGE = `<!doctype html><meta charset="utf-8"><title>Evo time-lapse</title>
<style>body{font:13px/1.45 system-ui,sans-serif;margin:16px;background:#0b0d11;color:#cfd6e0}h1{font-size:15px;margin:0 0 4px}p{color:#8a95a5;margin:0 0 14px}
#g{display:grid;grid-template-columns:repeat(auto-fill,minmax(400px,1fr));gap:18px}article{background:#11151b;padding:10px}h2{font-size:14px;margin:0 0 6px}
video,img{display:block;width:100%;aspect-ratio:1;background:#000}button{font:inherit;background:#1c232d;color:#cfd6e0;border:0;padding:4px 10px;margin:8px 6px 0 0;cursor:pointer}
button[aria-pressed=true]{background:#3fb8a5;color:#06110f}svg{display:block;width:100%;height:34px;margin-top:6px}small{color:#8a95a5}a{color:#7fd1c7}</style>
<h1>Evo time-lapse</h1><p id="st"></p><div id="g"></div>
<script>
const cards = {}, blobs = {};
const line = (s, k, c) => {const v = s.map(x => x[k]), m = k === 'alive' ? 1 : Math.max(...v, 1);
  return '<svg viewBox="0 0 100 20" preserveAspectRatio="none"><polyline fill="none" stroke="' + c + '" vector-effect="non-scaling-stroke" points="' + v.map((y, i) => (i / Math.max(1, v.length - 1) * 100).toFixed(2) + ',' + (19 - y / m * 18).toFixed(2)).join(' ') + '"/></svg><small>' + (k === 'alive' ? 'alive' : 'kinds (effective)') + ', now ' + (k === 'alive' ? (v.at(-1) * 100).toFixed(0) + '%' : v.at(-1).toFixed(1) + ', highest ' + m.toFixed(1)) + '</small>'};
async function clip(c, w, which) {
  const f = w.id + (which === 'close' ? '-close' : '') + '.mp4';
  blobs[f] ||= URL.createObjectURL(await fetch(f).then(r => r.blob()));
  c.media.innerHTML = '<video controls autoplay loop muted playsinline src="' + blobs[f] + '"></video>';
  for (const b of c.btn.children) b.setAttribute('aria-pressed', b.dataset.k === which);
}
async function load() {
  const d = await fetch('worlds.json?' + Date.now()).then(r => r.json()).catch(() => null);if (!d) return;
  st.textContent = d.gens.toLocaleString('en') + ' generations each · ' + d.worlds.filter(w => w.done).length + ' of ' + d.total + ' done';
  for (const w of d.worlds) {
    let c = cards[w.id];
    if (!c) {const a = document.createElement('article');a.innerHTML = '<h2></h2><div class="m"></div><div class="b"></div><div class="s"></div>';g.append(a);
      c = cards[w.id] = {h: a.children[0], media: a.children[1], btn: a.children[2], s: a.children[3]};}
    if (c.done) continue;
    c.h.textContent = w.id + (w.two ? ' · two-step view' : '') + ' · generation ' + w.gen.toLocaleString('en') + (w.died ? ' · died' : '');
    if (w.series.length) c.s.innerHTML = line(w.series, 'alive', '#7fd1c7') + line(w.series, 'kindsEff', '#ffd166') + '<br><small><a href="' + w.link + '">open live</a></small>';
    if (w.done) {c.done = true;c.btn.innerHTML = '<button data-k="long">whole run</button>' + (w.close ? '<button data-k="close">after the end, ' + (d.cstep || 2) + ' generations a frame</button>' : '');
      for (const b of c.btn.children) b.onclick = () => clip(c, w, b.dataset.k);clip(c, w, 'long')}
    else c.media.innerHTML = '<img src="' + w.id + '.jpg?' + Date.now() + '">';
  }
}
load();setInterval(load, 3000);
</script>`;

await mkdir(out, {recursive: true});
await writeFile(join(out, 'index.html'), PAGE);
const state = {gens, cstep: CSTEP, total: jobs.length, worlds: []}, save = () => writeFile(join(out, 'worlds.json'), JSON.stringify(state));
await save();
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
const page = await browser.newPage({viewport: {width: 512, height: 512}});
page.on('pageerror', e => {console.log('page error: ' + e.message);process.exitCode = 1});
await page.goto(`http://localhost:${server.address().port}/evo/index.html?n=${n}#sp=R5,B31..45,S30..57,W0;R3,B11..17,S8..18,W0&r=1..10&w=-2..2&seed=1`);     // the old pair on the square, every meta-rule off
await page.waitForFunction(() => window.__evo, null, {timeout: 20000});
await page.evaluate(() => {
  window.__evo.pause(true);for (const e of document.querySelectorAll('.hud,#hint,#bar')) e.style.display = 'none';
  const l = document.createElement('div');l.id = 'evo-caption';l.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:99;font:12px ui-monospace,monospace;color:#fff;background:#000b;padding:2px 6px';document.body.append(l);
});
function encoder(file) {
  const p = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '25', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file], {stdio: ['pipe', 'inherit', 'inherit']});
  const end = new Promise((ok, no) => p.on('exit', c => c ? no(new Error('ffmpeg exit ' + c)) : ok()));
  return {add: b => new Promise(r => p.stdin.write(b, r)), end: () => {p.stdin.end();return end}};
}
const shot = async (g, id) => {
  await page.evaluate(([g, id, n]) => {
    const e = window.__evo;e.step(g - e.stats().gen);e.cam(n / 2, n / 2, 512 / n);document.getElementById('evo-caption').textContent = id + '  gen ' + g.toLocaleString('en');
    return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, [g, id, n]);
  return page.screenshot({type: 'jpeg', quality: 92});
};
for (const {id, two, changed, run} of jobs) {
  const t0 = Date.now(), w = {id, two, gen: 0, meta: run.meta, seed: run.seed, link: '', series: [], done: false};
  state.worlds.push(w);
  await page.evaluate(v => window.__evo.flat(v), two);
  // the link is the page's own address for the world it just started, so it carries the limits that are filmed
  w.link = `/evo/index.html?n=${n}` + await page.evaluate(([m, seed, sp]) => {const e = window.__evo;e.setMeta({...m, seed});e.seedWorld({seed, species: sp, density: .5, layout: 'patches'});return location.hash}, [run.meta, run.seed, founders(run.meta.shape)]);
  const long = encoder(join(out, id + '.mp4'));
  await long.add(await shot(0, id));
  for (let g = every; g <= gens; g += every) {
    if (g % cens === 0) {
      const c = await page.evaluate(async g => {const e = window.__evo;e.step(g - 1 - e.stats().gen);return e.census()}, g);
      w.series.push({gen: c.gen, alive: c.alive, aliveMean: c.aliveMean, change: c.change, change2: c.change2, blink: c.blink, structure: c.structure, kinds: c.kinds, kindsEff: c.kindsEff, genomes: c.genomes, lead: c.lead, novelty: c.novelty, top: c.top.slice(0, 3)});
      const ref = !changed && run.series.find(s => s.gen === g);
      if (ref) w.check = {gen: g, alive: c.alive, sweep: ref.alive, same: c.alive === ref.alive && c.lead === ref.lead};
    }
    const b = await shot(g, id);await long.add(b);w.gen = g;
    if (g % cens === 0) {await writeFile(join(out, id + '.jpg'), b);await save();if (!w.series.at(-1).alive) {w.died = true;break}}
  }
  await long.end();
  if (!w.died) {const cl = encoder(join(out, id + '-close.mp4'));for (let k = 0; k < CLOSE; k++) await cl.add(await shot(gens + CSTEP * k, id));await cl.end();w.close = true}
  w.done = true;w.secs = Math.round((Date.now() - t0) / 1000);await save();
  const e = w.series.at(-1);
  console.log(`${id} ${w.secs} s gen ${w.gen}${w.died ? ' DIED' : ''} alive ${e.alive} kinds ${e.kindsEff} novelty ${e.novelty} replay ${w.check ? (w.check.same ? 'same' : 'DIFFERS') + ' at ' + w.check.gen : 'not checked'}`);
}
await browser.close();server.close();
