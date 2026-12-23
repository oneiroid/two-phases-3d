"""Novelty of a world's look, from its time-lapse film (tools/evo-timelapse.mjs, two-step view) or its recorded cells (tools/evo-search.mjs).
Usage: python3 tools/evo-novelty.py <film.mp4 | raw.bin.gz> [...]          prints one line per world, writes <out>.npz with OUT=<dir>

A frame's look has two parts, neither depending on where things are:
  texture  shares of the 3 x 3 patterns of live and dead cells, at spacings of 1, 2 and 4 cells (turned and mirrored patterns count as one)
  colour   shares of the kinds' colours among live cells (chroma in 12 x 12 bins)
The distance between two looks is Hellinger's, 0 to 1. novelty(t) = distance to the nearest look shown at least GAP generations before t.
late = mean novelty(t) over the second half; turn = mean distance between frames GAP2 generations apart in the second half (change of
look, new or not); looks = how many looks, each at least TH from all earlier ones, first appear in the first and in the second half.
"""
import gzip, os, subprocess, sys
import numpy as np
N, CUT = 256, 16                      # the film's caption covers the bottom rows: they are left out
GAP, GAP2 = 2000, 5000

def dihedral():
    m = np.zeros(512, int); ids = {}
    for v in range(512):
        a = np.array([v >> i & 1 for i in range(9)]).reshape(3, 3); best = 512
        for f in (a, a[:, ::-1]):
            for k in range(4): best = min(best, int((np.rot90(f, k).ravel() << np.arange(9)).sum()))
        m[v] = ids.setdefault(best, len(ids))
    return m, len(ids)
MAP, NP = dihedral()

def texture(a):
    out = []
    for d in (1, 2, 4):
        h, w = a.shape[0] - 2 * d, a.shape[1] - 2 * d; code = np.zeros((h, w), int)
        for i in range(9): y, x = i // 3 * d, i % 3 * d; code |= a[y:y + h, x:x + w].astype(int) << i
        out.append(np.sqrt(np.bincount(MAP[code].ravel(), minlength=NP) / (h * w)))
    return np.concatenate(out) / np.sqrt(3)

def colour(rgb, a):
    if not a.any(): return np.zeros(144)
    c = rgb[a].astype(float); s = c.max(1); s[s == 0] = 1; c /= s[:, None]          # brightness out
    u, v = c[:, 0] - c[:, 1], c[:, 2] - c[:, 1]                                     # each -1 .. 1
    b = np.clip((u + 1) * 6, 0, 11).astype(int) * 12 + np.clip((v + 1) * 6, 0, 11).astype(int)
    return np.sqrt(np.bincount(b, minlength=144) / len(c))

def film(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vf', f'scale={N}:{N}:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE, check=True).stdout
    f = np.frombuffer(raw, np.uint8).reshape(-1, N, N, 3)[:, :N - CUT]
    return [(x.mean(2) > 43, x) for x in f]

def cells(path):
    b = np.frombuffer(gzip.open(path).read(), np.uint8).reshape(-1, N * N * 9); out = []
    for r in b:
        g = r[:N * N * 8].view(np.uint16).reshape(N, N, 4)[::-1]; out.append((g[:N - CUT, :, 0] > 0, g[:N - CUT]))
    return out

def dist(f): return np.sqrt(np.clip(1 - f @ f.T, 0, 1))

def measure(D, every, th):
    n = len(D); g, g2, h = GAP // every, GAP2 // every, n // 2
    nov = np.array([D[t, :t - g + 1].min() if t >= g else np.nan for t in range(n)])
    first = []
    for t in range(n):
        if all(D[t, s] >= th for s in first): first.append(t)
    return nov, dict(late=np.nanmean(nov[h:]), turn=np.mean([D[t, t - g2] for t in range(h, n)]), a=sum(t < h for t in first), b=sum(t >= h for t in first))

if __name__ == '__main__':
    print(f'{"world":24} {"texture late":>12} {"turn":>6} {"looks 1st+2nd half":>19} | {"colour late":>11} {"turn":>6} {"looks":>9}')
    for p in sys.argv[1:]:
        isfilm = p.endswith('.mp4'); fr = film(p) if isfilm else cells(p); name = os.path.basename(p).split('.')[0]
        if isfilm: fr = fr[4:]                                          # the start is a seeded soup
        every = int(os.environ.get('EVERY', 250 if isfilm else 500))
        while len(fr) and fr[-1][0].mean() < .002: fr.pop()             # after extinction there is nothing to compare
        T = np.array([texture(a) for a, _ in fr]); DT = dist(T); nt, mt = measure(DT, every, .12); s = f'{name:24} {mt["late"]:12.4f} {mt["turn"]:6.3f} {mt["a"]:9} + {mt["b"]:<7} |'
        res = dict(T=T, nt=nt, alive=np.array([a.mean() for a, _ in fr]))
        if isfilm:
            C = np.array([colour(x, a) for a, x in fr]); nc, mc = measure(dist(C), every, .3); s += f' {mc["late"]:11.4f} {mc["turn"]:6.3f} {mc["a"]:4} + {mc["b"]}'; res |= dict(C=C, nc=nc)
        print(s, flush=True)
        if os.environ.get('OUT'): os.makedirs(os.environ['OUT'], exist_ok=True); np.savez(f'{os.environ["OUT"]}/{name}.npz', **res)
