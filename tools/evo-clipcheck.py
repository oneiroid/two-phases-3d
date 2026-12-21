# Offline noise check of learned image features (CLIP ViT-B/32, laion2B, local cache) on saved inversion images.
# Features per image, averaged over the 8 symmetries of the square (the rule is invariant under them):
#   emb: the pooled final embedding;  tex: per layer 3, 6, 9, mean and std of the patch tokens (a texture descriptor).
# Distance to the target: 1 - cosine (tex: averaged over the three layers).
import sys, os, json, statistics as st
os.environ.setdefault('HF_HUB_OFFLINE', '1')
import numpy as np, torch
from PIL import Image
from transformers import CLIPVisionModel
L = '/media/oneiroid/sub/workspace/two-phases-3d/.claude/worktrees/evo-inversion-5af34f/live/'
dev = 'cuda' if torch.cuda.is_available() else 'cpu'
m = CLIPVisionModel.from_pretrained('laion/CLIP-ViT-B-32-laion2B-s34B-b79K').to(dev).eval()
MEAN = torch.tensor([0.48145466, 0.4578275, 0.40821073], device=dev).view(1, 3, 1, 1)
STD = torch.tensor([0.26862954, 0.26130258, 0.27577711], device=dev).view(1, 3, 1, 1)
LAYERS = (3, 6, 9)
cache = {}
@torch.no_grad()
def feats(path):
    if path in cache: return cache[path]
    im = Image.open(path).convert('RGB').resize((224, 224), Image.BICUBIC)
    x = torch.tensor(np.asarray(im), dtype=torch.float32, device=dev).permute(2, 0, 1)[None] / 255
    xs = []
    for k in range(4):
        r = torch.rot90(x, k, (2, 3)); xs += [r, torch.flip(r, (3,))]
    x = (torch.cat(xs) - MEAN) / STD
    o = m(pixel_values=x, output_hidden_states=True)
    emb = o.pooler_output.mean(0)
    tex = [torch.cat([o.hidden_states[l][:, 1:].mean(1), o.hidden_states[l][:, 1:].std(1)], 1).mean(0) for l in LAYERS]
    cache[path] = (emb, tex)
    return cache[path]
cos = torch.nn.functional.cosine_similarity
def dist(a, b, kind):
    fa, fb = feats(a), feats(b)
    if kind == 'emb': return float(1 - cos(fa[0], fb[0], 0))
    return float(np.mean([float(1 - cos(u, v, 0)) for u, v in zip(fa[1], fb[1])]))

def check(title, target, truth, wrongs, calib, view):
    print(f'\n== {title}, {view} images')
    for kind in ('emb', 'tex'):
        d = lambda p: dist(p, target, kind)
        tr = [d(p) for p in truth]
        ta, tb = st.median(tr[:3]), st.median(tr[3:]); spread = abs(ta - tb)
        print(f'  [{kind}] truth per seed {[round(v, 4) for v in tr]}  ABC {ta:.4f} DEF {tb:.4f} spread {spread:.4f}')
        for name, ps in wrongs.items():
            w = [d(p) for p in ps]
            wa, wb = st.median(w[:3]), st.median(w[3:]) if len(w) > 3 else float('nan')
            lower = sum(t < x for t, x in zip(tr, w))
            ok = (wa - ta > spread) and (len(w) <= 3 or wb - tb > spread)
            print(f'    {name:24s} per seed {[round(v, 4) for v in w]}  ABC {wa:.4f} DEF {wb:.4f}  margins {wa - ta:+.4f} {wb - tb:+.4f}  truth lower at {lower} of {len(w)}  {"pass" if ok else "FAIL"}')
        if calib:
            c = sorted((d(p), os.path.basename(p)[:3]) for p in calib)
            below = [n for v, n in c if v < tr[0]]
            print(f'    calibration ({len(c)}): nearest {[(n, round(v, 4)) for v, n in c[:4]]}; below the truth at A: {len(below)}')

S = 'ABCDEF'
for view, ext in (('alive', 'alive.png'), ('display', 'display.jpg')):
    v5, v6 = L + 'invert126-v5/', L + 'invert126-v6/'
    calib = [L + 'invert134b/calib/' + f for f in sorted(os.listdir(L + 'invert134b/calib')) if f.endswith(ext)]
    check('run 126', f'{v5}target-{ext}', [f'{v5}noise-truth-{s}-{ext}' for s in S], {
        'v5 restart 0 best': [f'{v5}best-r0-{s}-{ext}' for s in S],
        'v5 restart 1 best': [f'{v5}best-r1-{s}-{ext}' for s in S],
        'v5 restart 2 best': [f'{v5}best-r2-{s}-{ext}' for s in S],
        'calibration c20': [f'{v5}noise-calibration-c20-{s}-{ext}' for s in S],
        'calibration c13': [f'{v6}noise-calibration-c13-{s}-{ext}' for s in S],
        'run-134 truth': [f'{v5}noise-run-134-truth-{s}-{ext}' for s in S]}, calib, view)
    b = L + 'invert134-v6/'
    check('run 134', f'{b}target-{ext}', [f'{b}noise-truth-{s}-{ext}' for s in S], {
        'attempt-3 restart 0 best': [f'{b}noise-attempt-3-r0-best-{s}-{ext}' for s in S],
        'attempt-3 restart 1 best': [f'{b}noise-attempt-3-r1-best-overall--{s}-{ext}' for s in S],
        'attempt-2 best (A-D)': [f'{L}invert134b/best-{s}-{ext}' for s in 'ABCD'],
        'run-126 truth': [f'{v5}noise-truth-{s}-{ext}' for s in S]}, calib, view)
