// Life Rules: Conway's Game of Life, and every other rule of its family, on a wrapping grid.
// The rule is two rows of switches. An empty cell is born when its count of live neighbours (out of eight) is lit in the first row;
// a live cell stays when its count is lit in the second row, and dies otherwise. Nothing else acts on the cells.
// Each cell also counts the generations it has held its state; that feeds the display and the census, never the rule.
// The grid is one RG8 texture stepped in a fragment shader. No libraries.

const $ = id => document.getElementById(id);
const canvas = $('c');
const N = Math.max(64, Math.min(2048, +(new URLSearchParams(location.search).get('n') || 512) | 0));
const gl = canvas.getContext('webgl2', {antialias: false, alpha: false, powerPreference: 'high-performance'});
if (!gl) {$('fail').hidden = false;throw new Error('WebGL 2 unavailable')}

const VS = `#version 300 es
void main(){gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1)*4. - 1., 0., 1.);}`;

// A texel: r alive (0 or 1), g generations in the current state /255 (capped at 255).
const SIM = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D A;     // REPEAT wrap, so the offsets below wrap the grid
uniform int born, surv;  // bit masks over the neighbour count
uniform float inv;       // 1/N
out vec4 o;
#define T(i, j) textureOffset(A, uv, ivec2(i, j)).r
void main(){
  vec2 uv = gl_FragCoord.xy*inv;
  vec2 c = texture(A, uv).rg;
  int n = int(T(-1, -1) + T(0, -1) + T(1, -1) + T(-1, 0) + T(1, 0) + T(-1, 1) + T(0, 1) + T(1, 1) + .5);
  bool live = c.r > .5, next = (((live ? surv : born) >> n) & 1) == 1;
  o = vec4(next ? 1. : 0., next == live ? min(floor(c.g*255. + .5) + 1., 255.)/255. : 0., 0., 1.);
}`;

const SHOW = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D A;
uniform int N;
uniform vec2 res, ctr;
uniform float zoom;      // device pixels per cell
out vec4 o;
// A cell that has just been born flashes white, then cools as it ages; a dead one leaves a short trail.
vec3 cell(ivec2 p){
  vec2 c = texelFetch(A, (p % N + N) % N, 0).rg;
  float age = c.g*255.;
  return c.r > .5 ? mix(vec3(1.), vec3(1., .82, .4), smoothstep(0., 4., age))*mix(1., .5, smoothstep(10., 160., age))
                  : vec3(.25, .72, .65)*.3*exp(-age/9.);
}
void main(){
  vec2 x = ctr + (gl_FragCoord.xy - .5*res)/zoom;
  vec3 col;
  if(zoom < 1.){
    // more than one cell per pixel: add up the four nearest so thin structures do not flicker out
    ivec2 s = ivec2(floor(x - .5));
    col = min(vec3(1.), .5*(cell(s) + cell(s + ivec2(1, 0)) + cell(s + ivec2(0, 1)) + cell(s + ivec2(1, 1))));
  } else {
    col = cell(ivec2(floor(x)));
    vec2 f = fract(x)*zoom;
    if(min(f.x, f.y) < 1.) col = mix(col, col*.12 + .028*smoothstep(8., 16., zoom), smoothstep(3., 7., zoom));   // a gap between cells once they are large enough
  }
  vec2 v = gl_FragCoord.xy/res - .5;
  o = vec4(col*(1. - .45*dot(v, v)), 1.);
}`;

function prog(fs) {
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
    const sh = gl.createShader(t);
    gl.shaderSource(sh, s);gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    gl.attachShader(p, sh);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
    const name = gl.getActiveUniform(p, i).name;
    u[name] = gl.getUniformLocation(p, name);
  }
  return {p, u};
}
const sim = prog(SIM), show = prog(SHOW);
gl.bindVertexArray(gl.createVertexArray());
gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
gl.activeTexture(gl.TEXTURE0);              // the only texture unit in use
gl.useProgram(sim.p);gl.uniform1f(sim.u.inv, 1 / N);
gl.useProgram(show.p);gl.uniform1i(show.u.N, N);
function target() {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, N, N);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.REPEAT);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  return {t, fbo};
}
let src = target(), dst = target();

// ---- rules ----
// name, born, stays, and how the grid starts: a density of random cells, 0 for a single cell, or -n for a random n by n block
const PRESETS = [
  ['Life', '3', '23', .35], ['HighLife', '36', '23', .35], ['Day & Night', '3678', '34678', .5], ['Seeds', '2', '', -3],
  ['Maze', '3', '12345', -7], ['Coral', '3', '45678', .42], ['Anneal', '4678', '35678', .5], ['Diamoeba', '35678', '5678', .48],
  ['Morley', '368', '245', .2], ['2x2', '36', '125', .35], ['Replicator', '1357', '1357', 0], ['Life without death', '3', '012345678', -7],
  ['Gnarl', '1', '1', 0], ['Coagulations', '378', '235678', .1], ['Walled cities', '45678', '2345', .42], ['Long life', '345', '5', .3],
];
const mask = s => [...s].reduce((m, d) => m | 1 << +d, 0), digits = m => [...Array(9).keys()].filter(i => m >> i & 1).join('');
let born = 8, surv = 12;
const ruleText = () => `B${digits(born)}/S${digits(surv)}`;
const presetIndex = () => PRESETS.findIndex(p => mask(p[1]) === born && mask(p[2]) === surv);
function setRule(b, s) {
  b &= ~1;                                  // birth on zero neighbours makes the whole grid flash every generation, so it is left out
  if (b === born && s === surv) return;
  born = b;surv = s;
  showRule();stir();
}
function showRule() {
  const i = presetIndex();
  $('rname').textContent = ruleText() + (i >= 0 ? ' · ' + PRESETS[i][0] : '');
  $('preset').value = i;
  for (let k = 0; k < 9; k++) {$('bS').children[k].setAttribute('aria-pressed', !!(surv >> k & 1));$('bB').children[k].setAttribute('aria-pressed', !!(born >> k & 1))}
  try {history.replaceState(null, '', '#' + ruleText())} catch {}
}

// ---- world ----
let gen = 0, paused = false;
// start: as in PRESETS, or null for an empty grid
function reset(start = .35) {
  const d = new Uint8Array(N * N * 2), blob = start <= 0 ? Math.max(1, -start) : 0, b0 = (N - blob) >> 1;
  for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++, i += 2) {
    d[i] = start === null ? 0 : blob ? x >= b0 && x < b0 + blob && y >= b0 && y < b0 + blob && (blob < 3 || Math.random() < .6) ? 255 : 0 : Math.random() < start ? 255 : 0;
    d[i + 1] = 255;
  }
  gl.bindTexture(gl.TEXTURE_2D, src.t);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, N, gl.RG, gl.UNSIGNED_BYTE, d);
  gen = 0;hist.length = 0;stir();
}
// Writes live cells given as rows of 'O' (live) and anything else (dead), top row first, centred on a cell. Used by the test tools.
function put(wx, wy, rows) {
  const h = rows.length, w = Math.max(...rows.map(r => r.length)), d = new Uint8Array(w * h * 2);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const o = (j * w + i) * 2, on = rows[h - 1 - j][i] === 'O';       // texture rows run upward
    d[o] = on ? 255 : 0;d[o + 1] = on ? 0 : 255;
  }
  gl.bindTexture(gl.TEXTURE_2D, src.t);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, Math.min(N - w, Math.max(0, Math.round(wx - w / 2))), Math.min(N - h, Math.max(0, Math.round(wy - h / 2))), w, h, gl.RG, gl.UNSIGNED_BYTE, d);
  stir();
}
function step(n) {
  if (n <= 0) return;
  gl.useProgram(sim.p);
  gl.viewport(0, 0, N, N);
  gl.uniform1i(sim.u.born, born);gl.uniform1i(sim.u.surv, surv);
  for (let i = 0; i < n; i++) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
    gl.bindTexture(gl.TEXTURE_2D, src.t);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    [src, dst] = [dst, src];
  }
  gen += n;
}

// ---- camera: centre in cells, zoom in device pixels per cell. The grid wraps, so any view is full. ----
let cx = N / 2, cy = N / 2, zoom = 1, dpr = 1, W = 1, H = 1;
const home = () => Math.max(Math.max(W, H) / N, 3 * dpr);
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr), first = W === 1;
  if (w === W && h === H) return;
  const k = first ? 1 : Math.max(w, h) / Math.max(W, H);
  W = canvas.width = w;H = canvas.height = h;
  zoom = first ? home() : zclamp(zoom * k);
}
// The grid wraps, so zooming out past the point where it spans the screen's longer side would show the same cells twice.
const zmin = () => Math.max(W, H) / N, zclamp = z => Math.min(Math.max(48 * dpr, zmin()), Math.max(zmin(), z));
function zoomAt(px, py, k) {
  const ox = px * dpr - W / 2, oy = H / 2 - py * dpr, z = zclamp(zoom * k);
  cx += ox / zoom - ox / z;cy += oy / zoom - oy / z;zoom = z;
}
const pan = (dx, dy) => {cx -= dx * dpr / zoom;cy += dy * dpr / zoom};
function draw() {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, W, H);
  gl.useProgram(show.p);
  gl.bindTexture(gl.TEXTURE_2D, src.t);
  gl.uniform2f(show.u.res, W, H);gl.uniform2f(show.u.ctr, cx, cy);gl.uniform1f(show.u.zoom, zoom);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

// ---- census and readout ----
const hist = [];                 // {gen, pop, act}, one per census
// Read back as RG when the driver offers it: converting to RGBA costs far more than the read itself.
gl.bindFramebuffer(gl.FRAMEBUFFER, src.fbo);
const readRG = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT) === gl.RG && gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) === gl.UNSIGNED_BYTE;
const px = readRG ? new Uint16Array(N * N) : new Uint32Array(N * N), bytes = new Uint8Array(px.buffer);
let pop = 0, act = 0, calm = 0, settledAt = -1, lastSay = 0;
function stir() {calm = 0;settledAt = -1}                     // the grid was disturbed: any earlier verdict is void
function count() {
  gl.bindFramebuffer(gl.FRAMEBUFFER, src.fbo);
  gl.readPixels(0, 0, N, N, readRG ? gl.RG : gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  let p = 0, a = 0;
  for (let i = 0; i < px.length; i++) {const v = px[i];p += v & 1;a += (v & 0xff00) === 0}   // byte 0 alive (255 or 0), byte 1 age: 0 means it changed last generation
  pop = p;act = a;
  const prev = hist[hist.length - 1];
  if (prev?.gen === gen) return;                              // no time has passed (paused): nothing to add to the history
  calm = prev && Math.abs(prev.pop - pop) <= 2 && Math.abs(prev.act - act) <= 4 ? calm + 1 : 0;
  hist.push({gen, pop, act});if (hist.length > 170) hist.shift();
}
function phase() {
  if (!pop) return ['empty', '#6f7d8f'];
  if (calm >= 8) return act ? ['settled', '#3fb8a5'] : ['still', '#6f7d8f'];
  const then = hist[Math.max(0, hist.length - 9)], d = then ? (pop - then.pop) / Math.max(pop, then.pop) : 0;
  if (d > .06) return ['growing', '#ffd166'];
  if (d < -.06) return ['dying back', '#ff5a45'];
  return [act > .2 * pop ? 'burning' : 'smouldering', '#ff9a4d'];
}
function say(t) {const e = $('ev');e.textContent = t;e.classList.add('on');lastSay = performance.now()}
const fmt = n => n < 1e4 ? '' + n : (n / 1000).toFixed(1) + 'k';
const pctx = $('plot').getContext('2d');
function hud() {
  const [name, colr] = phase();
  $('ph').textContent = name;$('dot').style.background = colr;$('dot').style.color = colr;
  const a = 100 * pop / (N * N);
  $('cnt').textContent = `gen ${fmt(gen)} · alive ${a < 10 ? a.toFixed(1) : Math.round(a)}%`;
  if (calm === 8 && settledAt < 0 && !paused && pop) {settledAt = gen;say(`${name} by generation ${fmt(gen)}`)}
  if (performance.now() - lastSay > 4000) $('ev').classList.remove('on');
  const w = 340, h = 80;
  pctx.clearRect(0, 0, w, h);
  let top = 1;for (const p of hist) top = Math.max(top, p.pop, p.act);     // alive and changing share a scale, so their ratio shows
  for (const [k, col] of [['act', '#3fb8a5'], ['pop', '#ffd166']]) {
    pctx.beginPath();
    hist.forEach((p, i) => {const x = w - (hist.length - 1 - i) * 2, y = h - 3 - p[k] / top * (h - 6);i ? pctx.lineTo(x, y) : pctx.moveTo(x, y)});
    pctx.strokeStyle = col;pctx.lineWidth = 2;pctx.stroke();
  }
}

// ---- controls ----
function setPaused(v) {paused = v;$('pause').setAttribute('aria-pressed', v);$('pause').textContent = v ? 'play' : 'pause'}
$('pause').onclick = () => setPaused(!paused);
const one = () => {setPaused(true);step(1)};
$('one').onclick = one;
const SPEEDS = [1, 2, 4, 8, 15, 30, 60, 120, 240, 480];       // generations per second
let rate = SPEEDS[+$('spd').value];
$('spd').oninput = e => {rate = SPEEDS[+e.target.value]};
const soup = () => {const s = (PRESETS[presetIndex()] || [])[3];reset(s > 0 ? s : .35);say('new soup')};
$('soup').onclick = soup;
const clear = () => {reset(null);say('cleared')};
$('clear').onclick = clear;
// the rule panel
PRESETS.forEach((p, i) => $('preset').add(new Option(`${p[0]}  B${p[1]}/S${p[2]}`, i)));
$('preset').add(new Option('unnamed rule', -1));
$('preset').onchange = e => {const p = PRESETS[+e.target.value];if (!p) return showRule();setRule(mask(p[1]), mask(p[2]));reset(p[3]);say(p[0])};
for (const [row, isB] of [[$('bB'), true], [$('bS'), false]]) for (let k = 0; k < 9; k++) {
  const b = document.createElement('button');
  b.type = 'button';b.textContent = k;
  if (isB && !k) {b.disabled = true;b.title = 'Birth from nothing would flash the whole grid, so it is left out'}
  else {b.title = `${isB ? 'born' : 'stays'} with ${k} neighbour${k === 1 ? '' : 's'}`;b.onclick = () => isB ? setRule(born ^ 1 << k, surv) : setRule(born, surv ^ 1 << k)}
  row.append(b);
}
$('tr').open = innerWidth > 640;

// One pointer pans; two pan by their midpoint and zoom by their spread.
const pts = new Map();
let hintGone = false;
const hideHint = () => {if (!hintGone) {hintGone = true;$('hint').style.opacity = 0}};
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {canvas.setPointerCapture(e.pointerId);hideHint();pts.set(e.pointerId, {x: e.clientX, y: e.clientY})});
canvas.addEventListener('pointermove', e => {
  const p = pts.get(e.pointerId);
  if (!p) return;
  if (pts.size === 1) {pan(e.clientX - p.x, e.clientY - p.y);p.x = e.clientX;p.y = e.clientY;return}
  const [u, v] = pts.values(), mid = () => [(u.x + v.x) / 2, (u.y + v.y) / 2, Math.hypot(u.x - v.x, u.y - v.y)];
  const [x0, y0, d0] = mid();
  p.x = e.clientX;p.y = e.clientY;
  const [x1, y1, d1] = mid();
  pan(x1 - x0, y1 - y0);zoomAt(x1, y1, d1 / Math.max(1, d0));
});
const up = e => pts.delete(e.pointerId);
canvas.addEventListener('pointerup', up);canvas.addEventListener('pointercancel', up);
canvas.addEventListener('wheel', e => {e.preventDefault();zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0015)))}, {passive: false});
addEventListener('keydown', e => {
  if (/^(INPUT|SELECT)$/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === ' ') {if (e.target.tagName === 'BUTTON' || e.target.tagName === 'SUMMARY') return;setPaused(!paused);e.preventDefault()}
  else if (k === 'p') setPaused(!paused); else if (k === '.') one();
  else if (k === 'n') soup(); else if (k === 'c') clear();
  else if (k === 'r') {cx = cy = N / 2;zoom = home()}
});

// ---- loop ----
let last = performance.now(), slow = 0, tick = 0, cap = 32, owed = 0;
function loop(now) {
  resize();
  const dt = Math.min(100, now - last);last = now;
  // keep the frame rate: drop generations when frames run long, give them back when there is room
  if (dt > 26) {if (++slow > 4 && cap > 1) {cap = Math.max(1, cap >> 1);slow = 0}} else if (dt < 19 && cap < 32 && tick % 30 === 0) cap++;
  if (!paused) {
    owed = Math.min(owed + dt * rate / 1000, cap);
    const n = Math.floor(owed);owed -= n;
    step(n);
  }
  if (tick++ % 12 === 0) {
    if (!paused) step((6 - gen % 6) % 6);      // count on multiples of six, so blinkers and pulsars read the same every time
    count();hud();
  }
  draw();
  requestAnimationFrame(loop);
}
resize();
const m = /^#?B(\d*)\/S(\d*)$/i.exec(decodeURIComponent(location.hash));
if (m) {born = mask(m[1]) & ~1;surv = mask(m[2])}
showRule();
reset((PRESETS[presetIndex()] || [])[3] ?? .35);
setTimeout(hideHint, 16000);
window.__life = {N, step, count, reset, put, setRule: s => {const r = /B(\d*)\/S(\d*)/i.exec(s);setRule(mask(r[1]), mask(r[2]))},
  stats: () => ({gen, pop, alive: pop / (N * N), act, phase: phase()[0]}), pause: setPaused,
  cam: (x, y, z) => {cx = x;cy = y;zoom = zclamp(z * dpr)}, camera: () => ({cx, cy, zoom, zmin: zmin(), W, H, dpr})};
requestAnimationFrame(loop);
