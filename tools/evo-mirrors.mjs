// Mirrors, pause and the bars of the music panel of Evo, with real input. Reports pass/fail for each.
// Usage: flock /tmp/evo-gpu.lock env NODE_PATH=$(npm root -g) node tools/evo-mirrors.mjs [page] [picture.png]   (default evo/index.html; GPU=0: software, slow)
// It plays live/music/sound/song.wav (tools/evo-music-synth.mjs makes it) as the sound of the computer.
import {join} from 'node:path';import {writeFile} from 'node:fs/promises';
import {openEvo, root} from './evo-music-lib.mjs';
const file = process.argv[2] || 'evo/index.html', hash = '#sp=R5,B25..42,S24..46,W-1,H1;R3,B8..14,S6..14,W-1,H3&mu32=279430&r=3..6&w=-1..-1&kin=3&L=250&D=0&P=225&bw=47&sw=0&K=32&shape=1&prof=3&clim=128&year=50000&head=5&start=patches,0.5&seed=7';
let fails = 0;const ok = (n, c, i = '') => {if (!c) fails++;console.log((c ? 'pass  ' : 'FAIL  ') + n + (i !== '' ? '  ' + i : ''))};
const {page, close, url} = await openEvo({n: 128, file, hash, w: 900, h: 900, helper: ['--play', join(root, 'live/music/sound/song.wav')]});
const E = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), on = async () => (await page.getAttribute('#mir', 'aria-pressed')) === 'true';
const load = async u => {await page.goto('about:blank');await page.goto(u);await page.waitForFunction(() => window.__evo && window.__music)};
const seen = () => E(() => new Promise(r => requestAnimationFrame(() => r(document.getElementById('c').toDataURL()))));      // read in the frame that drew it
const cells = () => E(() => JSON.stringify(window.__evo.state())), stands = async (ms = 1300) => {const a = await seen(), c = await cells();await wait(ms);return a === await seen() && c === await cells()};
await load(url);
ok('no id is used twice', (await E(() => {const i = [...document.querySelectorAll('[id]')].map(e => e.id);return i.filter((v, k) => i.indexOf(v) !== k).join()})) === '');
await wait(600);await page.click('#pause');
ok('pause: the plain picture and the cells stand still at once', await stands());
await page.click('#pause');await wait(400);ok('and go on', !(await stands(300)));
const moving = await E(() => window.__evo.stats().gen);
await page.click('#mir');ok('the button switches the mirrors on, and the world goes on', await on() && /&mirrors=1$/.test(page.url()) && (await E(() => window.__evo.stats().gen)) >= moving);
await wait(1500);await page.click('#pause');
ok('pause: the mirrors and the cells stand still', await stands());
let a = await seen();await page.click('#one');await wait(100);ok('step moves both by one', a !== await seen());ok('and then they stand', await stands(500));
a = await seen();await page.mouse.move(450, 500);await page.mouse.wheel(0, -400);await wait(200);const near = await seen();await page.mouse.down();await page.mouse.move(500, 540);await page.mouse.up();await wait(200);ok('a paused picture can still be zoomed and moved', a !== near && near !== await seen());
await page.focus('#c');await page.keyboard.press('v');ok('V switches them off', !(await on()) && !/mirrors/.test(page.url()));
await page.keyboard.press('v');await wait(500);const born = await seen();
ok('switched on in a paused world they are there', await on() && await stands(500) && await E(async () => {const c = document.getElementById('c'), k = document.createElement('canvas');k.width = k.height = 64;const x = k.getContext('2d');await new Promise(r => requestAnimationFrame(() => {x.drawImage(c, 0, 0, 64, 64);r()}));const d = x.getImageData(0, 0, 64, 64).data, l = [];for (let i = 0; i < d.length; i += 4) l.push(d[i] + d[i + 1] + d[i + 2]);const m = l.reduce((p, q) => p + q) / l.length;return m > 60 && Math.sqrt(l.reduce((s, v) => s + (v - m) ** 2, 0) / l.length) > 30}));
if (process.argv[3]) await writeFile(process.argv[3], Buffer.from(born.slice(22), 'base64'));
const run = m => E(m => {const e = window.__evo;e.mirrors(m);e.seedWorld();for (let i = 0; i < 20; i++) e.step(10);return JSON.stringify(e.state())}, m);
ok('they change no cell', (await run(true)) === (await run(false)));
await E(() => window.__evo.mirrors(true));const link = page.url();await load(link);ok('the address keeps them', await on() && /&mirrors=1$/.test(page.url()));
await page.click('#restart');await page.selectOption('#preset', '0');ok('a restart and another world leave them on', await on() && /&mirrors=1$/.test(page.url()));
// with music
await load(link);await E(() => {window.__music.young(0);document.querySelector('#mus .fold').open = true});await page.click('#mus-on');
await page.waitForFunction(() => window.__music.last().f?.on > .5);
const span = await E(async () => {const o = {}, t = performance.now();while (performance.now() - t < 6000) {for (const k of ['loud', 'bass', 'mid', 'treble']) {const v = +/scaleX\((.+)\)/.exec(document.getElementById('mus-' + k).style.transform)?.[1];(o[k] ||= []).push(v)}await new Promise(requestAnimationFrame)}return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +(Math.max(...v) - Math.min(...v)).toFixed(2)]))});
ok('all four bars move', Object.values(span).every(v => v > .4), JSON.stringify(span));
ok('mirrors do not get into a saved performance', await E(() => {const p = window.__music.performance();return !/mirrors/.test(p.page) && p.frames.length > 100}));
await page.click('#pause');const bars = () => E(() => [...document.querySelectorAll('.mus-bars b')].map(e => e.style.transform).join() + document.getElementById('mus-now').textContent), b0 = await bars();
ok('pause with music on: picture, cells and bars stand still', await stands() && b0 === await bars());
await page.click('#pause');await wait(400);ok('and go on with the music', b0 !== await bars() && !(await stands(300)));
await page.click('#mir');await wait(300);await page.click('#pause');ok('the same in the plain picture', await stands());
await close();console.log(fails ? `${fails} failed` : 'all passed');process.exit(fails ? 1 : 0);
