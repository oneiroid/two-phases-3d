"""Compares worlds in under three minutes: many side by side on the CPU (tools/evo-fast.c), judged on the best stretch they show, not on how they end.
Usage: python3 tools/evo-try.py <name> [gens=25000] [secs=150] [seeds=5,7] [n=192] <world>[:k=v,k=v...] [...]
  a world is a name in WORLDS or a page address (sp=...&mu32=...); k is any key of an address; mux=2 doubles its mutation
  several worlds times several seeds: 16 fill the machine and reach 25 000 generations in about two and a half minutes
Writes live/try/<name>/: index.html (opens at once, refreshes itself), sheet.jpg (a row per world, ten pictures), runs.json, and prints a table.
A run stops at secs whatever it has reached; worlds are then compared up to the generation all of them reached (or died before).
Per frame, 500 generations apart, after the first 3 000:
  places  how much the textures of two places in the grid differ       colours  the same for their colours
  new     how far the texture is from every one shown at least 2 000 generations earlier
  q       mean of the three, each over its value in a good world (.35, .25, .1), times a gate that shuts for grain, noise, stillness and emptiness
Per world: best = mean q of its best 10 000 generations; whole = mean q; good = share of the frames with q above .6; stripes = lean of the pattern to rows and
columns (+) or diagonals (-), locked = share of frames where that lean is over .4 either way; strobe = share of the grid that jumps to and fro each generation
(it does not count in best and whole).
Checked against the worlds the user rated (evo/PLAN.md, "Runs of three minutes"): python3 tools/evo-try.py judge <raw.bin.gz> [...] reads old recordings.
"""
import gzip, json, os, subprocess, sys, time, threading
from multiprocessing import Pool
import numpy as np
from scipy.ndimage import uniform_filter
from PIL import Image, ImageDraw
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); BIN = f'{ROOT}/live/bin/evo-fast'; EVERY, SKIP, SPAN = 500, 3000, 10000
RING = 'sp=R5,B25..42,S24..46,W-1;R3,B8..14,S6..14,W-1&mu32=279429&r=1..6&w=-1..-1&kin=3&L=160&D=0&P=225&bw=47&sw=0&K=32&shape=1&prof=2&start=patches,0.5'
WORLDS = {'ring': RING, 'whirls': 'sp=R5,B25..34,S24..46,W-1,H1;R3,B8..11,S6..14,W-1,H3&mu32=558860&r=3..6&w=-1..-1&kin=3&L=250&D=6&P=225&bw=24&sw=0&K=4&shape=1&prof=3&clim=128&year=50000&head=5&start=patches,0.5',
          'new': RING.replace('279429', '139715') + '&clim=64&year=50000',
          'w22': 'sp=R5,B25..36,S24..46,W0;R3,B8..13,S6..14,W0&mu32=465163&r=1..7&w=-1..0&kin=4&L=82&D=0&P=147&bw=28&sw=0&K=128&shape=1&prof=0&start=patches,0.5'}
KEYS = ['mu32', 'kin', 'L', 'D', 'P', 'bw', 'sw', 'K', 'shape', 'prof', 'fair', 'clim', 'year', 'head']

# ---- worlds: the same start as seedWorld() in evo/evo.js ----
U = np.uint64; LOW = U(0xffffffff)
def pcg(v):
    v = np.asarray(v, U) & LOW; s = (v * U(747796405) + U(2891336453)) & LOW; t = (((s >> ((s >> U(28)) + U(4))) ^ s) * U(277803737)) & LOW; return ((t >> U(22)) ^ t) & LOW
def rnd(seed, x, y, salt): return pcg(np.asarray(x, U) ^ pcg(np.asarray(y, U) ^ pcg(pcg(U(seed) ^ pcg(U(salt))))))
def M(r, shape): return sum((i or j) and (i * i + j * j <= r * r + r or not shape) for i in range(-r, r + 1) for j in range(-r, r + 1)) if r else 0
def parse(a):
    q = dict(t.split('=', 1) for t in a.lstrip('#').split('&') if '=' in t); m = {k: int(q.get(k, 256 if k == 'P' else 0)) for k in KEYS}
    m['rlo'], m['rhi'] = map(int, q['r'].split('..')); m['wlo'], m['whi'] = map(int, q['w'].split('..')); lay, d = q.get('start', 'patches,0.5').split(','); return m, q['sp'], lay, float(d)
def fit(t, m):
    p = dict((k[0], k[1:]) for k in t.split(',')); r = min(max(int(p['R']), m['rlo']), m['rhi']); k = M(r, m['shape']); (b0, b1), (s0, s1) = (map(int, p[c].split('..')) for c in 'BS'); c = lambda v, lo=0: max(lo, min(k, v)); b0, b1, s0, s1 = c(b0, 1), c(b1), c(s0), c(s1)
    if m['bw']: w = m['bw'] * k // 256; b0 = min(b0, k - w); b1 = b0 + w
    if m['sw']: w = m['sw'] * k // 256; s0 = min(s0, k - w); s1 = s0 + w
    return [b0 + 512 * r, b1 + 512 * (max(m['wlo'], min(m['whi'], int(p.get('W', 2)))) + 2), s0 + 4096 * (int(p.get('H', 0)) if m['head'] else 0), s1]
def start(a, seed, N):
    m, sp, lay, dens = parse(a); packs = np.array([fit(t, m) for t in sp.split(';')], np.uint16); S = len(packs); P = 3 * S; y, x = np.mgrid[:N, :N]
    live = rnd(seed, x, y, 3) < U(round(dens * 2 ** 32)); k = np.arange(P); px, py = (rnd(seed, k, 0, 5) % U(N)).astype(int), (rnd(seed, k, 0, 6) % U(N)).astype(int)
    if lay == 'mixed': kind = (rnd(seed, x, y, 4) % U(S)).astype(int)
    else:
        e = lambda u, c: np.minimum(abs(u[..., None] - c), N - abs(u[..., None] - c)); kind = (e(x, px) ** 2 + e(y, py) ** 2).argmin(-1) % S
    g = packs[kind] * live[..., None].astype(np.uint16); age = np.where(live & (m['L'] > 0), rnd(seed, x, y, 7) % U(max(1, m['L'])), 255).astype(np.uint8)
    head = [N, 0, seed, m['mu32'], m['rlo'] + 256 * m['year'], m['rhi'], m['wlo'] + 2, m['whi'] + 2, m['kin'], m['L'], m['D'], m['P'], m['bw'], m['sw'], m['K'], m['shape'] + 2 * m['prof'] + 8 * m['fair'] + 64 * m['clim'] + 65536 * m['head']]
    return np.array(head, np.uint32).tobytes() + g.tobytes() + age.tobytes()

# ---- the judge ----
def dihedral():
    m = np.zeros(512, int); ids = {}
    for v in range(512):
        a = np.array([v >> i & 1 for i in range(9)]).reshape(3, 3); b = 512
        for f in (a, a[:, ::-1]):
            for k in range(4): b = min(b, int((np.rot90(f, k).ravel() << np.arange(9)).sum()))
        m[v] = ids.setdefault(b, len(ids))
    return m, len(ids)
MAP, NP = dihedral(); SIZE = np.array([[M(r, s) for r in range(16)] for s in (0, 1)]).clip(1)
def patterns(a, d):                                                  # the 3 x 3 pattern around each cell, cells d apart, turned and mirrored ones as one
    c = np.zeros(a.shape, int)
    for i in range(9): c |= np.roll(a, (-(i // 3 - 1) * d, -(i % 3 - 1) * d), (0, 1)).astype(int) << i
    return MAP[c]
def hue(g, shape):
    X, Y, Z, W = (g[..., k].astype(int) for k in range(4)); Z &= 511; r = X >> 9; m = SIZE[shape][r]; return 2 * ((X & 511) + (Y & 511)) / m + (Z + W) / m + .06 * r + .16 * ((Y >> 9) - 2)
def measure(g, later, shape, T=32):
    n = g.shape[0]; a = g[..., 0] > 0; p = float(a.mean()); f = dict(alive=p, clump=0., speed=1., flips=0., places=0., colours=0., lean=0., order=0.)
    if p < .005: return f, np.zeros(2 * NP)
    vr = p * (1 - p) + 1e-9; d = uniform_filter(a.astype(float), 5, mode='wrap'); f['clump'] = float(np.sqrt(((d - p) ** 2).mean() / (vr / 25))); f['flips'] = float((a != later).mean()); f['speed'] = f['flips'] / (2 * vr)
    k = n // T; cut = lambda u: u[:k * T, :k * T].reshape(k, T, k, T)
    H = np.concatenate([np.stack([np.bincount(x, minlength=NP) for x in cut(patterns(a, e)).transpose(0, 2, 1, 3).reshape(k * k, -1)]) for e in (1, 3)], 1) / (2 * T * T); S = np.sqrt(H); f['places'] = float(np.sqrt(np.clip(1 - S @ S.T, 0, 1)).mean())
    u = (cut(np.exp(2j * np.pi * hue(g, shape)) * a).sum((1, 3)) / (cut(a).sum((1, 3)) + 1e-9)).ravel(); f['colours'] = float(np.abs(u[:, None] - u).mean() / 2)
    code = np.zeros(a.shape, int)                                    # order: how far 3 x 3 patterns are from 9 cells drawn one by one; 0 = noise. It also sees stripes one cell wide
    for i in range(9): code |= np.roll(a, (i // 3, i % 3), (0, 1)).astype(int) << i
    z = np.bincount(code.ravel(), minlength=512) / n / n; z = z[z > 0]; f['order'] = float(1 + (z * np.log2(z)).sum() / (-9 * (p * np.log2(p) + (1 - p) * np.log2(1 - p + 1e-12)) + 1e-9))
    F = np.abs(np.fft.fft2(a - p)) ** 2; ky = np.fft.fftfreq(n)[:, None]; kx = ky.T; e = np.hypot(kx, ky); w = F * (e > .03) * (e < .35); f['lean'] = float((w * np.cos(4 * np.arctan2(ky, kx))).sum() / (w.sum() + 1e-9))
    return f, np.sqrt(H.mean(0))
def strobe(a, b, c, T=12):                                           # share of the grid, in squares of 12 cells, whose share alive jumps to and fro each generation
    k = a.shape[0] // T; m = lambda u: u[:k * T, :k * T].reshape(k, T, k, T).mean((1, 3)); a, b, c = m(a), m(b), m(c); return float((np.minimum(abs(b - a), abs(b - c)) * (np.sign(b - a) == np.sign(b - c)) > .15).mean())
def judge(F, T, gen):
    c = lambda v: np.clip(v, 0, 1); g = lambda k: np.array([f[k] for f in F]); T = np.array(T); D = np.sqrt(np.clip(1 - T @ T.T, 0, 1)); ok = gen >= SKIP
    new = np.array([min((D[i, j] for j in range(i) if gen[i] - gen[j] >= 2000 and ok[j]), default=0) for i in range(len(F))])
    gate = c((.94 - g('alive')) / .06) * c((g('alive') - .04) / .08) * c((.5 - g('speed')) / .15) * c(np.maximum((g('clump') - 1.1) / .4, (g('order') - .1) / .15)) * c(g('flips') / .002)
    return new, gate * np.clip([g('places') / .35, g('colours') / .25, new / .1], 0, 1.5).mean(0) * ok
def summary(F, q, gen, upto):
    m = (gen >= SKIP) & (gen <= upto); v = np.where(gen <= upto, q, 0)[(gen >= SKIP)]; full = max(1, (upto - SKIP) // (gen[1] - gen[0]) + 1) if len(gen) > 1 else 1; v = np.append(v, np.zeros(max(0, full - len(v))))[:full]
    w = min(len(v), SPAN // (gen[1] - gen[0])) if len(gen) > 1 else 1; roll = np.convolve(v, np.ones(w) / w, 'valid'); lean = np.array([f['lean'] for f in F])[m]; flash = np.array([f.get('strobe', 0) for f in F])[m]
    return dict(strobe=float(flash.mean()) if len(flash) else 0, best=float(roll.max()), at=int(SKIP + roll.argmax() * EVERY), whole=float(v.mean()), good=float((v > .6).mean()), stripes=float(lean.mean()) if len(lean) else 0, locked=float((abs(lean) > .4).mean()) if len(lean) else 0)

# ---- pictures ----
def picture(g, shape):
    X, Y, Z, W = (g[..., k].astype(int) for k in range(4)); Z &= 511; r = X >> 9; m = SIZE[shape][r]; h = hue(g, shape)[..., None]; s = np.clip(((W - Z) / m - .04) / .26, 0, 1); s = (s * s * (3 - 2 * s))[..., None]; l = np.clip(((Z + W) / 2 / m - .1) / .6, 0, 1); l = (l * l * (3 - 2 * l))[..., None]
    c = .5 + .5 * np.cos(2 * np.pi * (h + np.array([0, -1 / 3, 1 / 3]))); grey = (c * [.3, .55, .15]).sum(-1, keepdims=True); return Image.fromarray((255 * np.clip((grey + (c - grey) * (.55 + .45 * s)) * (.7 + .4 * l), 0, 1) * (X > 0)[..., None]).astype(np.uint8)[::-1])

def run(job):
    name, address, seed, N, gens, deadline, out = job; shape = parse(address)[0]['shape']; f0 = f'{out}/{name}.state'; open(f0, 'wb').write(start(address, seed, N))
    p = subprocess.Popen([BIN, f0, f'{EVERY}:{gens}:{EVERY}', f'{EVERY + 1}:{gens + 1}:{EVERY}', f'{EVERY + 2}:{gens + 2}:{EVERY}'], stdout=subprocess.PIPE, env={**os.environ, 'OMP_NUM_THREADS': '1'}); size = 64 + 9 * N * N
    F, T, G, pics, prev, dead = [], [], [], [], None, 0; watch = threading.Timer(max(1, deadline - time.time()), p.kill); watch.start()
    while True:
        b = p.stdout.read(size)
        if len(b) < size: break
        g = int.from_bytes(b[4:8], 'little'); s = np.frombuffer(b, np.uint16, 4 * N * N, 64).reshape(N, N, 4)
        if g % EVERY == 0: prev = s; continue
        if g % EVERY == 1: mid = s[..., 0] > 0; continue
        f, t = measure(prev, s[..., 0] > 0, shape); f['strobe'] = strobe(prev[..., 0] > 0, mid, s[..., 0] > 0); F.append(f); T.append(t); G.append(g - 2)
        if (g - 2) % max(EVERY, gens // 10 // EVERY * EVERY) == 0: pics.append(picture(prev, shape)); pics[-1].save(f'{out}/{name}-{len(pics)}.png')
        dead = dead + 1 if f['alive'] < .005 else 0
        if dead > 1: p.kill(); break
    watch.cancel(); p.kill(); p.wait(); os.remove(f0); gen = np.array(G); new, q = judge(F, T, gen) if F else (np.zeros(0), np.zeros(0))
    return dict(name=name, address=address, seed=seed, gen=G, frames=F, new=new.tolist(), q=q.tolist(), died=dead > 1)

def main(name, args):
    opt = dict(gens=25000, secs=150, seeds='5,7', n=192); worlds = []
    for a in args:
        k, _, v = a.partition('=')
        if k in opt: opt[k] = type(opt[k])(v); continue
        base, _, ch = a.partition(':') if a.split(':')[0] in WORLDS else (a, '', ''); q = WORLDS.get(base, base)
        for c in filter(None, ch.split(',')):
            k, v = c.split('='); d = dict(t.split('=', 1) for t in q.split('&'))
            if k == 'mux': d['mu32'] = str(round(int(d['mu32']) * float(v)))
            else: d[k] = v.replace('+', ',')
            q = '&'.join(f'{a}={b}' for a, b in d.items())
        worlds.append((base + (' ' + ch if ch else ''), q))
    out = f'{ROOT}/live/try/{name}'; os.makedirs(out, exist_ok=True); src = [f'{ROOT}/tools/evo-fast.c', f'{ROOT}/tools/evo-round.h']; os.makedirs(os.path.dirname(BIN), exist_ok=True)
    if not os.path.exists(BIN) or max(map(os.path.getmtime, src)) > os.path.getmtime(BIN): subprocess.run(['gcc', '-O3', '-march=native', '-fopenmp', '-o', BIN, src[0], '-lm'], check=True)
    t0 = time.time(); jobs = [(f'{i}-{s}', q, int(s), opt['n'], opt['gens'], t0 + opt['secs'], out) for i, (_, q) in enumerate(worlds) for s in opt['seeds'].split(',')]; label = {f'{i}-{s}': f'{w}  seed {s}' for i, (w, _) in enumerate(worlds) for s in opt['seeds'].split(',')}
    open(f'{out}/index.html', 'w').write(f'<meta charset=utf-8><title>{name}</title><meta http-equiv=refresh content=5><style>body{{background:#111;color:#ccc;font:13px sans-serif}}img{{width:9.4vw;image-rendering:pixelated;margin:1px}}</style>' + ''.join(f'<div>{label[j[0]]}</div><div>' + ''.join(f'<img src="{j[0]}-{k}.png?{int(t0)}" onerror="this.style.visibility=\'hidden\'">' for k in range(1, 11)) + '</div>' for j in jobs))
    print(f'{len(jobs)} worlds; watch live/try/{name}/index.html', flush=True)
    with Pool(min(16, os.cpu_count())) as pool: res = pool.map(run, jobs, 1)
    upto = min([r['gen'][-1] for r in res if r['gen'] and not r['died']] or [opt['gens']]); W = 150; sheet = Image.new('RGB', (10 * (W + 2), len(res) * (W + 16)), (24, 24, 24)); draw = ImageDraw.Draw(sheet)
    for r in res: gen = np.array(r['gen']); r.update(summary(r['frames'], np.array(r['q']), gen, upto))
    print(f'compared up to generation {upto}; {time.time() - t0:.0f} s\n{"world":46} {"best":>5} {"from":>6} {"whole":>5} {"good":>5} | {"stripes":>7} {"locked":>6} {"strobe":>6} | alive')
    n = len(opt['seeds'].split(','))
    for i in range(len(worlds)):
        rs = res[i * n:i * n + n]
        for r in rs: print(f'{label[r["name"]][:46]:46} {r["best"]:5.2f} {r["at"]:6} {r["whole"]:5.2f} {r["good"]:5.0%} | {r["stripes"]:+7.2f} {r["locked"]:6.0%} {r["strobe"]:6.1%} | ' + (f'died at {r["gen"][-1]}' if r['died'] else f'{r["frames"][-1]["alive"]:.0%}'))
        if n > 1: a = lambda k: np.mean([r[k] for r in rs]); print(f'{"  = mean of " + str(n):46} {a("best"):5.2f} {"":6} {a("whole"):5.2f} {a("good"):5.0%} | {a("stripes"):+7.2f} {a("locked"):6.0%} {a("strobe"):6.1%} |')
    for y, r in enumerate(res):
        draw.text((3, y * (W + 16) + W + 2), f'{label[r["name"]]}   best {r["best"]:.2f}', fill=(210, 210, 210))
        for k in range(10):
            if os.path.exists(f := f'{out}/{r["name"]}-{k + 1}.png'): sheet.paste(Image.open(f).resize((W, W), Image.LANCZOS), (k * (W + 2), y * (W + 16)))
    sheet.save(f'{out}/sheet.jpg', quality=88); json.dump([{**r, 'label': label[r['name']]} for r in res], open(f'{out}/runs.json', 'w'))

def old(path):                                                       # a recording of tools/evo-search.mjs, 256 x 256
    d = os.path.dirname(os.path.dirname(path)); r = next(x for x in map(json.loads, open(d + '/runs.jsonl')) if x['id'] == os.path.basename(path)[:-7]); N = 256; k = max(1, EVERY // r['every']); F, T, G = [], [], []
    for i, b in enumerate(np.frombuffer(gzip.open(path).read(), np.uint8).reshape(-1, 9 * N * N)):
        if (i + 1) % k == 0: f, t = measure(b[:8 * N * N].view(np.uint16).reshape(N, N, 4), b[8 * N * N:].reshape(N, N) > 0, r['meta'].get('shape', 0)); F.append(f); T.append(t); G.append((i + 1) * r['every'])
    lo, hi = map(int, os.environ.get('SPAN', '0,1000000').split(',')); gen = np.array(G); new, q = judge(F, T, gen); m = (gen >= lo) & (gen <= hi); return path, float(q[m].mean()), float(np.array([f['lean'] for f in F])[m].mean())
if __name__ == '__main__':
    if len(sys.argv) < 3: print(__doc__); sys.exit(2)
    if sys.argv[1] == 'judge':
        with Pool(8) as p:
            for path, q, l in p.imap(old, sys.argv[2:]): print(f'{q:.2f} stripes {l:+.2f}  {path}')
    else: main(sys.argv[1], sys.argv[2:])
