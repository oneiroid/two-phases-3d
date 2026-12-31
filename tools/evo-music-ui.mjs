// Drives the music panel of Evo with real input and reports pass/fail for each. A small grid, on the real GPU (GPU=0: software, slow).
// Usage: flock /tmp/evo-gpu.lock env NODE_PATH=$(npm root -g) node tools/evo-music-ui.mjs [page]   (default evo/index.html; dist/evo.html checks the build)
import {writeFile, readFile, mkdtemp} from 'node:fs/promises';import {join} from 'node:path';import {tmpdir} from 'node:os';
const {openEvo, root} = await import('./evo-music-lib.mjs');
const file = process.argv[2] || 'evo/index.html', dir = await mkdtemp(join(tmpdir(), 'evo-music-'));
const hash = '#sp=R2,B6..9,S5..11,W-1;R1,B3..3,S2..3,W-1&mu32=279429&r=1..3&w=-1..-1&kin=3&L=60&D=0&P=225&bw=47&sw=0&K=32&shape=1&prof=2&start=patches,0.5&seed=7';
let fails = 0;const ok = (n, c, i = '') => {if (!c) fails++;console.log((c ? 'pass  ' : 'FAIL  ') + n + (i !== '' ? '  ' + i : ''))};
// a kick twice a second, made here
const rate = 48000, s = 12, wav = Buffer.alloc(44 + s * rate * 2);wav.write('RIFF');wav.writeUInt32LE(36 + s * rate * 2, 4);wav.write('WAVEfmt ', 8);wav.writeUInt32LE(16, 16);wav.writeUInt16LE(1, 20);wav.writeUInt16LE(1, 22);wav.writeUInt32LE(rate, 24);wav.writeUInt32LE(rate * 2, 28);wav.writeUInt16LE(2, 32);wav.writeUInt16LE(16, 34);wav.write('data', 36);wav.writeUInt32LE(s * rate * 2, 40);
for (let i = 0; i < s * rate; i++) {const u = i % (rate / 2) / rate;wav.writeInt16LE(Math.round(24000 * Math.sin(2 * Math.PI * (55 * u + 3 * (1 - Math.exp(-u / .03)))) * Math.exp(-u / .12)), 44 + 2 * i)}
const track = join(dir, 'kick.wav');await writeFile(track, wav);       // twelve seconds, then silence
const {page, close, url, helper} = await openEvo({n: 64, file, hash, w: 1100, h: 820, helper: ['--play', track]});
const E = (f, a) => page.evaluate(f, a), text = s => page.$eval(s, e => e.textContent), until = (f, a, ms = 9000) => page.waitForFunction(f, a, {timeout: ms}).then(() => true, () => false);
const own = () => E(() => JSON.stringify([window.__evo.meta(), location.hash, document.getElementById('wname').textContent]));
const open = async (u = url) => {await page.goto('about:blank');await page.goto(u);await page.waitForFunction(() => window.__evo && window.__music);await page.evaluate(() => {document.querySelector('#mus .fold').open = true})};

await open();
await E(() => {window.__evo.pause(true);window.__evo.seedWorld()});
ok('the panel starts closed and off', !(await page.$eval('#mus', e => e.open)) && (await text('#mus-name')) === 'off');
// without music the page steps as it did: the same cells as single steps from the same seed
await E(() => window.__evo.step(40));const plain = await E(() => JSON.stringify(window.__evo.state()));
await E(() => {window.__evo.seedWorld();for (const prof of [0, 1, 2]) window.__evo.music.prepare({prof, P: 100});window.__evo.step(20);window.__evo.music.prepare({prof: 1});window.__evo.step(20)});
ok('preparing shaders changes no cell', (await E(() => JSON.stringify(window.__evo.state()))) === plain);
await E(() => {window.__evo.seedWorld();window.__evo.step(20);window.__evo.music.play(20, {})});
ok('play() without other settings is step()', (await E(() => JSON.stringify(window.__evo.state()))) === plain);

await page.click('#mus summary');
ok('four ways to move, blooms first', (await page.$$eval('#mus-moves option', o => o.map(e => e.value).join())) === 'blooms,beats,tone,gentle' && (await page.$eval('#mus-moves', e => e.value)) === 'blooms');
ok('no file, tab or input to choose; save waits for music', !(await page.$('#mus-file, #mus-tab, #mus-in, #mus audio')) && (await page.isDisabled('#mus-save')) && (await page.getAttribute('#mus-on', 'aria-pressed')) === 'false');
await page.click('#mus summary');
await E(() => {window.__evo.seedWorld();window.__evo.pause(false)});
const before = await own();
await page.click('#mus-on');
ok('one press: the sound of the computer is heard', await until(() => window.__music.kind() === 'sound' && window.__music.last().f?.on > .5));
ok('the panel opens and names the output; the button is on', await until(() => document.getElementById('mus-name').textContent === 'kick.wav') && (await page.$eval('#mus', e => e.open)) && (await page.getAttribute('#mus-on', 'aria-pressed')) === 'true', await text('#mus-name'));
ok('a young world is grown first, at the full pace', await until(() => window.__music.last().growing && window.__music.last().n > 8 && !window.__music.last().touch), await text('#mus-now'));
await E(() => window.__music.young(0));
ok('a beat sows a bloom, and the pattern elsewhere stays the world\'s own', await until(() => window.__music.last().touch?.drops.some(d => d.sow?.genome?.length === 4) && window.__music.last().set.prof === undefined && window.__music.last().set.L === undefined), await text('#mus-now'));
const slide = v => page.$eval('#mus-bloom', (e, v) => {e.value = v;e.dispatchEvent(new Event('input', {bubbles: true}))}, v), blooms = () => E(async () => {const n = new Set(), t = performance.now();while (performance.now() - t < 1100) {for (const d of window.__music.last().touch?.drops || []) if (d.sow) n.add(d.born + ',' + d.x);await new Promise(r => setTimeout(r, 8))}return n.size});
ok('the bloom slider starts in the middle', (await page.$eval('#mus-bloom', e => e.value)) === '50' && !(await page.isDisabled('#mus-bloom')));
await slide(0);await page.waitForTimeout(100);const none = await blooms();await slide(100);const many = await blooms();
ok('at 0 no blooms, at the top there are, at once', none === 0 && many > 0, `${none} and ${many} in 1.1 s`);
await slide(80);
await page.selectOption('#mus-moves', 'beats');
ok('other ways to move have no use for it', await page.isDisabled('#mus-bloom'));
ok('beats break the pattern', await until(() => window.__music.last().set?.prof === 1));
const withMusic = await text('#spdv');
ok('loudness moves the pace', await until(() => window.__music.last().rate > 120), await text('#mus-now'));
ok('the panel, the address and the world\'s own settings stay', (await own()) === before);
await page.selectOption('#mus-moves', 'gentle');await page.waitForTimeout(400);
let broke = 0;for (let i = 0; i < 12; i++) {broke += await E(() => window.__music.last().set.prof !== undefined ? 1 : 0);await page.waitForTimeout(80)}
ok('gentle breaks nothing', broke === 0);await page.selectOption('#mus-moves', 'beats');
ok('silence brings back the own settings and pace', await until(() => window.__music.last().f.on < .01 && !Object.keys(window.__music.last().set).length && Math.abs(window.__music.last().rate - 240) < 2, null, 15000), await text('#mus-now'));

ok('and the page says that no sound comes', await until(() => /^No sound from kick.wav$/.test(document.getElementById('mus-say').textContent)), await text('#mus-say'));

// save and replay
let [d] = await Promise.all([page.waitForEvent('download'), page.click('#mus-save')]);const saved = join(dir, 'p.json');await d.saveAs(saved);
const p = JSON.parse(await readFile(saved, 'utf8'));
ok('save gives a performance with address, settings and cells', p.evo === 1 && !JSON.stringify(p).includes('kick') && p.page.startsWith('?n=64#sp=R2') && p.frames.length > 60 && p.sets.length > 3 && p.touches?.length > 1 && p.generations > 100, `${p.generations} generations, ${p.sets.length} settings, ${p.touches?.length - 1} sets of drops, ${JSON.stringify(p).length} bytes`);
await page.waitForTimeout(1500);ok('what the page said stays', /Saved/.test(await text('#mus-say')));
await page.click('#mus-on');
ok('the speed control moved to 240 for the music and is back at 60', (await text('#spdv')) === '60/s' && withMusic === '240/s', withMusic);
ok('music off: the world goes on by itself', (await text('#mus-name')) === 'off' && (await page.getAttribute('#mus-on', 'aria-pressed')) === 'false' && await E(async () => {const g = window.__evo.stats().gen;await new Promise(r => setTimeout(r, 600));return window.__evo.stats().gen > g}));
await open(url.replace('seed=7', 'seed=8'));await page.click('#mus summary');
ok('the slider is where it was left, on a new page', (await page.$eval('#mus-bloom', e => e.value)) === '80');
await page.setInputFiles('#mus-pick', saved);
ok('a loaded performance replays from its own address', await until(() => window.__music.busy()) && (await E(() => window.__evo.meta().seed)) === 7, await text('#mus-name'));
ok('and ends in the same cells', await until(() => /End of the performance/.test(document.getElementById('mus-say').textContent), null, 40000) && /the same cells/.test(await text('#mus-say')) && (await E(() => window.__evo.stats().gen)) === p.generations, await text('#mus-say'));
const other = JSON.parse(JSON.stringify(p));other.sets = other.sets.map(s => s.prof === undefined ? s : {...s, prof: 0});
await E(q => window.__music.replay(q, true), other);
ok('one changed setting is noticed', await until(() => /End of the performance/.test(document.getElementById('mus-say').textContent), null, 40000) && /cells differ/.test(await text('#mus-say')), await text('#mus-say'));
await E(q => window.__music.replay(q), {...p, page: p.page.replace('n=64', 'n=256')});
ok('another grid size is refused with the size to open', /n=256/.test(await text('#mus-say')), await text('#mus-say'));
await page.setInputFiles('#mus-pick', {name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{}')});
ok('a file that is no performance is refused', await until(() => /not a performance/.test(document.getElementById('mus-say').textContent)));

// restart while playing, clear. The replay left the world paused; music starts it again
await page.focus('#c');await page.keyboard.press('m');ok('M switches music on, and that starts a paused world', await until(() => window.__music.kind() === 'sound' && window.__music.last().f?.on > .5) && await E(async () => {const g = window.__evo.stats().gen;await new Promise(r => setTimeout(r, 500));return window.__evo.stats().gen > g}));
await page.click('#restart');await page.waitForTimeout(500);
ok('a restart starts a new record from the seed', await E(() => {const q = window.__music.performance();return q.generations === window.__evo.stats().gen && q.frames[0] > 0}));
await page.focus('#c');await page.keyboard.press('c');await page.waitForTimeout(300);await page.click('#mus-save');
ok('a cleared world cannot be saved', /did not start from its seed/.test(await text('#mus-say')), await text('#mus-say'));
await page.click('#restart');
await E(() => {const b = document.getElementById('mus-on');b.click();b.click();b.click()});await page.waitForTimeout(700);
ok('pressing fast ends in the last state', (await E(() => window.__music.kind())) === '' && (await text('#mus-name')) === 'off');
// a dropped performance
await E(q => {const f = new File([JSON.stringify(q)], 'p.json', {type: 'application/json'}), t = new DataTransfer();t.items.add(f);window.dispatchEvent(new DragEvent('drop', {dataTransfer: t, bubbles: true, cancelable: true}))}, p);
ok('a dropped performance replays', await until(() => window.__music.busy()));
await page.focus('#c');await page.keyboard.press('f');
ok('F goes full screen and the panels hide', await until(() => document.fullscreenElement && document.body.classList.contains('rest')));
await page.mouse.move(300, 300);await page.mouse.move(320, 300);
ok('they come back with the pointer', await until(() => !document.body.classList.contains('rest')));
await page.keyboard.press('f');
await page.click('#mus-on');ok('the button ends a replay', !(await E(() => window.__music.busy())));
// the helper: gone while playing, and not there at all
await page.click('#mus-on');await until(() => window.__music.kind() === 'sound' && window.__music.last().f);
helper.kill('SIGKILL');
ok('the helper gone: off, with what to do', await until(() => /^The sound stopped/.test(document.getElementById('mus-say').textContent)) && (await text('#mus-name')) === 'off', await text('#mus-say'));
await page.click('#mus-on');
ok('no helper: the page says how to start it', await until(() => /tools\/evo-music\.py/.test(document.getElementById('mus-say').textContent) && document.getElementById('mus-name').textContent === 'off'), await text('#mus-say'));
await close();console.log(fails ? `${fails} failed` : 'all passed');process.exit(fails ? 1 : 0);
