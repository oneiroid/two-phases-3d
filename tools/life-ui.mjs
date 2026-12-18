// Drives Life Rules with real mouse, keyboard and touch input and reports pass/fail for each control, including the zoom limit.
// Usage: NODE_PATH=$(npm root -g) node tools/life-ui.mjs [page]   (default life/index.html; dist/life.html checks the build)
// OUT sets the prefix of the phone screenshot (default life-ui).
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join, extname, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const {chromium} = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), file = process.argv[2] || 'life/index.html';
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css'};
const server = createServer(async (req, res) => {
  try {const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));res.writeHead(200, {'content-type': types[extname(p)] || 'application/octet-stream'});res.end(await readFile(p))}
  catch {res.writeHead(404);res.end()}
}).listen(0);
const base = `http://localhost:${server.address().port}/${file}`;
const browser = await chromium.launch({args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']});
let fails = 0;
const ok = (name, cond, info = '') => {if (!cond) fails++;console.log(`${cond ? 'pass' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`)};
async function open(ctxOpt, hash = '') {
  const ctx = await browser.newContext(ctxOpt);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => {if (m.type() === 'error') errs.push(m.text())});
  await page.goto(base + '?n=128' + hash);
  await page.waitForFunction(() => window.__life, null, {timeout: 20000});
  return {page, errs, ctx};
}
const st = page => page.evaluate(() => {window.__life.count();return window.__life.stats()});
const cam = page => page.evaluate(() => window.__life.camera());
const txt = (page, id) => page.$eval('#' + id, e => e.textContent);
const frames = (page, n = 3) => page.evaluate(n => new Promise(r => {const f = () => --n ? requestAnimationFrame(f) : r();requestAnimationFrame(f)}), n);

// ---------- desktop ----------
{
  const {page, errs, ctx} = await open({viewport: {width: 1280, height: 800}});
  ok('starts running Life from soup', (await txt(page, 'rname')).startsWith('B3/S23') && (await st(page)).pop > 0);
  const g0 = (await st(page)).gen;await page.waitForTimeout(1500);
  ok('advances on its own', (await st(page)).gen > g0, `gen ${g0} -> ${(await st(page)).gen}`);

  // zoom out as far as it goes: the grid must not repeat
  for (let i = 0; i < 40; i++) await page.mouse.wheel(0, 400), await page.mouse.move(640, 400);
  await frames(page);
  let c = await cam(page);
  ok('wheel out stops at one copy of the grid', Math.abs(c.zoom - c.zmin) < 1e-6 && c.zoom * 128 >= Math.max(c.W, c.H) - 1e-6, `zoom ${c.zoom.toFixed(3)}, grid ${Math.round(c.zoom * 128)}px on a ${c.W}x${c.H} canvas`);
  for (let i = 0; i < 60; i++) await page.mouse.wheel(0, -400);
  c = await cam(page);
  ok('wheel in stops at the upper limit', Math.abs(c.zoom - 48 * c.dpr) < 1e-6, 'zoom ' + c.zoom);
  await page.keyboard.press('r');c = await cam(page);
  ok('R resets the view', c.cx === 64 && c.cy === 64 && c.zoom >= c.zmin);
  await page.evaluate(() => window.__life.cam(64, 64, .01));c = await cam(page);
  ok('a programmatic zoom is clamped too', c.zoom >= c.zmin);

  // pause, clear, step
  await page.keyboard.press('p');
  ok('P pauses', (await txt(page, 'pause')) === 'play');
  const gp = (await st(page)).gen;await page.waitForTimeout(500);
  ok('stays paused', (await st(page)).gen === gp);
  await page.click('#clear');await frames(page);
  ok('clear empties the grid', (await st(page)).pop === 0);
  const gc = (await st(page)).gen;
  await page.evaluate(() => window.__life.put(64, 64, ['OOO']));
  await page.click('#one');await frames(page);
  let s = await st(page);
  ok('step advances one generation, and a blinker turns', s.gen === gc + 1 && s.pop === 3);
  await page.keyboard.press('.');await frames(page);
  ok('"." steps too', (await st(page)).gen === gc + 2);

  // the rule panel
  await page.click('#bB button:nth-child(7)');           // born on 6
  ok('a born switch changes the rule', (await txt(page, 'rname')) === 'B36/S23 · HighLife', await txt(page, 'rname'));
  ok('the address keeps the rule', (await page.evaluate(() => decodeURIComponent(location.hash))) === '#B36/S23');
  await page.click('#bS button:nth-child(1)');           // stays on 0
  ok('a stays switch changes the rule', (await txt(page, 'rname')) === 'B36/S023', await txt(page, 'rname'));
  await page.click('#bS button:nth-child(1)');await page.click('#bB button:nth-child(7)');
  ok('switching them back restores Life', (await txt(page, 'rname')) === 'B3/S23 · Life');
  ok('born on 0 cannot be switched on', await page.$eval('#bB button:nth-child(1)', e => e.disabled));
  await page.selectOption('#preset', '2');await frames(page);
  s = await st(page);
  ok('a preset loads its rule and start', (await txt(page, 'rname')) === 'B3678/S34678 · Day & Night' && s.alive > .4, 'alive ' + s.alive.toFixed(2));
  await page.selectOption('#preset', '10');await frames(page);
  ok('Replicator starts from a single cell', (await st(page)).pop === 1);
  await page.selectOption('#preset', '0');

  // speed, soup, unpause
  await page.keyboard.press('c');await page.keyboard.press('n');await frames(page);
  ok('N makes a new soup', (await st(page)).alive > .25);
  await page.$eval('#spd', e => {e.value = 9;e.dispatchEvent(new Event('input'))});
  await page.focus('#c');await page.keyboard.press(' ');
  ok('Space resumes', (await txt(page, 'pause')) === 'pause');
  const g1 = (await st(page)).gen;await page.waitForTimeout(2000);
  ok('runs at top speed', (await st(page)).gen - g1 > 20, `${(await st(page)).gen - g1} generations in 2 s (software rendering)`);
  // left and right drag both pan, and leave the grid alone
  for (const button of ['left', 'right']) {
    await page.evaluate(() => window.__life.pause(true));
    const p0 = (await st(page)).pop;
    c = await cam(page);await page.mouse.move(640, 400);await page.mouse.down({button});await page.mouse.move(540, 400, {steps: 4});await page.mouse.up({button});
    const c2 = await cam(page);
    ok(`${button} drag pans`, Math.abs(c2.cx - c.cx - 100 * c.dpr / c.zoom) < 1e-6 && c2.cy === c.cy && (await st(page)).pop === p0);
  }
  await page.evaluate(() => window.__life.pause(true));
  await page.setViewportSize({width: 1600, height: 700});await frames(page);
  c = await cam(page);
  ok('a wider window keeps the zoom limit', c.zoom >= c.zmin - 1e-9, `zoom ${c.zoom.toFixed(3)} min ${c.zmin.toFixed(3)}`);
  ok('no page errors (desktop)', !errs.length, errs.join(' | '));
  await ctx.close();
}

// ---------- phone: touch pan and pinch ----------
{
  const {page, errs, ctx} = await open({viewport: {width: 390, height: 800}, deviceScaleFactor: 2, hasTouch: true, isMobile: true});
  await page.evaluate(() => window.__life.pause(true));
  ok('the rule panel starts folded on a phone', !(await page.$eval('#tr', e => e.open)));
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: pts.map(([x, y], id) => ({x, y, id}))});
  // pinch in, then far out
  const pinch = async (from, to) => {
    await touch('touchStart', [[195 - from, 400], [195 + from, 400]]);
    for (let k = 1; k <= 8; k++) {const d = from + (to - from) * k / 8;await touch('touchMove', [[195 - d, 400], [195 + d, 400]])}
    await touch('touchEnd', []);
  };
  const z0 = (await cam(page)).zoom;
  await pinch(40, 160);
  const z1 = (await cam(page)).zoom;
  ok('pinch out zooms in', z1 > z0 * 2, `${z0.toFixed(2)} -> ${z1.toFixed(2)}`);
  for (let i = 0; i < 4; i++) await pinch(170, 10);
  const c = await cam(page);
  ok('pinch in stops at one copy of the grid', Math.abs(c.zoom - c.zmin) < 1e-6, `zoom ${c.zoom.toFixed(3)}, grid ${Math.round(c.zoom * 128)}px tall on ${c.H}px`);
  const p0 = (await st(page)).pop;
  await touch('touchStart', [[200, 400]]);
  for (let k = 1; k <= 6; k++) await touch('touchMove', [[200 - 10 * k, 400 + 5 * k]]);
  await touch('touchEnd', []);
  const c2 = await cam(page);
  ok('one finger pans', c2.cx > c.cx && c2.cy > c.cy, `(${c.cx.toFixed(1)}, ${c.cy.toFixed(1)}) -> (${c2.cx.toFixed(1)}, ${c2.cy.toFixed(1)})`);
  ok('touch leaves the grid alone', (await st(page)).pop === p0);
  await page.click('#tr summary');
  ok('the rule panel opens', await page.$eval('#tr', e => e.open));
  await page.screenshot({path: (process.env.OUT || 'life-ui') + '-phone.png'});
  ok('no page errors (phone)', !errs.length, errs.join(' | '));
  await ctx.close();
}

// ---------- a rule in the address ----------
{
  const {page, errs, ctx} = await open({viewport: {width: 1280, height: 800}}, '#B36/S23');
  ok('#B36/S23 in the address loads HighLife', (await txt(page, 'rname')) === 'B36/S23 · HighLife');
  ok('no page errors (address)', !errs.length, errs.join(' | '));
  await ctx.close();
}
console.log(fails ? `${fails} failed` : 'all passed');
await browser.close();server.close();
process.exit(fails ? 1 : 0);
