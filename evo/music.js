// Evo plays along with whatever this computer plays: tools/evo-music.py, which also serves the page, passes on the sound of the current
// output device. It is analysed here and goes nowhere else.
// Nothing is drawn over the world. The music moves its settings: generations per second, P, prof, L and K, none of which needs a restart.
// What each of them does to a running world was measured first (tools/evo-music-probe.mjs, PLAN.md "Music"):
//   prof near instead of ring, for a tenth of a second   the stripes break into foam within a frame and knit together again in about 100 generations
//   P down                                               motion falls by three quarters in 50 ms, stripes come out clean
//   L, K                                                 L at once, K weakly; both are safe to hold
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
//   beat (0, or the strength of an onset found in this call), pitch (of that onset: 0 only the lowest band rose, 1 only the highest).
export function analyser(rateHz) {
  const re = new Float64Array(SIZE), im = new Float64Array(SIZE), win = new Float64Array(SIZE), hann = new Float64Array(SIZE), hz = rateHz / SIZE;
  // Two windows, two spectra out of one transform (one in the real part, one in the imaginary): win rises slowly and falls in the last
  // 256 samples, so a new sound counts almost at once, but it smears; hann keeps the bands apart and is for the levels.
  for (let i = 0; i < SIZE; i++) hann[i] = .5 - .5 * Math.cos(2 * Math.PI * (i + .5) / SIZE);
  for (let i = 0; i < SIZE; i++) win[i] = i < SIZE - 256 ? Math.sin(Math.PI / 2 * i / (SIZE - 256)) ** 2 : Math.cos(Math.PI / 2 * (i - SIZE + 256) / 256) ** 2;
  const edge = Array.from({length: BANDS + 1}, (_, i) => Math.round(35 * (13000 / 35) ** (i / BANDS) / hz));
  for (let i = 1; i <= BANDS; i++) edge[i] = Math.max(edge[i], edge[i - 1] + 1);
  const range = (lo, hi) => [Math.max(1, Math.round(lo / hz)), Math.min(SIZE / 2, Math.round(hi / hz))];
  const three = [range(30, 160), range(160, 2000), range(2000, 12000)];
  const rel = {loud: relative(15, 2), bass: relative(12, 2.5), mid: relative(12, 2.5), treble: relative(12, 2.5), bright: relative(12, .25), section: relative(45, 2.5, 6)};
  const now = {on: 0, level: -100, loud: 0, bass: 0, mid: 0, treble: 0, bright: .5, section: .5, beat: 0, pitch: .5};
  let was = new Float64Array(BANDS), was2 = was, usual = 0, spread = 0, since = 9, slow = null, sounding = 0, top = 1e-9;
  const smooth = (k, v, dt, up, down) => {now[k] += (v - now[k]) * ease(dt, v > now[k] ? up : down)};
  return (x, dt) => {
    let ms = 0;for (let i = SIZE / 2; i < SIZE; i++) ms += x[i] * x[i];
    now.level = 10 * Math.log10(ms / (SIZE / 2) + 1e-12);
    now.beat = 0;since += dt;
    const sound = now.level > (sounding ? QUIET : HEARD);
    now.on += ((sound ? 1 : 0) - now.on) * ease(dt, sound ? .05 : .35);
    if (!sound) {
      sounding = 0;was2 = was;was = new Float64Array(BANDS);usual -= usual * ease(dt, .6);spread -= spread * ease(dt, .6);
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
    smooth('loud', rel.loud(now.level, dt), dt, .03, .12);
    ['bass', 'mid', 'treble'].forEach((k, i) => {
      const p = pow(...three[i]), there = clamp((db(p) - db(all) + 40) / 12);      // a band 40 dB under the whole is not heard
      smooth(k, there * rel[k](db(Math.max(p, all * 1e-4)), dt), dt, .03, .12);
    });
    slow = slow === null ? now.level : slow + (now.level - slow) * ease(dt, Math.min(3, .3 + sounding));
    now.section += (rel.section(slow, dt, sounding > 1.5) - now.section) * ease(dt, 1);
    // onsets: how much the bands rose since the call before last, in a log scale against the loudest band of the recent past
    const lev = new Float64Array(BANDS);let most = 0, cen = 0, sum = 0;
    for (let b = 0; b < BANDS; b++) {const p = quick(edge[b], edge[b + 1]);lev[b] = p;most = Math.max(most, p);const a = Math.sqrt(pow(edge[b], edge[b + 1]));cen += a * b;sum += a}
    smooth('bright', rel.bright(cen / (sum + 1e-9), dt), dt, .08, .2);
    top = Math.max(most, top * Math.exp(-dt / 4));
    for (let b = 0; b < BANDS; b++) lev[b] = Math.log(1 + 300 * lev[b] / top);
    let rise = 0, high = 0;for (let b = 0; b < BANDS; b++) {const v = Math.max(0, lev[b] - Math.max(was[b], was2[b]));rise += v;high += b * v}
    if (rise > 0) high /= rise * (BANDS - 1);
    rise /= BANDS;
    const over = rise - usual - 4 * spread;
    if (over > .05 && since > .11) {now.beat = clamp(over / .8, .15);now.pitch = high;since = 0}
    // what is usual is learnt from capped rises, or the beats of a sparse track would lift their own threshold
    const k = ease(dt, Math.min(1.2, .1 + sounding)), r = Math.min(rise, usual + 2 * spread + .04);spread += (Math.abs(r - usual) - spread) * k;usual += (r - usual) * k;
    was2 = was;was = lev;
    return now;
  };
}

// ---- mapping ----
// Four ways to move: 'ripples' (a beat drops a ring that breaks the pattern where it passes), 'beats' (a beat breaks the whole pattern),
// 'tone' (dark sound ring, middle flat, bright near), 'gentle' (pace only).
// All of them: loudness sets the pace and P, a whole section's loudness sets life and takeover.
export const MOVES = [['ripples', 'beats drop ripples'], ['beats', 'beats break the whole pattern'], ['tone', 'bright or dark picks the pattern'], ['gentle', 'pace only']];
// Everything that shapes the ripples. A pair [low, high] is for low and for high sounds (kick, hi-hat), with what lies between in between.
// The tools change any of it without an edit: 'ripples:reach=60/20,strength=.5' (tuned() below).
export const RIPPLE = {
  set: {prof: 1},             // what a touched cell uses instead (near; in a world that is near already, ring)
  strength: [.9, .7],         // chance of a cell in the middle of a new ring, for the strongest beat
  width: [7, 4],              // half the width of the ring, in cells
  speed: [.4, .6],            // of the front, in cells per generation
  reach: [64, 28],            // where the ring is gone, in cells
  weak: .5,                   // a beat of strength 0 has this share of the strength and the reach of the strongest
  pitch: [.3, .65],           // the analyser's pitch that counts as low and as high
  main: .6,                   // beats over this share of the strongest of the last seconds are strong ones
  hits: .55,                  // size (strength and reach) of the drops for the others; 0: none
  least: .25,                 // others under this share of the strongest drop nothing
  gap: [.18, .12],            // least time in seconds between two strong drops (and from one to a small one), and after a small one to the next small one
  most: 6,                    // drops at a time; a strong beat takes the place of the oldest (the shader takes 8)
  pan: [.08, .35],            // a sound this far to one side begins to be placed there, and is placed there
  swell: .85, swellHits: .35, // how far a strong beat and another lift the pace on its log scale (1: to 480 a second)
  hold: .06, up: .035, down: .3,   // the pace rises for `hold` with time constant `up`, then falls with `down`, in seconds
  all: 0,                     // chance everywhere at the height of the swell
};
// What touched cells use in this world. A set that names the world's own weights would show nothing, so it gets others.
export const lent = (set, own) => set.prof !== undefined && set.prof === own.prof ? {...set, prof: own.prof === 1 ? 2 : 1} : {...set};
// 'ripples:reach=60/20,set.prof=1,set.P=256' -> {mode, over}. a/b is a pair, a single number for a pair means both; any set.x replaces the whole set.
export function tuned(text) {
  const [mode, list = ''] = String(text).split(/:(.*)/s), over = {};
  if (!MOVES.some(m => m[0] === mode)) throw new Error(`no such way to move: ${mode}`);
  for (const kv of list.split(',').filter(Boolean)) {
    const [k, v] = kv.split('='), n = String(v).split('/').map(Number), [a, b] = k.split('.');
    if (!(a in RIPPLE) || n.some(isNaN) || (b !== undefined) !== (a === 'set') || n.length > 1 && !Array.isArray(RIPPLE[a])) throw new Error(`cannot read ${kv}`);
    if (b) (over.set ||= {})[b] = n[0];else over[a] = Array.isArray(RIPPLE[a]) ? n.length > 1 ? n : [n[0], n[0]] : n[0];
  }
  return {mode, over};
}
const FAST = 480, REST = 60;
// Generations to make this frame out of what is owed: always an even number. Parts of a world can flip every generation; with an odd
// number a frame, the screen would show that as flicker, up to 30 flashes a second in large patches.
export const due = (owed, cap = 32) => 2 * Math.floor(Math.min(owed, Math.max(2, cap)) / 2);
const step8 = v => 8 * Math.round(v / 8);
// over: changes to RIPPLE
export function mapper(over = {}) {
  const R = {...RIPPLE, ...over}, two = (v, t) => Array.isArray(v) ? v[0] + (v[1] - v[0]) * t : v, r3 = v => Math.round(v * 1000) / 1000;
  let burst = 0, held = 0, broken = 0, since = 9, tone = 2, strong = 0;
  let lift = 0, aim = 0, wait = 0, waitStrong = 0, count = 0, drops = [];
  // Where a drop lands: evenly spread over the view, each far from the one before (the R2 sequence), begun at a place given by the seed.
  // A sound on one side pulls it there.
  const place = (seed, pan, view) => {
    const u = q => {const v = Math.imul(seed ^ q, 0x9e3779b1) >>> 0;return (v ^ v >>> 15) % 65536 / 65536}, side = clamp((Math.abs(pan) - R.pan[0]) / (R.pan[1] - R.pan[0]));
    count++;
    const x = (u(1) + count * .7548776662) % 1, y = (u(2) + count * .5698402910) % 1;
    return [view.x + view.w * .84 * ((1 - side) * (x - .5) + side * (clamp(.5 + pan) - .5 + .15 * (x - .5))), view.y + view.h * .84 * (y - .5)].map(Math.round);
  };
  // f: what the analyser returned; own: the world's own meta-rules; rate: its own generations a second; where: the generation this frame
  // starts from, the part of the grid in view (its middle and size, in cells) and how far to the right the sound is (-1 to 1).
  // Gives {rate, set} and, while there are ripples, touch = {set, drops, all} for play().
  return (f, own, rate, mode, dt, {gen = 0, view = {x: 128, y: 128, w: 256, h: 256}, pan = 0} = {}) => {
    since += dt;held -= dt;if (held <= 0) burst *= Math.exp(-dt / .12);broken -= dt;wait -= dt;waitStrong -= dt;
    strong *= Math.exp(-dt / 5);
    if (held <= 0) aim = 0;
    if (f.beat) {
      strong = Math.max(strong, f.beat);
      const s = f.beat / strong, main = s > (mode === 'ripples' ? R.main : .6);
      if (mode === 'ripples') {
        const t = clamp((f.pitch - R.pitch[0]) / (R.pitch[1] - R.pitch[0])), size = (R.weak + (1 - R.weak) * f.beat) * (main ? 1 : R.hits);
        aim = Math.max(aim, main ? R.swell : R.swellHits * s);held = R.hold;
        drops = drops.filter(d => gen - d.born < d.reach / d.speed);
        if (size > 0 && (main ? waitStrong <= 0 : wait <= 0 && s >= R.least && drops.length < R.most)) {
          if (drops.length >= R.most) drops.shift();
          const [x, y] = place(own.seed, pan, view);
          drops.push({x, y, born: gen, strength: r3(clamp(two(R.strength, t) * size)), width: r3(two(R.width, t)), speed: r3(two(R.speed, t)), reach: r3(two(R.reach, t) * size)});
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
    // the ripples' pace swells and falls instead of jumping
    lift += (aim - lift) * ease(dt, aim > lift ? R.up : R.down);
    const push = mode === 'ripples' ? lift : burst;
    const on = f.on, lo = Math.min(rate, REST), hi = Math.max(rate, FAST), pace = clamp(.15 * f.section + .95 * f.loud - .05);
    const lively = lo * (hi / lo) ** (mode === 'gentle' ? pace : Math.max(pace * .6, push));
    const out = {rate: rate * (lively / rate) ** on, set: {}}, set = out.set;
    // rings run on to their end, into a silence too
    drops = mode === 'ripples' ? drops.filter(d => gen - d.born < d.reach / d.speed) : [];
    const all = mode === 'ripples' ? r3(clamp(R.all * lift * on)) : 0;
    if (drops.length || all) {
      out.touch = {set: lent(R.set, own), drops: [...drops], all};
    }
    if (on < .02) return out;
    const mix = (a, b, t) => a + (b - a) * t, s = clamp(1.6 * (f.section - .5) + .5);
    set.P = clamp(step8(own.P * mix(1, mix(.45, 1, Math.max(f.loud, mode === 'gentle' ? 0 : push)), on)), 1, own.P);
    // slow ones, only where the world uses the setting at all, within bounds the world lives in
    if (own.L) set.L = Math.round(clamp(step8(own.L * mix(1, mix(1.3, .55, s), on)), Math.min(own.L, 40), 255));
    if (own.K) set.K = Math.round(clamp(step8(own.K + on * mix(-.5 * own.K, 64, s)), 0, 256));
    if (mode === 'beats' && broken > 0) set.prof = own.prof === 1 ? 2 : 1;
    if (mode === 'tone') {                              // with a margin, so it does not flicker between two
      const b = f.bright, up = [.72, 9, .5], down = [.4, .62, -9];     // by prof: 0 flat, 1 near, 2 ring
      if (since > .34) {const next = b > up[tone] ? (tone === 2 ? 0 : 1) : b < down[tone] ? (tone === 1 ? 0 : 2) : tone;if (next !== tone) {tone = next;since = 0}}
      if (on > .5) set.prof = tone;
    }
    for (const k in set) if (set[k] === own[k]) delete set[k];
    return out;
  };
}

// ---- performances: every generation since the world's seed, with the settings it was made with ----
// {evo: 1, page, frames: [ms, generations, index into sets, ...], sets, cells}. sets[0] is {}: the world's own settings.
// ms 0 marks generations made while no music played; a replay runs through them without waiting.
// With ripples also touches (touches[0] is null: none) and touched: [frame, index into touches, ...], one pair where it changes. Drops
// count from the seed, as `born` does. Performances from before the ripples have neither.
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
  for (const [v, t] of MOVES) $('mus-moves').add(new Option(v, v)), $('mus-moves').lastChild.title = t;
  const about = () => {$('mus-about').textContent = MOVES.find(m => m[0] === $('mus-moves').value)[1]};
  $('mus-moves').value = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'gentle' : 'ripples';about();$('mus-moves').onchange = about;

  let kind = '', name = '', address = '', hear = null, started = 0, heard = 0;
  let feed = null, map = null, rec = null, stirs = -1, sound = false,   // sound: the record is whole, from the seed on
    owed = 0, playing = null, last = {}, over = {};
  const buf = new Float32Array(SIZE);

  // the record starts at the world's seed; generations made while no music played go in as one stretch
  function sync() {
    const w = world.now();
    if (!rec || w.stirs !== stirs || w.gen < rec.gen) {rec = recorder();stirs = w.stirs;address = w.address;sound = w.seeded}
    if (w.address !== address) sound = false;                  // a setting of its own was changed without a restart
    if (w.gen > rec.gen) rec.add(0, w.gen - rec.gen, {});
  }
  function begin() {
    for (const prof of [0, 1, 2]) world.prepare({prof});
    world.prepare({}, lent({...RIPPLE, ...over}.set, evo.meta()));
    feed = analyser(RATE);map = mapper(over);owed = 0;kind = 'sound';playing = null;last = {};
    $('mus-on').setAttribute('aria-pressed', true);document.body.classList.add('playing');$('mus').open = true;
    evo.pause(false);sync();world.drive(drive);
  }
  function drive(ms) {
    sync();
    const dt = ms / 1000;hear.read(buf, dt);
    const w = world.now(), f = feed(buf, dt), m = map(f, evo.meta(), w.rate, $('mus-moves').value, dt, {gen: w.gen, view: w.view, pan: f.beat ? hear.pan() : 0});
    owed = Math.min(owed + dt * m.rate, Math.max(2, w.cap));
    const n = due(owed, w.cap);owed -= n;
    world.play(n, m.set, m.touch);rec.add(ms, n, m.set, m.touch);
    if (f.on > .05) heard = performance.now();
    last = {f: {...f}, rate: m.rate, set: m.set, touch: m.touch, n, ms};
    meters(f, m);
    $('mus-save').disabled = false;
  }
  const bars = ['loud', 'bass', 'mid', 'treble'];
  let lit = 0;
  function meters(f, m) {
    for (const k of bars) $('mus-' + k).style.transform = `scaleX(${f[k].toFixed(3)})`;
    lit = f.beat ? 1 : lit * .85;$('mus-beat').style.opacity = .15 + .85 * lit;
    $('mus-now').textContent = `${Math.round(m.rate)} gen/s · ${['flat', 'near', 'ring'][m.set.prof ?? evo.meta().prof]}${m.touch?.drops.length ? ` · ${m.touch.drops.length} ripple${m.touch.drops.length > 1 ? 's' : ''}` : ''}`;
  }
  function stop() {
    world.drive(null);document.body.classList.remove('playing');playing = null;hear?.end();hear = null;kind = '';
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
  const HELPER = 'start Evo with “python3 tools/evo-music.py”';
  let asked = 0;
  async function on() {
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
  addEventListener('drop', e => {e.preventDefault();const f = e.dataTransfer.files[0];if (f) load(f)});
  // full screen: the panels hide while the pointer rests
  const full = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {});
  $('mus-full').onclick = full;
  let rest = 0;const wake = () => {document.body.classList.remove('rest');clearTimeout(rest);if (document.fullscreenElement) rest = setTimeout(() => document.body.classList.add('rest'), 2000)};
  addEventListener('pointermove', wake);addEventListener('keydown', wake);document.addEventListener('fullscreenchange', wake);
  addEventListener('keydown', e => {
    if (/^(INPUT|SELECT)$/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    if (e.key.toLowerCase() === 'f') full();else if (e.key.toLowerCase() === 'm') toggle();
  });
  // for the tests, and for trying values by hand: __music.tune({reach: [90, 40]})
  const tune = o => {over = {...over, ...o};map &&= mapper(over);return {...RIPPLE, ...over}};
  window.__music = {on, off, tune, replay, save, performance: performance_, last: () => last, kind: () => kind, name: () => name, busy: () => !!playing,
    clock: () => ({start: started, at: hear ? hear.at() / RATE : 0})};
}
