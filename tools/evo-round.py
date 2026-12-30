"""The weights of the round ring (phase 2o): whole numbers 0 to 15 per reach, as near as possible to a ring with soft edges (each cell weighed by how
much of it lies in each zone of phase 2i), and answering equally to stripes of every direction. Prints how even they are and writes tools/evo-round.h;
evo/evo.js, tools/evo-ref.mjs and evo/PLAN.md hold the same numbers. Usage: python3 tools/evo-round.py"""
import os
os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')
import numpy as np
from multiprocessing import Pool
def disc(r): return [(i, j) for j in range(-r, r + 1) for i in range(-r, r + 1) if (i or j) and i * i + j * j <= r * r + r]
def old(e, r): q = r * r + r; return 0 if 9 * e < q else 1 if 9 * e < 4 * q else 3
def resp(o, w, ks, ang):
    o = np.array(o); w = np.array(w, float); kx = ks[:, None] * np.cos(ang); ky = ks[:, None] * np.sin(ang)
    return (np.cos(kx[..., None] * o[:, 0] + ky[..., None] * o[:, 1]) * w).sum(-1) / w.sum()
ang=np.linspace(0,np.pi/4,9); a16=np.linspace(0,np.pi/4,16); fine=np.linspace(.2,3,200)
def orbit(i,j): a,b=abs(i),abs(j); return (max(a,b),min(a,b))
def soft(i,j,r,sub=9):
    q=np.sqrt(r*r+r); u=(np.arange(sub)+.5)/sub-.5; X,Y=np.meshgrid(i+u,j+u); d=np.hypot(X,Y); return np.where(d<q/3,0,np.where(d<2*q/3,1.,np.where(d<r+.5,3.,0))).mean()
def solve(r):
    o=disc(r); orb=sorted({orbit(*p) for p in o}); ks=np.linspace(.3,min(3,7.5/r),40); n=np.array([sum(orbit(*p)==q for p in o) for q in orb])
    A=np.array([resp([p for p in o if orbit(*p)==q],[1]*c,ks,ang).ravel()*c for q,c in zip(orb,n)]).T; w0=np.array([soft(*q,r) for q in orb]); f0=w0/(w0*n).sum()
    def cost(w):
        S=(w*n).sum(); R=(A@w/S).reshape(len(ks),-1); f=w/S
        return (np.ptp(R,1)**2).max()+3*np.ptp(R.min(0))**2+.02*(n*(f-f0)**2).sum()/(n*f0**2).sum()
    best=(9,None)
    for s in np.linspace(6,15,10):
        w=np.round(w0/w0.max()*s); c=cost(w); go=True
        while go:
            go=False
            for i in range(len(w)):
                for d in (-1,1):
                    v=w.copy(); v[i]+=d
                    if 0<=v[i]<=15 and cost(v)<c-1e-9: w,c,go=v,cost(v),True
        if c<best[0]: best=(c,w)
    W={q:int(v) for q,v in zip(orb,best[1])}; m=resp(o,[W[orbit(*p)] for p in o],fine,a16).min(0); m0=resp(o,[old(i*i+j*j,r) for i,j in o],fine,a16).min(0)
    return r,W,f'r {r:2} total {int((best[1]*n).sum()):5} spread {np.ptp(m0):.3f} -> {np.ptp(m):.3f} strength {m0.min():.3f} -> {m.min():.3f}  off the soft ring by {np.sqrt((n*(best[1]/(best[1]*n).sum()-f0)**2).sum()/(n*f0**2).sum()):.2f}'
if __name__=='__main__':
    with Pool(10) as p: res=sorted(p.map(solve,range(1,11),1),key=lambda t:t[0])
    rows=[]
    for r,W,t in res: print(t); rows.append([W.get((a,b),0) for a in range(11) for b in range(a+1)])
    open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'evo-round.h'),'w').write('static const uint8_t ROUND[10][66] = {\n'+',\n'.join('  {'+', '.join(map(str,x))+'}' for x in rows)+'};\n')
    for x in rows: print(''.join('%x'%v for v in x).rstrip('0'))
