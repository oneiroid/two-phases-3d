// Evo, phase 1: Larger than Life on a wrapping grid, one rule for every cell (see PLAN.md for where this is going).
// A cell counts the live cells in the (2r+1)² square around it, without itself. An empty cell is born when the count is in [b0, b1];
// a live cell stays when it is in [s0, s1], and dies otherwise. r = 1, B3..3, S2..3 is Conway's Life.
// Each cell also counts the generations it has held its state; that feeds the display and the census, never the rule.
// The grid is one RG8 texture stepped in a fragment shader. No libraries.

const $ = id => document.getElementById(id);
const canvas = $('c');
const N = Math.max(64, Math.min(2048, +(new URLSearchParams(location.search).get('n') || 512) | 0));
const RMAX = 10;
const gl = canvas.getContext('webgl2', {antialias: false, alpha: false, powerPreference: 'high-performance'});
if (!gl) {$('fail').hidden = false;throw new Error('WebGL 2 unavailable')}

const VS = `#version 300 es
void main(){gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1)*4. - 1., 0., 1.);}`;

// A texel: r alive (0 or 1), g generations in the current state /255 (capped at 255).
const SIM = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D A;     // REPEAT wrap, so offsets past the edge wrap the grid
uniform int R;           // radius
uniform ivec4 lim;       // born from, born to, stays from, stays to
uniform float inv;       // 1/N
out vec4 o;
void main(){
  vec2 uv = gl_FragCoord.xy*inv;
  vec2 c = texture(A, uv).rg;
  float s = -c.r;
  for(int j = -R; j <= R; j++){
    vec2 row = uv + vec2(0., float(j)*inv);
    for(int i = -R; i <= R; i++) s += texture(A, row + vec2(float(i)*inv, 0.)).r;
  }
  int n = int(s + .5);
  bool live = c.r > .5, next = live ? n >= lim.z && n <= lim.w : n >= lim.x && n <= lim.y;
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
// A rule is {r, b0, b1, s0, s1}. Text form: R5,B34..45,S33..57 (outer totalistic, the centre never counts).
// Named rules from Golly's Larger than Life list, converted from M1 where needed; the number is the density of the starting soup.
const PRESETS = [
  ['Life', 'R1,B3..3,S2..3', .35], ['Bosco', 'R5,B34..45,S33..57', .5], ['Majority', 'R4,B41..80,S40..80', .5],
  ['Majorly', 'R7,B113..225,S112..224', .5], ['Waffle', 'R7,B75..170,S99..199', .5], ['Globe', 'R8,B74..252,S163..223', .5],
  ['Bugsmovie', 'R10,B123..170,S122..211', .5],
];
const size = r => (2 * r + 1) ** 2 - 1;
const clampRule = ({r, b0, b1, s0, s1}) => {
  r = Math.max(1, Math.min(RMAX, r | 0));
  const m = size(r), c = (v, lo) => Math.max(lo, Math.min(m, v | 0));
  return {r, b0: c(b0, 1), b1: c(b1, 1), s0: c(s0, 0), s1: c(s1, 0)};   // birth from nothing flashes the whole grid, so b0 >= 1
};
// Reads R5,B34..45,S33..57 and Golly's forms (R5,C0,M1,S34..58,B34..45,NM, or with '-' for '..'). M1 counts a live centre, so its survival limits drop by one.
function parseRule(t) {
  const g = k => new RegExp(k + '(\\d+)(?:\\.\\.|-)(\\d+)', 'i').exec(t), r = /R(\d+)/i.exec(t), b = g('B'), s = g('S');
  if (!r || !b || !s) return null;
  const m1 = /M1/i.test(t) ? 1 : 0;
  return clampRule({r: +r[1], b0: +b[1], b1: +b[2], s0: s[1] - m1, s1: s[2] - m1});
}
const ruleText = q => `R${q.r},B${q.b0}..${q.b1},S${q.s0}..${q.s1}`;
const RULES = PRESETS.map(p => ruleText(parseRule(p[1])));
let rule = parseRule(PRESETS[0][1]);
const presetIndex = () => RULES.indexOf(ruleText(rule));
function setRule(q) {
  if (!q) return showRule();
  q = clampRule(q);
  if (ruleText(q) === ruleText(rule)) return showRule();
  rule = q;
  showRule();stir();
}
const ins = {r: $('rr'), b0: $('b0'), b1: $('b1'), s0: $('s0'), s1: $('s1')};
function showRule() {
  const i = presetIndex();
  $('rname').textContent = ruleText(rule) + (i >= 0 ? ' · ' + PRESETS[i][0] : '');
  $('preset').value = i;
  for (const k in ins) {ins[k].value = rule[k];if (k !== 'r') ins[k].max = size(rule.r)}
  $('of').textContent = `of ${size(rule.r)}`;
  try {history.replaceState(null, '', '#' + ruleText(rule))} catch {}
}

// ---- world ----
let gen = 0, paused = false;
// start: a density of random cells, or null for an empty grid
function reset(start = .5) {
  const d = new Uint8Array(N * N * 2);
  for (let i = 0; i < d.length; i += 2) {d[i] = start !== null && Math.random() < start ? 255 : 0;d[i + 1] = 255}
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
  gl.uniform1i(sim.u.R, rule.r);gl.uniform4i(sim.u.lim, rule.b0, rule.b1, rule.s0, rule.s1);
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
const startOf = () => (PRESETS[presetIndex()] || [])[2] ?? .5;
const soup = () => {reset(startOf());say('new soup')};
$('soup').onclick = soup;
const clear = () => {reset(null);say('cleared')};
$('clear').onclick = clear;
// the rule panel
PRESETS.forEach((p, i) => $('preset').add(new Option(p[0], i)));
$('preset').add(new Option('unnamed rule', -1));
$('preset').onchange = e => {const p = PRESETS[+e.target.value];if (!p) return showRule();setRule(parseRule(p[1]));reset(p[2]);say(p[0])};
for (const k in ins) ins[k].onchange = () => setRule({...rule, [k]: +ins[k].value});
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
  if (tick++ % 12 === 0) {count();hud()}
  draw();
  requestAnimationFrame(loop);
}
resize();
rule = parseRule(decodeURIComponent(location.hash)) || rule;
showRule();
reset(startOf());
setTimeout(hideHint, 16000);
window.__evo = {N, step, count, reset, put, setRule: t => setRule(parseRule(t)), rule: () => ({...rule}),
  grid: () => {count();return Array.from(px, v => v & 1)},        // alive cells, row by row from the bottom
  stats: () => ({gen, pop, alive: pop / (N * N), act, phase: phase()[0]}), pause: setPaused,
  cam: (x, y, z) => {cx = x;cy = y;zoom = zclamp(z * dpr)}, camera: () => ({cx, cy, zoom, zmin: zmin(), W, H, dpr})};
requestAnimationFrame(loop);
