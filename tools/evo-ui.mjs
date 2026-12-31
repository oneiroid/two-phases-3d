// Drives the Evo world panel and keys with real input and reports pass/fail for each.
// Usage: NODE_PATH=$(npm root -g) node tools/evo-ui.mjs [page]   (default evo/index.html; dist/evo.html checks the build; GPU=1 uses the real GPU)
import {createRequire} from 'node:module';import {createServer} from 'node:http';import {readFile} from 'node:fs/promises';import {join, extname, dirname} from 'node:path';import {fileURLToPath} from 'node:url';
const {chromium} = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), file = process.argv[2] || 'evo/index.html';
const server = createServer(async (q, r) => {try {const p = join(root, new URL(q.url, 'http://x').pathname);r.writeHead(200, {'content-type': extname(p) === '.js' ? 'text/javascript' : extname(p) === '.css' ? 'text/css' : 'text/html'});r.end(await readFile(p))} catch {r.writeHead(404);r.end()}}).listen(0);
const b = await chromium.launch({args: process.env.GPU ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
const page = await b.newPage({viewport: {width: 1280, height: 800}});const errs = [];page.on('pageerror', e => errs.push(e.message));
let fails = 0;const ok = (n, c, i = '') => {if (!c) fails++;console.log((c ? 'pass  ' : 'FAIL  ') + n + (i ? '  ' + i : ''))};
const base = `http://localhost:${server.address().port}/${file}?n=128`;
const E = f => page.evaluate(f);
const t = () => page.$eval('#wname', e => e.textContent);
const hash = () => E(() => decodeURIComponent(location.hash));
const set = async (sel, v) => {await page.fill(sel, '' + v);await page.press(sel, 'Enter')};
// a fingerprint of the whole state: live cells and a checksum over the genomes
const print = () => E(() => {const s = window.__evo.state();let h = 0;for (let i = 0; i < s.genome.length; i++) h = (Math.imul(h, 31) + s.genome[i]) >>> 0;return `${s.gen}:${s.alive.reduce((a, c) => a + c, 0)}:${h}`});

// what is folded away opens like for a person
const unfold = () => E(() => {for (const d of document.querySelectorAll('#tr, #tr details')) d.open = true});
const hold = () => E(() => {window.__evo.pause(true);window.__evo.seedWorld()});   // the page may have run a few frames before the pause
const OLD = '#sp=R5,B31..45,S30..57,W0;R3,B11..17,S8..18,W0&r=1..10&w=-2..2&seed=';      // the old pair on the square, every meta-rule off
// the worlds to start from: the page opens in the first, and each opens as a world of its own and is recognised from its address
{
  await page.goto(base);await page.waitForFunction(() => window.__evo);await hold();
  const names = await page.$$eval('#preset option', o => o.map(x => x.textContent)), first = await hash(), seen = new Set();
  ok('the page opens in the first world of the list', (await page.$eval('#preset', e => e.value)) === '0' && names.length >= 5, names.join(', '));
  await E(() => {document.getElementById('tr').open = true});
  for (let i = names.length; i--;) {await page.selectOption('#preset', '' + i);seen.add(await hash());if ((await page.$eval('#preset', e => e.value)) !== '' + i) ok('recognised: ' + names[i], false)}
  ok('every one is another world, and the first comes back as it was', seen.size === names.length && first.replace(/&seed=.*/, '') === (await hash()).replace(/&seed=.*/, ''));
  ok('all of them are round', (await E(() => window.__evo.meta().shape)) === 1 && [...seen].every(h => h.includes('&shape=1&')));
  await set('#rhi', 4);ok('a change makes it a world of your own', (await page.$eval('#preset', e => e.selectedOptions[0].textContent)) === 'a world of your own');
  await page.selectOption('#preset', '0');ok('and choosing it again brings it back', (await hash()).replace(/&seed=.*/, '') === first.replace(/&seed=.*/, '') && names.length === (await page.$$('#preset option')).length);
}
// the kinds: every one has a colour of its own that can be changed, and a new one fits the world and looks unlike the others
{
  await E(() => {for (const d of document.querySelectorAll('#tr, #kinds')) d.open = true});
  const cols = () => page.$$eval('#sp .sw', s => s.map(e => e.value)), rules = () => E(() => window.__evo.species()), apart = c => Math.min(...c.flatMap((a, i) => c.slice(i + 1).map(b => Math.hypot(...[1, 3, 5].map(k => parseInt(a.slice(k, k + 2), 16) - parseInt(b.slice(k, k + 2), 16))))));
  while ((await rules()).length < 6) await page.click('#add');
  const r = await rules(), c = await cols(), m = await E(() => window.__evo.meta());
  ok('six kinds, all different, colours apart', new Set(r).size === 6 && apart(c) > 60 && (await page.$eval('#add', e => e.disabled)), `${apart(c).toFixed(0)}  ${c.join(' ')}  ${r.join(' ')}`);
  ok('each within the reach of the world', r.every(t => {const q = +/R(\d+)/.exec(t)[1];return q >= m.rlo && q <= m.rhi}));
  await page.click('#sp1-x');ok('removing one leaves the others their colours', (await cols()).join() === c.filter((_, i) => i !== 1).join() && (await rules()).join() === r.filter((_, i) => i !== 1).join());
  await E(() => window.__evo.step(4));const was = await print();
  const paint = async (i, v) => {await page.$eval(`#sp${i}-c`, (e, v) => {e.value = v;e.dispatchEvent(new Event('input', {bubbles: true}));e.dispatchEvent(new Event('change', {bubbles: true}))}, v)};
  await paint(0, '#ff8000');ok('a new colour: kept in the address, the world goes on', (await cols())[0] === '#ff8000' && /&col=ff8000,/.test(await hash()) && (await print()) === was, await hash());
  // on the screen: a grid of nothing but that kind is drawn in that colour
  const shot = async () => {await E(() => {const e = window.__evo;e.flat(true);e.calm(0);e.reset(null);e.put(64, 64, Array(60).fill('O'.repeat(60)), e.species()[0]);e.cam(64, 64, 12);document.querySelectorAll('.hud,#hint').forEach(x => {x.style.visibility = 'hidden'});return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))))});
    const b64 = (await page.screenshot({clip: {x: 636, y: 396, width: 12, height: 12}})).toString('base64');await E(() => document.querySelectorAll('.hud,#hint').forEach(x => {x.style.visibility = ''}));
    return page.evaluate(async t => {const i = await createImageBitmap(await (await fetch('data:image/png;base64,' + t)).blob()), c = new OffscreenCanvas(12, 12).getContext('2d');c.drawImage(i, 0, 0);const d = c.getImageData(0, 0, 12, 12).data;let b = [0, 0, 0];for (let k = 0; k < d.length; k += 4) if (d[k] + d[k + 1] + d[k + 2] > b[0] + b[1] + b[2]) b = [d[k], d[k + 1], d[k + 2]];return b}, b64)};
  const drawn = await shot();ok('and drawn on the grid', Math.hypot(drawn[0] - 255, drawn[1] - 128, drawn[2]) < 12, drawn.join());
  const link = await E(() => location.href);await page.goto('about:blank');await page.goto(link);await page.waitForFunction(() => window.__evo);await hold();
  ok('the address brings the colours back', (await cols())[0] === '#ff8000');
  await E(() => {for (const d of document.querySelectorAll('#tr, #kinds')) d.open = true});
  const shares = async () => {const q = /R(\d+),B(\d+)\.\.(\d+),S(\d+)\.\.(\d+)/.exec((await rules())[0]).slice(1).map(Number), of = +/\d+/.exec(await page.$eval('#sp .of', e => e.textContent))[0];return [q[0], q[1] / of, q[3] / of, q[4] / of]}, a = await shares();
  await set('#sp0-r', a[0] === 4 ? 5 : 4);const b = await shares();
  ok('another reach keeps the limits\' shares', a[0] !== b[0] && a.slice(1).every((v, i) => Math.abs(v - b[i + 1]) < .03), `${a.map(v => v.toFixed(2))} -> ${b.map(v => v.toFixed(2))}`);
}
await page.goto('about:blank');await page.goto(base + OLD + 5);await page.waitForFunction(() => window.__evo);await hold();
// the panel: few controls at first, the rest behind "advanced", an explanation behind every "?"
{
  const seen = () => page.$$eval('#tr .lab, #tr .q', e => e.filter(x => x.checkVisibility()).map(x => x.textContent).join(' '));
  ok('at first a few settings show', (await seen()) === 'start from ? texture ? reach ? mutation ? climate ? direction ? fade in ?', await seen());
  await page.click('#adv > summary');
  ok('advanced opens the rest', /takeover \?/.test(await seen()) && !/born/.test(await seen()), await seen());
  const q = await page.$$('.q'), rows = await page.$$eval('.row > label.lab', l => l.filter(x => !x.closest('#sp') && !x.closest('.row').querySelector('.q')).map(x => x.textContent));
  ok('every control has its explanation', q.length === (await page.$$('[data-help]')).length && !rows.length, `${q.length} explanations, without: ${rows}`);
  const b = await page.$('button[aria-label="About “takeover”"]'), text = () => page.$eval('#' + id, p => p.checkVisibility() && p.textContent), id = await b.getAttribute('aria-controls');
  ok('closed to begin with', !(await text()) && (await b.getAttribute('aria-expanded')) === 'false');
  await b.click();ok('"?" opens it under its row', /challenged/.test(await text()) && (await b.getAttribute('aria-expanded')) === 'true');
  await page.selectOption('#prof', '1');ok('and it stays open while a setting changes', !!(await text()));await E(() => {window.__evo.setMeta({prof: 0});window.__evo.seedWorld()});
  await b.click();ok('and closes it', !(await text()));
  await E(() => {for (const d of document.querySelectorAll('#mus, #mus details')) d.open = true});
  const wide = await E(() => [...document.querySelectorAll('#tr, #mus, #tr .row, #mus .row, #tr .scroll')].filter(e => e.checkVisibility() && e.scrollWidth > e.clientWidth + 1).map(e => e.id || e.textContent.slice(0, 30)));
  ok('nothing sticks out', !wide.length, wide.join(' | '));await E(() => {document.getElementById('mus').open = false});
}
await unfold();
ok('the default world has two species and μ 0', (await E(() => window.__evo.species().length)) === 2 && (await E(() => window.__evo.meta().mu32)) === 0 && (await t()) === '2 kinds at the start' && (await page.$eval('#muv', e => e.textContent)) === 'none', await t());
ok('each species shows its colour', (await page.$$eval('#sp .sw', s => s.map(e => e.value))).filter((c, i, a) => a.indexOf(c) === i).length === 2);
ok('the address carries species, meta-rules, start and seed', /^#sp=R.+;R.+&mu32=0&r=1\.\.10&w=-2\.\.2&kin=0&L=0&D=0&P=256&bw=0&sw=0&K=0&shape=0&prof=0&start=patches,0\.5&seed=\d+$/.test(await hash()), await hash());

// a link replays the same run
await E(() => window.__evo.step(12));
const run = await print(), link = await E(() => location.href);
await page.goto('about:blank');await page.goto(link);await page.waitForFunction(() => window.__evo);await unfold();await hold();await E(() => window.__evo.step(12));
ok('the address replays the run', (await print()) === run, run);

// phase 2h: the shape has no control any more; an address and the calls set it, and never convert limits
{
  const sp = () => E(() => window.__evo.species().join(' ')), sh = () => E(() => window.__evo.meta().shape), open = async h => {await page.goto('about:blank');await page.goto(base + h);await page.waitForFunction(() => window.__evo);await unfold();await hold()};
  const was = 'R5,B32..45,S30..57,W0 R3,B11..17,S8..18,W0';
  await open('#sp=R5,B32..45,S30..57,W0;R3,B11..17,S8..18,W0&shape=1&seed=5');
  ok('limits in an address are taken as they are', (await sh()) === 1 && (await sp()) === was && (await page.$eval('#sp .of', e => e.textContent)) === 'of 96', await sp());
  await E(() => window.__evo.seedWorld({species: ['R5,B31..45,S30..57,W0']}));
  ok('and in seedWorld', (await sp()) === 'R5,B31..45,S30..57,W0', await sp());
  await E(() => {window.__evo.setMeta({shape: 0});window.__evo.setMeta({shape: 1});window.__evo.reset(null);window.__evo.put(9, 9, ['O'], 'R7,B75..170,S99..176,W1')});
  ok('setMeta and put change no limits', (await sp()) === 'R5,B31..45,S30..57,W0' && (await E(() => window.__evo.state().genome.filter(Boolean).join())) === [75 + 512 * 7, 170 + 512 * 3, 99, 176].join(), await sp());
  await E(() => window.__evo.seedWorld());
  const link = await E(() => location.href);await E(() => window.__evo.step(6));const run = await print();
  await page.goto('about:blank');await page.goto(link);await page.waitForFunction(() => window.__evo);await unfold();await hold();await E(() => window.__evo.step(6));
  ok('the address replays a disc world', (await print()) === run, run);
  await open('#sp=R5,B34..45,S33..57,W2&shape=1&seed=5');
  ok('a square preset\'s name is not shown on the disc', !(await t()).includes('Bosco'), await t());
}

await page.goto('about:blank');await page.goto(base + '#R5,C0,M1,S34..58,B34..45,NM');await page.waitForFunction(() => window.__evo);await unfold();await E(() => window.__evo.pause(true));
// phase 2i: the weights change no limit, and the address carries them
{
  const sp = () => E(() => window.__evo.species().join(' ')), was = await sp();
  await page.selectOption('#prof', '3');
  ok('texture input: meta, address, limits untouched', (await E(() => window.__evo.meta().prof)) === 3 && (await hash()).includes('&prof=3&') && (await sp()) === was, await t());
  await E(() => {window.__evo.setMeta({prof: 2});window.__evo.seedWorld()});ok('old weights show while a world has them', (await page.$eval('#prof', e => e.selectedOptions[0].textContent)) === 'bold, old weights');
  await E(() => {window.__evo.setMeta({prof: 0});window.__evo.seedWorld()});
}
ok('a Golly M1 string in the address loads Bosco as one species, on the square', (await E(() => window.__evo.meta().shape)) === 0 && (await t()) === 'R5,B34..45,S33..57 · Bosco', await t());
await set('#sp0-r', 3);
ok('radius input changes the species', (await E(() => window.__evo.species()[0])) === 'R3,B14..18,S13..23,W2', await E(() => window.__evo.species()[0]));
ok('limits are clamped to the neighbourhood', (await page.$eval('#sp .of', e => e.textContent)) === 'of 48');
await set('#sp0-b0', 0);
ok('birth from nothing is refused', (await page.$eval('#sp0-b0', e => e.value)) === '1');
ok('the address follows', (await hash()).startsWith('#sp=R3,B1..18,S13..23,W2&'), await hash());
await set('#sp0-w', -.5);
ok('what a stranger counts for one kind, in halves', (await E(() => window.__evo.species()[0])) === 'R3,B1..18,S13..23,W-1');

await page.click('#add');
ok('a kind is added', (await E(() => window.__evo.species().length)) === 2 && (await t()) === '2 kinds at the start', (await E(() => window.__evo.species())).join(' '));
await page.click('#sp1-x');
ok('× removes a species', (await E(() => window.__evo.species().length)) === 1 && !(await page.$('#sp0-x')));

await page.focus('#mu');for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
ok('μ slider: five steps up is 1e-6', (await E(() => window.__evo.meta().mu32)) === Math.round(1e-6 * 2 ** 32) && (await page.$eval('#muv', e => e.textContent)) === '1 in 1 million' && (await hash()).includes('&mu32=4295&'), await page.$eval('#muv', e => e.textContent));
for (const [m, s] of [[279429, '1 in 15\u202f000'], [2 ** 32 * .1, '1 in 10'], [430, '1 in 10 million']]) {await E(`window.__evo.setMeta({mu32: ${Math.round(m)}});window.__evo.seedWorld()`);ok('mutation reads ' + s, (await page.$eval('#muv', e => e.textContent)) === s, await page.$eval('#muv', e => e.textContent))}
await page.focus('#mu');await page.keyboard.press('Home');
ok('μ slider goes to 0', (await E(() => window.__evo.meta().mu32)) === 0 && (await page.$eval('#muv', e => e.textContent)) === 'none');

await set('#rhi', 2);
ok('radius range clamps the species', (await E(() => window.__evo.meta().rhi)) === 2 && (await E(() => window.__evo.species()[0])).startsWith('R2,'), await E(() => window.__evo.species()[0]));
await set('#rlo', 5);
ok('radius range stays ordered', (await E(() => [window.__evo.meta().rlo, window.__evo.meta().rhi].join())) === '5,5');

await set('#L', 64);
ok('lifespan input: meta and address', (await E(() => window.__evo.meta().L)) === 64 && (await hash()).includes('&L=64&'));
ok('seeded ages are below the lifespan', await E(() => {const s = window.__evo.state();return s.alive.some(Boolean) && s.alive.every((a, i) => !a || s.age[i] < 64)}));
await set('#K', 25);
ok('takeover: meta and address', (await E(() => window.__evo.meta().K)) === 64 && (await hash()).includes('&K=64&') && (await page.$eval('#K', e => e.value)) === '25', await hash());
const slide = (v, id = '#clim') => page.$eval(id, (e, v) => {e.value = v;e.dispatchEvent(new Event('input'));e.dispatchEvent(new Event('change'))}, v);
await slide(25);
ok('climate: strength in per cent, and a year of its own', (await E(() => window.__evo.meta().clim + '/' + window.__evo.meta().year)) === '64/50000' && (await hash()).includes('&clim=64&year=50000&') && (await page.$eval('#climv', e => e.textContent)) === '25%', await hash());
await slide(0);
ok('no climate', !/clim/.test(await hash()) && (await page.$eval('#climv', e => e.textContent)) === 'none', await hash());
const kindsNow = () => E(() => window.__evo.species());
await slide(31.25, '#head');
ok('direction: in per cent, and the starting kinds get one each', (await E(() => window.__evo.meta().head)) === 5 && (await hash()).includes('&head=5&') && (await kindsNow()).every((r, i) => r.endsWith(',H' + (1 + 2 * i % 8))) && (await page.$eval('#headv', e => e.textContent)) === '31%', (await kindsNow()).join(' '));
ok('and cells carry it', await E(() => {const s = window.__evo.state();return s.alive.some(Boolean) && s.alive.every((a, i) => !a || s.genome[4 * i + 2] >> 12)}));
{const g = await E(() => {window.__evo.step(40);return JSON.stringify([...window.__evo.state().genome])}), link = await E(() => location.href);await page.goto('about:blank');await page.goto(link);await page.waitForFunction(() => window.__evo);await hold();
  ok('the address replays a world with directions', g === await E(() => {window.__evo.seedWorld();window.__evo.step(40);return JSON.stringify([...window.__evo.state().genome])}))}
await slide(0, '#head');
ok('no direction', !/head/.test(await hash()) && (await kindsNow()).every(r => !/H/.test(r)) && (await page.$eval('#headv', e => e.textContent)) === 'none', (await kindsNow()).join(' '));
await E(() => {window.__evo.setMeta({year: 0});for (const d of document.querySelectorAll('#tr, #tr details')) d.open = true});
await set('#K', 0);
await set('#bw', 12);await E(() => {window.__evo.setMeta({sw: 55});window.__evo.seedWorld()});
ok('window widths: meta, address, fitted species, b1 and s1 locked', (await E(() => [window.__evo.meta().bw, window.__evo.meta().sw].join())) === '31,55' && (await hash()).includes('&bw=31&sw=55&')
  && (await page.$eval('#sp0-b1', e => e.disabled)) && (await page.$eval('#sp0-s1', e => e.disabled)) && (await page.$eval('#bw', e => e.value)) === '12', await E(() => window.__evo.species().join(' ')));
await E(() => window.__evo.setMeta({sw: 0}));await set('#bw', 0);
ok('free widths unlock b1 and s1', !(await page.$eval('#sp0-b1', e => e.disabled)) && !(await page.$eval('#sp0-s1', e => e.disabled)) && (await page.$eval('#bw', e => e.value)) === '0');
await set('#L', 300);
ok('lifespan is clamped to 255', (await E(() => window.__evo.meta().L)) === 255 && (await page.$eval('#L', e => e.value)) === '255');
await E(() => window.__evo.setMeta({kin: 15, D: 20}));await E(() => window.__evo.seedWorld({layout: 'mixed', density: .25}));
ok('start layout and density', (await hash()).includes('&start=mixed,0.25&'), await hash());
await set('#seed', 42);
ok('seed input restarts from that seed', (await E(() => window.__evo.meta().seed)) === 42 && (await E(() => window.__evo.stats().gen)) === 0);
const s42 = await print();
await E(() => window.__evo.step(5));await page.click('#restart');
ok('restart goes back to the same start', (await print()) === s42);
await page.click('#reseed');
ok('reseed picks a new seed', (await E(() => window.__evo.meta().seed)) !== 42);
const kinLink = await E(() => location.href);
await page.goto('about:blank');await page.goto(kinLink);await page.waitForFunction(() => window.__evo);await unfold();await E(() => window.__evo.pause(true));
ok('kin and lifespan come back from the address', (await E(() => window.__evo.meta().kin)) === 15 && (await E(() => window.__evo.meta().L)) === 255 && (await page.$eval('#L', e => e.value)) === '255' && (await E(() => window.__evo.meta().D)) === 20);
await page.goto('about:blank');await page.goto(kinLink.replace(/&kin=\d+/, '').replace(/&L=\d+/, '').replace(/&D=\d+/, '').replace(/&P=\d+/, ''));await page.waitForFunction(() => window.__evo);await unfold();await E(() => window.__evo.pause(true));
ok('an address without kin, L, D or P means 0, 0, 0 and 256', (await E(() => window.__evo.meta().kin)) === 0 && (await E(() => window.__evo.meta().L)) === 0 && (await E(() => window.__evo.meta().D)) === 0 && (await E(() => window.__evo.meta().P)) === 256);

await page.focus('#c');
await page.keyboard.press('c');ok('C clears', (await E(() => {window.__evo.count();return window.__evo.stats().pop})) === 0);
const seed0 = await E(() => window.__evo.meta().seed);
await page.keyboard.press('n');ok('N reseeds', (await E(() => window.__evo.meta().seed)) !== seed0 && (await E(() => {window.__evo.count();return window.__evo.stats().pop})) > 0);
const sN = await print();await E(() => window.__evo.step(3));
await page.keyboard.press('b');ok('B restarts', (await print()) === sN);
// an old address with two=1 (a view that is gone) opens the same world
await page.goto('about:blank');await page.goto(base + '#sp=R5,B34..45,S33..57,W2&seed=5&two=1');await page.waitForFunction(() => window.__evo);await unfold();
ok('an old address with two=1 still loads', (await E(() => window.__evo.meta().seed)) === 5 && !/two=/.test(await hash()), await hash());
// the view: how far it zooms out, and where dragging stops
{
  const cam = () => E(() => window.__evo.camera()), wheel = async (d, n) => {for (let i = 0; i < n; i++) await page.mouse.wheel(0, d)}, near = (a, b) => Math.abs(a - b) < 1e-6;
  const drag = async (dx, dy) => {await page.mouse.move(640, 400);await page.mouse.down();await page.mouse.move(640 + dx, 400 + dy, {steps: 4});await page.mouse.up()};
  await page.mouse.move(700, 300);await wheel(400, 25);let c = await cam();
  const share = c => (c.zoom * 128) ** 2 / (c.W * c.H), box = c => [c.W / 2 - c.cx * c.zoom, c.H / 2 - (128 - c.cy) * c.zoom, c.W / 2 + (128 - c.cx) * c.zoom, c.H / 2 + c.cy * c.zoom];   // left, top, right, bottom
  ok('wheel out stops where the grid covers 30% of the screen', near(share(c), .3), share(c).toFixed(3));
  await drag(3000, 3000);c = await cam();
  ok('a small grid stops at the bottom right corner', near(box(c)[2], c.W) && near(box(c)[3], c.H), box(c).map(Math.round).join(' '));
  await drag(-3000, -3000);c = await cam();
  ok('and at the top left corner', near(box(c)[0], 0) && near(box(c)[1], 0), box(c).map(Math.round).join(' '));
  await drag(50, 30);const d = await cam();
  ok('between the edges it follows the pointer', near(box(d)[0], 50) && near(box(d)[1], 30), box(d).map(Math.round).join(' '));
  await page.setViewportSize({width: 900, height: 1000});await page.waitForFunction(() => window.__evo.camera().W === 900);await page.waitForTimeout(100);c = await cam();
  ok('resizing keeps the grid on the screen and above the limit', c.W === 900 && share(c) >= .3 - 1e-9 && box(c)[0] >= -1e-6 && box(c)[1] >= -1e-6 && box(c)[2] <= c.W + 1e-6 && box(c)[3] <= c.H + 1e-6, box(c).map(Math.round).join(' '));
  await page.setViewportSize({width: 1280, height: 800});await page.waitForFunction(() => window.__evo.camera().W === 1280);await page.waitForTimeout(100);
  await page.focus('#c');await page.keyboard.press('r');await wheel(-400, 2);
  await drag(20000, 20000);c = await cam();
  ok('a grid larger than the screen stops at its own edges', near(box(c)[0], 0) && near(box(c)[1], 0) && box(c)[2] > c.W && box(c)[3] > c.H, box(c).map(Math.round).join(' '));
  await drag(-20000, -20000);c = await cam();
  ok('on the other side too', near(box(c)[2], c.W) && near(box(c)[3], c.H), box(c).map(Math.round).join(' '));
  await E(() => window.__evo.cam(-500, 900, .001));c = await cam();
  ok('a programmatic view is limited too', near(share(c), .3) && box(c)[0] >= -1e-6 && box(c)[3] <= c.H + 1e-6, box(c).map(Math.round).join(' '));
}
// the speed control says its speed; fading in changes the drawing and the end of the address, never the world
{
  await page.goto(base);await page.waitForFunction(() => window.__evo);await hold();await unfold();
  const slide = (id, v) => page.$eval(id, (e, v) => {e.value = v;for (const k of ['input', 'change']) e.dispatchEvent(new Event(k, {bubbles: true}))}, v), text = id => page.$eval(id, e => e.textContent);
  ok('the speed stands beside its control', (await text('#spdv')) === '60/s');await slide('#spd', 8);ok('and follows it', (await text('#spdv')) === '240/s' && (await E(() => window.__evo.music.now().rate)) === 240);
  await E(() => {window.__evo.step(200)});await page.waitForTimeout(150);const same = await print(), at = await hash(), shot = async () => {await page.waitForTimeout(150);return (await page.screenshot({clip: {x: 500, y: 200, width: 200, height: 200}})).toString('base64')}, a = await shot();
  await slide('#fade', 0);const c = await shot();ok('fade in: another picture of the same world', a !== c && (await print()) === same && (await text('#fadev')) === 'off');
  ok('the address keeps it', (await hash()) === at + '&fade=0', (await hash()).slice(-20));
  await page.goto('about:blank');await page.goto(base + at + '&fade=0');await page.waitForFunction(() => window.__evo);ok('and brings it back', (await E(() => window.__evo.fade())) === 0);
  await slide('#fade', 40);ok('at its usual place the address is as before', !(await hash()).includes('fade'));
}
ok('no page errors', !errs.length, errs.join(' | '));
await b.close();server.close();console.log(fails ? `${fails} failed` : 'all passed');process.exit(fails ? 1 : 0);
