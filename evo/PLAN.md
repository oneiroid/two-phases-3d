# Evo: plan

## Goal

A cellular automaton in which kinds of life with different rules compete for one grid, and the rules themselves drift by inheritance and mutation. Then an automated search for the fixed settings (meta-rules) under which this stays open-ended: over long runs the grid does not die, fill up, freeze or dissolve into noise, and new kinds keep rising and falling.

Whether this is reachable at all is open. Phase 2 has a go/no-go check for that reason.

`life/` stays as it is: the exact fixed-rule viewer for the radius-1 family with bit-mask rules. `evo/` is the new piece.

## World (one run)

- Every live cell carries a genome: one rule from a single family. Empty cells carry nothing.
- Rule family, Larger than Life (Kellie Evans) plus a kin weight:
  - radius `r` (1 to 10); the neighbourhood is the (2r+1)² square without the cell itself
  - birth interval `[b_lo, b_hi]` (with `b_lo ≥ 1`; birth from nothing flashes the whole grid) and survival interval `[s_lo, s_hi]` over the neighbour count
  - kin weight `w`: how a neighbour with a different genome counts. −1 suppresses, 0 is ignored, 1 counts like its own kind.
  - Life is `r = 1, B3..3, S2..3, w = 1`.
- Notation: outer totalistic, centre never counted (Golly's `M0`). A Golly `M1` string converts by lowering both survival limits by one; birth limits stay.
- Who decides: a live cell updates by its own genome. An empty cell picks a random live cell in its neighbourhood as the would-be parent and updates by that genome; if born, it inherits it. In practice the rule is whatever the kind holding the area carries, while storage stays per cell.
- Mutation: with probability `μ` per birth, one gene moves one notch. Genes are small integers, so a species is a set of identical genomes and relatedness is the distance between genomes.
- With `μ = 0` and a single genome, the world must reproduce the fixed rule exactly.

## Meta-rules (fixed in a run; what the search varies)

`μ`; the gene ranges (largest radius, which `w` are allowed); how the parent is picked (a random live neighbour, or the most common genome nearby); the starting mix of species; the grid size.

## A healthy run

Measured after a burn-in, over something like 50 000 generations:

1. alive: the alive fraction stays in a band, say 5 to 60% (not dead, not full)
2. changing: the share of cells changing per generation stays above a floor (not frozen)
3. structured: the grid compresses well below random cells at the same density (not boiling noise, which passes 1, 2 and 4)
4. diverse: at least k species above a minimum size at all times
5. turning over: the dominant species changes, and new genomes keep reaching a set size at a rate that does not decay

## Search

Headless batch runs scored on those five. Random sampling first, to see where anything works at all. Then MAP-Elites over two behaviour axes (for example mean radius and diversity), which keeps a map of different working meta-rules rather than one optimum. Every result replays in the page from a link that carries the meta-rules and the seed. Long runs go through `jobq`, with a live page that shows each run's measures and snapshots as they land.

## Phases

1. Rule family, one genome, no evolution. Done when Life reproduces exactly, Bosco's rule (`R5,B34..45,S33..57`) runs its period-166 oscillator back to the same cells, a CPU reference agrees cell for cell on several rules, and the speed on the real GPU is measured. **Done:** all four hold; at 512² the Quadro RTX 3000 runs about 2 900 generations a second at r = 5 and 820 at r = 10, so a 50 000-generation run at r = 5 takes under 20 s.
2. Genomes on cells, inheritance, mutation, colour by genome (similar genomes get similar colours). Done when two hand-picked species on one grid visibly compete, and with `μ > 0` new colours appear and spread. Go/no-go: if no `w` lets two species coexist for a few thousand generations, rethink the interaction before going on.
3. Census of species and the five measures, in the page and in the readout.
4. Headless runner on the real GPU through `jobq`, with a live progress page. If generations per second are too low, tile many small worlds into one texture.
5. Search: random, then MAP-Elites. Output: ranked meta-rules with replay links.

## Phase 2 rule, exact

Two implementations follow this text and must agree bit for bit: the GPU world in `evo/evo.js` and the CPU reference in `tools/evo-ref.mjs`. Every number below is an integer; there is no floating point anywhere in the update. If the text is ambiguous, fix the text first, then both implementations.

**Grid.** `N × N` torus. Cell `(x, y)`, `0 ≤ x, y < N`, `y = 0` is the bottom row; arrays are row-major from the bottom, index `y·N + x`. Offsets wrap: `((x + i) mod N + N) mod N`.

**Genome** `G = (r, b0, b1, s0, s1, w)`:
- `r` in `[rlo, rhi]` (meta-rules, `1 ≤ rlo ≤ rhi ≤ 10`); `M(r) = (2r+1)² − 1`
- `b0, b1, s0, s1` in `[0, M(r)]`, and `b0 ≥ 1`. An interval with lower > upper is empty; that species never births or never survives.
- `w` in `[wlo, whi] ⊂ [−2, 2]`: a neighbour with a different genome counts `w/2`.
- Packed into one RGBA16UI texel: `X = b0 + 512·r`, `Y = b1 + 512·(w + 2)`, `Z = s0`, `W = s1`. A dead cell is `(0, 0, 0, 0)`. Two genomes are the same species exactly when all four channels are equal.

**State** per cell: alive `a ∈ {0, 1}`, age (display only, as in phase 1: `+1` capped at 255 while the state holds, `0` when it flips), genome (meaningful only when alive; written as zero when dead).

**Weighted count.** For cell `p` and genome `G`: over the neighbours `q` of `p` with `max(|i|, |j|) ≤ G.r`, `(i, j) ≠ (0, 0)`, live `q` add `2` if `genome(q) = G`, else `G.w`. Call the sum `c2`. It is twice the weighted count, so it stays an integer.

**Live cell** `p` with genome `G`: it stays alive iff `2·s0 ≤ c2(p, G) ≤ 2·s1`. A survivor keeps its genome unchanged.

**Empty cell** `p`:
1. Candidates are the live cells `q` with `max(|i|, |j|) ≤ genome(q).r`, i.e. the cells whose own neighbourhood contains `p`. Scan offsets with `j` from `−rhi` to `rhi` (outer loop) and `i` from `−rhi` to `rhi` (inner loop), skipping `(0, 0)`.
2. Reservoir pick: keep a counter `k` of candidates seen, starting at 0. At each candidate, `k += 1`, then take it as the parent if `rnd(x, y, gen, k, 0) mod k == 0`. With no candidates the cell stays empty.
3. With parent genome `G`: born iff `2·b0 ≤ c2(p, G) ≤ 2·b1`. If born, the newborn's genome is `G`, then mutated as below.

**Mutation** of a newborn at `p`: if `rnd(x, y, gen, 0, 1) < mu32` (`mu32 = round(μ · 2³²)`, a uint32 meta-rule; 0 turns mutation off), let `h = rnd(x, y, gen, 0, 2)`, gene `= h mod 6` in the order `(r, b0, b1, s0, s1, w)`, direction `= +1` if `(h >> 8) & 1` else `−1`. The step is 1 for `r` and `w`, and `max(1, floor(M(r) / 32))` for the four limits (with `r` before the change). Then clamp, in this order: `r` to `[rlo, rhi]`; all four limits to `[0, M(r)]` with the new `r`; `b0` to at least 1; `w` to `[wlo, whi]`.

**Hash.** `gen` is the generation number of the state being read (0 for the start). `seed` is a uint32 meta-rule. All arithmetic is uint32 with wrap-around (`Math.imul` and `>>> 0` in JS):
```
pcg(v):  s = v·747796405 + 2891336453;  t = ((s >> ((s >> 28) + 4)) ^ s) · 277803737;  return (t >> 22) ^ t
rnd(x, y, gen, k, salt) = pcg(x ^ pcg(y ^ pcg(gen ^ pcg(seed ^ pcg(k·8 + salt)))))
```

**Meta-rules in phase 2:** `seed`, `mu32`, `rlo`, `rhi`, `wlo`, `whi`. With `mu32 = 0` and one genome on the whole grid, every count is plain and every live candidate within `r` can be the parent, so this reduces exactly to the phase 1 rule.

**Page interface** (what the CPU check uses):
- `__evo.state()` returns `{N, gen, meta: {seed, mu32, rlo, rhi, wlo, whi}, alive: [N·N of 0/1], genome: [4·N·N uint16, channels X Y Z W per cell]}`.
- `__evo.step(n)` advances `n` generations; `__evo.setMeta(partial)` changes meta-rules; `__evo.seedWorld(opts)` starts a world (see the page for options); `__evo.put(x, y, rows, genome)` writes a pattern with one genome.

## Progress log

Each phase or session appends what it did, what it measured and what it decided, with the commit.

- Phase 1 (`22ac3b1`, `65f7ff8`): see the phase list above.

## Prior work

- Larger than Life (Kellie Evans): the rule family. Golly's help page lists named rules in it.
- Flow-Lenia (2023): rule parameters carried by matter in a continuous automaton, several species at once. The closest existing thing to this plan.
- Bedau–Packard evolutionary activity: tells ongoing evolution apart from mutation churn by comparing against a neutral shadow run. Candidate refinement of measure 5.
- MAP-Elites (Mouret and Clune): the search.
