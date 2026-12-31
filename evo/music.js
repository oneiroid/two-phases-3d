// Evo plays along with whatever this computer plays: tools/evo-music.py, which also serves the page, passes on the sound of the current
// output device. It is analysed here and goes nowhere else.
// Nothing is drawn over the world. The music moves its settings: generations per second, P and prof, none of which needs a restart,
// and sows cells. Bass, middle and treble also move the drawing alone: hearing() in evo.js.
// What each of them does to a running world was measured first (tools/evo-music-probe.mjs, PLAN.md "Music"):
//   prof near instead of ring, for a tenth of a second   the stripes break into foam within a frame and knit together again in about 100 generations
//   P down                                               motion falls by three quarters in 50 ms, stripes come out clean
//   K                                                    nothing to see at once, but raised in loud parts one kind soon has the whole grid, and lowered
//                                                        it fills with dense grain: never touched
//   L                                                    lowering it kills all older cells in one step, the whole grid jumps: never touched
//   settings lent to some cells only                     settled stripes heal at once, nothing to see; a low P there does hold a bloom
//   sown cells of another genome                         seen at once, in their own colour; taken back by the residents within some 25 generations
//   mu32                                                 nothing to see for half a second, and what it brings stays: never touched
//   kin                                                  the world does not come back within the 0.65 s watched: never touched
// An answer takes generations, not milliseconds, so a beat also brings a burst of them.
// The analysis and the mapping are plain functions of the samples and the time, so tools/evo-music-*.mjs run the same code in Node.

// ---- analysis ----
const SIZE = 2048, BANDS = 24;
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const ease = (dt, tau) => 1 - Math.exp(-dt / tau);
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1;for (; j & b; b >>= 1) j ^= b;j ^= b;
    if (i < j) {let t = re[i];re[i] = re[j];re[j] = t;t = im[i];im[i] = im[j];im[j] = t}
  }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, a = -2 * Math.PI / len;
    for (let k = 0; k < h; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k);
      for (let i = k; i < n; i += len) {
        const x = re[i + h] * c - im[i + h] * s, y = re[i + h] * s + im[i + h] * c;
        re[i + h] = re[i] - x;im[i + h] = im[i] - y;re[i] += x;im[i] += y;
      }
    }
  }
}
// Places a value within its own recent past: 0.5 is the usual, 0 and 1 are two usual deviations away. It learns fast at first.
function relative(tau, least, first = .4) {
  let mean = 0, dev = 0, seen = 0;
  return (x, dt, learn = true) => {
    if (learn) {
      if (!seen) mean = x;
      seen += dt;
      const k = ease(dt, Math.min(tau, first + seen));
      dev += (Math.abs(x - mean) - dev) * k;mean += (x - mean) * k;
    }
    return clamp(.5 + (x - mean) / (4 * Math.max(dev, least)));
  };
}
const QUIET = -68, HEARD = -62;                         // dB below full scale: silence begins under the first and ends over the second
// feed(samples, dt): the last SIZE samples and the seconds since the last call. All results are 0 to 1:
//   on (0 in silence), loud, bass, mid, treble, bright (dark to bright), section (loudness over seconds against the last minute),
//   beat (0, or the strength of an onset found in this call), pitch (of that onset: 0 only the lowest band rose, 1 only the highest),
//   waits (1 while the bass is away for 3.5 s to a minute, after more than 6 s with it: it may come back at any moment),
//   swell (0, or the strength of a slow rise, a bowed note or a pad, in music with few beats; pitch then is its own),
//   opens (1 in the call in which a big part begins: the bass and the kick come in, or come back after 3.5 s without them, whatever the loudness;
//   or everything had stopped for 1.8 s; or, in music without bass, it is loud again after 3.5 quiet seconds, or 8 dB louder than ever before).
export function analyser(rateHz) {
  const re = new Float64Array(SIZE), im = new Float64Array(SIZE), win = new Float64Array(SIZE), hann = new Float64Array(SIZE), hz = rateHz / SIZE;
  // Two windows, two spectra out of one transform (one in the real part, one in the imaginary): win rises slowly and falls in the last
  // 256 samples, so a new sound counts almost at once, but it smears; hann keeps the bands apart and is for the levels.
  for (let i = 0; i < SIZE; i++) hann[i] = .5 - .5 * Math.cos(2 * Math.PI * (i + .5) / SIZE);
  for (let i = 0; i < SIZE; i++) win[i] = i < SIZE - 256 ? Math.sin(Math.PI / 2 * i / (SIZE - 256)) ** 2 : Math.cos(Math.PI / 2 * (i - SIZE + 256) / 256) ** 2;
  const edge = Array.from({length: BANDS + 1}, (_, i) => Math.round(35 * (13000 / 35) ** (i / BANDS) / hz));
  for (let i = 1; i <= BANDS; i++) edge[i] = Math.max(edge[i], edge[i - 1] + 1);
  const range = (lo, hi) => [Math.max(1, Math.round(lo / hz)), Math.min(SIZE / 2, Math.round(hi / hz))];
  const lowest = [1, Math.max(2, Math.round(60 / hz))], three = [range(30, 160), range(160, 2000), range(2000, 12000)];
  const rel = {loud: relative(15, 2), bass: relative(12, 2.5), mid: relative(12, 2.5), treble: relative(12, 2.5), bright: relative(12, .25), section: relative(45, 2.5, 6)};
  const now = {on: 0, level: -100, loud: 0, bass: 0, mid: 0, treble: 0, bright: .5, section: .5, beat: 0, pitch: .5, opens: 0, swell: 0, waits: 0};
  let soft = new Float64Array(BANDS), past = [], tick = 0, swells = .01, quiet = 0, ready = true, busy = 1;
  // for swells: soft: smoothed bands, past: those of the last 0.4 s, busy: beats a second over the last seconds (at first it expects drums)
  let was = new Float64Array(BANDS), was2 = was, usual = 0, spread = 0, since = 9, slow = null, sounding = 0, top = 1e-9, peak = -100, calm = 0, calmSum = 0, paused = 0, age = 0;
  let deep = -100, away = 0, held = 0, bassy = false;                 // the lowest band: its loudest of the last minutes, seconds since it was last there, how long it had been there, whether this music has a bass at all
  const smooth = (k, v, dt, up, down) => {now[k] += (v - now[k]) * ease(dt, v > now[k] ? up : down)};
  return (x, dt) => {
    let ms = 0;for (let i = SIZE / 2; i < SIZE; i++) ms += x[i] * x[i];
    now.level = 10 * Math.log10(ms / (SIZE / 2) + 1e-12);
    now.beat = now.opens = now.swell = 0;since += dt;now.waits = +(held > 6 && away > 3.5 && away < 60);quiet += dt;busy -= busy * ease(dt, 6);
    if (now.level > HEARD || age) {
      age += dt;calm += dt;away += dt;
      if (now.level > peak - 4) {
        const under = now.level - 10 * Math.log10(calmSum / Math.max(calm, dt) + 1e-12);      // how much quieter it was on average since it was last loud
        if (age > 3 && (under > 10 && (bassy ? calm > 1.8 && away > 1.5 : calm > 6) || now.level > peak + 8)) {now.opens = 1;away = 0;held = dt}
        if (calm > .5) paused = calm;
        calm = calmSum = 0;
      } else calmSum += dt * 10 ** (now.level / 10);
      paused = Math.max(0, paused - 3 * dt * (calm < .2));peak = Math.max(peak - .15 * dt, now.level);
    }
    const sound = now.level > (sounding ? QUIET : HEARD);
    now.on += ((sound ? 1 : 0) - now.on) * ease(dt, sound ? .05 : .35);
    if (!sound) {
      sounding = 0;past = [];was2 = was;was = new Float64Array(BANDS);usual -= usual * ease(dt, .6);spread -= spread * ease(dt, .6);
      for (const k of ['loud', 'bass', 'mid', 'treble']) smooth(k, 0, dt, .1, .2);
      return now;
    }
    sounding += dt;
    for (let i = 0; i < SIZE; i++) {re[i] = x[i] * win[i];im[i] = x[i] * hann[i]}
    fft(re, im);
    const quick = (a, b) => {let s = 0;for (let i = a; i < b; i++) s += (re[i] + re[SIZE - i]) ** 2 + (im[i] - im[SIZE - i]) ** 2;return s / 4};
    const pow = (a, b) => {let s = 0;for (let i = a; i < b; i++) s += (im[i] + im[SIZE - i]) ** 2 + (re[SIZE - i] - re[i]) ** 2;return s / 4};
    const db = p => 10 * Math.log10(p + 1e-9);
    const all = pow(1, SIZE / 2);
    // The kick and the bass: up to about 70 Hz, under a voice. There: not far under the whole and under its own loudest
    const low = db(quick(...lowest));
    if (low > db(quick(1, SIZE / 2)) - 10 && low > deep - 10) {
      if (age > 3 && (held ? held > 6 && (away > 3.5 || away > 1.5 && Math.max(paused, calm) > 1.5) : age - away < .1)) now.opens = 1;
      held = away > 1.5 ? dt : held + Math.min(away, .5);away = 0;bassy ||= held > 6;deep = Math.max(deep, low);
    }
    deep -= .15 * dt;
    smooth('loud', rel.loud(now.level, dt), dt, .03, .12);
    ['bass', 'mid', 'treble'].forEach((k, i) => {
      const p = pow(...three[i]), there = clamp((db(p) - db(all) + 40) / 12);      // a band 40 dB under the whole is not heard
      smooth(k, there * rel[k](db(Math.max(p, all * 1e-4)), dt), dt, .03, .12);
    });
    slow = slow === null ? now.level : slow + (now.level - slow) * ease(dt, Math.min(3, .3 + sounding));
    now.section += (rel.section(slow, dt, sounding > 1.5) - now.section) * ease(dt, 1);
    // onsets: how much the bands rose since the call before last, in a log scale against the loudest band of the recent past
    const lev = new Float64Array(BANDS), P = new Float64Array(BANDS);let most = 0, cen = 0, sum = 0;
    for (let b = 0; b < BANDS; b++) {const p = quick(edge[b], edge[b + 1]);lev[b] = p;most = Math.max(most, p);const a = Math.sqrt(pow(edge[b], edge[b + 1]));P[b] = a * a;cen += a * b;sum += a}
    smooth('bright', rel.bright(cen / (sum + 1e-9), dt), dt, .08, .2);
    top = Math.max(most, top * Math.exp(-dt / 4));
    for (let b = 0; b < BANDS; b++) lev[b] = Math.log(1 + 300 * lev[b] / top);
    let rise = 0, high = 0;for (let b = 0; b < BANDS; b++) {const v = Math.max(0, lev[b] - Math.max(was[b], was2[b]));rise += v;high += b * v}
    if (rise > 0) high /= rise * (BANDS - 1);
    rise /= BANDS;
    // Swells: sound that rises too slowly for an onset (bowed notes, pads). How much the smoothed bands rose in 0.4 s, against what is usual here;
    // only in music with less than a beat in two seconds, and 1.5 s after the last.
    let grown = 0, where = 0;const before = past[0];
    for (let b = 0; b < BANDS; b++) {soft[b] += (Math.sqrt(P[b] / top) - soft[b]) * ease(dt, .12);if (before) {const v = Math.max(0, soft[b] - before[b]);grown += v;where += b * v}}
    if (grown > 0) where /= grown * (BANDS - 1);
    grown /= BANDS;tick += dt;
    if (tick >= .05) {tick = 0;past.push(Float64Array.from(soft));if (past.length > 8) past.shift()}
    if (past.length === 8 && sounding > 1) {
      if (grown < swells) ready = true;
      if (ready && busy < .5 && quiet > 1.5 && grown > .004 && grown > 2 * swells) {now.swell = clamp(.3 + .1 * (grown / swells - 2));now.pitch = where;ready = false;quiet = 0}
      swells += (grown - swells) * ease(dt, 4);
    }
    const over = rise - usual - 4 * spread;
    if (over > .05 && since > .11) {now.beat = clamp(over / .8, .15);now.pitch = high;since = quiet = 0;busy += 1 / 6}
    // what is usual is learnt from capped rises, or the beats of a sparse track would lift their own threshold
    const k = ease(dt, Math.min(1.2, .1 + sounding)), r = Math.min(rise, usual + 2 * spread + .04);spread += (Math.abs(r - usual) - spread) * k;usual += (r - usual) * k;
    was2 = was;was = lev;
    return now;
  };
}

// ---- mapping ----
// Four ways to move: 'blooms' (a beat sows a disc of another kind, which the residents then take back), 'beats' (a beat breaks the whole
// pattern), 'tone' (dark sound ring, middle flat, bright near), 'gentle' (pace only).
// All of them: loudness sets the pace and P. Lifespan stays the world's own: lowering L kills every
// cell older than the new one in the same step, all over the grid.
export const MOVES = [['blooms', 'sows a bloom'], ['beats', 'breaks the whole pattern'], ['tone', 'follows the tone'], ['gentle', 'does nothing']];
// Everything that shapes the blooms. A pair is for low and for high sounds (kick, hi-hat), with what lies between in between.
// The tools change any of it without an edit: 'blooms:kin=0,area=.04/.02' (tuned() below).
export const BLOOM = {
  area: [.03, .012],          // of the view, for the strongest beat
  least: 10, most: 28,        // radius in cells: a smaller one is gone within a few frames
  amount: .5,                 // the slider in the panel: 0 none, 0.5 the values here, 1 those in `top`; the area grows evenly from 0 to twice
  cap: .2,                    // share of the view that all blooms of any one second may cover; small ones get 0.6 of it, an opening 0.75. While the bass is
                              // away beats get 0.4 of that, so that there is room when it comes back. The one limit against
                              // flashes: whatever the music and the settings, less than the quarter of the picture that counts as a flash
  kin: 6,                     // sows the most common genome there, moved by this many mutation notches; 0: strangers
  r: [6, 2],                  // neighbourhood radius: strangers have it, kin move one step toward it (wide: broad stripes, small: fine grain)
  fill: 0,                    // share of the sown cells that live; 0: those that lived before, so that the pattern stays and changes colour
  soft: .33, softer: .8,      // share of the radius over which the edge is ragged; softer: for a slow rise in music without drums
  hold: .5, slow: 22,         // it lasts so many seconds; inside it each cell acts only so many times a second whatever the pace, or it would be
                              // healed before it is seen; slow 0: not slowed
  weak: .5,                   // a beat of strength 0 has this share of the area of the strongest
  pitch: [.3, .65],           // the analyser's pitch that counts as low and as high
  main: .6,                   // beats over this share of the strongest of the last seconds are strong ones
  hits: .55,                  // share of the area for the others; 0: none
  faint: .25,                 // others under this share of the strongest sow nothing
  gap: [.18, .12],            // least time in seconds between two strong ones (and from one to a small one), and after a small one to the next small one
  many: 6,                    // blooms at a time; a strong beat takes the place of the oldest
  opening: 5, rest: 8,        // so many at once, across the view, when a big part begins, and not again for so many seconds
  pan: [.08, .35],            // a sound this far to one side begins to be placed there, and is placed there
  pace: [.65, 1.65],          // times the speed that is set, in the quietest and in the loudest music
  push: .7,                   // the bass alone moves the pace by up to this share, both ways
  span: [.4, 2],              // and never further than this from the speed that is set
  dip: .45,                   // share of the world's own P in the quietest music
  top: {area: 2, gap: .5, most: 40, hits: .9, faint: .05, many: 8},       // at amount 1: area and gap as factors, the others in place of those above
};
const SLOTS = 8;                                       // the most drops of a kind the shaders take
// BLOOM (or a changed one) at an amount from 0 to 1
export function strength(R, amount) {
  const a = clamp(amount), u = Math.max(0, 2 * a - 1), mix = k => R[k] + (R.top[k] - R[k]) * u, grow = a < .5 ? 2 * a : 1 + (R.top.area - 1) * u;
  return {...R, on: a > 0, area: R.area.map(v => v * grow), gap: R.gap.map(v => v * (1 + (R.top.gap - 1) * u)), least: R.least * Math.sqrt(Math.min(1, 2 * a)), most: mix('most'), hits: mix('hits'), faint: mix('faint'), many: Math.min(SLOTS, Math.round(mix('many')))};
}
// 'blooms:area=.04/.02,kin=0' -> {mode, over}. a/b is a pair, a single number for a pair means both.
export function tuned(text) {
  const [mode, list = ''] = String(text).split(/:(.*)/s), over = {};
  if (!MOVES.some(m => m[0] === mode)) throw new Error(`no such way to move: ${mode}`);
  for (const kv of list.split(',').filter(Boolean)) {
    const [k, v] = kv.split('='), n = String(v).split('/').map(Number), pair = Array.isArray(BLOOM[k]);
    if (!(k in BLOOM) || k === 'top' || !v || n.some(isNaN) || n.length > (pair ? 2 : 1)) throw new Error(`cannot read ${kv}`);
    over[k] = pair ? [n[0], n[n.length - 1]] : n[0];
  }
  return {mode, over};
}
// A new world boils for its first few thousand generations (the base world changes 41% of its cells a generation at 3 000 and 4% at 5 000), and
// nothing the music does can be seen in that. So a world younger than this is first grown at the full pace, some seconds. 0: off.
export const YOUNG = 6000;
const FAST = 480;                                       // the most generations a second, whatever the music
// P inside a bloom goes in these steps, so that a recording does not get a new set of drops with every frame
const SLOW = [4, 6, 8, 11, 16, 22, 32, 45, 64, 90, 128];
// Generations to make this frame out of what is owed: always an even number. Parts of a world can flip every generation; with an odd
// number a frame, the screen would show that as flicker, up to 30 flashes a second in large patches. now: a bloom waits, so at least two.
export const due = (owed, cap = 32, now = false) => 2 * Math.floor(Math.max(now ? 2 : 0, Math.min(owed, Math.max(2, cap))) / 2);
// where the blooms sown in the frame that starts at gen lie: [x, y, radius]
export const sownIn = (m, gen) => m.now ? m.touch.drops.filter(d => d.sow && d.born === gen).map(d => [d.x, d.y, d.width]) : [];
const step8 = v => 8 * Math.round(v / 8);
// over: changes to BLOOM
export function mapper(over = {}) {
  const base = {...BLOOM, ...over}, two = (v, t) => Array.isArray(v) ? v[0] + (v[1] - v[0]) * t : v, r3 = v => Math.round(v * 1000) / 1000;
  let burst = 0, held = 0, broken = 0, since = 9, tone = 2, strong = 0, usual = 0, was = 1e9;  // usual: the pace of the last second or so; was: that of the last frame
  const mean = {bass: .5, mid: .5, treble: .5};                     // of the last seconds: music without a bass is not music whose bass is low
  let wait = 0, waitStrong = 0, waitOpen = 0, clock = 0, count = 0, blooms = [], sown = [];     // a bloom: {born, life in generations, drops}; sown: [when, share of the view]
  // Where a drop lands: evenly spread over the view, each far from the one before (the R2 sequence), begun at a place given by the seed.
  // A sound on one side pulls it there.
  const place = (seed, pan, view) => {
    const u = q => {const v = Math.imul(seed ^ q, 0x9e3779b1) >>> 0;return (v ^ v >>> 15) % 65536 / 65536}, side = clamp((Math.abs(pan) - base.pan[0]) / (base.pan[1] - base.pan[0]));
    count++;
    const x = (u(1) + count * .7548776662) % 1, y = (u(2) + count * .5698402910) % 1;
    return [view.x + view.w * .84 * ((1 - side) * (x - .5) + side * (clamp(.5 + pan) - .5 + .15 * (x - .5))), view.y + view.h * .84 * (y - .5)].map(Math.round);
  };
  // f: what the analyser returned; own: the world's own meta-rules; rate: its own generations a second; where: the generation this frame
  // starts from, the part of the grid in view (its middle and size, in cells) and how far to the right the sound is (-1 to 1).
  // Gives {rate, set, feel: how far bass, mid and treble are from their usual, -1 to 1, for the drawing}, while there are blooms touch = {set, drops, all} for play(), and now: true when a new one waits to be sown.
  // amount: the strength of the blooms now.
  return (f, own, rate, mode, dt, {gen = 0, view = {x: 128, y: 128, w: 256, h: 256}, pan = 0, amount = base.amount} = {}) => {
    // a bloom takes two generations at once, so at the slowest speeds there are fewer: half of the pace at most
    const R = strength(base, amount), rare = 4 / rate;R.gap = R.gap.map(g => Math.max(g, rare));
    const V = view.w * view.h, hold = Math.max(2, Math.round(R.hold * (usual ||= rate)));
    since += dt;held -= dt;if (held <= 0) burst *= Math.exp(-dt / .12);broken -= dt;wait -= dt;waitStrong -= dt;waitOpen -= dt;clock += dt;
    strong *= Math.exp(-dt / 5);
    const feel = {on: f.on};for (const k in mean) {feel[k] = f.on * clamp(2 * (f[k] - mean[k]), -1);if (f.on > .5) mean[k] += (f[k] - mean[k]) * ease(dt, 4)}
    blooms = mode === 'blooms' ? blooms.filter(b => gen - b.born < b.life) : [];
    while (sown.length && clock - sown[0][0] >= 1) sown.shift();
    let now = false;
    // sows a disc: area as a share of the view, t from 0 (low) to 1 (high), limit: the share it may still take. False when there is no room for it
    const bloom = (area, t, limit, pan, soft = R.soft) => {
      const cells = a => Math.sqrt(Math.max(0, a) * V / Math.PI), least = Math.min(R.least, cells(.05)), w = r3(Math.min(clamp(cells(area), least, R.most), cells(limit)));
      if (w < .7 * least || w < 2) return false;
      while (blooms.length >= R.many) blooms.shift();
      const [x, y] = place(own.seed, pan, view), at = {x, y, born: gen, strength: 1, speed: 0};
      const drops = [{...at, width: w, edge: r3(soft * w), life: 1, sow: {r: Math.round(two(R.r, t)), kin: R.kin, fill: R.fill, turn: count}}];
      if (R.slow) drops.push({...at, width: w + 4, edge: 6, life: hold});
      blooms.push({born: gen, life: R.slow ? hold : 1, drops});sown.push([clock, Math.PI * w * w / V]);
      return now = true;
    };
    const room = share => share * (f.waits && !f.opens ? .4 : 1) * R.cap - sown.reduce((s, q) => s + q[1], 0);
    if (mode === 'blooms' && R.on && R.opening && f.opens && waitOpen <= 0) {
      const each = room(.75) / R.opening;                // the rest is for the next beat
      for (let i = 0; i < R.opening; i++) bloom(R.area[0], i / Math.max(1, R.opening - 1), each, 0);
      if (now) {waitOpen = R.rest;wait = waitStrong = R.gap[0]}
    }
    // music without drums: a slow rise sows a small one with a wide, thin edge
    if (mode === 'blooms' && R.on && f.swell && wait <= 0 && blooms.length < R.many && bloom(R.area[1] * (.5 + .5 * f.swell), clamp((f.pitch - R.pitch[0]) / (R.pitch[1] - R.pitch[0])), room(.6), pan, R.softer)) wait = waitStrong = R.gap[0];
    if (f.beat) {
      strong = Math.max(strong, f.beat);
      const s = f.beat / strong, main = s > (mode === 'blooms' ? R.main : .6);
      if (mode === 'blooms') {
        const t = clamp((f.pitch - R.pitch[0]) / (R.pitch[1] - R.pitch[0])), size = (R.weak + (1 - R.weak) * f.beat) * (main ? 1 : R.hits);
        if (R.on && size > 0 && (main ? waitStrong <= 0 : wait <= 0 && s >= R.faint && blooms.length < R.many) && bloom(two(R.area, t) * size, t, room(main ? 1 : .6), pan)) {
          wait = R.gap[main ? 0 : 1];if (main) waitStrong = R.gap[0];
        }
      } else {
        // a strong beat gets the full pace for a moment, the small ones between (hats, notes) a nudge
        if (main) held = .06;
        burst = Math.max(burst, main ? 1 : .6 * s);
        // at most once in 0.46 s whatever the music does: it changes the light of the whole picture, and three flashes a second are the limit
        if (mode === 'beats' && since > .46 && main) {broken = .075 + .05 * f.beat;since = 0}
      }
    }
    const on = f.on, lo = rate / 4, hi = Math.max(rate, Math.min(FAST, 2 * rate)), pace = clamp(.15 * f.section + .95 * f.loud - .05);
    const lively = mode === 'blooms' ? Math.min(FAST, rate * clamp(R.pace[0] * (R.pace[1] / R.pace[0]) ** pace * (1 + R.push * feel.bass), ...R.span)) : lo * (hi / lo) ** (mode === 'gentle' ? pace : Math.max(pace * .6, burst));
    const out = {rate: rate * (lively / rate) ** on, set: {}, now, feel}, set = out.set;
    if (mode === 'blooms') out.rate = Math.min(out.rate, 1.45 * was);      // out of a silence too it gathers pace over a few frames
    was = out.rate;usual += (was - usual) * ease(dt, .8);
    // blooms run on to their end, into a silence too
    if (blooms.length) out.touch = {set: R.slow ? {P: Math.min(own.P, SLOW.reduce((a, b) => Math.abs(Math.log(b * usual / 256 / R.slow)) < Math.abs(Math.log(a * usual / 256 / R.slow)) ? b : a))} : {}, drops: blooms.flatMap(b => b.drops.filter(d => gen - d.born < d.life)), all: 0};
    if (on < .02) return out;
    const mix = (a, b, t) => a + (b - a) * t;
    set.P = clamp(step8(own.P * mix(1, mix(R.dip, 1, Math.max(f.loud, mode === 'beats' || mode === 'tone' ? burst : 0)), on)), 1, own.P);
    if (mode === 'beats' && broken > 0) set.prof = own.prof === 1 ? 3 : 1;
    if (mode === 'tone') {                              // with a margin, so it does not flicker between two
      const b = f.bright, up = [.72, 9, .5], down = [.4, .62, -9];     // by prof: 0 flat, 1 near, 2 ring
      if (since > .34) {const next = b > up[tone] ? (tone === 2 ? 0 : 1) : b < down[tone] ? (tone === 1 ? 0 : 2) : tone;if (next !== tone) {tone = next;since = 0}}
      if (on > .5) set.prof = tone === 2 && own.prof !== 2 ? 3 : tone;     // bold is the round ring, but in a world with the old ring
    }
    for (const k in set) if (set[k] === own[k]) delete set[k];
    return out;
  };
}

// ---- performances: every generation since the world's seed, with the settings it was made with ----
// {evo: 1, page, frames: [ms, generations, index into sets, ...], sets, cells}. sets[0] is {}: the world's own settings.
// ms 0 marks generations made while no music played; a replay runs through them without waiting.
// With blooms also touches (touches[0] is null: none) and touched: [frame, index into touches, ...], one pair where it changes. Drops
// count from the seed, as `born` does. Performances from before have neither.
export function recorder() {
  const frames = [], sets = [{}], touches = [null], touched = [], index = new Map([['{}', 0]]), index2 = new Map([['null', 0]]);let gen = 0, ms = 0, now = 0;
  const at = (list, map, v) => {const key = JSON.stringify(v);let i = map.get(key);if (i === undefined) {i = list.length;list.push(JSON.parse(key));map.set(key, i)}return i};
  return {frames, sets, touches, touched, get gen() {return gen}, get ms() {return ms},
    add(t, n, set, touch = null) {
      const k = at(touches, index2, touch);
      if (k !== now) {touched.push(frames.length / 3, k);now = k}
      frames.push(Math.round(t * 10) / 10, n, at(sets, index, set));gen += n;ms += t;
    }};
}
// the touch of every frame of a performance, asked for in order
export function touchesOf(p) {
  let k = 0, now = null;
  return frame => {while (p.touched && k < p.touched.length && p.touched[k] <= frame) {now = p.touches[p.touched[k + 1]];k += 2}return now || undefined};
}
// a fingerprint of all cells: alive, age and genome
export function cellsOf(s) {
  let h = 0;
  for (let i = 0; i < s.alive.length; i++) if (s.alive[i]) for (const v of [i, s.age[i], s.genome[4 * i], s.genome[4 * i + 1], s.genome[4 * i + 2], s.genome[4 * i + 3]]) h = (Math.imul(h, 0x01000193) ^ v) >>> 0;
  return h;
}

// ---- the page ----
if (typeof document !== 'undefined') page();
function page() {
  const $ = id => document.getElementById(id), evo = window.__evo, world = evo.music;
  const say = (t = '') => {$('mus-say').textContent = t};
  for (const [v, t] of MOVES) $('mus-moves').add(new Option(t, v));
  const about = () => {$('mus-bloom').disabled = $('mus-moves').value !== 'blooms'};
  $('mus-moves').value = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'gentle' : 'blooms';about();$('mus-moves').onchange = about;
  // how much blooms: remembered on this computer
  const KEY = 'evo-bloom', amount = $('mus-bloom');
  try {const v = localStorage.getItem(KEY);if (v !== null && +v >= 0 && +v <= 100) amount.value = v} catch {}
  amount.oninput = () => {try {localStorage.setItem(KEY, amount.value)} catch {}};

  let kind = '', name = '', address = '', hear = null, started = 0, heard = 0;
  let feed = null, map = null, rec = null, stirs = -1, sound = false,   // sound: the record is whole, from the seed on
    owed = 0, playing = null, last = {}, over = {}, young = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : YOUNG;
  const buf = new Float32Array(SIZE);

  // the record starts at the world's seed; generations made while no music played go in as one stretch
  function sync() {
    const w = world.now();
    if (!rec || w.stirs !== stirs || w.gen < rec.gen) {rec = recorder();stirs = w.stirs;address = w.address;sound = w.seeded}
    if (w.address !== address) sound = false;                  // a setting of its own was changed without a restart
    if (w.gen > rec.gen) rec.add(0, w.gen - rec.gen, {});
  }
  function begin() {
    for (const prof of [0, 1, 2, 3]) world.prepare({prof});
    world.prepare({}, {P: 40});
    feed = analyser(RATE);map = mapper(over);owed = 0;kind = 'sound';playing = null;last = {};
    $('mus-on').setAttribute('aria-pressed', true);document.body.classList.add('playing');$('mus').open = true;
    evo.pause(false);sync();world.drive(drive);
    let byPause = false;                 // a song this page plays stops and goes on with the world
    world.onpause(v => {if (!hear?.hold || v === hear.held || !v && !byPause) return;byPause = v;if (!v) audio();hear.hold(v)});
  }
  function drive(ms) {
    sync();
    const dt = ms / 1000;hear.read(buf, dt);
    const w = world.now(), growing = w.gen < young, f = feed(buf, dt), m = map(f, evo.meta(), w.rate, $('mus-moves').value, dt, {gen: w.gen, view: w.view, pan: f.beat || f.swell ? hear.pan() : 0, amount: growing ? 0 : amount.value / 100});
    owed = Math.min(owed + dt * m.rate, Math.max(2, w.cap));
    if (growing) {m.set = {};delete m.touch;m.now = false;owed = w.cap}
    world.hearing(m.feel, sownIn(m, w.gen));
    const n = due(owed, w.cap, m.now);owed = growing ? 0 : owed - n;
    world.play(n, m.set, m.touch);rec.add(ms, n, m.set, m.touch);          // the record after the play: that is where a bloom gets its genome
    if (f.on > .05) heard = performance.now();
    last = {f: {...f}, rate: m.rate, set: m.set, touch: m.touch, n, ms, growing};
    meters(f, m, growing && Math.round(100 * w.gen / young));
    $('mus-save').disabled = false;
  }
  const bars = ['loud', 'bass', 'mid', 'treble'];
  let lit = 0;
  function meters(f, m, grown) {
    for (const k of bars) $('mus-' + k).style.transform = `scaleX(${f[k].toFixed(3)})`;
    lit = f.beat ? 1 : lit * .85;$('mus-beat').style.opacity = .15 + .85 * lit;
    const k = new Set(m.touch?.drops.map(d => d.born)).size;
    $('mus-now').textContent = grown !== false ? `growing the world: ${grown}%` : `${Math.round(m.rate)} gen/s · ${['flat', 'near', 'ring', 'round'][m.set.prof ?? evo.meta().prof]}${k ? ` · ${k} bloom${k > 1 ? 's' : ''}` : ''}`;
  }
  function stop() {
    world.onpause(null);world.drive(null);document.body.classList.remove('playing');playing = null;hear?.end();hear = null;kind = '';if (bar) {bar.hidden = true;$('mus-on').textContent = 'play music'}
    $('mus-on').setAttribute('aria-pressed', false);$('mus-name').textContent = 'off';$('mus-now').textContent = '';
    for (const k of bars) $('mus-' + k).style.transform = 'scaleX(0)';
    say();
  }

  // What the computer plays, from tools/evo-music.py: the monitor of the current output, stereo floats at 48 kHz.
  // It comes in blocks of 21 ms. read() hands out the last SIZE samples behind a clock that runs evenly through them, a block and a half
  // back, and as far back as the output itself is late (a Bluetooth headset), as far as the output says so.
  const RATE = 48000, RING = 1 << 17;
  function source(body) {
    const ring = new Float32Array(RING), side = new Float32Array(RING), reader = body.getReader();let got = 0, pos = 0, came = performance.now(), rest = new Uint8Array(0), late = 0;
    const me = {ended: null, late: ms => {late = Math.max(0, Math.min(1, (ms - 40) / 1000)) * RATE}, end() {me.ended = null;reader.cancel().catch(() => {})}, at: () => pos,
      // where the last 20 ms lie: -1 all left, 1 all right
      pan() {let l = 0, r = 0;for (let k = Math.max(0, Math.round(pos) - 1024); k < Math.round(pos); k++) {const m = ring[k & RING - 1], s = side[k & RING - 1];l += (m - s) ** 2;r += (m + s) ** 2}return (r - l) / (r + l + 1e-9)},
      read(out, dt) {
        if (performance.now() - came > 300) return out.fill(0);
        pos += dt * RATE;
        const err = got - 1536 - late - pos;pos = Math.max(0, Math.min(got, pos + (Math.abs(err) > 6000 ? err : err * .05)));
        for (let i = 0, k = Math.round(pos) - SIZE; i < SIZE; i++, k++) out[i] = k < 0 ? 0 : ring[k & RING - 1];
      }};
    (async () => {
      try {
        for (;;) {
          const {done, value} = await reader.read();if (done) break;
          const b = new Uint8Array(rest.length + value.length);b.set(rest);b.set(value, rest.length);
          const n = b.length >> 3, f = new Float32Array(b.buffer, 0, 2 * n);rest = b.slice(8 * n);came = performance.now();
          for (let i = 0; i < n; i++) {const k = got + i & RING - 1;ring[k] = (f[2 * i] + f[2 * i + 1]) / 2;side[k] = (f[2 * i + 1] - f[2 * i]) / 2}
          got += n;
        }
      } catch {}
      me.ended?.();
    })();
    return me;
  }
  // A published page has no helper beside it. There the music is a file of the visitor's: the page plays it, and hears it before the
  // speakers do. The file stays on the device.
  const FILES = !/^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname);
  let ctx = null, pick = null, bar = null, list = [];
  const clock = s => `${s / 60 | 0}:${String(s % 60 | 0).padStart(2, '0')}`;
  // a song: {node, at, length, go(seconds), hold(bool), end(), done}. An audio element plays a file of any length without loading it whole;
  // where the page may not use one, or it cannot read the file, the file is decoded in one piece.
  async function streamed(file) {
    const el = new Audio(), url = URL.createObjectURL(file), me = {done: null, get at() {return el.currentTime}, get length() {return el.duration || 0},
      go(t) {el.currentTime = t}, hold(v) {v ? el.pause() : el.play().catch(() => {})}, end() {me.done = null;el.pause();el.removeAttribute('src');me.node?.disconnect();URL.revokeObjectURL(url)}};
    el.src = url;el.load();
    try {await new Promise((yes, no) => {el.onloadeddata = yes;el.onerror = no;setTimeout(no, 6000)})} catch {me.end();return null}
    el.onended = () => me.done?.();me.node = ctx.createMediaElementSource(el);
    return me;
  }
  async function decoded(file) {
    let sound, src = null, from = 0, since = 0, held = true;
    try {sound = await ctx.decodeAudioData(await file.arrayBuffer())} catch {return null}
    const halt = () => {if (src) {src.onended = null;src.stop();src.disconnect();src = null}};
    const me = {done: null, node: ctx.createGain(), length: sound.duration, get at() {return Math.min(sound.duration, held ? from : from + ctx.currentTime - since)},
      go(t) {from = t;if (!held) {held = true;me.hold(false)}},
      hold(v) {if (v === held) return;if (v) {from = me.at;held = true;return halt()}halt();held = false;since = ctx.currentTime;src = ctx.createBufferSource();src.buffer = sound;src.connect(me.node);src.onended = () => {from = 0;held = true;src = null;me.done?.()};src.start(0, from)},
      end() {me.done = null;halt();me.node.disconnect()}};
    return me;
  }
  // The same as source() above, for a song. The analysis waits as long as the output does (a Bluetooth headset is late).
  function heardFrom(song) {
    const wait = ctx.createDelay(1), split = ctx.createChannelSplitter(2), mix = ctx.createAnalyser(), l = ctx.createAnalyser(), r = ctx.createAnalyser(), x = new Float32Array(1024);let held = false;
    mix.fftSize = SIZE;l.fftSize = r.fftSize = 1024;song.node.connect(ctx.destination);song.node.connect(wait);wait.connect(mix);wait.connect(split);split.connect(l, 0);split.connect(r, 1);
    const power = n => {n.getFloatTimeDomainData(x);let s = 0;for (const v of x) s += v * v;return s};
    return {at: () => song.at * RATE, get held() {return held}, hold(v) {held = v;song.hold(v)}, end() {song.end();wait.disconnect()},
      pan() {const a = power(l), b = power(r);return b ? (b - a) / (a + b + 1e-9) : 0},
      read(out) {wait.delayTime.value = Math.max(0, Math.min(.8, (ctx.outputLatency || 0) - .03));if (held) return out.fill(0);mix.getFloatTimeDomainData(out)}};
  }
  const audio = () => {ctx ||= new AudioContext({sampleRate: RATE});ctx.resume();return ctx};
  async function song(files) {
    if (files) list = [...files];
    const mine = ++asked, f = list.shift();if (!f) return;
    stop();audio();$('mus').open = true;$('mus-name').textContent = 'starting';
    const it = await streamed(f) || await decoded(f);
    if (mine !== asked) return it?.end();
    if (!it) {$('mus-name').textContent = 'off';say(`${f.name} cannot be played here`);return list.length ? song() : undefined}
    const me = hear = heardFrom(it);name = f.name.replace(/\.[^.]+$/, '');begin();$('mus-name').textContent = name;me.hold(false);
    it.done = () => {if (list.length) return song();stop();say('The music ended')};
    bar.hidden = false;$('mus-on').textContent = 'stop music';const seek = $('mus-seek');
    while (hear === me) {
      if (!seek.matches(':active')) seek.value = it.length ? 1000 * it.at / it.length : 0;
      $('mus-time').textContent = `${clock(it.at)} of ${clock(it.length)}`;$('mus-hold').textContent = me.held ? 'play' : 'pause';
      seek.onchange = () => it.go(seek.value / 1000 * it.length);
      if (me.held) heard = performance.now();
      const t = performance.now() - heard > 4000 ? ctx.state === 'running' ? 'No sound in this part' : 'The browser holds the sound back: press pause, then play' : '';if (t !== $('mus-say').textContent && (t || /^No sound|^The browser/.test($('mus-say').textContent))) say(t);
      await new Promise(r => setTimeout(r, 250));
    }
  }
  if (FILES) {
    pick = Object.assign(document.createElement('input'), {type: 'file', id: 'mus-file', accept: 'audio/*', multiple: true, hidden: true});
    bar = Object.assign(document.createElement('div'), {className: 'row', hidden: true, innerHTML: '<button id="mus-hold" type="button">pause</button><input id="mus-seek" type="range" min="0" max="1000" value="0" aria-label="place in the music"><span id="mus-time"></span>'});
    $('mus-say').before(pick, bar);
    pick.onchange = () => {const f = [...pick.files];pick.value = '';if (f.length) song(f)};
    $('mus-hold').onclick = () => {if (hear?.hold) {audio();hear.hold(!hear.held)}};
    $('mus-on').title = 'Play music files from this device; the world follows (M)';
    $('mus-on').textContent = 'play music';
    $('hint').innerHTML = '<b>play music</b>, or drop a file here: the world follows it · <b>wheel</b> or <b>pinch</b> to zoom · <b>drag</b> to move';
  }
  const HELPER = 'start Evo with “python3 tools/evo-music.py”';
  let asked = 0;
  async function on() {
    if (FILES) {audio();return pick.click()}
    const mine = ++asked;let r;stop();$('mus-name').textContent = 'starting';
    try {r = await fetch('/sound', {headers: {'X-Evo': '1'}})} catch {}
    if (mine !== asked) return r?.body?.cancel();
    const id = r?.headers.get('Evo-Id');
    if (!r?.ok || !id) {const why = r?.status === 503 ? (await r.json()).error : `To hear this computer, ${HELPER}`;$('mus').open = true;$('mus-name').textContent = 'off';return say(why)}
    const it = hear = source(r.body);name = '';begin();
    it.ended = () => {stop();say(`The sound stopped: ${HELPER}`)};
    started = +r.headers.get('Evo-Start');
    // which output it is, and whether anything is heard
    let told = '';heard = performance.now();
    while (hear === it) {
      let w = {};try {w = await (await fetch('/sound/from?id=' + id, {headers: {'X-Evo': '1'}})).json()} catch {}
      if (hear !== it) return;
      name = w.output || '';it.late(w.late || 0);
      $('mus-name').textContent = name || 'no output';
      const t = performance.now() - heard < 3000 ? '' : !w.output ? 'This computer has no sound output now' : !w.monitor ? 'The output cannot be heard' : `No sound from ${name}`;
      if (t !== told) say(told = t);
      await new Promise(r => setTimeout(r, 1000));
    }
  }
  const off = () => {asked++;stop()}, toggle = () => kind || playing || $('mus-name').textContent === 'starting' ? off() : on();

  // saving and playing a performance
  function performance_() {
    sync();
    return {evo: 1, page: `?n=${evo.N}${address}`, generations: rec.gen, seconds: Math.round(rec.ms / 1000), cells: cellsOf(evo.state()), sets: rec.sets, frames: rec.frames, ...rec.touched.length ? {touches: rec.touches, touched: rec.touched} : {}};
  }
  function save() {
    if (!sound) return say('This world did not start from its seed: restart it (B) to record');
    const p = performance_(), a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(p)], {type: 'application/json'}));a.download = `evo-${p.generations}.json`;a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);say(`Saved ${p.generations} generations`);
  }
  async function load(f) {
    let p;try {p = JSON.parse(await f.text())} catch {}
    if (p?.evo !== 1 || !Array.isArray(p.frames) || !Array.isArray(p.sets)) return say(`${f.name} is not a performance`);
    replay(p);
  }
  function replay(p, fast = false) {
    const n = +/n=(\d+)/.exec(p.page)?.[1];
    if (n !== evo.N) return say(`Recorded on a grid of ${n}: open this page with ?n=${n}, then load it again`);
    off();world.open(p.page.slice(p.page.indexOf('#')));rec = null;
    for (const s of p.sets) if (s.prof !== undefined) world.prepare(s);
    if (p.touches?.[1]) world.prepare({}, p.touches[1].set);
    playing = {p, touch: touchesOf(p), i: 0, left: 0, due: 0, done: 0, fast};
    $('mus-name').textContent = 'replay';$('mus-on').setAttribute('aria-pressed', true);$('mus').open = true;document.body.classList.add('playing');
    evo.pause(false);world.drive(again);
  }
  function again(ms) {
    const {p} = playing, q = playing, F = p.frames;let room = Math.max(4, world.now().cap);
    q.due += ms;
    while (q.i < F.length && (q.fast || F[q.i] === 0 || q.due >= F[q.i])) {
      const n = F[q.i + 1], k = Math.min(n - q.left, room);
      world.play(k, p.sets[F[q.i + 2]], q.touch(q.i / 3));q.left += k;room -= k;q.done += k;
      if (q.left < n) break;
      if (F[q.i]) q.due = Math.min(q.due - F[q.i], 100);else q.due = 0;
      q.left = 0;q.i += 3;
      if (!room) break;
    }
    const quiet = q.i < F.length && F[q.i] === 0;
    $('mus-now').textContent = quiet ? `up to the music: ${Math.round(100 * q.left / F[q.i + 1])}%` : `${Math.round(100 * q.done / p.generations)}%`;
    if (q.i >= F.length) {stop();const same = cellsOf(evo.state()) === p.cells;evo.pause(true);say(same ? 'End of the performance: the same cells as recorded' : 'End of the performance: the cells differ from the recording')}
  }

  $('mus-on').onclick = toggle;$('mus-save').onclick = save;$('mus-load').onclick = () => $('mus-pick').click();
  $('mus-pick').onchange = e => {const f = e.target.files[0];e.target.value = '';if (f) load(f)};
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => {e.preventDefault();const f = [...e.dataTransfer.files];if (!f.length) return;if (FILES && !/\.json$/i.test(f[0].name)) song(f);else load(f[0])});
  // full screen: the panels hide while the pointer rests
  const full = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {});
  $('mus-full').onclick = full;
  $('mus-full').hidden = !document.fullscreenEnabled;
  let rest = 0;const wake = () => {document.body.classList.remove('rest');clearTimeout(rest);if (document.fullscreenElement) rest = setTimeout(() => document.body.classList.add('rest'), 2000)};
  addEventListener('pointermove', wake);addEventListener('keydown', wake);document.addEventListener('fullscreenchange', wake);
  addEventListener('keydown', e => {
    if (/^(INPUT|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range' || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    if (e.key.toLowerCase() === 'f') full();else if (e.key.toLowerCase() === 'm') toggle();
  });
  // for the tests, and for trying values by hand: __music.tune({area: [.05, .02]}), __music.young(0). amount moves the slider
  const tune = o => {if (o.amount !== undefined) {amount.value = 100 * o.amount;amount.oninput()}over = {...over, ...o};map &&= mapper(over);return {...BLOOM, ...over}};
  window.__music = {on, off, tune, young: v => {young = v}, replay, save, performance: performance_, last: () => last, kind: () => kind, name: () => name, busy: () => !!playing,
    clock: () => ({start: started, at: hear ? hear.at() / RATE : 0})};
}
