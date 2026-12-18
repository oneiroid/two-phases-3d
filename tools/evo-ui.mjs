// Drives the Evo rule panel and keys with real input and reports pass/fail for each.
// Usage: NODE_PATH=$(npm root -g) node tools/evo-ui.mjs [page]   (default evo/index.html; dist/evo.html checks the build)
import {createRequire} from 'node:module';import {createServer} from 'node:http';import {readFile} from 'node:fs/promises';import {join, extname, dirname} from 'node:path';import {fileURLToPath} from 'node:url';
const {chromium} = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), file = process.argv[2] || 'evo/index.html';
const server = createServer(async (q, r) => {try {const p = join(root, new URL(q.url, 'http://x').pathname);r.writeHead(200, {'content-type': extname(p) === '.js' ? 'text/javascript' : extname(p) === '.css' ? 'text/css' : 'text/html'});r.end(await readFile(p))} catch {r.writeHead(404);r.end()}}).listen(0);
const b = await chromium.launch({args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
const page = await b.newPage({viewport: {width: 1280, height: 800}});const errs = [];page.on('pageerror', e => errs.push(e.message));
let fails = 0;const ok = (n, c, i = '') => {if (!c) fails++;console.log((c ? 'pass  ' : 'FAIL  ') + n + (i ? '  ' + i : ''))};
const base = `http://localhost:${server.address().port}/${file}?n=128`;
await page.goto(base + '#R5,C0,M1,S34..58,B34..45,NM');await page.waitForFunction(() => window.__evo);
const t = () => page.$eval('#rname', e => e.textContent);
ok('a Golly M1 string in the address loads Bosco', (await t()) === 'R5,B34..45,S33..57 · Bosco', await t());
await page.fill('#rr', '3');await page.press('#rr', 'Enter');
ok('radius input changes the rule', (await t()) === 'R3,B34..45,S33..48', await t());
ok('limits are clamped to the neighbourhood', (await page.$eval('#of', e => e.textContent)) === 'of 48');
await page.fill('#b0', '0');await page.press('#b0', 'Enter');
ok('birth from nothing is refused', (await page.$eval('#b0', e => e.value)) === '1');
ok('the address follows', (await page.evaluate(() => decodeURIComponent(location.hash))) === '#R3,B1..45,S33..48');
await page.selectOption('#preset', '0');
ok('a preset loads', (await t()) === 'R1,B3..3,S2..3 · Life' && (await page.evaluate(() => {window.__evo.count();return window.__evo.stats().pop})) > 0);
await page.focus('#c');await page.keyboard.press('c');ok('C clears', (await page.evaluate(() => {window.__evo.count();return window.__evo.stats().pop})) === 0);
ok('no page errors', !errs.length, errs.join(' | '));
await b.close();server.close();console.log(fails ? `${fails} failed` : 'all passed');process.exit(fails ? 1 : 0);
