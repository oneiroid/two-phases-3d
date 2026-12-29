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
await page.goto(base);await page.waitForFunction(() => window.__evo);await hold();
// the panel: few controls at first, the rest behind "advanced", an explanation behind every "?"
{
  const seen = () => page.$$eval('#tr .lab, #tr .q', e => e.filter(x => x.checkVisibility()).map(x => x.textContent).join(' '));
  ok('at first only reach and mutation show', (await seen()) === 'reach ? mutation ?', await seen());
  await page.click('#adv > summary');
  ok('advanced opens the rest', /takeover \?/.test(await seen()) && !/born/.test(await seen()), await seen());
  const q = await page.$$('.q'), rows = await page.$$eval('.row > label.lab', l => l.filter(x => !x.closest('#sp') && !x.closest('.row').querySelector('.q')).map(x => x.textContent));
  ok('every control has its explanation', q.length === (await page.$$('[data-help]')).length && !rows.length, `${q.length} explanations, without: ${rows}`);
  const b = await page.$('button[aria-label="About “takeover”"]'), text = () => page.$eval('#' + id, p => p.checkVisibility() && p.textContent), id = await b.getAttribute('aria-controls');
  ok('closed to begin with', !(await text()) && (await b.getAttribute('aria-expanded')) === 'false');
  await b.click();ok('"?" opens it under its row', /challenged/.test(await text()) && (await b.getAttribute('aria-expanded')) === 'true');
  await page.selectOption('#prof', '1');ok('and it stays open while a setting changes', !!(await text()));await page.selectOption('#prof', '0');
  await b.click();ok('and closes it', !(await text()));
  await E(() => {for (const d of document.querySelectorAll('#mus, #mus details')) d.open = true});
  const wide = await E(() => [...document.querySelectorAll('#tr, #mus, #tr .row, #mus .row, #tr .scroll')].filter(e => e.checkVisibility() && e.scrollWidth > e.clientWidth + 1).map(e => e.id || e.textContent.slice(0, 30)));
  ok('nothing sticks out', !wide.length, wide.join(' | '));await E(() => {document.getElementById('mus').open = false});
}
await unfold();
ok('the default world has two species and μ 0', (await E(() => window.__evo.species().length)) === 2 && (await E(() => window.__evo.meta().mu32)) === 0 && (await t()) === '2 kinds at the start' && (await page.$eval('#muv', e => e.textContent)) === 'none', await t());
ok('each species shows its colour', (await page.$$eval('#sp .sw', s => s.map(e => getComputedStyle(e).backgroundColor))).filter((c, i, a) => a.indexOf(c) === i).length === 2);
ok('the address carries species, meta-rules, start and seed', /^#sp=R.+;R.+&mu32=0&r=1\.\.10&w=-2\.\.2&kin=0&L=0&D=0&P=256&bw=0&sw=0&K=0&shape=0&prof=0&start=patches,0\.5&seed=\d+$/.test(await hash()), await hash());

// a link replays the same run
await E(() => window.__evo.step(12));
const run = await print(), link = await E(() => location.href);
await page.goto('about:blank');await page.goto(link);await page.waitForFunction(() => window.__evo);await unfold();await hold();await E(() => window.__evo.step(12));
ok('the address replays the run', (await print()) === run, run);

// phase 2h: the shape. The panel converts the limits, an address and the calls never do
{
  const sp = () => E(() => window.__evo.species().join(' ')), sh = () => E(() => window.__evo.meta().shape), open = async h => {await page.goto('about:blank');await page.goto(base + h);await page.waitForFunction(() => window.__evo);await unfold();await hold()};
  await open('#sp=R5,B32..45,S30..57,W0;R3,B11..17,S8..18,W0&seed=5');
  const sq = await print(), was = await sp();
  await page.selectOption('#shape', '1');
  ok('shape input: meta, address and neighbourhood size', (await sh()) === 1 && (await hash()).includes('&shape=1&') && (await page.$eval('#sp .of', e => e.textContent)) === 'of 96', await t());
  ok('the panel keeps the limits\' shares', (await sp()) === 'R5,B26..36,S24..46,W0 R3,B8..13,S6..14,W0' && (await page.$eval('#sp0-b0', e => e.value)) === '26', await sp());
  ok('and restarts from the same seed', (await E(() => window.__evo.meta().seed)) === 5 && (await E(() => window.__evo.stats().gen)) === 0);
  await page.selectOption('#shape', '0');
  ok('switching back restores the limits and the world', (await sp()) === was && (await print()) === sq, await sp());
  await page.selectOption('#shape', '1');await set('#sp0-b0', 27);await page.selectOption('#shape', '0');
  ok('after an edit it converts again', (await sp()) === 'R5,B34..45,S30..58,W0 R3,B11..17,S8..19,W0', await sp());
  await open('#sp=R5,B32..45,S30..57,W0;R3,B11..17,S8..18,W0&shape=1&seed=5');
  ok('limits in an address are taken as they are', (await sh()) === 1 && (await sp()) === was && (await page.$eval('#shape', e => e.value)) === '1', await sp());
  await E(() => window.__evo.seedWorld({species: ['R5,B31..45,S30..57,W0']}));
  ok('and in seedWorld', (await sp()) === 'R5,B31..45,S30..57,W0', await sp());
  await E(() => {window.__evo.setMeta({shape: 0});window.__evo.setMeta({shape: 1});window.__evo.reset(null);window.__evo.put(9, 9, ['O'], 'R7,B75..170,S99..176,W1')});
  ok('setMeta and put change no limits', (await sp()) === 'R5,B31..45,S30..57,W0' && (await E(() => window.__evo.state().genome.filter(Boolean).join())) === [75 + 512 * 7, 170 + 512 * 3, 99, 176].join(), await sp());
  await page.selectOption('#add', '3');
  ok('a preset added to a disc world is converted', (await sp()) === 'R5,B31..45,S30..57,W0 R7,B89..176,S88..176,W0', await sp());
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
  await page.selectOption('#prof', '2');
  ok('weight input: meta, address, limits untouched', (await E(() => window.__evo.meta().prof)) === 2 && (await hash()).includes('&prof=2&') && (await sp()) === was, await t());
  await page.selectOption('#prof', '0');
}
ok('a Golly M1 string in the address loads Bosco as one species, on the square', (await E(() => window.__evo.meta().shape)) === 0 && (await t()) === 'R5,B34..45,S33..57 · Bosco', await t());
await set('#sp0-r', 3);
ok('radius input changes the species', (await E(() => window.__evo.species()[0])) === 'R3,B34..45,S33..48,W2', await E(() => window.__evo.species()[0]));
ok('limits are clamped to the neighbourhood', (await page.$eval('#sp .of', e => e.textContent)) === 'of 48');
await set('#sp0-b0', 0);
ok('birth from nothing is refused', (await page.$eval('#sp0-b0', e => e.value)) === '1');
ok('the address follows', (await hash()).startsWith('#sp=R3,B1..45,S33..48,W2&'), await hash());
await set('#sp0-w', -.5);
ok('what a stranger counts for one kind, in halves', (await E(() => window.__evo.species()[0])) === 'R3,B1..45,S33..48,W-1');

await page.selectOption('#add', '0');
ok('a preset adds a species', (await E(() => window.__evo.species())).join(' ') === 'R3,B1..45,S33..48,W-1 R1,B3..3,S2..3,W-1' && (await t()) === '2 kinds at the start', (await E(() => window.__evo.species())).join(' '));
await page.click('#sp1-x');
ok('× removes a species', (await E(() => window.__evo.species().length)) === 1 && !(await page.$('#sp0-x')));

await page.focus('#mu');for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
ok('μ slider: five steps up is 1e-6', (await E(() => window.__evo.meta().mu32)) === Math.round(1e-6 * 2 ** 32) && (await page.$eval('#muv', e => e.textContent)) === '1 in 1 million' && (await hash()).includes('&mu32=4295&'), await page.$eval('#muv', e => e.textContent));
for (const [m, s] of [[279429, '1 in 15\u202f000'], [2 ** 32 * .1, '1 in 10'], [430, '1 in 10 million']]) {await E(`window.__evo.setMeta({mu32: ${Math.round(m)}});window.__evo.seedWorld()`);ok('mutation reads ' + s, (await page.$eval('#muv', e => e.textContent)) === s, await page.$eval('#muv', e => e.textContent))}
await page.focus('#mu');await page.keyboard.press('Home');
ok('μ slider goes to 0', (await E(() => window.__evo.meta().mu32)) === 0 && (await page.$eval('#muv', e => e.textContent)) === 'none');

await E(() => window.__evo.setMeta({wlo: -2, whi: 2}));await set('#wlo', -.5);ok('strangers count: halves in the panel, whole numbers in the address', (await E(() => window.__evo.meta().wlo)) === -1 && (await hash()).includes('&w=-1..2&') && (await page.$eval('#wlo', e => e.value)) === '-0.5' && (await page.$eval('#whi', e => e.value)) === '1');
await set('#wlo', 0);
ok('w range clamps the species', (await E(() => window.__evo.meta().wlo)) === 0 && (await E(() => window.__evo.species()[0])).endsWith(',W0'), await E(() => window.__evo.species()[0]));
await set('#rhi', 2);
ok('radius range clamps the species', (await E(() => window.__evo.meta().rhi)) === 2 && (await E(() => window.__evo.species()[0])).startsWith('R2,'), await E(() => window.__evo.species()[0]));
await set('#rlo', 5);
ok('radius range stays ordered', (await E(() => [window.__evo.meta().rlo, window.__evo.meta().rhi].join())) === '5,5');

await set('#kin', 3);
ok('kin input: meta and address', (await E(() => window.__evo.meta().kin)) === 3 && (await hash()).includes('&kin=3&'));
await set('#kin', 40);
ok('kin is clamped to 15', (await E(() => window.__evo.meta().kin)) === 15 && (await page.$eval('#kin', e => e.value)) === '15');
await set('#L', 64);
ok('lifespan input: meta and address', (await E(() => window.__evo.meta().L)) === 64 && (await hash()).includes('&L=64&'));
ok('seeded ages are below the lifespan', await E(() => {const s = window.__evo.state();return s.alive.some(Boolean) && s.alive.every((a, i) => !a || s.age[i] < 64)}));
await set('#D', 2);
ok('air input: meta and address', (await E(() => window.__evo.meta().D)) === 2 && (await hash()).includes('&D=2&'));
await set('#D', 20);
ok('air takes 20', (await E(() => window.__evo.meta().D)) === 20 && (await page.$eval('#D', e => e.value)) === '20');
await set('#D', 30);
ok('air is clamped to 20', (await E(() => window.__evo.meta().D)) === 20 && (await page.$eval('#D', e => e.value)) === '20');
await set('#P', 88);
ok('update input: per cent to 256ths, meta and address', (await E(() => window.__evo.meta().P)) === 225 && (await hash()).includes('&P=225&') && (await page.$eval('#P', e => e.value)) === '88');
await set('#P', 0);
ok('update is clamped to at least 1', (await E(() => window.__evo.meta().P)) === 1 && (await page.$eval('#P', e => e.value)) === '0.4');
await set('#K', 25);
ok('takeover: meta and address', (await E(() => window.__evo.meta().K)) === 64 && (await hash()).includes('&K=64&') && (await page.$eval('#K', e => e.value)) === '25', await hash());
await set('#clim', 25);await set('#year', 50000);
ok('climate: meta and address', (await E(() => window.__evo.meta().clim + '/' + window.__evo.meta().year)) === '64/50000' && (await hash()).includes('&clim=64&year=50000&') && (await page.$eval('#clim', e => e.value)) === '25', await hash());
await set('#clim', 0);await set('#year', 0);
ok('no climate: left out of the address', !/clim|year/.test(await hash()), await hash());
await set('#K', 0);
await set('#bw', 12);await set('#sw', 21.5);
ok('window widths: meta, address, fitted species, b1 and s1 locked', (await E(() => [window.__evo.meta().bw, window.__evo.meta().sw].join())) === '31,55' && (await hash()).includes('&bw=31&sw=55&')
  && (await E(() => window.__evo.state())).alive.length > 0 && (await page.$eval('#sp0-b1', e => e.disabled)) && (await page.$eval('#sp0-s1', e => e.disabled)) && (await page.$eval('#bw', e => e.value)) === '12', await E(() => window.__evo.species().join(' ')));
await set('#bw', 0);await set('#sw', 0);
ok('free widths unlock b1 and s1', !(await page.$eval('#sp0-b1', e => e.disabled)) && (await page.$eval('#bw', e => e.value)) === '0');
await set('#L', 300);
ok('lifespan is clamped to 255', (await E(() => window.__evo.meta().L)) === 255 && (await page.$eval('#L', e => e.value)) === '255');
await page.selectOption('#lay', 'mixed');await set('#dens', 25);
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
ok('kin and lifespan come back from the address', (await E(() => window.__evo.meta().kin)) === 15 && (await page.$eval('#kin', e => e.value)) === '15' && (await E(() => window.__evo.meta().L)) === 255 && (await page.$eval('#L', e => e.value)) === '255' && (await E(() => window.__evo.meta().D)) === 20);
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
ok('no page errors', !errs.length, errs.join(' | '));
await b.close();server.close();console.log(fails ? `${fails} failed` : 'all passed');process.exit(fails ? 1 : 0);
