// The calm light of evo.js (LIGHT, draw()) against known answers. Usage: NODE_PATH=$(npm root -g) [GPU=0] node tools/evo-light.mjs [commit to compare with, default b0d5f99]
//   switched off it draws the same pixels as the commit from before it; a still world settles to the same pixels too;
//   after a jump the light is right in the first frame; an area that jumps between two patterns is drawn steady, while one that lights up for good does light up.
import {openEvo} from './evo-music-lib.mjs';
const rev = process.argv[2] || 'b0d5f99';let bad = 0;const ok = (n, c, i = '') => {if (!c) bad++;console.log((c ? 'pass  ' : 'FAIL  ') + n + (i !== '' ? '  ' + i : ''))};
const extra = `
window.__draw = n => {for (let i = 0; i < n; i++) draw()};
window.__px = () => {const b = new Uint8Array(4 * W * H);gl.bindFramebuffer(gl.FRAMEBUFFER, null);draw();gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, b);return b};
window.__sum = b => {let h = 0;for (const v of b) h = (Math.imul(h, 31) + v) >>> 0;return h};
window.__worlds = () => [[0, 4], [200, 4], [200, 11], [200, 2.5], [500, 4]].map(([g, z]) => {const e = window.__evo;e.pause(true);e.seedWorld();e.step(g);e.cam(25, 32, z);return __sum(__px())});`;
const open = async o => {const e = await openEvo({w: 256, h: 256, n: 64, extra, ...o});await e.page.goto(e.url);await e.page.waitForFunction(() => window.__evo && window.__px);return e};
const old = await open({rev}), was = await old.page.evaluate(() => window.__worlds());await old.close();
const {page, close} = await open({}), run = (f, a) => page.evaluate(f, a);
ok('switched off, the same pixels as before it', (await run(() => {window.__evo.calm(0);window.__evo.fade?.(0);return window.__worlds()})).join() === was.join(), was.join(' '));
ok('after a jump, the light is right in the first frame', (await run(() => {window.__evo.calm(.35);return window.__worlds()})).join() === was.join());
const far = await run(() => {
  const e = window.__evo;e.calm(0);e.seedWorld();e.step(300);e.cam(32, 32, 4);const A = __px();
  e.calm(.35);e.seedWorld();e.step(290);__px();e.step(10);const first = __px();__draw(180);const B = __px();
  let d = 0, f = 0;for (let i = 0; i < A.length; i++) {d = Math.max(d, Math.abs(A[i] - B[i]));f = Math.max(f, Math.abs(A[i] - first[i]))}return [f, d];
});
ok('a still world settles to what its cells are', far[1] <= 2, `largest difference ${far[1]} of 255, ${far[0]} in the first frame`);
// the light of the middle of the picture while a solid block there comes and goes every 5 frames (6 times a second), and when it comes to stay
const seen = await run(() => {
  const e = window.__evo, rows = Array(24).fill('O'.repeat(24)), half = rows.map((l, i) => i % 2 ? '.'.repeat(24) : l), G = 'R5,B25..42,S24..46,W-1', lit = () => {const b = __px();let s = 0, n = 0;for (let y = 96; y < 160; y++) for (let x = 96; x < 160; x++, n++) {const i = 4 * (y * 256 + x);s += .2126 * (b[i] / 255) ** 2.2 + .7152 * (b[i + 1] / 255) ** 2.2 + .0722 * (b[i + 2] / 255) ** 2.2}return s / n};
  const show = (on, low) => {e.reset(null);if (on || low) e.put(20, 20, on ? rows : low, G)}, blink = (soft, low) => {e.calm(soft);show(false, low);__px();const v = [];for (let i = 0; i < 120; i++) {show(Math.floor(i / 5) % 2 === 0, low);v.push(lit())}return v.slice(60)};
  const span = v => Math.max(...v) - Math.min(...v), raw = blink(0), soft = blink(.35), raw2 = blink(0, half), soft2 = blink(.35, half);
  e.calm(.35);show(false);__draw(180);const stay = [];for (let i = 0; i < 90; i++) {show(true);stay.push(lit())}
  return {raw2: span(raw2), soft2: span(soft2), raw: span(raw), soft: span(soft), first: stay[0], late: stay.at(-1), full: Math.max(...raw)};
});
const f = v => v.toFixed(3);
ok('an area that jumps six times a second between half and full is drawn steadier', seen.raw2 > .03 && seen.soft2 < .3 * seen.raw2, `light moves by ${f(seen.soft2)} instead of ${f(seen.raw2)}`);
// black has nothing to brighten: there the swing can only fall to about half
ok('one that jumps between black and full too, as far as black allows', seen.raw > .1 && seen.soft < .65 * seen.raw, `light moves by ${f(seen.soft)} instead of ${f(seen.raw)}`);
ok('one that comes to stay reaches its full light within 1.5 s', seen.first < .7 * seen.late && seen.late > .97 * seen.full, `${f(seen.first)} in the first frame, then ${f(seen.late)} of ${f(seen.full)}`);
await close();console.log(bad ? `${bad} failed` : 'all passed');process.exit(bad ? 1 : 0);
