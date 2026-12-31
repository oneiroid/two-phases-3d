# Evo: plan

## Goal

A cellular automaton in which kinds of life with different rules compete for one grid, and the rules themselves drift by inheritance and mutation. Then an automated search for the fixed settings (meta-rules) under which this stays open-ended: over long runs the grid does not die, fill up, freeze or dissolve into noise, and new kinds keep rising and falling.

Whether this is reachable at all is open. Phase 2 has a go/no-go check for that reason.

`life/` stays as it is: the exact fixed-rule viewer for the radius-1 family with bit-mask rules. `evo/` is the new piece.

## World (one run)

- Every live cell carries a genome: one rule from a single family. Empty cells carry nothing.
- Rule family, Larger than Life (Kellie Evans) plus a kin weight:
  - radius `r` (1 to 10); the neighbourhood is the (2r+1)² square without the cell itself, or since phase 2h a disc, one shape for the whole world
  - birth interval `[b_lo, b_hi]` (with `b_lo ≥ 1`; birth from nothing flashes the whole grid) and survival interval `[s_lo, s_hi]` over the neighbour count
  - kin weight `w` (−2 to 2): a neighbour with a different genome counts `w/2` of one of the cell's own kind. −2 counts against, 0 is ignored, 2 counts like its own kind.
  - Life is `r = 1, B3..3, S2..3` alone on the grid (any `w`; with one genome it never applies).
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
2. Genomes on cells, inheritance, mutation, colour by genome (similar genomes get similar colours). Done when two hand-picked species on one grid visibly compete, and with `μ > 0` new colours appear and spread. Go/no-go: if no `w` lets two species coexist for a few thousand generations, rethink the interaction before going on. **Done**, and the go/no-go passes narrowly: one pair coexists, at `w = 0` only. With `μ > 0` mutants either never take hold or freeze the grid, because kin is exact identity (see the progress log); phase 2b addresses that.
2b. Kin by similarity (the amendment below): a neighbour whose genome is within `kin` notches of the cell's own counts as its own kind. Done when both implementations agree bit for bit with `kin > 0`, `kin = 0` still gives phase 2 exactly, and the go/no-go runs are repeated with `kin` 1 to 3. Go/no-go: some `kin` and `w` lets mutants take hold without the grid freezing or filling within 20 000 generations. If none does, the search (phase 5) gets `kin` as one more axis rather than a fixed value.
2c. Lifespan (the amendment below): a live cell dies when its age reaches `L`, a meta-rule. Still lifes cannot last, so the grid has to keep regrowing, and a rule that only fills space no longer wins by default. Done when both implementations agree bit for bit (age included) with `L > 0`, and `L = 0` gives phase 2b exactly. Go/no-go: for some `L` with `kin ≥ 1` and `μ > 0`, over 20 000 generations on three seeds the grid neither dies, fills (above 80% alive) nor freezes, and the leading genome changes at least once after generation 5 000.
2d. Air (the amendment below): a live cell dies when no empty cell lies within `D` steps along its row or column. A cost of crowding by all life, not by kind, because the filled grid of 2c was a mosaic of about 40 kinds each counting only its own (151 of 168 neighbours alive, 31 of them near-kin; every cell above its own `s1` counting all life, none counting kin). Densest pattern that passes: stripes `2D` wide, so at most `2D/(2D+1)` alive. Exploratory: a few runs at `D` = 1, 2, 3 to see what grows, no go/no-go threshold.
2e. Update chance (the amendment below): each cell updates with chance `P/256` per generation and otherwise keeps its state. A whole-grid period-2 flip cannot stay in step, which should break the strobe that air runs end in. `P = 256` is phase 2d exactly. Exploratory: a few runs at D 1 and D 3, read with the census (blink should fall).
2f. Fixed window widths (the amendment below): the widths of the birth and survival windows are meta-rules, as shares of `M(r)`; genes only place the windows (and set `r`, `w`). A genome can no longer be permissive by widening its windows, so selection has to act on which densities a kind lives at. The lesson from Petri, where form left the genes for the same reason. Exploratory: a few runs with the default pair's widths, with and without air.
2g. Takeover (the amendment below): a live cell can be claimed by a cell of another kind whose own birth test holds there. Until now an occupied cell was never contested, so the fastest filler won and a settled pattern stayed. Exploratory: worlds 133, 199, 134 of the sweeps and 113 (two-step), with and without, judged on video; dropped if one kind sweeps in all four.
2h. Round neighbourhood (the amendment below): the meta-rule `shape` makes every neighbourhood a disc instead of a square, because the straight stripes along rows and columns come from the square. **Done:** both implementations agree bit for bit in both shapes, and `shape = 0` gives the cells of 2g.
3. Census of species and the five measures, in the page and in the readout. Spec in "Phase 3 census" below. Done when the page shows them live, `__evo.census()` returns them, and `tools/evo-census.mjs` logs them, on the 2d worlds (D 1, D 3) where the strobe and the bands should read differently.
4. Headless runner on the real GPU through `jobq`, with a live progress page. If generations per second are too low, tile many small worlds into one texture. Spec in "Phases 4 and 5" below.
5. Search: random, then MAP-Elites. Output: ranked meta-rules with replay links.

## Next steps

Where it stands (2026-12-29). The best world so far is the **ring world**: disc, `L` 160, `K` 32, ring weights. It lives by episodes (one kind sweeps, others break it up) and still shows new patterns at 100 000 generations on four seeds; after that it tends to fill with grain, and with half the mutation it does so much less ("Half the mutation, looked at for longer").

```
/evo/index.html?n=256#sp=R5,B25..42,S24..46,W-1;R3,B8..14,S6..14,W-1&mu32=279429&r=1..6&w=-1..-1&kin=3&L=160&D=0&P=225&bw=47&sw=0&K=32&shape=1&prof=2&start=patches,0.5&seed=2304955781
```

The tools that read `live/sweep4` start it as `4:10:shape=1:L=160:prof=2:K=32`. It plays along with music (`evo/MUSIC.md`), which the user finds the most promising part.

1. **The presets** ("Runs of three minutes" at the end of the log): the user's eye on the six new ones, then which one the page and the published version open in; and the restart of a worn world, which the livelier ones need.
2. **Half the mutation with the climate as the default** of the ring world (`mu32=139715&clim=64&year=50000`): hardly any grain, more new patterns late, alive at 500 000 generations on both seeds tried. Half the mutation alone can die out. **The user's eye (2026-12-29), side by side with the world as it is:** with the climate slightly more alive early, "hugely more alive" late; half the mutation alone less alive early, more alive and much more interesting late; of the two, the one with the climate is better. Not made the default yet. The deeper question: nothing in the rule holds the birth and survival limits back from climbing.
3. **Music on real tracks.** Everything so far is measured on made sound. The user's impressions decide; a Bluetooth headset has not been tried either.
4. **The weights as a gene** (experiment C): built and piloted on `claude/evo-weight-gene-2f3656`, deferred by the user. The full test has not run; in the pilot ring took over in 15 of 16 starts.
5. **Hardly varied so far:** air that looks in all directions instead of along rows and columns (never), the founding kinds and the grid size (one seed each).
6. **World 2:45 without takeover:** a film, for its rimmed islands.
7. **A nudge when a world wears out** (the user's idea, for later): dying out, going dull or filling with grain is acceptable if the world is more interesting before that, because the page can notice it and restart, reseed or stir the world by itself. So a world need not last 500 000 generations to be worth having, and settings dropped only because they end badly may deserve a second look for how they look before the end (mutation in seasons had the highest novelty late, but one seed died out at 166 000).
8. **Mirrors**: in the page, with music (end of the log). Waits for the user's eye with real music; strengths are in `FEEL` in `evo/evo.js`.

Done: the round neighbourhood (phase 2h), the base world filmed on two seeds (https://claude.ai/artifact/My9RzMiMGXkpXquZpwV5jy, private to the user), distance weights for the whole world (phase 2i). The evidence for all three is in the progress log.

## Three experiments, 2026-12-26

Asked for by the user, each in its own session and on its own branch. All three start from the ring version of the base world, which the user could not stop watching (at full speed, 480 generations a second):

```
/evo/index.html?n=256#sp=R5,B25..42,S24..46,W-1;R3,B8..14,S6..14,W-1&mu32=279429&r=1..6&w=-1..-1&kin=3&L=160&D=0&P=225&bw=47&sw=0&K=32&shape=1&prof=2&start=patches,0.5&seed=2304955781
```

**A. Rules as chances.** The user's idea, in their words "make all the rules work on probabilities instead of binary", perhaps "somehow part of the gene", left to us to formulate. Now a window is a cliff: a count just inside means birth for certain, one cell further means never. Formulation: the window's edges become slopes. The chance is 1 well inside, 0 well outside and 1/2 at the edge, and a softness says how wide the slope is; softness 0 is the rule of today, bit for bit.
   - First global, a meta-rule: short runs with softness on birth only, on survival only, and on both. They differ in kind: a birth is asked again only while the cell is empty, survival is asked every generation of a life, so a survival chance of 99% is a mean life of 100 generations, the same random pepper that the short lifespan made.
   - Then, if it makes a clear difference, heritable: strict kinds with sharp edges against easy-going ones with wide slopes, in one world.
   - Other readings, kept for later: a parent picked in proportion to how well its rule fits the place (now every candidate is as likely, then passes or fails); a child that takes each gene from one of two parents.

**B. Music.** The world answers to whatever the computer's sound card is playing, from any program (VLC, YouTube): one input, no files to choose and no tabs to share. (A published page cannot hear the computer; there, and only there, one chooses files. `tools/evo-music-file.mjs` checks it, 2026-12-29.) Demoscene in spirit: it should be a show.
   - The music changes the rules, not only the picture, and only settings that can move without a restart. Fast features (beats, bass, brightness of the sound) drive what the world forgets at once, such as the generations per second, `P` and `prof`; slow ones (loudness over a section) may drive evolution (`L`, `K`, μ) within bounds that never kill or freeze the world.
   - It must be the music that one sees: the change in the world should follow the real track clearly better than the same track shifted in time.
   - A run can be recorded (setting changes per generation) and played again.
   - **First version built** (2026-12-26): "Experiment B, music" at the end of the progress log; how to use it in `evo/MUSIC.md`.

**C. The weights as a gene.** The global test of phase 2i was its first half. One small gene: near, half-near, flat, half-ring, ring, starting in equal parts; watch whether one takes over.

Agreed beforehand, because A and C both add a gene: in the genome texel the weights gene sits in bits 9 to 11 of `Z` and the softness gene in bits 9 to 11 of `W` (`s0` and `s1` keep the low 9 bits). The mutation draw is `h mod n` over the genes `r, b0, b1, s0, s1, w`, then weights, then softness, only those switched on being in the list; with both off it is `h mod 6` as before.

**Do the settings do what their names say? (2026-12-27)** The user asked for a check of the meta-rules against their intent. All runs: the ring world, 256², two or six seeds, census averaged over the last 2 000 to 3 000 generations.

- One setting changed at a time, 8 000 generations, two seeds (`evo/notes/one-setting-at-a-time.jpg`): radius sets the stripe width; without mutation, or with kin 0, the world boils in one kind; mutation x16 keeps 4 to 5 kinds; kin 8 blends everything into dots; w 0 and above fills the grid; without a lifespan it freezes (change under 0.05%); survival width 15% is noise.
- Read from the rules: a large radius is drawn as a parent more often and is born more easily after a radius mutation; kin counted steps unevenly. "Phase 2m amendment, exact" mends both, behind `fair`, off by default.
- 2m on six seeds, 10 000 generations (`evo/notes/phase2m-fair.jpg`; kinds: 1.5 now; 1.4 shares; 1.1 parents; 1.3 both; 1.1 family; 1.1 all; 1.3 all with kin 2; with part 4 on kinds are grouped more loosely, so those are not quite comparable). **Not better: the world as it is has the most colourful row.** Parents weighing the same lets radius 3 win 6 of 6, so the large radius's extra children were making up for something; with shares the radius stays at 5. One radius ends up with nearly the whole grid almost every time. `fair` stays off and out of the panel; an address can turn it on.
- Takeover on the same seeds (`evo/notes/takeover-six-seeds.jpg`), kinds: K 0 2.1, K 16 2.0, K 32 (now) 1.5, K 96 1.4. A trend within wide spread (1.0 to 3.9 by seed), in line with phase 2g. The music then raised K up to 96 in loud parts and was the first suspect for the lost variety under music; it leaves K alone since (below).
- Known and left alone: with `P` below 256 the world also runs slower, and cells that skip still age; `sw` 0 leaves survival free to widen (leaders like `S4..82` of 136); air looks along rows and columns only.

**Own experiments, 2026-12-28.** All on the ring world, 256², `tools/evo-search.mjs`; judged by the pictures first, the scores second.

- A fixed survival range (`sw` 64, 96, 120, each with `K` 32 and 8; one seed, 40 000 generations): all six end as noise in one or two colours, by generation 12 000, the calmest (120 with `K` 8) by 20 000. Scores 0 to 0.38 against 0.56 and 0.61 with the range free. Left free.
- Takeover, four seeds, 40 000 generations (`evo/notes/takeover-8-or-32.jpg`; rows 32, 8 for each seed): with `K` 8 several kinds with different textures share the grid, with 32 it is mostly one pattern of stripes. `lively()` does not see this (0.61, 0.73, 0.66, 0.64 for 8; 0.56, 0.73, 0.65, 0.90 for 32).
- Takeover, 100 000 generations (`evo/notes/takeover-100000.jpg`, a picture every 10 000; rows: `K` 32 on seeds 7, 15, 2304955781, 5; `K` 16 on the same; `K` 8 on 7 and 15). **32 stays.** It keeps several kinds and changing patterns to the end on all four seeds, and is richest after about 60 000. 16 does so on three and fills with dense grain on seed 5 after 70 000. 8 fills with grain on both seeds after about 40 000. Novelty late, same order: 0.090, 0.081, 0.073, 0.076; 0.052, 0.111, 0.085, 0.042; 0.044, 0.038. After the first two seeds alone 16 had looked better, and at 40 000 generations 8 had: such a short run says little about takeover.
- Mutation x4 and x16 (seeds 2304955781, 5, 7, each with `K` 32 and 8, 40 000 generations): colourful at 4 000, dense grain by 40 000 in all but one of the twelve (x4 with `K` 32 on seed 2304955781). Novelty late 0.028 to 0.040, against 0.058 to 0.117 at the usual rate.
- **What the grain is.** The upper survival limit climbs in every run: 46 at the start, 77 to 107 of 136 neighbours after 100 000 generations at the usual mutation, up to 134 after 40 000 at x16. A kind that survives in any crowd fills the grid (90 to 95% alive). Takeover holds that back, low takeover and fast mutation let it through.
- Two ways to stop it, on the worlds that filled fastest (mutation x4, `K` 32, seeds 5 and 7, 40 000 generations; `evo/notes/grain-air-or-ceiling.jpg`, a picture every 4 000; rows for each seed: as it is, air 3, air 6, ceiling 96, 128, 160).
  - A ceiling on the upper survival limit (a scratch copy of the page, not in the rule; 96, 128 or 160 of 256 of the neighbourhood): 128 and 160 fill all the same (85 to 92% alive), at 96 the starting kind stays alone and boils. Dropped.
  - **Air (`D` 3 or 6): no grain by 40 000, 64 to 79% alive, stripes, dots and borders.** The survival limit climbs as before (94 to 110), but a kind that survives any crowd no longer gains by it. Novelty late, seeds 5 and 7: 0.052 and 0.075 (`D` 3), 0.062 and 0.031 (`D` 6), against 0.040 and 0.029 without air.
  - The same with air to 100 000 generations (`evo/notes/air-100000.jpg`; rows for seeds 5 and 7: the world as it is at the usual mutation, then mutation x4 with air 3 and 6): 65 to 82% alive, 3 to 6 kinds, but one fine mosaic from about 40 000 on. Novelty late 0.030 to 0.035, against 0.076 and 0.090 for the world as it is. **So many kinds at once is not the same as new patterns:** the world as it is lives by episodes, one kind sweeps, then others break it up.
  - **Air 6 at the usual mutation is a second good world** (`D` 3 and 6, seeds 5 and 7, 100 000 generations; `evo/notes/air-usual-mutation.jpg`, rows for each seed: as it is, air 3, air 6). Air 6 shows clean stripes, dots and islands to the end on both seeds, 43 to 67% alive at the counts sampled, never grain. Air 3 gives long stretches of one pattern on seed 5 and a fine mosaic from 60 000 to 90 000 on seed 7. Novelty late, seeds 5 and 7: as it is 0.076 and 0.090, air 6 0.058 and 0.090, air 3 0.073 and 0.046. Air 6 is cleaner, the world as it is more colourful. The user, films side by side: seed 5, air 6 "a bit more alive"; seed 7, "can't tell"; both films too fast to judge well (about 2 000 generations a second).
  - Under music (the test song, 60 s, on worlds grown to 60 000 generations first; four pictures a run). `evo/notes/air-under-music.jpg`: seed 5 without music, with the song, with the song and air 6; seed 7 with the song, with the song and air 6. `evo/notes/air-under-music-2.jpg`: seeds 15, 3, 2304955781, each without and with air 6. Without air, seed 5 went to grain that hides the blooms (it did not without music); the other four stayed rich, and three of them richer than with air. **Air stays off by default;** it is the thing to switch on when a world has gone to grain.
  - Flashes in these ten runs, with the calm light: the worst sixteenth 1 to 2, the whole picture 0.5.

- **A price for greed (2026-12-29): no.** A scratch copy of the page (off gives the same bytes); `v` is the width of the survival window as a share of 256, the founders have about 60. Two prices: a shorter life, `L·60/v` or `L·(60/v)²` for `v > 60`; an easier takeover, `K·v/60` or `K·(v/60)²`.
  - Where grain comes fastest (mutation x4, seeds 5 and 7, 40 000 generations; `evo/notes/price-fast-mutation.jpg`, a picture every 4 000; rows for each seed: no price, life, life squared, takeover, takeover squared): a shorter life keeps the grain off (71 to 85% alive against 92%), squared it is the most varied row on seed 5. An easier takeover breeds kinds that are born and die easily (`R6,B5..29,S0..38`): fine worms or speckle.
  - At the usual mutation, 100 000 generations, four seeds (`evo/notes/price-usual-mutation.jpg`, a picture every 10 000; rows for each seed: no price, life, life squared), the world as it is wins on all four: clean stripes and clear borders, where the price gives long stretches of mixed mosaic. Novelty late, seeds 7, 15, 2304955781, 5: 0.090, 0.081, 0.073, 0.076 without; 0.047, 0.039, 0.050, 0.066 with life; 0.058, 0.036, 0.051, 0.053 squared. Likely why: shorter lives mean more births, and every birth is a chance to mutate.
  - The price with a quarter of the mutation: 0.147 and 0.079 on seeds 5 and 7, but seed 7 died out at 94 000. The lowest birth count had climbed until nothing could be born.

- **Half the mutation, looked at for longer (2026-12-29): cleaner and newer, but only safe with the climate.** 250 000 generations, seeds 5, 15, 2304955781, 7 (`evo/notes/half-mutation-250000.jpg`: for each seed a row for the world as it is, for half the mutation, for half with the climate below; a picture every 25 000).

  | | time over 85% alive | novelty late |
  |---|---|---|
  | as it is, `mu32=279429` | 20, 28, 44, 0% | 0.045, 0.037, 0.040, 0.053 |
  | half, `mu32=139715` | 1, 4, 25, 0% | 0.063, 0.076, 0.072, 0.070 |
  | a quarter, `mu32=69857` | 1, 14, 25, 0% | 0.059, 0.071, 0.051, 0.064 |
  | half and the climate | 0, 0, 2, 6% | 0.065, 0.055, 0.060, 0.060 |
  | the climate alone (seeds 5, 15) | 10, 35% | 0.034, 0.044 |

  - As it is, the world tires in the second half: the upper survival limit of the median cell climbs from about half of all neighbours to 0.72 to 0.86 on three seeds, and dense grain stays. **100 000 generations were too few to see it**; at that length both mutation rates looked alike.
  - With half the mutation the limit climbs less (0.53 to 0.80 at the end), and the world came out of grain by itself each time it fell in (seed 2304955781, twice). More new patterns late on all four seeds.
  - A quarter goes too far: seed 2304955781 keeps one stripe pattern for 150 000 generations, then a fine lattice (93% alive) that hardly changes.
  - The price of half: a calmer start. In the first 70 000 generations one stripe pattern can stay for a minute of film where the world as it is keeps changing. Two minutes of the loudest music, seed 5, leave it alive (42 to 64%), with one kind at the end; flashes stay under the limit but for small patches.
  - **Slower mutation drifts towards the other cliff.** The lowest birth count climbs too, and a world whose cells are born only in dense crowds cannot fill a hole again: it dies out in a few thousand generations. Seen at 0.51 of all neighbours (price with a quarter) and 0.57 (seasons, below). The highest the median cell reached, seeds 5, 15, 2304955781, 7: as it is 0.39, 0.28, 0.43, 0.35; half 0.51, 0.29, 0.54, 0.36; a quarter 0.57, 0.54, 0.35, 0.39; half and the climate 0.45, 0.25, 0.38, 0.30.
  - 500 000 generations, seeds 5 and 2304955781 (`evo/notes/half-mutation-500000.jpg`, a picture every 50 000; rows for each seed: half, half and the climate): **half alone died out at 305 000 on seed 2304955781** (birth limit 0.60; a hole opens and does not fill), with the climate it lived. Seed 5 lived both ways. With the climate the birth limit stayed at 0.46 or under, grain took 0 and 1% of the run, novelty late 0.051 and 0.063. Three worlds have died this way so far, none with the climate and none at the usual mutation rate. Only two seeds were run this long, so the climate as insurance is likely, not certain.
  - Mutation that changes in the course of a run, a scratch copy, the same seeds (`evo/notes/mutation-in-seasons.jpg`: four rows then-half, four rows seasons, seeds 5, 2304955781, 15, 7). The usual rate for 60 000 generations and half after that: novelty 0.057, 0.055, 0.057, 0.072, over 85% alive 0, 9, 0, 0%, birth limit up to 0.52. Seasons (of every 30 000 the first 10 000 at the usual rate, the rest at a quarter): novelty 0.084, 0.078, 0.056 and 0.104, the highest seen, but seed 7 died out at 166 000 and two more ended near the edge (its novelty covers only the run up to there). Seasons: no.
  - The climate alone does not help. With half the mutation it may keep grain away on the seed that has most of it (25 to 2%), at the price of a little novelty; one seed, so not known.
- **Slower mutation alone (2026-12-29).** Four seeds (5, 7, 15, 2304955781), 100 000 generations. Clean stripes for long stretches, new kinds come as waves with sharp borders. Half (`mu32=139715`): novelty late 0.066, 0.076, 0.120, 0.044; the last seed is grain at 100 000 (96% alive), and out of it again by 125 000. A quarter (`69857`): 0.121, 0.073, 0.079, 0.046; seed 15 ends as grain (93%), the last seed keeps one stripe pattern from start to end.
- **A climate (2026-12-29): built as phase 2n, off; of use with half the mutation (above).** In one part of the grid a birth counts its neighbours for a quarter more, in the opposite part for a quarter less, and the two wander (`clim=64&year=50000`). The runs below used a scratch copy with a true sine in place of the text's `arch`.
  - With slower mutation, the same four seeds (`evo/notes/climate-slower-mutation.jpg`; `m2` half the mutation without a climate, `x4` the world as it is, `h` climate and half, `s` climate and a quarter): moving borders almost all the time, and a kind draws dots where the climate is poor and stripes where it is rich. Novelty late: 0.102, 0.060, 0.071, 0.073 with half, 0.064, 0.081, 0.062, 0.072 with a quarter. The world as it is: 0.076, 0.090, 0.081, 0.073. So **it brings no more new patterns than the world as it is.**
  - Grain: none of the 8 runs ended in it, against 2 of 8 with slower mutation alone; too few to be sure. With half the mutation it is no cleaner than the world as it is (time over 85% alive: 0, 15, 0, 0% of the run against 5, 0, 0, 15%); with a quarter it is never there.
  - At the usual mutation it gives mosaic on one seed of two (0.037 and 0.070). A climate that stands still (40 000 generations) lets life adapt only weakly: the birth limits of the kinds in the rich and the poor part hardly differ.
  - A spot where mutation is faster, wandering the same way: mosaic on seed 7 (0.046), 0.077 on seed 5. Dropped.

- Two things never varied before, one seed each (seed 5; `evo/notes/grid-size-and-start.jpg`, ten pictures a run).
  - A grid of 512² to 60 000 generations (rows 1 to 3: as it is, a quarter of the mutation, air 6). As it is, it is dense grain from 10 000 to 20 000 and comes out of it by itself; from about 36 000 on it is a patchwork of 5 kinds. A quarter of the mutation gives as many mutants a generation as 256² has: it starts with stripes and arrives at much the same patchwork. Air 6: a finer patchwork all along. It runs at about 170 generations a second here, too slow for the 400 that loud music asks for.
  - One starting kind instead of two, 256², 100 000 generations (rows 4 and 5). `R5` alone does about what the pair does. `R3` alone stays with radius 3 and fine stripes to the end, though radius 6 wins in every other run: **where a world starts does decide what it can reach.**

**Where the three stand (2026-12-27).** B, music, is merged from `claude/evo-music-c5651a`. `claude/evo-chance-391859` (A) and `claude/evo-weight-gene-2f3656` (C) are not merged. Each branch's `PLAN.md` holds its exact text and full log.

- **B, music: merged, the user finds it the most promising.** The first version worked on videos, but a beat rewrote the whole grid in one step. Why, and what came of it:
  - A beat put `prof` near on every cell for some 40 generations: 42 to 49% of all cells changed within one frame (grown worlds, two seeds). `L` made even the calm way churn: lowering it kills every older cell at once (18% of the cells changed 6 frames after a beat, 2.6% without `L`, 2.4% without music). `L` is out of the mapping.
  - The base world boils when young: 41% of the cells change in one generation at 3 000, 4% at 5 000 to 6 000. So any test of a beat needs a grown world, and with music on, a young world is grown first.
  - Lending other settings to a passing ring (ten kinds tried) leaves nothing to see: settled stripes heal at once.
  - **Blooms** work: a beat sows a disc in which the cells take a related genome of another colour. 45% of the cells inside have changed one frame after the beat, 0.8% outside. Most heal within half a second, some take root and grow to a territory. A loud part after a quiet one opens five at once. A slider sets their strength.
  - Ten minutes of the test song on two seeds: no speckle, no freeze, the whole picture at most 0.5 flashes in the worst second. Strangers instead of kin flash more in parts of the picture (5.5 against 1.5 in a sixteenth, one of two seeds).
  - Five blooms also open when the bass and the kick come back, whatever the loudness: 19 of 19 moments in the made test tracks, one false one in each of the two slow ones. Music that swells without drums sows small, soft blooms.
  - The merged version passes every check. Flashes of the whole picture in the worst second: 0.5 with the slider at its top under the hardest made beat, 0.5 on a dance track where the kick comes back.
  - Not yet: real tracks, a Bluetooth headset.
  - **2026-12-27, faster and more varied.** The first mapping raised takeover up to 96 in loud sections, and ran the world at about 140 generations a second. Now the music leaves `K` alone and the pace is 160 (quiet) to 400 (loud), about 300 on the test song.
    - (These runs had the pace go up to 480; 400 leaves the card some room.) Six seeds, 16 000 generations of the test song from the same grown worlds, mean kinds: no music 1.8, the first mapping 1.2, the new pace with `K` raised when loud 1.2 (1.1 to 1.2 in all six), `K` left alone 2.4, `K` lowered to a quarter when loud 2.7.
    - Lowering looked best there and is not: over 82 000 generations the grid fills with dense grain (80 to 90% alive), which the count of kinds does not show. Three seeds, 40 000 generations, kinds and the share of 16 x 16 tiles more than 85% alive: no music 1.7 and 24%, the first mapping 1.8 and 3%, lowered 3.5 and 36%, left alone 2.4 and 17%, 1.5 to 0.75 of the world's own 2.6 and 17%, 2 to 0.25 2.6 and 19%. The last three do not differ beyond the spread, so the simplest stands. Picture: `evo/notes/music-takeover.jpg` (columns: no music, first mapping, lowered, left alone, the two swings; rows: seeds 5, 7, 2304955781 at 20 000 and 40 000 generations).
    - A bloom is timed in seconds: it lasts `hold` 0.5 s at the pace of the last second, and inside it a cell acts about `slow` 22 times a second (`P` in the steps of `SLOW`, so that a recording stays small).
    - The local pass is drawn only in the rectangles around the drops (`boxes()` in `evo/evo.js`): a generation with three blooms costs 2.1 ms instead of 2.7 (without 2.0), the same cells.
    - Flashes in the worst second (limit 3), before and now. Whole picture: 0.5 to 1, then 1. The worst sixteenth is over the limit in both and a little worse now: loudest made music with the slider at its top, seed 7, 6 then 7 (at the middle 7.5 now; without blooms 3, without music 3); the dance track floor-b, seed 2304955801, 3 then 4.5; the test song, seed 5, 6.5 then 5. Dealt with in the next entry.
  - **Calm light (2026-12-28).** The grid is cut into 16 x 16 areas (`TILES`). `LIGHT` in `evo/evo.js` works out the light of each from its cells' colours, and the light an area is drawn with follows that over 0.35 s (`CALM`), blended between areas. Only the drawing changes: the cells, their colours and the pattern stay. A jump of more than 96 generations, or a new world, starts from the light there is.
    - Flashes in the worst second, without and with it (`CALM=0` and `CALM=.35` for `tools/evo-music-alive.mjs`; blooms):

      | | worst sixteenth | worst patch of 32 cells |
      |---|---|---|
      | loudest made music, seed 7, 20 s | 5, then 3 | 11, then 6 (13 of 64 patches over 3) |
      | test song, seed 5, 60 s | 5, then 1 | 12, then 3 |
      | dance track floor-b, seed 2304955801, 60 s | 4.5, then 1.5 | 9.5, then 3 |

      The whole picture stays at 0.5 to 1. Following over 0.7 or 1.2 s gains almost nothing (2.5 in the first row). Small patches under the loudest music are still over 3.
    - Cost in real time (1920 x 1080, test song, 30 s, one run each): frames over 26 ms 5.9% without it, 7.7% with it; generations a second 312 and 310; a beat reaches the picture after 61 and 59 ms.
    - What it cannot do: an area that turns fully black has nothing to brighten, so a swing between black and full only falls to a little over half.
    - A bloom is as visible as before (one beat drawn at 0, 0.35 and 0.7 s and looked at side by side). `tools/evo-light.mjs` checks the rest against known answers.
    - In real time (`tools/evo-music-live.mjs`, 1920 x 1080, the ring world, the test song, after growth): with the top at 400 all 8 585 generations asked for are made, 312 a second, 5.7% of the frames take over 26 ms, the worst 37 ms; at 480 98% are made, 6.2% and 54 ms; at the old pace 145 a second, 1.3% and 30 ms. A beat reaches the picture after 60 to 62 ms at every pace. Growing the world to generation 6 000 takes 12 s, not the 3 s hoped for.
- **A, chance: closed.** Softness of the window edges, luck drawn at birth and kept, weather that belongs to a place, a heritable tempo, rain that disturbs or brings strangers: 44 worlds of 10 000 generations in the last comparison. None beats the plain world clearly enough to go into the page. The tempo gene is led by its fastest end in 6 of 6; rain with every cell going its own way blurs in 6 of 6; rain that lends `near` for a moment is a weak hint at best. What did carry over: chance shows when it has a place and a moment, and the blooms are that.
  - Checked on the side: a lifespan drawn per cell does not calm the young world. Deaths of old age stay under 1.5% of the cells in 8 generations while half the grid flips, so the boil is the rule and not cohorts of one age.
- **C, the weights as a gene: deferred by the user.** In its pilot ring took over in 15 of 16 starts within a few hundred generations; its full test has not run.
- Way of working: sessions write code only; every run is started from the coordinating session, one at a time.

## Phase 3 census

One function in the page, `__evo.census()`, used by the readout and by the headless tools. It reads three consecutive states, `t − 2`, `t − 1` and `t` (kept by the page, or stepped on the spot), because any measure taken every k generations aliases with period-2 dynamics: the 2d census, sampled at even generations, saw a steady 64% where the grid alternated 43% and 69%. Measures, all as shares of the `N²` cells unless said:

1. **alive**: at `t`, and its mean over `t − 1, t` (so a blinking grid shows its true middle).
2. **activity**: cells that flipped between `t − 1` and `t`, split into **blink** (flipped on both of the last two steps: period 2) and **change** (the rest). Change is the measure; blink is reported so it never counts as life.
3. **structure**: the deflate size of the alive bitmap at `t` (bit-packed rows) over the deflate size of a hashed random bitmap at the same density. Near 1 is noise; well below 1 is pattern.
4. **diversity**: the number of genomes, the effective number `exp(H)` with `H` the Shannon entropy of genome shares among live cells, and the same two over **kinds**, where a kind is a set of genomes linked by distance ≤ `max(kin, 1)` (single-link, from the top genome down; approximate is fine).
5. **turnover**: the top five genomes with shares; the page keeps a history of the leading kind, and counts **novelty**: genomes first seen within the last window that now hold at least 1% of the grid.
6. **bodies**: connected components of live cells (4-neighbour, wrapping): count, and mean and largest size. Splits are not tracked yet.

The readout shows each as a small sparkline over the last few thousand generations; `census()` returns plain numbers. Cost matters only in the headless runner: a census every 500 generations at 512² should cost under 10% of the stepping.

## Phases 4 and 5: runner and first sweep

**Runner** (`tools/evo-sweep.mjs`): one Chromium on the real GPU, one page, many runs in a row (`setMeta` + `seedWorld`, no reload). A run is a meta-rule set plus a seed; it steps `gens` generations at `n`², takes `census()` every `every` generations, saves the final frame, and appends one line to `<out>/runs.jsonl`: the meta-rules, the seed, the replay address (the page's `#…` hash), the census series, and the score below. Batches go through `jobq`, one job per batch of runs, so a stop loses one batch at most. A run that dies stops early.

**Live page** (`<out>/index.html`, served from the repo): a table of finished runs sorted by score, with each run's thumbnail, the five measures and a link that opens the page at the run's address; above it, one small scatter per meta-rule (score against that meta-rule) so the alive corners show. It reloads its data every few seconds.

**Score** over the second half of the run (all from `census()`): five gates in `[0, 1]`, multiplied:
1. alive: 1 inside 5 to 60% mean alive, falling linearly to 0 at 0% and at 90%.
2. change: `min(1, change / 0.02)` (blink not counted).
3. structure: `min(1, (1 − structure) / 0.15)` (0 at noise, 1 at 15% below noise or better).
4. diversity: `min(1, (kindsEff − 1) / 4)`.
5. turnover: `min(1, leadChanges / 3)`, plus novelty if the census has it: `min(1, (leadChanges + novel) / 3)`.
Each gate is stored too, so a run that fails one way shows which. The thresholds are first guesses, to be moved once runs show their spread.

**First sweep** (phase 5, random): 256², 20 000 generations, census every 1 000, the default pair in patches at density 0.5, one random seed per run. Meta-rules drawn independently: μ log-uniform 1e-5 to 1e-3; `rlo` 1, `rhi` 3 to 8; `wlo` −2 to 0, `whi` `wlo` to 2; `kin` 0 to 4; `L` 0 (half the runs) or log-uniform 8 to 128; `D` 0 (a third) or 1 to 8; `P` 256 (half) or 128 to 255; `bw` 0 (a third) or 10 to 80; `sw` 0 (a third) or 20 to 120. About 200 runs. Then: the top ten with links and screenshots, and what the scatters say about each meta-rule.

**Score v2: two-step worlds** (after the two-step test; decided 2026-12-20). A local strobe, where the odd step is close to the negative of the even one, is treated as a world of its own: rule F∘F, seen on even steps. A global strobe, where the whole grid swings between sparse and full, is not. Changes against the first score:
1. `census()` adds **change2**: the share of cells that differ between `t − 2` and `t`, the change of the two-step world. The three states it already reads are enough. Census generations stay even (`every` even), so `alive` is always the even phase.
2. The **alive** gate is taken on each phase: `A` is the mean of `alive` and `B` the mean of `2·aliveMean − alive` over the second half, and the gate is `min(g(A), g(B))` with the old curve `g`. This removes global strobes.
3. The **change** gate reads `change2`: `min(1, change2 / 0.02)`. A world that only blinks has `change2` near 0 and fails.
4. **Blink** is not penalised. Its second-half mean is stored, and a run with blink ≥ 10% is labelled `two-step` in `runs.jsonl` and on the live page.
5. Structure, diversity and turnover are unchanged.
6. `tools/evo-sweep.mjs --rescore <out>` recomputes gates and score from the stored series, without stepping. Sweep 1 stored `change` but not `change2`, so its rescore keeps the old change gate and says so.

(The page's two-step view was removed on 2026-12-26: flashing is gone from the good worlds. The film tools keep its flat colours, `__evo.flat(true)`.) The page got a **two-step view**: a toggle, also in the address, that draws only even generations and steps in pairs. A local strobe then shows as its two-step world instead of flashing.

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

**Edge cases** (both implementations follow these):
- Genomes are clamped only when a mutation fires. A newborn that does not mutate copies its parent exactly, even if the parent lies outside the current gene ranges. A mutation that clamps back to the parent's genome still counts as a fired mutation.
- `setMeta` does not refit live cells. If `rhi` is lowered below the radius of a live genome, that genome still counts out to its own `r` and survives by it, but the parent scan stops at `rhi`, so it is a candidate only within `rhi`. The page restarts the world after every meta-rule change, so this only arises through `__evo.setMeta` alone.
- `mu32` is at most `2³² − 1` (`μ = 1` rounds to it).
- On a grid smaller than `2·rhi + 1`, offsets wrap onto the same cell, which then counts, and can be a candidate, once per offset (as in phase 1).
- `put` and `setMeta` leave `gen` unchanged; `seedWorld` sets it to 0.

**Meta-rules in phase 2:** `seed`, `mu32`, `rlo`, `rhi`, `wlo`, `whi`. With `mu32 = 0` and one genome on the whole grid, every count is plain and every live candidate within `r` can be the parent, so this reduces exactly to the phase 1 rule.

**Page interface** (what the CPU check uses):
- `__evo.state()` returns `{N, gen, meta: {seed, mu32, rlo, rhi, wlo, whi}, alive: [N·N of 0/1], genome: [4·N·N uint16, channels X Y Z W per cell]}`.
- `__evo.step(n)` advances `n` generations; `__evo.setMeta(partial)` changes meta-rules; `__evo.seedWorld(opts)` starts a world (see the page for options); `__evo.put(x, y, rows, genome)` writes a pattern with one genome.

## Phase 2b amendment, exact

Everything in "Phase 2 rule, exact" holds, with one change to the weighted count and one new meta-rule.

**Kin distance.** For the counting cell's genome `G` and a neighbour's genome `H`: `st = max(1, floor(M(G.r) / 32))` (the limit step of `G`), `ceil(a / st)` written as `floor((a + st − 1) / st)`, and
```
d(G, H) = |G.r − H.r| + |G.w − H.w| + ceil(|G.b0 − H.b0| / st) + ceil(|G.b1 − H.b1| / st) + ceil(|G.s0 − H.s0| / st) + ceil(|G.s1 − H.s1| / st)
```
It counts mutation notches as seen from `G`: a newborn that mutated once is at distance 1 from its parent, except when `r` stepped down and the limits clamped to the smaller `M(r)` (for example `R3,B10..25,S8..30` → `R2,B10..24,S8..24` is at distance 8). It is not symmetric when the radii differ; only `G`'s view is ever used.

**Weighted count.** Live `q` adds `2` if `d(G, genome(q)) ≤ kin`, else `G.w`. With `kin = 0` this is `genome(q) = G`, the phase 2 rule.

**Meta-rule** `kin`, an integer in `[0, 15]`, default 0. It joins `seed, mu32, rlo, rhi, wlo, whi` in `setMeta`, `state().meta` and the page address (`kin=`; left out means 0).

Nothing else changes: the parent scan and reservoir, survival, birth test with the parent's genome, mutation, clamps and the hash are as in phase 2. A shortcut that skips the count when every live cell in range has one genome stays valid, since `d(G, G) = 0`.

## Phase 2c amendment, exact

Everything in phases 2 and 2b holds, with age now part of the rule and one new meta-rule.

**Age** of a live cell: 0 in the generation it is born, then `min(a + 1, 255)` each generation it survives. It is the age the page already keeps for display (the `g` channel of the RG8 state, times 255). Only live cells' ages are part of the rule; a dead cell's age is display only.

**Live cell** `p` with genome `G` and age `a`: it stays alive iff `2·s0 ≤ c2(p, G) ≤ 2·s1` and (`L = 0` or `a + 1 < L`). A cell that dies of age is an empty cell in the next generation like any other. Empty cells are unchanged: the parent scan, birth test and mutation do not look at age.

**Meta-rule** `L`, an integer in `[0, 255]`, default 0 (no lifespan). It joins the others in `setMeta`, `state().meta` and the address (`L=`; left out means 0). With `L = 0` this is phase 2b exactly.

**Page interface:** `state()` adds `age: [N·N uint8]` (0 to 255 per cell; compare only where alive). `seedWorld` gives each live cell age `rnd(x, y, 0, 0, 7) mod L` when `L > 0` (so the starting soup does not die all at once), and 255 when `L = 0` (as before: no birth flash). `put` writes age 0. `setMeta` does not change ages; lowering `L` below a cell's age kills it on the next step.

## Phase 2d amendment, exact

Everything in phases 2 to 2c holds, with one more survival condition and one new meta-rule.

**Air.** For a live cell `p = (x, y)`: it has air iff `D = 0`, or some `t` in `1..D` has a dead cell at `(x + t, y)`, `(x − t, y)`, `(x, y + t)` or `(x, y − t)` (wrapping as usual) in the state being read. Any genome's live cell counts as not empty; only dead cells are air.

**Live cell** `p` with genome `G` and age `a`: it stays alive iff `2·s0 ≤ c2(p, G) ≤ 2·s1`, and (`L = 0` or `a + 1 < L`), and it has air. Empty cells are unchanged.

**Meta-rule** `D`, an integer in `[0, 20]`, default 0 (off). It joins the others in `setMeta`, `state().meta` and the address (`D=`; left out means 0). With `D = 0` this is phase 2c exactly.

## Phase 2e amendment, exact

Everything in phases 2 to 2d holds, except that a cell may skip a generation.

**Update draw.** Cell `p = (x, y)` updates in the step from `gen` iff `P = 256` or `rnd(x, y, gen, 1, 3) mod 256 < P`. (`k = 1` with salt 3 is a hash input nothing else uses: the reservoir uses salt 0, mutation and seeding use `k = 0`.)

**A cell that updates** follows the phase 2 to 2d rules unchanged. **A cell that skips** keeps its state: a live cell stays alive with the same genome and its age becomes `min(a + 1, 255)` as for any survivor (lifespan and air are not checked that generation); an empty cell stays empty. Skipping draws nothing else: the reservoir and mutation draws of updating cells are as before.

**Meta-rule** `P`, an integer in `[1, 256]`, default 256 (every cell updates). It joins the others in `setMeta`, `state().meta` and the address (`P=`; left out means 256). With `P = 256` this is phase 2d exactly.

## Phase 2f amendment, exact

Everything in phases 2 to 2e holds, except that window widths may be fixed.

**Meta-rules** `bw` and `sw`, integers in `[0, 255]`, default 0 (free width: phase 2e). With `bw > 0` the birth width for radius `r` is `Wb(r) = floor(bw · M(r) / 256)`; with `sw > 0` the survival width is `Ws(r) = floor(sw · M(r) / 256)`. Both join the others in `setMeta`, `state().meta` and the address (`bw=`, `sw=`; left out means 0).

**Fit.** A genome fits the widths when `b1 = b0 + Wb(r)` (if `bw > 0`) and `s1 = s0 + Ws(r)` (if `sw > 0`). To fit a genome, after the usual clamps (`r` to `[rlo, rhi]`, limits to `[0, M(r)]`, `b0 ≥ 1`, `w` to `[wlo, whi]`): if `bw > 0`, `b0 = min(b0, M(r) − Wb(r))` then `b1 = b0 + Wb(r)`; if `sw > 0`, `s0 = min(s0, M(r) − Ws(r))` then `s1 = s0 + Ws(r)`. Since `bw ≤ 255`, `M(r) − Wb(r) ≥ 1`, so `b0 ≥ 1` still holds. When `bw > 0` or `sw > 0`, `seedWorld` and `put` fit every genome they write; with both 0 they write genomes as in phase 2e. `setMeta` does not refit live cells.

**Mutation.** The draw is unchanged (`h`, gene `h mod 6`, direction, step with `r` before the change). If `bw > 0` and the gene is `b1`, it acts on `b0` instead; if `sw > 0` and the gene is `s1`, it acts on `s0` instead. So a window moves as a whole. Then the usual clamps, then the fit above.

**Default widths** that keep the default pair close to itself: `bw = 31`, `sw = 55` give `R5,B31..45,S30..55` and `R3,B11..16,S8..18`.

## Phase 2g amendment, exact

Everything in phases 2 to 2f holds, except that a live cell can be taken over by another kind.

**Meta-rule** `K`, an integer in `[0, 256]`, default 0 (off: phase 2f exactly). It joins the others in `setMeta`, `state().meta` and the address (`K=`; left out means 0).

**Takeover.** A live cell `p` with genome `H` that updates this generation (2e) and survives by every test (rule, lifespan, air) is challenged iff `rnd(x, y, gen, 2, 3) mod 256 < K`. A challenged cell:
1. picks a challenger exactly as an empty cell picks a parent: the same candidates, scan order and reservoir draws `rnd(x, y, gen, k, 0)`, with `(0, 0)` skipped. With no candidates nothing happens.
2. With challenger genome `G`: if `d(G, H) <= kin` (as `G` sees it, 2b) the challenger is of the cell's own kind and nothing happens.
3. Otherwise the cell is taken iff `2·b0 ≤ c2(p, G) ≤ 2·b1`, the challenger's birth test at `p`; `c2` leaves out `p` itself, as always. The cell then carries `G`, mutated by the same draws as a newborn's (`rnd(x, y, gen, 0, 1)` and `rnd(x, y, gen, 0, 2)`), and its age becomes 1.

If it is not taken it survives as before. Only cells that survive are contested, so in the step where it happens a takeover changes who holds the cell and never how many cells are alive. The age is 1 and not 0 because the census reads age 0 as "flipped in the last step", and a taken cell was alive before and after.

## Phase 2h amendment, exact

Everything in phases 2 to 2g holds, except that the neighbourhood may be a disc instead of a square.

**Meta-rule** `shape`, 0 (square, default) or 1 (disc), one for the whole world. It joins the others in `setMeta`, `state().meta` and the address (`shape=`; left out means 0). With `shape = 0` this is phase 2g exactly.

**Neighbourhood.** An offset `(i, j) ≠ (0, 0)` is **inside radius `r`** iff
- `shape = 0`: `max(|i|, |j|) ≤ r`
- `shape = 1`: `i·i + j·j ≤ r·r + r`

`(0, 0)` is never inside. The disc of radius `r` lies within the square of radius `r` and reaches `r` cells along rows and columns. At `r = 1` both are the same 8 cells, so a world whose genomes all have radius 1, with `rhi = 1`, is the same in both shapes.

**Cell count.** `M(r)` is the number of offsets inside radius `r`:

| r | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| square, `(2r+1)² − 1` | 8 | 24 | 48 | 80 | 120 | 168 | 224 | 288 | 360 | 440 |
| disc | 8 | 20 | 36 | 68 | 96 | 136 | 176 | 224 | 292 | 348 |

Every `M` in phases 2 to 2g is this one, for the world's shape:
- the range `[0, M(r)]` of the four limits, in the genome's definition and in the clamps after a mutation (with the new `r`)
- the mutation step of the four limits, `max(1, floor(M(r) / 32))` (with `r` before the change): at `r = 1..10` it is 1, 1, 1, 2, 3, 5, 7, 9, 11, 13 for the square and 1, 1, 1, 2, 3, 4, 5, 7, 9, 10 for the disc
- the step `st` of the kin distance `d(G, H)` (2b), from `M(G.r)`
- the widths `Wb(r) = floor(bw · M(r) / 256)` and `Ws(r) = floor(sw · M(r) / 256)`, and the fit (2f)

Outside the rule, the display colour takes the limits as shares of the same `M(r)`, and so do the census (through `d`) and the kind bins of `tools/evo-measure.mjs`.

**Weighted count.** `c2(p, G)` runs over the offsets inside radius `G.r`; what each live cell there adds is unchanged. It serves survival, birth and the challenger's birth test (2g) alike.

**Candidates**, for births and for takeover: the live cells `q` whose own neighbourhood holds `p`, i.e. whose offset `(i, j)` from `p` is inside radius `genome(q).r`. Both shapes are symmetric, so the sign of the offset does not matter. The scan itself is unchanged in both shapes: `j` from `−rhi` to `rhi` (outer loop), `i` from `−rhi` to `rhi` (inner loop), `(0, 0)` skipped, so `rhi` bounds the scan by a square also when the shape is the disc (it matters only for genomes with a radius above `rhi`, which `setMeta` alone can bring about). `k` counts candidates only: an offset outside a cell's disc raises no counter and draws nothing.

**Unchanged:** air (`D`) looks along rows and columns in both shapes. The hash, the salts, the order of the draws, the update draw, the lifespan and the challenge draw do not depend on the shape, and neither do `seedWorld`'s draws (which cells live, patches, ages).

**Limits are cell counts of the world's shape.** Limits given in an address, to `seedWorld`, `put` or `setRule` are taken as they are and never converted from the other shape; only the usual clamps apply, with `M` of the shape in force. `setMeta({shape})` changes the shape and nothing else: live cells and the species list keep their numbers, as with every meta-rule (the next `seedWorld` clamps the list). So `R5,B34..45,S33..57` means 34 to 45 of 120 cells in the square and 34 to 45 of 96 in the disc.

**The panel** is the one place that converts, because there a person switches the shape of a world they are looking at. Switching the shape turns each limit `v` of each species into `round(v · M_new(r) / M_old(r))`, then clamps and fits as usual, writes the new numbers into the fields and the address, and restarts from the seed. The windows then keep their shares of the neighbourhood, so a species keeps the densities it lives at. Switching back at once restores the earlier numbers exactly instead of rounding twice; after any change to the species it converts again. The presets are rules for the square, so a preset added to a disc world is converted the same way.

**Default pair on the disc** (the same shares): `R5,B25..36,S24..46,W0` and `R3,B8..13,S6..14,W0`. The tools that start worlds from the default pair use these for `shape = 1` (`tools/evo-founders.mjs`).

## Phase 2i amendment, exact

Everything in phases 2 to 2h holds, except that a neighbour may count by how far away it is.

**Meta-rule** `prof`, 0 (flat, default), 1 (near) or 2 (ring), one for the whole world. It joins the others in `setMeta`, `state().meta` and the address (`prof=`; left out means 0). With `prof = 0` this is phase 2h exactly.

**Weights.** For a count with radius `r`, let `q = r·r + r`. An offset `(i, j)` inside radius `r` with `e = i·i + j·j` has the weight

| zone | near | ring |
|---|---|---|
| inner: `9e < q` | 4 | 0 |
| middle: otherwise, `9e < 4q` | 2 | 1 |
| outer: the rest | 1 | 3 |

and 1 everywhere when flat. The zones are the thirds of the disc's radius. At `r = 1` every cell is in the outer zone, so radius 1 is the same in all three. `S(r)` is the sum of the weights over the offsets inside radius `r`, for the world's shape; flat gives `S(r) = M(r)`.

**Count.** `C(p, G)` is `c2(p, G)` of phases 2 to 2h with every live cell's addend (2 for kin, `G.w` otherwise) multiplied by the weight of its offset.

**Test.** Limits stay what they are, cell counts out of `M(r)`, and are read as shares of the total weight. Where the phases before ask `2·lo <= c2 <= 2·hi` (survival, birth, the challenger's birth test), with `r = G.r`:

`(4·lo − 1)·S(r) <= 2·C·M(r) <= (4·hi + 1)·S(r)`

This is `C·M/S`, the count the same share would give when flat, rounded to a whole half cell with ties let in. Flat makes it `4·lo − 1 <= 2·c2 <= 4·hi + 1`, the old test for whole numbers.

**Unchanged:** the limits, their clamps, steps and widths, the kin distance, the candidates and the parent pick (each candidate is as likely as another, whatever its distance), air, every draw. A change of `prof` changes no limit.

## Phase 2m amendment, exact

Everything in phases 2 to 2i holds, with one new meta-rule. (2j and 2k are the names of experiments A and C, on their own branches; 2l is left out because it reads as 21.)

**Why.** Two settings do more than their names say. An empty cell draws its parent evenly from all live cells that reach it, so a cell of radius 6 (136 places) is drawn almost four times as often as one of radius 3 (36). And a mutation of the radius leaves the limits as counts: birth from 25 of 96 becomes birth from 25 of 136, 18% instead of 26%. Both favour large radii. The kin distance counts a birth mutation twice when the width is fixed (`b0` and `b1` move together), a survival mutation once, and compares counts of neighbourhoods of different size.

**Meta-rule** `fair`, an integer in `[0, 7]`, default 0: the sum of the parts that are on. It joins the others in `setMeta`, `state().meta` and the address (`fair=`; left out means 0, and the page leaves out 0).

- **1, shares.** When a mutation changes the radius from `r` to `r'` (after its clamp to `[rlo, rhi]`), each of the four limits `x` becomes `floor((2·x·M(r') + M(r)) / (2·M(r)))`, its share rounded to the nearest count. Then the clamps and the fit as before.
- **2, parents.** A candidate of radius `r` weighs `v = floor(65536 / M(r))`. `t` is the sum of the weights of the candidates so far, this one included; candidate `k` becomes the parent iff `rnd(x, y, gen, k, 0) mod t < v`. So every live cell has the same weight over all the places it reaches. A challenger (2g) is picked the same way.
- **4, family.** `d(G, H)` leaves out `b1` when `bw > 0` and `s1` when `sw > 0`. When the radii differ, each limit `x` of `H` is first read in `G`'s size, `x' = floor((2·x·M(G.r) + M(H.r)) / (2·M(H.r)))`, and its difference to `G`'s limit is lessened by `e = floor((M(G.r) + M(H.r)) / (2·M(H.r)))`, down to 0 at least: the most that rounding there and back can add. The rest of `d` is as in 2b. So one mutation is one step, also one of the radius when part 1 is on. Two exceptions, where a new radius can cost up to 3 steps: a window of fixed width pressed against the top (`b1` or `s1` equal to `M`; the two widths are rounded separately), and `b0` held at its least value, 1.

With `fair = 0` this is phase 2i exactly.

## Phase 2o amendment, exact

Everything in phases 2 to 2n holds, with one more value of `prof`: **3, round**. It is the ring made evenly round. The ring of phase 2i answers more to diagonal stripes at `r` 3 and 5 and more to rows and columns at 6, so whole grids lock into straight stripes; these weights answer alike in every direction. How they were found: `tools/evo-round.py`.

**Weights.** For a count with radius `r`, an offset `(i, j)` inside radius `r` weighs the digit number `t(t + 1)/2 + u` (from 0) of the row for `r`, with `t` the larger and `u` the smaller of `|i|` and `|j|`; the digits are hexadecimal, and those left out at the end are 0. So the weights run through (0,0), (1,0), (1,1), (2,0), (2,1), (2,2), (3,0) and so on. Offsets outside the disc weigh 0, in a square world too. `S(r)` is again the sum of the weights, and the limits are read as shares of it as in phase 2i. Radius 1 differs from the other three values.

| r | weights |
|---|---|
| 1 | `0c5` |
| 2 | `02bdb` |
| 3 | `041b9f88` |
| 4 | `003469bcfdfd7` |
| 5 | `000443558fddef0cb7` |
| 6 | `000234654978cefdeff80cda` |
| 7 | `0000146543655bfabefeedeffd00cdc` |
| 8 | `000002344365449447bdecdeeed6cceed000bba` |
| 9 | `0000012355555555556bf78aefffffffffd0fffffa000fec8` |
| 10 | `00000001345554555555a6557dffbbdeffffefeeeff00feeeeb0000dda7` |

## Phase 2n amendment, exact

Everything in phases 2 to 2m holds, with two new meta-rules: a climate. In one part of the grid a birth counts its neighbours for more, in another for less, and the parts wander. What they do to a world: "A climate" under "Own experiments".

**Meta-rules** `clim`, an integer in `[0, 128]`, default 0 (no climate), the strength in 256ths; and `year`, an integer in `[0, 10 000 000]`, default 0 (the climate stands still), the generations it takes to go once around the grid. They join the others in `setMeta`, `state().meta` and the address (`clim=`, `year=`; left out means 0, and the page leaves out 0).

- `arch(u)` for `u` in `[0, 65536)`: `q = u mod 32768`, `v = floor(q·(32768 - q) / 8192)`; it is `v` for `u < 32768`, else `-v`. (A sine in whole numbers: 0 to 32768 and back, then the same below 0.)
- `t1 = floor((gen mod year)·65536 / year)`; `t2` the same with `floor(year·207 / 128)` in place of `year`. Both are 0 when `year` is 0. The two directions take different times, so the climate does not repeat after one `year`.
- For the cell in column `x` and row `y`: `a = (floor(65536·x / N) + t1) mod 65536`, `b = (floor(65536·y / N) - t2) mod 65536`, taken in `[0, 65536)`. `F(x, y) = 4096 + floor(clim·(arch(a) + arch(b)) / 4096)`. So there is one rich and one poor area, and `F / 4096` runs from `1 - clim/256` to `1 + clim/256`.
- **A birth** holds when `C' = floor((C·F(x, y) + 2048) / 4096)` lies in the birth window, instead of `C` (doubled and weighted, 2i). The same for the birth test of a challenger (2g). With `clim` 0, `C' = C`.

**Unchanged:** survival, air, age, the parent pick, every draw, sowing.

## Phase 2p amendment, exact

Everything in phases 2 to 2o holds, with one change to the climate and one new gene with its meta-rule. What headings do to a world: "Headings and a seeded climate" in the progress log.

**The climate starts from the seed.** Until now its rich spot began at the same place in every world. Now `o = rnd(0, 0, 0, 1, 1)`, and in the text of 2n `t1` becomes `(t1 + o mod 65536) mod 65536` and `t2` becomes `(t2 + floor(o / 65536)) mod 65536`. A world with a climate therefore no longer replays the cells it gave before this phase; one without is the same.

**Heading.** The genome gets a seventh gene `h`: 0 (none) or 1 to 8, an angle of `h - 1` eighths of a turn to the slope of the climate. It is written `,H3` after `W` and left out when 0, and is packed into bits 12 to 15 of `Z`: `Z = s0 + 4096·h`. **Meta-rule** `head`, an integer in `[0, 16]`, default 0: how far a heading reaches, in 16ths of the radius. With `head` 0 every `h` that comes from an address or a page call is set to 0, and all is as in 2o.

With `head > 0`:

- **The slope at a cell.** With `a` and `b` of 2n for that cell, but `t1` and `t2` taken at generation `gen - gen mod 32`, whatever `clim` is: `rise(u) = 16384 - (u mod 32768)` for `u < 32768`, else `(u mod 32768) - 16384`. `e = floor(atan2(rise(b), rise(a))·16/π + 32.5) mod 32`, and `e = 0` where both are 0 (`atan2` in double precision, no minus zero). So `e` counts 32nds of a turn from the direction of growing `x` toward growing `y`, and points to where the climate gets richer.
- **The place behind.** For a cell `p` and a genome `G` with `h > 0`: `φ = 2π·(e + 4·(h - 1)) / 32`, `u = head·r / 16`, and `behind(p, G) = p + (-near(cos φ·u), -near(sin φ·u))` on the torus, `near` rounding to the nearest whole number and halves away from 0. With `h = 0` it is `p`.
- **A birth**, and the birth test of a challenger, count around `behind(p, G)` instead of `p`: the cell in the middle there is left out, and `p` is a cell like any other. The climate's factor stays that of `p`. The parent pick is unchanged and still looks around `p`: without a candidate nothing is born.
- **Distance** `d(G, H)` (2b, 2m) gains the turn between the headings: 0 if they are equal, 1 if just one of them is 0, else the smaller way around the circle of eight.
- **Mutation:** the gene is `q mod 7`, `q` being the draw (called `h` in phase 2), in the order `(r, b0, b1, s0, s1, w, h)`. For the heading: from 0 it becomes `1 + (floor(q / 2^17) mod 8)`; otherwise it becomes 0 if `floor(q / 2^20) mod 16 = 0`, else it moves by the direction of phase 2 around the circle 1 to 8.

**Unchanged:** survival, air, age, the parent pick, every draw, sowing.

## Progress log

Each phase or session appends what it did, what it measured and what it decided, with the commit.

Folders under `live/` are scratch on one computer. Most were cleared on 2026-12-29 (kept: `sweep1` to `sweep4`, `timelapse`, `timelapse3`, `children`, `takeover`, `takeover-middle`, `rerun`, `record-113`, `world0`, `sweep3-check`, `death22`, `inversion`). The pictures of phases 2 to 2f and of sweep 1's strobes are no longer in `evo/notes`; commit `b528390` has them.

- Phase 1 (`22ac3b1`, `65f7ff8`): see the phase list above.
- Phase 2 (`1824493` spec; `fa8c80e`, `e725634`, `37baf2a`, `640983f` GPU world; `92f9adf`, `b33d125` CPU reference). Two sessions wrote the GPU world and the CPU reference independently from the text above; the reference never read `evo/evo.js`. They agree on alive and genome of every cell in every run: one genome (and then also equal to phase 1), two species at w −2, 0, 2, four mutating species with radii 1 to 10, radii growing past the seeded maximum, 96² and 100² grids, 150 to 200 generations each. `npm run evo-ref` (29 tests) passes. Speed at 512² on the Quadro: 7 700 / 1 200 / 380 generations a second at r = 1 / 5 / 10 (phase 1: 20 000 / 2 900 / 820); the parent scan and the 8-byte genome reads cost the difference.
  - Bosco dies out from a soup (0% by generation 1 000), so it cannot be a competitor. Most pairs tried sweep within 500 generations or freeze. The default pair is `R5,B31..45,S30..57` and `R3,B11..17,S8..18`.
  - Go/no-go (`tools/evo-census.mjs`, 512², patches at density 0.5, 10 000 generations, seeds 1 to 3, both species at the same `w`): at `w = 0` they coexist on all three seeds, the minority at 2 to 4% of cells and never below 1.8% in the second half; the grid stays about 33% alive with 44% of cells changing every 500 generations. At `w` = −2, −1, 1 and 2 one species is gone on every seed (R3 wins at −2; at the others the winner depends on the seed). So coexistence exists but is narrow.
  - Mutation (μ = 1e-4, `rhi` 6, 20 000 generations): with `w` held at 0, mutants appear (up to 7 genomes) and never reach 0.1% of cells. With `w` allowed in −1..1 or −2..2, mutants with `w = 1` spread from about generation 500, and by generation 1 500 the grid is frozen at 77% alive (21 to 24 genomes, 28% of cells mutant, no cell changing). Cause: kin is exact identity, so a one-notch mutant counts its parent's kind as foreign. With `w ≤ 0` that isolates it; with `w > 0` it raises the counts of every mixed area, and mixed areas jam into a dense still life. Neither is evolution.
  - Decision: phase 2b, kin by similarity, below. It keeps phase 2 as the case `kin = 0`.
- Phase 2b (`52b7af9` spec; `e8bbfca`, `f21d666`, `a70aca9` GPU; `641c796` reference). The two implementations agree on every cell at kin 0 to 3: four species with radii 1 to 10, w −2 to 2, up to 18 000 mutations and 695 genomes, 100², 160 generations; `npm run evo-ref` has 38 tests. kin 0 costs the same as phase 2; kin 2 costs 17 to 58% more per step.
  - Go/no-go (default pair, μ = 1e-4, `rhi` 6, 20 000 generations; kin 1, 2, 3 × w −1..1 on seeds 1 to 3 and w 0..0 on seed 1, 12 runs): mutants now take hold everywhere (74 to 91% of cells, 45 to 70 genomes), so kin did what it was for. But every run fills to 86 to 96% alive, and 10 of 12 freeze (under 0.1% of cells change per 1 000 generations) by generation 3 000 to 9 000; the other two change 0.1 to 0.2%. The leading genomes are the permissive ones: easier birth (`B28`, `B25` from `B31`) and wider survival (`S..60` from `S..57`).
  - Reading: selection now works, and it selects the rule that fills space. Nothing in the model makes a permissive rule costly, so evolution runs straight into the freeze. No kin or w setting changes that, so the go/no-go fails as phase 2b is defined. The next step is a counter-pressure, not a search over the current settings.
- Phase 2c (`ab893bc` spec; `bbd25f6`, `8de39fa`, `f11bac9` GPU; `96c49f7` reference). The implementations agree on alive, genome and the age of every live cell at L 0, 1, 5, 16 and 64 (kin 2, four mutating species, radii 1 to 10, 100², 160 to 220 generations, up to 36 000 mutations and 172 000 age deaths); `npm run evo-ref` has 54 tests. Lifespan costs nothing per step.
  - Runs (default pair, μ 1e-4, `rhi` 6, w −1..1, kin 2, seed 1, 20 000 generations, L = 8, 16, 32, 64, 128): no run freezes or dies, but every run fills: alive settles at `1 − 1/L` (88% at L 8 to 99.2% at L 128) and the mean age at about `(L − 1)/2`. After generation 5 000, 84 to 95% of deaths are of age, and the freed cell is mostly refilled the next generation. The grid is a clock: the "changing" share is age turnover, not activity.
  - The leaders drift to the most permissive corner the clamps allow: `R6` (the `rhi` cap), births from 1 (`B1..65`), survival from 0 (`S0..77`). A cell that survives alone and is born from one neighbour fills any gap. The leading genome changes often, but among near-equals holding 6 to 20% each: drift, not turnover of kinds.
  - Reading: lifespan removes freezing but does not make filling costly, because the genome still controls how easily its carrier occupies space and occupancy is all that is selected. Two of the go/no-go tests (freeze, leader change) pass trivially once L > 0, so phase 3's measures must not count age turnover as change or near-identical leaders as turnover. The go/no-go fails on "fills". What is missing is a cost that grows with a kind's own density and that the genome cannot evolve away.
  - Measured on that L 8 world at generation 20 000: a live cell has 151 of its 168 neighbours alive, only 31 of them near-kin; every cell is above its own `s1` counting all life and none counting near-kin. The fill is a mosaic of about 40 kinds stacked in one space, each sparse by its own count. Hence phase 2d counts all life.
- Phase 2d (`58b47c1` spec; `dbdfe05`, `eca1064`, `a2609ab` GPU; `614255c` reference). Kept short on purpose (exploring): one seed per setting, 10 000 generations. Air costs nothing per step.
  - Runs (default pair, μ 1e-4, `rhi` 6, w −1..1, kin 2, L 0): D 1: 64% alive, 27% of cells changed per 500 generations, one continent with round holes. D 2: 67%, 24%, islands and a holed continent. D 3: 59%, 38%, winding bands 10 to 20 cells wide, with small crosses in the gaps. D 3 with L 32 looks the same (cells die of air long before 32). 21 to 38 genomes.
  - Live at D 3, early on (generation 100 to 300): thick bodies hollow out into rings and membranes, as predicted; whether they split or move later is not yet looked at.
  - Air ends the fill. Selection is unchanged: the leaders are still at the permissive corner (`R6`, births from 1, survival from 0), so air shapes where life sits but does not make an easy-birth rule costly.
  - The strobe (seen live by the user): at D 1 and D 2, by generation 3 000, 55 to 62% of cells flip on every step, and the grid alternates 43/69% (D 1) and 48/72% (D 2) alive. Not at generation 300, and not at D 3 (1.9%). Mechanism: an easy-birth leader fills every hole in one step; the filled area has no air, so it dies in the next step; repeat. The census sampled even generations only, so it reported a steady 64% and missed it; phase 3 measures read consecutive steps.
  - Larger D and an "air on both axes" variant (exploration on patched copies outside the repo, one seed, 10 000 generations, measured on three consecutive steps; blink = cells flipping on both of the last two steps): with the current rule, D 3 and D 5 also end in the strobe (blink 72% and 54% by generation 10 000; at D 3 it was 1.9% at generation 3 000), while D 8 to 20 go back to the still fill (86 to 89% alive, under 0.3% of cells changing). Requiring air within D on both the row and the column (a variant, not in the spec) blinks more: 86% at D 3 and 79% at D 5, with alive steady near 50% (the grid inverts each step), and D 8 strobes between 92% and 14%. So wherever air bites, the strobe is where evolution ends up; the shape of the air test does not change that. The strobe needs a fix of its own (period 2 is a product of synchronous update plus easy birth).
- Phase 3 census (`b28c041`, `2f625ae`, `ebc75d2`): `__evo.census()` in the page, eight sparklines in the readout, logged by `tools/evo-census.mjs`; 70 to 100 ms at 512². Air D up to 20 (`f6c2eb7`, `b954082`).
- Phase 2e (`f639f76` spec; `ba32652`, `b5ee6bc`, `54d5beb` GPU; `cedd762`, `bbb6f72` reference). The implementations agree on every cell at P 128 (D 2, kin 2, L 16, mutation) and P 200 (four species), 100², 150 generations.
  - Runs (2d world, kin 2, L 0, one seed, 10 000 generations), census at the end:

    | run | alive | change | blink | structure | leader | looks like |
    |---|---|---|---|---|---|---|
    | D 3, P 128 | 65% | 0.1% | 0.1% | 0.95 | `R4,B31..45,S30..57,W0` | a fine frozen maze of short walls; 16 genomes left |
    | D 3, P 200 | 83% | 9.9% | 15% | 1.00 | `R6,B11..76,S10..72,W0` | even speckle |
    | D 3, P 240 | 79% | 7.6% | 30% | 0.96 | `R6,B1..60,S10..72,W0` | speckle with dark patches |
    | D 1, P 200 | 73% | 12.8% | 29% | 0.99 | `R5,B22..66,S27..69,W1` | even speckle |

  - The strobe is gone (alive and its two-step mean within 1 to 2 points), but so are the bands and bodies of 2d: below P 256 the grid freezes (P 128) or boils as noise (structure 0.96 to 1.00, as compressible as random cells). Leaders at P 200 and above are still wide-birth, wide-survival rules. Blink below P 256 is chance flicker, not lockstep. `kinds` reads 1 at kin 2 because single-link chains every mutant line into one kind; the measure needs a stricter link.
  - Reading after 2b to 2e: each mechanism fixed one symptom (isolation, freezing, filling, strobing) and the next symptom appeared, because the underlying selection is unchanged: a cell is won only by being born into it, so the fastest filler wins every time. Nothing ever takes an occupied cell, so holding ground is never tested.
- Phase 2f (`3185916`, `e276ae5` spec; `0e87c01`, `96283cb`, `1694713` GPU; `d00abd6` reference). Agree on every cell at bw 31, sw 55 (kin 2, D 3, mutation, radii 3 to 10) and bw 60, sw 0 (four species), 100², 150 generations. Both implementations fit only newborns that mutate; a newborn that does not mutate copies its parent, fitted or not (as with the other clamps). The census now groups kinds by founder (every member within `max(kin, 1)` of the kind's most common genome).
  - Runs (default pair at bw 31, sw 55, kin 2, L 0, one seed, 10 000 generations): D 0 freezes into a striped labyrinth at 77% by generation 1 000, the starting genome leading. D 3 holds 79 to 81%, change rising from 2 to 9%, no strobe; leaders `R6` with both windows moved down (`B13..33,S15..51`). D 3 at P 200 holds 78%, change 10%, 45 genomes in 22 kinds; leaders moved up (`R5,B43..57,S39..64,W1`); a speckled field with round rimmed holes. Structure 0.93 to 0.99.
  - Reading: with widths fixed, selection moves the windows (down at P 256, up at P 200) instead of widening them, and diversity is up (22 kinds against 1). The grid is still dense and close to noise. Each run so far has been one hand-picked point in a space of now nine meta-rules (μ, rhi, w range, kin, L, D, P, bw, sw); the census can score runs, so further hand-tuning is slower than sampling.
- Phases 4 and 5, sweep 1 (`2c3e270` spec; `8bfb00c` runner; `cb85f69` notes). 200 runs (sweep seed 1, runs 0 to 199, 256², 20 000 generations, `live/sweep1/`), about 18 s a run, census 2.5%. 79 score above 0, 9 died.
  - The score's top ten are all period-2 strobes (blink 29 to 84% in the second half, all at P 256): run 84 alternates 17% and 97% alive, its two-step mean passes the alive gate, and a regular strobe counts as structured. No gate reads blink. Screenshots `evo/notes/sweep1-{1-run84,2-run187,3-run145}.png`.
  - Re-ranked offline with a sixth gate (1 at blink 10% or less, 0 at 30% or more): 54 runs still score above 0. The top three:

    | run | score | blink | alive | change | structure | kindsEff | meta-rules | leader at 20 000 |
    |---|---|---|---|---|---|---|---|---|
    | 134 | 0.59 | 2.8% | 62% | 5.6% | 0.80 | 3.6 | rhi 7, w −2..−1, kin 2, L 40, D 0, P 225, bw 47 | `R5,B40..62,S21..78,W-1` |
    | 199 | 0.50 | 0.3% | 62% | 2.1% | 0.92 | 5.1 | rhi 3, w −2..−2, kin 2, L 108, D 8, bw 36 | `R3,B10..16,S0..31,W-2` |
    | 62 | 0.47 | 1.9% | 57% | 5.5% | 0.90 | 3.8 | rhi 6, w −2..−2, kin 4, L 77, D 0, P 147, bw 30 | `R6,B34..53,S7..74,W-2` |

    They are territories of different kinds, each with a striped interior, with clear borders (`evo/notes/sweep1-noblink-top3.png`). Run 134 has the lowest structure of any run so far (0.80).
  - Scatters (mean score per bin, strobes included): D is the strongest (D 0 0.03, D 1 to 2 0.22, D 6 to 8 0.06); P 256 0.15 against 0.02 to 0.06 below it (noise); kin 0 0.06, kin 1 to 2 0.13; any lifespan 0.12 against 0.07 at L 0; whi 2 best (strobes); sw, μ, rhi, wlo flat.
  - Reading: the first runs that are neither full, frozen, noise nor strobe share two things: foreign neighbours count against (w −2 or −1, so a border between kinds is hostile ground) and the birth window has a fixed width. Both had been tried only one at a time in phases 2 and 2f. Air and P below 256 are not needed for them (134 and 62 have D 0). The next step is a blink gate in the score, then a sweep around these three.
- Two-step test (sweep 1, offline and replays; no code change). Every census step is even (census every 1 000), so `alive` is the even phase and `2·aliveMean − alive` the odd one. With the alive gate taken on each phase and the worse one kept, the global strobes drop out (runs 84, 187, 155, 70 swing between about 20% and 85 to 96%): 74 runs score above 0 instead of 79. The local strobes stay on top (145, 40, 154, 113, 147, 1 hold 56 to 70% in both phases).
  - Replays of eight runs to 20 000 (alive matches the sweep exactly) with maps of T, NOT T+1, the cells changed from T to T+2, and blink: `evo/notes/sweep1-twostep.jpg`. In the local strobes NOT T+1 looks like T: 66 to 77% of cells flip each step and the odd step is close to the negative of the even one, as in B0 rules. The leaders are born on almost any count (`B1..`, `B4..`) and these runs have air (D 1 to 3): a filled interior suffocates, the emptied interior is reborn at once.
  - Seen at even steps only, four are structured worlds that move slowly: 113 a labyrinth of worms (`R8`, structure 0.65), 1 continents beside a lattice of crosses (0.65), 40 a blocky diamond maze (0.70), 154 blocky speckle (0.75). From T to T+2, 6 to 14% of cells change, mostly in patches; T+200 shows small shifts. 145 and 147 look like noise in both views. This structure (0.65 to 0.75) is lower than in the blink-free best (134, 199, 62: 0.80 to 0.92).
  - Reading: a local strobe is a two-step automaton (F∘F) shown with its odd frames inverted. Whether to count it is a choice about the world, not a measurement: score it on even steps (alive per phase, as above) or penalize blink.
- Score v2 (`0864aa1` spec, `35d6eeb` code: `change2`, alive per phase, `two-step` label, `--rescore`, two-step view). Sweep 1 rescored: 74 of 200 above 0, 78 two-step; top 145, 40, 154, 113, 147 (all two-step), then 134. Screenshot `evo/notes/twostep-view-run113.png`.
- Sweep 2 (sweep seed 2, same sampling as sweep 1, score v2 with `change2` stored; `0933438` runner, `df72c2a` notes). 66 of 200 above 0, 64 two-step (31 of them above 0), 8 died. Checked from `runs.jsonl`:

    | run | score | label | alive (even/odd) | blink | change2 | structure | kindsEff | leader |
    |---|---|---|---|---|---|---|---|---|
    | 45 | 1.00 | | 59/58% | 2.7% | 17% | 0.81 | 8.9 | `R8,B76..100,S64..119,W1` |
    | 101 | 1.00 | | 52/52% | 4.0% | 22% | 0.76 | 39 | `R8,B70..91,S26..143,W1` |
    | 126 | 0.95 | | 61/61% | 3.1% | 16% | 0.70 | 17 | `R5,B46..58,S21..75,W1` |
    | 38 | 0.86 | two-step | 64/42% | 86% | 7% | 0.46 | 9.6 | `R5,B1..36,S0..22,W0` |
    | 176 | 0.63 | | 66/66% | 7.1% | 19% | 0.85 | 4.1 | `R6,B21..33,S10..62,W0` |

  - The best three are blink-free and new in look (`evo/notes/sweep2-blinkfree-top3.png`): 45 is islands in empty space with rimmed borders and patterned interiors; 101 and 126 are continents with round holes, speckled interiors. All three have air (D 4 to 7), a short lifespan (L 10 to 25), a fixed narrow birth width (bw 19 to 27) and `w` from −1 up to 1 or 2; their leaders have `W1`. Two-step top three: `evo/notes/sweep2-twostep-top3.png` (38, 54, 1 in the two-step view).
  - Run 38 is half a global strobe (64% on even steps, 42% on odd), which the per-phase alive gate lets through; a gate on the gap between the phases would remove it (not added).
  - Scatters (GPU session's reading, not re-derived): bw 10 to 29 is the clearest (0.12, against 0.04 free and 0.02 at 30 to 54); D 0 fills (0.02); L 8 to 31 helps (0.11); kin 0 is poor; wlo −1 beats −2, the reverse of sweep 1's blink-free picture. Turnover is now the gate most often at 0.
- Inversion, self-recovery of run 134 (branch `claude/evo-inversion-5af34f`, `tools/evo-invert.mjs`, not merged here; `evo/notes/inversion-targets.md` there holds the mechanism-first target list). Can the meta-rules be found back from one image of a run whose meta-rules are known? The loss compares hand-made statistics of the even-step state at generation 20 000 (density, power spectrum by radius and by angle, kinds and borders between them, bodies), scaled by 24 random calibration worlds; a run that dies, freezes (change2 under 2%) or fills is rejected (flat 50). An evaluation is the mean over two seeds (A, B); C and D are held out.
  - Attempt 1 (other statistics, one seed) found a frozen one-kind world that scored better than the truth: the loss was wrong, and the pilot rule in the global instructions came from it.
  - Attempt 2 (`ea99f7c`, `evo/notes/invert134b/` there). The loss works: the truth scores 1.07 at A B and 3.17 at C D, the search's best 5.32 and 31.5 (at D it fills). Re-derived from `evals.jsonl`, `scan.jsonl`, `confirm.json`. Rendered here at all four seeds (`evo/notes/invert134b-truth-vs-best.jpg`, numbers reproduced exactly), the truth is the same kind of world as the target every time (striped territories of several kinds with rims, fewer kinds at D, 4.93); the best is close only at A and differs at B, C, D. The eye and the loss agree.
  - The search (CMA-ES, 120 evaluations from the centre of the box) did not reach the truth. Best at evaluation 48: μ 1.0e-5 (box edge), rhi 7, w −1..0, kin 3, L 60, D 5, P 214, bw off, sw 93, against the truth μ 3.9e-5, rhi 7, w −2..−1, kin 2, L 40, D 0, P 225, bw 47, sw off. Air and a fixed survival width stand in for the fixed birth width. 32 of 120 evaluations had bw on (best 9.31), 3 had w −2..−1 (best 9.24); 54 had a rejected seed. The truth sits in a pocket bordered by rejected regions (bw off or w one step higher fills the grid), where the flat 50 gives the search no direction.
  - One-axis scan from the truth at A B (one seed pair per point). Clearly worse than 6.34 (twice the truth's worse pair) on both sides: w and sw. On one side: kin (0), L (off, 128), bw (off; 21 borderline), P (153), μ (1.6e-5, almost all from seed B: 34.9 against 3.4 at A). Flat: rhi (6 and 8 give cells identical to 7, so no cell reached radius 7; inferred, not checked) and D (3 and 7 score 2.4 and 4.0). Off-truth points vary strongly between seeds (P 153: 27.9 and 7.2), and several one-step moves (D 3, P 256, kin 4, μ 1e-4) score 2.3 to 2.7, below the truth's own C D loss: one image pins the qualitative choices (foreign neighbours hostile, birth width fixed, lifespan on, kin above 0, no sw), not their values.
  - Not verified: the scales include calibration world c34, which the 2% frozen filter would now reject; the border statistic has no independent check; the noise of off-truth points was not measured.
  - Next attempt (from the report): a soft loss plus a penalty that grows past the filters instead of the flat 50, several restarts (or starts from the best scan points), and a μ box that reaches below 1e-5.
  - Attempt 3 (code `0c1c3b1` on that branch; `live/invert134c/` there). A rejected run scores soft + 10 + 100 × distance past the filters; 3 CMA-ES restarts × 48 evaluations from random starts that use nothing from the truth (starting from scan points was ruled out: the scan is centred on the truth); μ box from 1e-6; norms over 23 calibration worlds (c34 dropped). The truth now scores 1.49 at A B and 4.10 at C D; the attempt-2 best 6.12 and 24.2, the attempt-1 best above 130. The pilot's gate compared the old best at A B with the truth at C D and printed FAIL (margin 2.0 against a spread of 2.6); at the same seeds, which is what the search compares, the truth wins clearly, and I let it run. The penalty orders the known rejected points (wlo −1, wlo 0, bw off, L off) above the truth, Spearman 0.98 between distance past and score. Search 1 h 15 min.
  - Result, re-derived from `evals.jsonl` and `confirm.json`: best (restart 1, evaluation 78) μ 4.8e-5, rhi 4, w −1..−1, kin 3, L 26, D 4, P 256, bw 57, sw off, against the truth μ 3.9e-5, rhi 7, w −2..−1, kin 2, L 40, D 0, P 225, bw 47, sw off. It scores 4.20 at A B (truth 1.49) and 5.05 at C D (truth 4.10); per seed 4.5, 3.9, 3.8, 6.3 against the truth's 1.6, 1.3, 1.6, 6.6. Every qualitative choice the scan pins came out right: birth width fixed, no survival width, lifespan on, kin above 0, foreign neighbours hostile (w −1 instead of −2..−1). The misses are on axes the scan found weak or flat: radius and air. But restart 0's best, μ 2.9e-4, rhi 5, w −1..0, kin 2, L off, D 3, P 192, bw 51, sw 103, scores 4.59, within noise of 4.20, and has lifespan off and a fixed survival width. At the held-out seeds it scores 11.9 (A to D: 6.5, 2.7, 19.1, 4.6; at C it is 84% alive), against 5.05 for the overall best, and by eye (`evo/notes/invert134c-restart0.jpg`) its striped territories float in a dense speckled matrix instead of meeting at rims, and C nearly fills. The held-out seeds settle the tie: lifespan on, no survival width. Restart 2 ended at 8.02. 119 of 144 evaluations had bw on (attempt 2: 32), 13 had wlo −2, 55 had a rejected seed.
  - By eye (`evo/notes/invert134c-truth-vs-best.jpg`: target, truth at A to D, best at A to D), the best shares the layout at all four seeds (territories of several kinds with rims and striped interiors) but not the texture: the truth's territories are a few large fields of long, straight, parallel stripes; the best's stripes are finer, shorter and broken into mazes, with many round black holes (air, D 4) and many small bodies. Side by side they are different worlds. The loss separates them mainly by the radial part (0.6 to 0.9 against the truth's 0.1 to 0.3) and the structure penalty (0.56 to 0.84 against 0 to 0.12); the angle and kinds parts vary as much between the truth's own seeds (angle 0.71 to 4.41) as between truth and best. At A B the truth wins by 2.70, about its own spread between seed pairs (2.61); at C D by 0.95, below it; at seed D alone the best scores lower (6.28 against 6.56).
  - Reading (corrected after the inversion session's report; my first reading called the best the target's kind of world): self-recovery is partial. A blind search now reaches the right layout and the right broad choices (birth width fixed, no survival width, lifespan on, kin above 0, foreign neighbours hostile), but not the texture, and the loss can no longer tell this near miss from the truth reliably: it lacks terms for stripe length and holes. The truth's w range (−2..−1) came up in 3 of 144 evaluations, and no restart converged (σ 0.17 to 0.24 after 6 generations). The restarts' bests can tie at the search seeds and differ in kind; scoring each at held-out seeds tells them apart. For outside targets this means: read the broad choices, with the spread over restarts as the error bar, and do not trust texture until the loss has a stripe-length (or orientation-coherence) term and a hole count that pass a noise check against this best.
  - Texture terms (inversion branch `40a59c8`, `tools/evo-texture.py`, offline on the saved bitmaps): structure-tensor coherence (independent of stripe direction) and stripe run length along the local direction separate the truth from the attempt-3 best at every seed; with them the full loss passes at both pairs (margins 4.95 and 3.17 against a spread of 2.90; the truth lower at 4 of 4 seeds). Hole count and hole size failed and were dropped. Coherence re-implemented independently here: same ordering at every seed (target 0.28, truth 0.28 to 0.38, attempt-3 best 0.15 to 0.21). The terms were chosen after seeing these images, so a pass on run 134 proves little; version 4 of the loss is to be tested on a target it was not designed on.
  - Held-out target, first pick rejected: sweep 2 run 45 (islands in empty space). Its alive is 0.56 to 0.70 for most of the run and 0.25 at generation 20 000, so the islands image is a momentary crash at the snapshot; its meta-rules at seeds A to D give a nearly full grid, and the truth scores worse than all 23 calibration worlds (30.8 and 26.0). The noise check stopped it before any search. A target must be typical of its own run (second-half series checked) and of its meta-rules (truth at other seeds checked by eye). Next pick: sweep 2 run 126 (holed continents; alive 0.55 to 0.66, structure 0.62 to 0.75, kindsEff 15 to 19 from 10 000 on).
  - Held-out target run 126 (holed continents), loss version 5 (inversion branch `455a920`, `live/invert126-v5/` there): an evaluation is the median over seeds A, B, C, because the truth fills at seed B (decided after seeing B; generic, not tuned to the target); D, E, F are held out. Noise check passed against two hand-picked wrong worlds: truth 3.13 at A B C and 3.54 at D E F (holed continents at 5 of 6 seeds), run-134 truth 23.3 and 25.2, calibration c20 7.3 and 62.0. Search 3 restarts × 48 from random starts, 2 h.
  - Result, re-derived from `evals.jsonl` (144 evaluations, 70 with a rejected seed: full 106, frozen 98, dead 4 seed-runs) and `confirm.json`: restart 0's best (evaluation 5) μ 4.6e-4, rhi 5, w −1..1, kin 0, L off, D 2, bw 61, sw 103 scores 3.58 at A B C and 2.44 at D E F; restart 1's (evaluation 87, the overall best) μ 1.2e-4, rhi 4, w −1..1, kin 3, L 10, D 1, bw off scores 2.94 and 47.8 (it strobes and fills at C, D, F); restart 2's μ 9.7e-6, rhi 6, w 0..1, kin 3, L 18, D 4, bw 63, sw 70 scores 5.46 and 6.98. The truth: μ 2.8e-4, rhi 7, w −1..2, kin 1, L 15, D 7, P 256, bw 27, sw off. Two evaluations of 144 scored below the truth at A B C, 16 had its w range, 19 had D 6 or more.
  - By eye (`evo/notes/invert126-restarts.jpg`: target and truth at A to F, then each restart's best), none is the target's kind of world. Restart 0 is a labyrinth of winding dark channels with ring-shaped loops, restart 1 green blotchy networks (a strobe at three seeds), restart 2 a speckled continent with a few small holes, the nearest by eye and the worst by score. The target is a speckled continent with large, smooth, round holes. Restart 0 scores below the truth at the held-out seeds (2.44 against 3.54), so the loss prefers a clearly wrong world: the noise check passed only because its two wrong worlds were easy. The texture terms do not help here (restart 0 0.01 to 0.02 at A B, the truth 0.48 at A).
  - What the loss misses is the size of the empty regions: the bodies group measures live bodies only. Offline on the saved bitmaps (granulometry: the share of dead cells covered by an opening with a disk of radius 8, on the torus): target 0.46, truth 0.19 to 0.61 at the five seeds where it does not fill; every wrong world 0.085 or less (restart 0 at most 0.03, restart 1 0.03, restart 2 0.05, c20 0.08, run-134 truth 0). The same measure for live cells at radius 8 separates c20 (0.45 to 0.50) from the truth (0 to 0.03). On run 134 the radius-2 live share is lower for the attempt-3 best (0.31 to 0.41) than for the truth (0.49 to 0.71). Chosen after seeing the failure, but it is the standard pattern spectrum of both phases, not a feature of this target.
  - Reading: blind recovery of run 126 failed, and the failure is in the loss, not only the search. Rule for the next version: the noise check takes the previous search's wrong bests (here restarts 0 to 2, and attempt 3's best on run 134) as wrong worlds, not only hand-picked ones.
  - Loss version 6 (inversion branch, `live/invert126-v6/` and `live/invert134-v6/` there): a seventh group, the granulometry above (dead then live opening shares at radii 1, 2, 4, 8), scaled like the others over the 23 calibration worlds. The noise check now takes the previous searches' bests as wrong worlds. It fails. Run 126: the truth scores 9.15 at A B C and 4.96 at D E F (spread 4.19); the v5 bests 10.5, 9.9 and 12.3 at A B C, margins 0.8 to 3.2. Run 134: attempt 3's restart 0 at D E F, margin 0.71 against a spread of 3.88. Cause, predicted offline by the inversion session before the GPU run: at radius 8 the calibration median and IQR are 0, so the scale sits at its floor and every difference over 0.1 hits the cap, for the truth (gran 7.04 at A) as much as for the wrong worlds. Offline here, a log10(share + 0.01) transform under the same scaling still fails on run 126 (margins 2.0, 2.4, 2.5 at A B C against a spread of 2.76) and on run 134's restart 0 at D E F (0.91 against 3.33). The truth's own hole size varies too much between seeds (dead share at radius 8 from 0.19 to 0.61), so one image of run 126 pins it loosely.
  - Reading: three versions of hand-made terms, each added after a failure, each pass the case they were built on and fail the next. The hand-made loss reads layout and broad choices; it does not rank near misses reliably. Stopped here for the user's decision: accept that limit and read only broad choices on outside targets, or try learned image features (no torch in the base Python here; an existing conda env has torch with CUDA but not transformers or open_clip, and a CLIP checkpoint is in the local Hugging Face cache, so it needs at least a package install).
  - Learned features, offline (`tools/evo-clipcheck.py`, 17 s for everything; CLIP ViT-B/32 laion2B from the local Hugging Face cache, run through `transformers` in a venv `../.venv-feat` on top of an existing conda torch). Fixed before the run: each image resized to 224 and averaged over the 8 symmetries of the square; `emb` is the pooled final embedding, `tex` the mean and standard deviation of the patch tokens at layers 3, 6 and 9 (a texture descriptor); distance to the target is 1 − cosine. Same gate as the noise check: the truth's median at A B C and at D E F must beat each wrong world's by more than the truth's own spread between the sets. `tex` on the display renders passes every wrong world on both runs: on run 126 the three v5 bests, c13, c20 and the run-134 truth (margins 0.031 to 0.115 against a spread of 0.010); on run 134 attempt 3's two restart bests, attempt 2's best and the run-126 truth (0.009 to 0.136 against 0.005). The truth is nearer the target than all 49 calibration worlds at seed A. `tex` on the alive bitmaps (the view that carries over to outside images, which have no genome colours) passes all but two, both narrowly: run 126's restart 2 at A B C (0.008 against 0.010; the truth nearer at 5 of 6 seeds) and run 134's attempt-3 restart 0 at D E F (0.009 against 0.011; the truth nearer at 6 of 6). `emb` is weaker (3 fails on run 126 alive, 3 on run 134 display). Hand-made v5 and v6 let restart 0 of run 126 beat the truth; `tex` puts it clearly behind in both views.
  - Loss version 7 (inversion branch `b7c9968`, `CLIP=1`; `live/invert126-v7/` there): 100 × the CLIP `tex` distance of the alive bitmap plus the filter penalties; the hand-made groups are logged only. The pilot reproduced the offline distances to the fifth decimal. Short search on run 126: 2 restarts × 18 evaluations, population 6, median over A B C, 35 min. The truth scores 2.78 at A B C (1.75 at D E F). Re-derived from `evals.jsonl` and `confirm.json`: restart 0's best (evaluation 9) μ 1.0e-3 (box edge), rhi 5, w −1..1, kin 1, L off, D 5, P 256, bw 30, sw 48 scores 2.83 at A B C (2.83, 3.36, 2.01) and 9.11 at D E F (frozen at D, 2.16 at E, 9.11 at F). Restart 1's best (evaluation 23) μ 2.0e-4, rhi 5, w 0..1, kin 1, L off, D 3, bw 61, sw 113 scores 4.13 and 3.86. No evaluation scored below the truth; 24 of 36 had a rejected seed.
  - By eye (`evo/notes/invert126-v7-restarts.jpg`): restart 0's best is the target's kind of world at A, B, C and E (a speckled continent with large round holes, with a faint woven texture inside that the target lacks); at D it freezes into a diagonal maze and at F it becomes rings in empty space. Restart 1's best is a blotchy green field without large holes, and scores worse. The loss and the eye agree: the best looks right where it scores well and wrong where it scores badly; it is the first search best that looks like the target at most seeds. The settings are not recovered (3 of 10 axes equal: wlo, kin, P), and restart 0's world is less stable across seeds than the truth (which fills only at B). One image of run 126 pins the kind of world, not the settings that make it.
  - Same short v7 search on run 134 (inversion branch `0185930`, `live/invert134-v7/` there; re-derived from `evals.jsonl` and `score.jsonl`): the truth scores 1.64 at A B C and 2.71 at D E F; restart 0's best (evaluation 9) μ 1.0e-3 (box edge), rhi 6, w −1..0, kin 1, L off, D 5, bw 49, sw 86 scores 6.57 and 5.77; restart 1's best (evaluation 25) μ 3.1e-4, rhi 5, w −1..−1, kin 2, L 70, D 3, bw off scores 7.52 and 7.57. 22 of 36 evaluations had a rejected seed. By eye (`evo/notes/invert134-v7-restarts.jpg`) neither is the target's kind: restart 0 is a field of short dashes without territories, restart 1 speckled fields or thick-band labyrinths depending on the seed. The loss separates the truth from both by a factor of 3 to 4 at both sets and agrees with the eye; 36 evaluations did not reach the truth's region (attempt 3's 144 did reach its layout). So with this loss the limit on run 134 is the search budget, on run 126 the identifiability of the settings.
  - Probe for a later attempt (not applied): scoring frozen worlds by how long they have been still orders them by generation of freezing (L off at seed A still from 4 000, the attempt-1 best from 1 000 to 2 000); a period-2 freeze with change2 0 is missed by the stillness check (not checked).
- Review of sweeps 1 and 2 (2026-12-22, offline from the stored `runs.jsonl`, no new runs). Inversion is on ice by the user's decision; resume from loss v7 (`CLIP=1`) on `claude/evo-inversion-5af34f`, the Sahel search was stopped 10 minutes in and has no result.
  - The `two-step` label (blink ≥ 10%) is mostly wrong. In sweep 2, 53 of the 64 labelled runs are not period 2: as many cells differ after two steps as flip in one (median ratio 0.9), so they boil or flicker by chance. 11 have a ratio under 0.5. Label by that ratio, not by blink. Sweep 1 has no `change2`; its picks were checked by image (113, 1, 40, 154 are real).
  - A narrow fixed birth window already prevents the strobe. Surviving runs with blink ≥ 40%, both sweeps: bw free 24 of 128, bw 10 to 29 0 of 63, bw 30 to 54 1 of 95, bw 55 up 15 of 97.
  - Steady worlds (blink < 10%, 5 to 80% alive, change ≥ 1%, structure < 0.93, kindsEff ≥ 2, second half): 18 of 400. bw 10 to 29 gives 9 of 76, bw free 2 of 128; kin 0 1 of 77. Twelve of them: `evo/notes/steady-12.jpg`.
  - In the real two-step picks of sweep 1 with bw free the leader's birth window widens during the run (run 113: 33 to 120 counts of 288; run 1: 78 to 98 of 120): the same drift to the permissive corner as in 2b to 2e, with air making the pattern.
  - The score misleads at the top: 1.00 went to run 45, whose last frame is a crash, and to run 101, whose 39 kinds are one-notch variants (kin 0). All judgement so far is from still frames and at most 20 000 generations, against the 50 000 in the goal.

- 2026-12-22, phase 2g and time-lapses. `tools/evo-timelapse.mjs` replays sweep worlds to video, with the census along the way. Eight worlds to 100 000 generations (`live/timelapse/`); the user ranked them from least to most lively: 126 (devolved into noise), 101 (too fast), 5 (too noisy), 134 and 62, 133 and 199, 113 (green worms, two-step view). The sweep score puts 101 and 126 on top (rank correlation with the user -0.4); less change goes with a higher place (-0.66, eight worlds). World 126 turned to noise only after generation 20 000, so sweeps of that length miss it. World 113 to 300 000 keeps its worms: they drift, few new genomes appear.
  - Takeover (2g) built; the GPU agrees with the CPU reference on five worlds, and K 0 replays run 134 of sweep 1 to generation 20 000. One seed each, 100 000 generations, K 0 against K 256 (`evo/notes/phase2g-takeover.jpg`, `live/takeover/`), means over the second half:

    | world | kindsEff | novelty | change2 | what it looks like with K 256 |
    |---|---|---|---|---|
    | 133 | 7.4 → 2.4 | 3.0 → 4.0 | 0.125 → 0.098 | one kind fills most of the grid, then another invades; calmer than without |
    | 134 | 3.2 → 1.6 | 3.5 → 4.0 | 0.058 → 0.050 | the same: repeated replacement, still going at the end |
    | 199 | 6.0 → 2.4 | 4.7 → 0.7 | 0.028 → 0.042 | sinks into one speckled mass |
    | 113 | 13.7 → 5.4 | 1.3 → 0.8 | 0.053 → 0.206 | no lasting worms, but stripes that spread over most of the grid, dissolve into noise and come back, to the end (`evo/notes/phase2g-113-boom-bust.png`) |

  - Reading: takeover turns coexistence into succession. It lowers the number of kinds in all four, keeps renewal going in 133 and 134, harms 199, and turns 113 from a settled pattern into a boom and bust. Clumping there (spread of the alive share in 5 × 5 squares over that of the same cells shuffled, 1 = noise) swings between about 1.1 and 3.3 every few thousand generations, and wider after 60 000; without takeover it sits at 3.9 from 25 000 on. The six frames first looked at missed every peak; the user saw it on the video. No world is held by one kind for good. K 16 was only run to 10 000, where it looked much like K 0. One seed per case, so differences of this size in one world may be chance; the drop in kinds is the same in all four.
  - The user on the videos: 133 and 134 definitely more alive with takeover; 113 unsure, but structure keeps reappearing out of the noise until the end. Takeover stays.
  - Middle strengths, 133 and 134, same seed, 100 000 generations (`live/takeover-middle/`, `evo/notes/phase2g-{133,134}-strengths.jpg`), second half; "monopoly" is the number of the 20 censuses with kindsEff under 1.3:

    | world | K | kindsEff | novelty | monopoly |
    |---|---|---|---|---|
    | 133 | 0 / 64 / 128 / 256 | 7.4 / 3.1 / 2.6 / 2.4 | 3.0 / 2.5 / 3.7 / 4.0 | 0 / 1 / 1 / 3 |
    | 134 | 0 / 64 / 128 / 256 | 3.2 / 3.7 / 2.6 / 1.6 | 3.5 / 7.5 / 6.1 / 4.0 | 0 / 0 / 3 / 8 |

    K 64 keeps the most kinds of the three strengths in both. In 134 it has as many kinds as without takeover and twice the novelty. In 133 every strength costs about half the kinds. One seed each.
  - What drives the boom and bust of 113 at K 256. `tools/evo-record.mjs` stores every cell's genome along a run (`live/record-113/`), `tools/evo-branch.mjs` continues from a stored generation under changed conditions (random starting ages, so branches are compared with each other). Clumping: 1 is noise. Picture: `evo/notes/phase2g-113-causes.png`.
    - Before generation 10 000 the rounds follow the radius: a kind of radius 6, then 7, then 8 brings structure back, and its descendants' birth limit b1 then rises and fills the gaps. After that the radius stays at the cap of 8 and the cycle goes on without it.
    - Each of five leading genomes alone makes a clear pattern (3.7 to 4.4) within 100 generations, from a striped start or a noisy one. No kind makes noise by itself.
    - K 0 from the same states: a fixed pattern at 3.4 to 4.0 within 400 generations (two starts). mu 0 with K 256: no deep collapse from one start (2.6 to 3.0), shallower dips (1.8) from the other. Everything on: 1.2 to 3.2, the cycle continues.
    - mu 0 with the leading 5 or 10 genomes of a noisy moment: patches of stripes and of noise side by side, trading ground (10 kinds: 1.7 to 2.8 after the start). With the leading 2 or 3: no noise phase after the start. Where the mix loses kinds until 2 or 3 are left, stripes take the whole grid.
    - Refuted: kinds with a low survival limit (s0 < 105) as the trigger. Their share rises 50 to 100 generations before clumping falls (-0.67), but giving all of them a strict genome just before four natural collapses did not prevent any, and three of the four then stayed at noise; the same swap on random other cells did less. They seem to help recovery.
    - Not found: what sets off a given collapse. The effective number of genomes does not predict it in the recording (correlation -0.11).
- 2026-12-23, search with takeover (sweep 3). `tools/evo-search.mjs`, 40 worlds at 256², 40 000 generations, 46 minutes (`live/sweep3/`): even runs vary one of worlds 113, 134, 133, 199, 62 with a new seed, odd runs are fresh draws; K is 32, 64, 128 or 256 in all.
  - Score (`lively()` in `tools/evo-measure.mjs`): structure x calm x renewal. Set by hand on the user's ranking of eight worlds, so it is a filter, not a verdict. On those eight it puts 126, 101 and 5 at the bottom and 113 on top, and 134 and 62 above 133 and 199, where the user has them the other way round. It scores 113 at K 256 zero; `returns` counts recoveries from noise separately. Clumping misses stripes one or two cells wide, so `order` (how well a cell is foretold by its neighbours) was added.
  - Variations did far better than fresh draws: of the runs picked by eye, only 31 is fresh. Five of the 20 fresh ones stopped at 10 000 (full, frozen or noise), one of the 20 variations did.
  - Time-lapses to 100 000 of runs 32, 26, 22, 28, 31, 30, 18, 14 in the two-step view (`live/timelapse3/`, `evo/notes/sweep3-timelapse.jpg`), all equal to the search runs at 40 000. Second half: 26, 28, 30 and 18 have a different leading genome in 15 to 20 of 20 censuses, with patterned territories to the end. 31 is a lasting mosaic: a purple kind against a mixed pink and yellow front, no new kinds. 14 settles into a labyrinth, like 113 without takeover. Blink is at most 3% except in 14 (69%).
  - Luck check (`live/sweep3-check/`, 40 000 generations): score of the run / other seeds / same seed at K 0.

    | run | score | other seeds | K 0 | |
    |---|---|---|---|---|
    | 32 | 0.93 | 0.23, 0.20 | 0.08 | the top score is luck: the other seeds and K 0 freeze |
    | 26 | 0.62 | 0.51 | 0.48 | holds up; lively without takeover too |
    | 22 | 0.61 | 0.66 | 0.43 | holds up; lively without takeover too |
    | 28 | 0.43 | 0.48 | 0.10 | holds up; without takeover it flickers |
    | 31 | 0.21 | 0.22 | 0.40 | the mosaic holds up; at K 0 the purple kind is lost and the rest sets |

  - Run 22 dies out at about 86 700 (`live/death22/`, `evo/notes/sweep3-22-extinction.jpg`). The leading kinds' lower birth limit rises from about a third of the neighbourhood to 62% at 85 000. Holes open at 83 500 and never close. Test with one kind, no mutation, a hole of 41 x 41 cells, two seeds each: `B43..56` closes it; `B58..71` closes it once and dies away once; `B67..80` fills the grid steadily without a hole and dies out completely with one; `B76..89` cannot live alone from a soup. So selection in a crowded grid favoured kinds that cannot regrow into empty space. Three other seeds and K 0 to 100 000 (`live/death22-check/`) did not die: the average limit wandered up to 0.54 and came back; seed 1 and K 0 set after about 60 000. One extinction in four seeds. Not shown: why the limit ran away in that seed.
  - The user's ratings of the eight time-lapses (1 to 8, bigger is better; given as loose, "all 8 quite cool"): 32: 8 (almost freezes, then recovers), 18: 8 (novelty to the end), 30: 7 (its patterns change over time), 22: 6, 28: 6, 26: 5 (a bit monotonous), 31: 4 (settles on one pattern of change), 14: 4 (good first half, then the worms stay the same for ever). The score agrees only weakly (rank correlation about 0.2): it has 32 on top too, but puts 18 (0.34) and 30 (0.22) near the bottom and 26 (0.62) second. What it lacks is novelty: whether the kind of pattern itself keeps changing, late in the run. See the next entry for 18 and 30 from other seeds.
- 2026-12-23, novelty of the look, and 18 and 30 from other seeds.
  - `tools/evo-novelty.py` reads the films (two-step view) or the recorded cells. A frame's texture is the shares of 3 x 3 live and dead patterns at spacings of 1, 2 and 4 cells; novelty at t is the distance to the nearest texture shown at least 2 000 generations earlier; `late` is its mean over the second half. Cells read from the films agree with the raw records in at least 99.4%.
  - On the films the user rated (`late` / rating): 18 0.046 / 8, 32 0.041 / 8, 30 0.039 / 7, 26 0.038 / 5, 28 0.036 / 6, 31 0.023 / 4, 14 0.023 / 4. Noise gives 0.019 to 0.020, a frozen labyrinth moved about 0.004. 22 (0.100) is left out: its second half holds the extinction. The two groups (settled 31 and 14, the other five) stay apart for every gap (1 000, 2 000, 5 000), stretch of the run and spacing tried; the order inside the upper group does not (rank correlation with the ratings 0.56 to 0.95). So it tells worlds that keep bringing new textures from settled ones, no finer.
  - Not enough alone: run 16 (speckle) scores 0.054 at 40 000, above 30. Use it next to `lively()`. Values at 40 000 are higher than at 100 000 and must be compared among themselves.
  - 18 and 30, seeds 1 and 2, 100 000 generations (`live/rerun/`, `evo/notes/sweep3-18-30-reruns.jpg`): 18 0.046 and 0.054, 30 0.033 and 0.033, against 0.046 and 0.039 for the first seeds. All four keep patterned territories changing hands to the end, by eye too. Neither was luck.
  - Run 0 filmed to 100 000 (`live/world0/`): novelty 0.038, the level of 26 and 30, below 18 (0.046 to 0.054). Territories keep changing hands to the end (17 leading genomes in the 20 censuses of the second half), but after about 45 000 most textures are ones already seen: spots, short worms and striped patches in changing colours. One seed. The user, seeing it alone: less interesting than the best one or two of the eight; no number, since ratings from different sittings do not compare. From now on, compare worlds in pairs, side by side.
  - Worlds not yet filmed that stand high on both measures at 40 000: 20 (score 0.30, novelty 0.054), 2 (0.27, 0.061).
- 2026-12-23, breeding from run 18 (sweep 4). `tools/evo-search.mjs … breed 1 0 22 3:18`: 20 children, each meta-rule nudged with chance 0.4, and two runs that change only the seed; 40 000 generations, 34 minutes (`live/sweep4/`).
  - Seed alone: score 0.30, 0.34 (and 0.34 in sweep 3), novelty 0.042, 0.068 (0.071). Best children: 10 (`rhi` 7 to 6) 0.71 / 0.070; 11 (`D` 0 to 7, μ x0.86, `L` 41) 0.44 / 0.066; 16 (`rhi` 6, `kin` 4) 0.42 / 0.055.
  - All six children with a fixed stays window (`sw` > 0) score at most 0.04 (noise, dull mesh or full). All seven with `whi` raised from -1 to 0 score at most 0.14. Of the nine with neither, six are lively by eye (2, 9, 10, 11, 16, and 21 as slow stripes); 3 and 17 settle, 5 is noise. Most children carry several changes, so this is a hint, not a proof.
  - 10, 11 and 16 to 100 000 (`live/children/`, `evo/notes/sweep4-children.jpg`; all equal the breeding runs at 40 000): novelty 0.038, 0.045, 0.047, against 0.046 to 0.054 for run 18 on three seeds. None is more novel than the parent; 10's lead at 40 000 does not last. One seed each.
  - `live/pairs/` shows each child beside run 18 with the sides hidden, for the user to choose. Votes: 10 over 18, 11 over 18, 16 against 18 can't tell. The novelty measure had 18 at or above all three, so it does not order lively worlds; the `lively()` score at 40 000 (10 0.71, 11 0.44, 16 0.42, 18 0.30 to 0.34) has the voted order. Three votes, one seed per child, and in both wins the child was on the right and 18 was the film already known: a side or familiarity effect is not ruled out.
- 2026-12-23, review of the rules and of earlier decisions. Short runs, 20 000 generations at 256² unless said; `live/review-*`. New shapes run on a lab copy of the page (`live/lab/`, `?shape=0|1|2`: square, disc `i² + j² ≤ r² + r`, hexagon in axial coordinates), which `evo-search.mjs` opens through `EVO_PAGE`; shape 0 gives the same frames as `evo/`.
  - Flashing. Over the 443 worlds of the four sweeps: blink at 10% or more in 44% of worlds with a free birth window, 15% at `bw` 1 to 40; 44% at `P` 256, 23% below 200. The filmed worlds blink at most 3%, except 14 (67%). So the two-step view hides nothing in them; it is needed only for worlds like 14 and 113.
  - What flips cells (one step at generation 20 000, every death explained by the CPU count): old age is 73% of the deaths in run 18 and 43% in child 10; both flip 4% of all cells per generation. Run 32 has no lifespan and flips 0.2%. The lifespan is a steady random pepper.
  - Lifespan off (`L` 0): child 10 freezes completely on one seed and nearly sets on the other, run 18 turns into slow stripes. So takeover does not replace it. `L` 160: change falls from 6 to 10% to about 4% per two steps and territories stay lively (one seed each).
  - Update chance as time step: child 10 at `P` 56, `L` 160 (a quarter of the clock, 80 000 generations) stays lively on two seeds at 2.7 and 2.8% changed cells per two steps against 6.1%. A lower `P` is the same kind of world in smaller steps.
  - Shape. Direction bias A4 (0 none, 1 all along rows and columns): square 0.13 to 0.39 at `L` 40, up to 0.70 without lifespan; disc 0.02 to 0.03; hexagon 0.01 to 0.02 (six-fold bias 0.05 to 0.09). Straight stripes come from the square neighbourhood. With the disc, blobs, rings and curved fronts; three of three runs lively. The hexagon is lively too, finer grained, one of three stays speckle for the first 12 000 generations. Triangles not tried: two cell orientations, so up and down cells would need different neighbourhoods, and at radius 3 and more the outline of the neighbourhood should matter more than the cell's shape (a judgement, not a test).
  - Never varied: the two founding species, the start layout, the grid size (256² throughout the searches), and air along rows and columns only (`D`), which also favours the axes.
  - Free survival windows widen to 0.43 of the neighbourhood on average (founders 0.23, 0.25): survival is close to always granted, so the lifespan and crowding do the killing. Every child of 18 with a fixed one failed, so this is not simply a fault.
  - Sweeps 1 and 2 again: all 400 ran without takeover. 9 unfilmed ones pass a view based on the later ratings (blink under 5%, 10 to 88% alive, structure under 0.93, changing leaders): 2:45, 2:183, 2:123, 1:184, 2:16, 1:92, 2:153, 1:94, 1:170. Another 61 are structured and do not flash but froze or settled, 48 of them with `L` 0. Rerun with `K` 64: 2:45, 2:153, 1:184, 2:119, 2:177, 1:90, 1:157, 1:130. None improves: 2:153, 2:119 and 1:157 freeze, 1:90 and 2:177 blur, 1:130 and 1:184 flash (blink 0.32, 0.59), and 2:45 loses its rimmed islands. So takeover alone does not rescue frozen worlds, and 2:45 (no takeover) is the one old world worth a film as it was.
  - Disc and `L` 160 together, child 10, two seeds: score 0.55 and 0.62, 5.6 and 3.3% changed per two steps, A4 0.03 and 0.05, four leaders in four censuses, clear territories with smooth rims by eye. Proposed new base. Pictures: `evo/notes/review-lifespan-shape.jpg`, `review-round-and-revived.jpg`.
- 2026-12-24, phase 2h, round neighbourhood (software WebGL only, no real GPU). `shape` in the page, the CPU reference and the tools.
  - Page and reference agree on alive, genome and live ages of every cell in both shapes: one genome, the default pair in patches at `w` -2, 0 and 2, six species with radii 1 to 10 at μ 0.1, and every other meta-rule switched on (grids of 96 and 100, 15 to 25 generations each). At radius 1 both shapes give the same world. Breaking the disc test on one side (the parent pick, the count, or the reference) is caught at the first generation.
  - Shape 0 against the page before the change: runs 1:134, 1:113 and 2:133 with `K` 64, redrawn from their sweep seeds, same cells, genomes and ages after 300 generations (grids of 128 and 96). Shape 1 against the sketch (`lab-shape.patch`): the base world and a mutating one with every meta-rule on, the same after 200 to 300.
  - Speed of the square on fixed states: 0.91 to 0.99 of the time before, within the spread of the timings.
  - The base world to generation 3 000 beside its square twin (same meta-rules and seed, limits at the same shares), `evo/notes/phase2h-disc-square.jpg`, disc above, generations 1 000, 2 000 and 3 000. The disc has curved borders and no stripes along rows and columns; the square grows them from 2 000 on. But the disc shows a field of straight **diagonal** stripes at 2 000, gone by 3 000. One seed.
  - The disc is not equally round at every radius. Response to stripes (the most negative mean of cos(k·x) over the cells; the more negative, the more a direction is favoured), along the axes against the diagonals: square -0.234 / -0.008 at `r` 5; disc -0.116 / -0.223 at `r` 3, -0.129 / -0.166 at 5, but -0.167 / -0.142 at 4 and -0.147 / -0.136 at 6, and nearly even from 7 up. So small odd radii lean to the diagonals, far less than the square leans to the axes. Watch for it in the film of the base world.
  - `tools/evo-measure.mjs` binned kinds by shares of the square. On the disc it now uses the disc's `M(r)`, so `shift`, and with it the renewal factor of `lively()`, can differ from the scores of the lab disc runs (0.55, 0.62).
- 2026-12-25, the new base filmed beside child 10 (step 2). 256², 100 000 generations, the seed of child 10 and seed 1, both worlds on both. Made in a cloud session without a GPU: `tools/evo-fast.c` steps, `tools/evo-cpufilm.mjs` films.
  - Is it the same world? The stepper agrees with the CPU reference on every cell in 16 worlds (both shapes, every meta-rule), and the page repeated one step every 5 000 generations of each film with the same cells, genomes and ages, 80 of 80. Child 10, redrawn from the sweep seeds (`sample(3, 18)`, then `breed 1 … 10`), has the logged numbers: score 0.715 at 40 000 (0.71), novelty 0.0375 at 100 000 (0.038).
  - Measures. Score and novelty as before; the rest are means over the ten censuses of the second half, except direction (whole run; 0 none, 1 along rows and columns, -1 along the diagonals).

    | world | score at 40 000 / 100 000 | novelty | alive | changed per two steps | kindsEff | different leaders | direction |
    |---|---|---|---|---|---|---|---|
    | base | 0.56 / 0.62 | 0.041 | 86% | 1.9% | 3.4 | 9 | 0.01 |
    | base, seed 1 | 0.63 / 0.54 | 0.035 | 84% | 2.0% | 3.3 | 6 | 0.01 |
    | child 10 | 0.72 / 0.42 | 0.038 | 79% | 8.2% | 2.7 | 9 | 0.15 |
    | child 10, seed 1 | 0.31 / 0.52 | 0.062 | 68% | 6.1% | 2.9 | 8 | 0.11 |

  - Reading: all four stay alive and keep changing hands to the end. What differs the same way on both seeds: the base changes a third to a quarter as many cells per step, is fuller, and has no preferred direction. Score and novelty overlap between the two worlds, so they do not choose. Child 10 on seed 1 has the highest novelty: its second half passes through many looks (straight stripes, worms, rings, mazes), and at 80 000 straight stripes cover almost the whole grid.
  - The diagonal stripes of the disc (phase 2h) were a passing thing: of 200 frames of the two base films, 1 000 generations apart, only the one at generation 2 000 of the first leans to the diagonals (-0.20); no other is below -0.05.
  - Picture (`evo/notes/base-vs-child10.jpg`): rows base, child 10, base seed 1, child 10 seed 1; generations 5 000, 20 000, 40 000, 60 000, 80 000, 100 000.
- 2026-12-26, phase 2h checked on the real GPU (Quadro RTX 3000). `check2:` agrees on alive, genome and live ages in both shapes (the default pair; six species with radii 1 to 10 at μ 0.1; the same with every other meta-rule on; grid of 100, 20 to 25 generations). Runs of 2026-12-23 made again with the new page, 10 000 generations, all 20 stored frames of genomes and alive cells equal: child 10 seed 1 on the square, and the base world on both seeds against the lab page. The r-pentomino gives 116 at 1103. `evo-ref` passes; `evo-ui` passes on the source and on `dist/evo.html` (software WebGL). Speed at 256², generations 1 000 to 3 000: child 10 about 480 generations a second before and after, the base world on the disc about 520.
- 2026-12-26, phase 2i, distance weights, the global test. `prof` in the page, the reference, the CPU stepper and the tools. Flat gives the base world's recording of 2026-12-23 again, all 40 frames; the three implementations agree cell for cell in every setting (`check2:` on the real GPU, `evo-fast-test.mjs`).
  - On paper (Fourier transform of the weights, disc, `r` 5): strongest answer to stripes -0.11 near, -0.17 flat, -0.33 ring; mean distance of a counted cell 3.4, 3.9, 4.5.
  - Runs: 256², 20 000 generations, the three settings on the disc, two starts each, in three worlds: the base world, 3:22, and 3:32 (added because it freezes on the disc when flat; 3:22 was picked because it lives there when flat, which favours flat). `live/weights-{base,w22,w32}`, picture `evo/notes/phase2i-weights.jpg` (rows per world: flat, near, ring, then the second start).
  - Crispness (share of the pattern's power in its strongest band of sizes, frames with 20 to 90% alive after generation 2 000), near / flat / ring: base 0.13 / 0.17 / 0.31 and 0.19 / 0.23 / 0.70; 3:22 0.14 / 0.38 / 0.50 and 0.10 / 0.31 / 0.39; 3:32 0.16 / 0.21 / 0.37 and 0.15 / 0.49 / 0.50. The same order in six of six matched starts. Ring makes bold stripes, mazes and honeycombs, near a fine grain without one size. One other measure does not separate them: the distance between the mean local textures of two runs is 0.06 to 0.54 for two starts of one setting and 0.18 to 0.62 between settings.
  - Still changing at the end: ring 5 of 6 (one froze), flat 3 of 6, near 3 of 6 (each: both of 3:32 froze, one of 3:22 died out at 13 000 to 14 500). Six runs a setting, so a hint only. Score in the base world: flat 0.55, 0.60; near 0.42, 0.24; ring 0.68, 0.62. Ring's cost: its second start sat in one stripe pattern for 14 000 of the 20 000 generations.
- 2026-12-26, experiment B, music, first version (`evo/music.js`, tools `tools/evo-music-*.mjs`, use in `evo/MUSIC.md`).
  - What answers at once (`evo-music-probe.mjs`: base world, two starts, 480 generations a second, change against the untouched branch; motion = mean change of a pixel's luminance from frame to frame, 0.106 untouched). Setting held for 0.1 s, then put back:

    | setting | motion after 17 ms | after 100 ms | 0.25 s after it is put back |
    |---|---|---|---|
    | `prof` near | +0.082 | +0.067 | -0.010 |
    | `prof` flat | +0.029 | +0.048 | +0.018 |
    | `L` 30 | +0.091 | +0.046 | -0.005 |
    | `D` 2 | +0.056 | +0.063 | -0.017 |
    | `P` 48 | -0.058 | -0.079 | +0.015 |
    | `P` 256 | +0.010 | +0.023 | +0.009 |
    | `K` 0 / 128 | -0.004 / +0.007 | -0.010 / +0.012 | +0.007 / +0.010 |
    | mu32 x 154 | 0 | +0.004 | +0.005, but 5% more cells alive to the end (0.65 s) |
    | `kin` 0 / 10 | +0.058 / +0.050 | -0.030 / -0.039 | -0.044 / -0.010, and 16% / 10% fewer cells alive to the end |

    By eye `prof` near is the strongest: the stripes break into foam within a frame and are stripes again about 100 generations after. `D` was left out because air led to the strobe in 2d. `kin` is never touched.
  - Mapping. Loudness: generations per second (60 to 480) and `P` (45% to 100% of the world's own). A strong beat: `prof` near for about 0.1 s, at most once in 0.46 s, with the full 480 a second, since the answer takes generations and not time. Loudness of the section against the last minute: `L` x 1.3 to 0.55, `K` 16 to 96. In silence the world's own settings. Two other ways to move: 'tone' (brightness of the sound picks the weights) and 'gentle' (pace only; the default when the system asks for reduced motion).
  - μ was in the first mapping, up to eight times the world's own, and is out: it shows nothing at once and what it brings stays. In that version 100 s of the loudest music filled the grid to 95%, for good. That alone does not convict μ: the same world with only its pace moving also filled, to 93%, on the same seed.
  - Beats on sound made here, 60 frames a second: all of 42 irregular clicks, 40 kicks, 38 kicks among hats, 100 kicks of a song and of the same song 30 dB down; 12 to 17 ms late (median), 23 ms at worst. Without drums 32 of 40 overlapping plucked notes; steady noise gives 3 false beats in 19 s.
  - Does it follow? The drawn picture against the sound (50 s of the song; loudness computed apart from the page's analysis, beats known), and against 400 random shifts of it:

    | | real | shifted, mean ± sd (highest) | shifts as high |
    |---|---|---|---|
    | motion with loudness, slow drift removed | 0.426 | -0.001 ± 0.116 (0.377) | 0 of 400 |
    | motion rises at a beat by | 0.049 | 0.000 ± 0.014 (0.043) | 0 of 400 |
    | grain changes at a beat by | 0.097 | 0.000 ± 0.023 (0.076) | 0 of 400 |

    The control that must fail does: the world hearing the track turned by 17 s gives -0.074, -0.004 and -0.022 (239 to 340 of 400 shifts as high). An earlier version with no music at all, 480 a second, gave 0.026, -0.003 and -0.003. Without removing the drift loudness proves little: no music at all reached 0.469. 'tone' (30 s): 0.347 and 0.019, 0 of 400; 'gentle' (30 s): 0.351 (3 of 400) and 0.010 (0 of 400). One song and one seed.
  - Flashes in the worst second, counted as WCAG 2.3.1 does (its limit is 3; base world, 480 a second, a full beat every time the pattern may break):

    | | whole picture | sixteenths | patches of 32 cells |
    |---|---|---|---|
    | the world alone, no music | 0.5 | 3 | 10 |
    | odd numbers of generations a frame | 12 | 12.5 | 30 |
    | even numbers, a break at most every 0.34 s | 3.5 | | |
    | even numbers, at most every 0.46 s (kept), three seeds | 2 to 2.5 | 4 to 5 | 8.5 to 15 |

    Parts of a world flip every generation, so an odd number a frame shows as flicker: a frame now always makes an even number. The whole picture stays under the limit. Sixteenths and small patches do not, and do not without music either (120 s of silence: sixteenths up to 6.5, patches 10; only the pace moving: 8 and 17). 'gentle' breaks nothing. This is a count on one world, not a safety certificate.
  - Where the sound comes from (changed the same day; the first version took a file, a shared tab or an audio input): whatever the current output device plays. `tools/evo-music.py` serves the page on 127.0.0.1 and streams the output's monitor to it, read with `pw-record` and `stream.capture.sink`. Chrome lists no monitors itself, and a virtual input made with `pw-loopback` needs a script, a permission and a choice of input. Checked with page, helper and PipeWire 1.0.5 together, in a private sound server: it follows a change of the default output, hears the same at volume 0, says when nothing comes and when there is no output, and passes silence when the recording is forced onto a microphone. An output that reports 250 ms of delay gets the picture 222 ms later. On the real headset, kicks 45 dB down: 18 of 18 beats, volumes and defaults unchanged. In real time at 1920x1080: 60 frames a second, 31 of 31 beats, 59 ms (median) and 75 ms (worst) after the output got them; a headset sounds later than its monitor too, this one 32 ms by its own word. A Bluetooth headset has not been tried.
  - Does it live? The hardest schedule there is (everything loud, a full beat every 28 frames), then 20 s of silence; none died, filled for good or froze. Two seeds, 100 s, 29 000 generations; quiet and silence 120 s, one seed.

    | | alive during | alive 8 to 20 s into the silence |
    |---|---|---|
    | loud, base seed / seed 5 | 40 to 83% / 38 to 95% | 52% / 47% |
    | the same, only the pace moving | 39 to 94% / 39 to 77% | 90 to 93% / 39 to 42% |
    | quiet sound | 35 to 58% | 40 to 56% |
    | silence | 38 to 82% | 64 to 66% |

    Cells born together die together 160 generations later, so the grid can stand still for a moment; only a standstill of 12 s counts as frozen. Nothing longer than two minutes has been run.

- 2026-12-26, music: ripples (written without a graphics card; not yet seen running, no numbers from the page). Why: the user found beats too much, "completely change the grid in single step". With 'beats' a strong beat gives every cell near weights for 36 to 60 generations and lifts the pace from 60 to 480 a second within a frame.
  - Local settings, exact. `play(n, set, touch)` with `touch = {set, drops, all}`. After the plain step from `g` to `g + 1` (settings: the world's own with `set` on top) the step runs again from the same cells with `touch.set` on top of that, and its result replaces the plain one in every cell `p = (x, y)` with `floor(rnd(x, y, g, 512, 3) / 2^17) < c(p)`. `k = 512` with salt 3 is used by nothing else (the branch evo-chance has 3 and 4). Both steps use the same draws.
    - `c(p) = 32768·(1 - (1 - all)·Π(1 - q_i))` over the first 8 drops alive. A drop `{x, y, born, strength, width, speed, reach}` has age `a = g - born` and lives while `0 <= a < T`, `T = reach / speed`. At torus distance `d` from it `q = strength·(1 - a/T)·(1 - (1 - t)²)` with `t = max(0, 1 - |d - speed·a| / width)`. With `speed` 0 it is a spot of radius `width` that fades over `life` generations.
    - Worked out in whole numbers (`field()` and `chance()` in `evo/evo.js`: distances in sixteenths of a cell, chances of 32768), so every graphics card picks the same cells.
    - No drop alive and `all` 0: one pass, the same shader as before. The local pass is a program of its own (`#define TOUCH`).
  - A front counts in generations, not in time. What a ring does to a cell is the number of generations under the other setting (2·width/speed, 27 to 35 here, less by the chance), so a ring breaks the pattern equally at any pace; in time, a ring at 60 a second would jump over cells and at 480 grind them. It also needs no clock in a recording. The price: rings slow down when the music does. The swell carries them out on a beat.
  - Mapping 'ripples', the default ('gentle' with reduced motion): `RIPPLE` in `evo/music.js` holds every constant, and every music tool takes changes as `ripples:reach=40/20,strength=.6`. The strength of a beat sets chance and reach. The analyser's new `pitch` (which bands rose) goes from wide, slow and far to small and quick. The place is a sequence that spreads over the part of the grid in view, begun by the seed; the stereo side pulls it. On the test song: a drop for 95 of 100 kicks, 144 in 72 s, at most 3 at a time; the pace rises at most 1.7 times from one frame to the next (5.5 times with 'beats').
  - Checked without a graphics card (`tools/evo-music-field.mjs`): the shader's own `chance()` compiled as C++ agrees with a copy on 24 000 cells and with the formula above within 0.032; 'beats', 'tone' and 'gentle' give frame for frame what they gave before. Still to run: `tools/evo-music-touch.mjs` (the shader itself, replay, cost), `tools/evo-music-change.mjs` (how much a beat changes), `tools/evo-music-sheet.mjs` (one beat side by side), `tools/evo-music-alive.mjs` (survival, flashes).

- 2026-12-26, music: blooms (tried on the CPU stepper; the page's shaders not yet seen running). Why: the ripples ran and were exact, but none could be seen: settled stripes heal at once under other settings (ten kinds of rings on one contact sheet). And 'gentle' was not calm, because of `L`: lowering it kills every older cell in one step (cells changed 6 frames after a beat, seed 5: no music 2.4%, gentle 18.1%, without `L` 2.6%). So `L` left the mapping in every way to move, the way 'ripples' is gone, and a beat now sows cells of another genome.
  - Sowing, exact. A drop with `sow = {genome, fill}` picks cells by the field of "Local settings, exact", but lends nothing. After the step from `g` to `g + 1`, and after the lending pass if there is one, drop `i` (its place among the first 8 sowing drops alive) picks cell `p` when `floor(rnd(x, y, g, 513 + i, 3) / 2^17) < 32768·q_i(p)`; of several, the last has the cell. The cell becomes alive with the drop's genome when `floor(rnd(x, y, g, 513, 4) / 2^17) < 32768·fill`, or with `fill` 0 when a cell lived there in generation `g`; else dead. Age 0 if it lives or lived at `g`, else the age goes on. The genome is fitted to the world's ranges and fixed widths first. `k` 513 to 520 with salt 3 and `k` 513 with salt 4 are used by nothing else.
    - The field got `edge`: the chance rises to its full height within `edge` cells of a front's sides instead of only in its middle, `t = min(1, (width - |d - speed·a|) / edge)`. Left out it is `width`, the field as before, so older recordings replay.
    - `rcap` is raised to the sown radius. Lifespans, takeover and mutation treat sown cells like any others. A sown cell that lived before counts as a flip in the census (age 0), as with `put`.
  - The genome (`stranger()` in `evo/evo.js`) is chosen when a drop is first played, from what lives in the square around it, and is then part of the drop, so a recording holds it. `kin` 6 (the default): the most common genome there, its radius one step toward the sound's (6 for low, 2 for high; limits keep their shares), its limits moved by 6 notches in one of six directions. `kin` 0: a stranger of the sound's radius from a table of 15. Of the candidates it takes the one whose colour is furthest from the residents', for the next drop the second, then the third.
  - None may be born from fewer neighbours, as a share, than the most common genome there. Without that a stranger of radius 6, born from 12%, took half of a 160 x 160 grid in 120 generations.
  - A bloom is a disc of 1 to 3% of the view (radius 10 to 28 cells) sown in one generation, and for 70 generations `P` is 40 inside it. Without the slowing a disc of radius 14 is eaten in about 16 generations, 0.1 s at the music's pace; with it a disc of radius 20 is clear after 28 generations, with kin after 48. For the same reason blooms lift the pace less (`pace` 0.6; 144 generations a second on the test song, 'gentle' 271).
  - Why kin with the pattern kept is the default. On the CPU (160 x 160, two worlds, a disc every 30 generations for 1 500, one run each): with strangers one of the two worlds ended as speckle; with kin both stayed in stripes, one of them taken over twice by sown colonies. Without drops both settled into one pattern and stayed there. That is little evidence; ten minutes of music are still to be run.
  - The first seconds: `YOUNG` in `evo/music.js`, 6 000. The base world changes 41% of its cells a generation at 3 000 and 4% at 5 000, and nothing the music does shows in that. So with music on, a younger world is grown at the full pace first (up to 32 generations a frame, 3 s when the card keeps up). No flashes on the CPU between generations 1 000 and 2 920 at 32 a frame. Off with reduced motion, and with `YOUNG` 0.
  - On the CPU with the real mapping (160 x 160, one strong kick of the song): 1 frame after the beat 51% of the cells inside the disc differ and 0.9% outside, 6 frames after 68% and 3.7% (strangers: 73% and 3.7%, then 65% and 13%, in a world that is restless by itself).

- 2026-12-26, music: the blooms on the graphics card, a slider, and the beginning of a loud part (the last two written without one).
  - Run on the card: lending and sowing 0 wrong cells. Seed 5, inside a bloom 45% of the cells differ one frame after the beat (strangers 72%), outside 0.8%; whole grid after 6 frames: no music 2.4%, 'gentle' 2.6%, blooms 2.7%, 'beats' 49.6%. So without `L` 'gentle' is as calm as no music. 600 s of the test song, one seed: kin, strangers and 'gentle' all stay structured (0.56 to 0.73, 0.66 to 0.83, 0.58 to 0.88), 1 to 4.6 kinds; at most 0.5 flashes a second of the whole picture with blooms.
  - The ring of strangers is gone: a speck on the beat. The test of its replay failed, but nothing had been replayed: the test asked for more than three sets of drops first, and in the three seconds it used (24 to 27 s, where the break of the song begins) a ring makes three. The check on the count now stands by itself, and the seconds are 32 to 35, with the break, the beginning and full drums.
  - What could have made a replay differ is closed all the same. A genome was chosen at the start of the `play()` call in which a drop was first seen; it is now chosen in the first generation in which the drop sows, so it depends on that generation alone and not on how generations fall into frames. The record is taken after the play, so it holds the genomes. `tools/evo-music-touch.mjs` checks both: every recorded drop has its genome, and with the genomes taken out and one generation a call the cells are the same.
  - The slider "bloom" (`amount`, 0 to 1, `strength()` in `evo/music.js`): the area grows evenly from none over today's at 0.5 to twice that; above 0.5 also more of the small hits (`faint`, `hits`, `gap`) and up to 8 at a time. On the test song 153 blooms and 4.3% of the view a second in the middle, 179 and 8.3% at the top.
  - `cap`: all blooms sown within any second cover at most 20% of the view, less than the quarter that counts as a flash (WCAG 2.3.1). Small ones may fill it to 0.6, an opening to 0.75, so a strong beat always finds room. Every bloom goes through this one test.
  - `opens` in the analyser: the level is back within 4 dB of the loudest of the last minutes after 1.8 s or more below that, or jumps 5 dB over all heard in at least 3 s. Then five blooms at once, radius 6 to 2, not again for 8 s. On the test song it finds the start of the groove after the intro (8.28 s), of 'full' (33.12, begins at 33.10) and of 'again' (51.73, begins at 51.72), nothing else; the same three 30 dB down; none in the steady clicks, plucks and hats. A real, evenly loud master, where a chorus is only 2 or 3 dB over the verse, will not trigger it: not tried.

- 2026-12-26, music: the analysis on music that is not like the test song (Node only). `tools/evo-music-synth.mjs` makes eleven more tracks: song-even (the song with every sounding part at the same loudness, limited), broken (172 beats a minute, two breaks without kick and bass), floor (3 minutes four to the floor, four build-ups without a kick, and bars without a kick that mean nothing), slow (pads, sparse notes), swells (bowed, no note has a clear beginning), speech, and a second version ('-b') of all but the song with other tempos, keys, kicks and chance. The rules for `opens` were fitted to the first versions only and then left alone; the start of `swell` and the room kept for a return were set with both versions in view. `tools/evo-music-beats.mjs` prints the table.
  - Beats needed no change: 99 of 100, 232 of 232, 290 of 290, 31 of 32; second versions 168 of 170, 173 of 174, 33 of 33.
  - `opens` by loudness alone did fail: 1 of 3 in song-even, 0 of 2 in broken, 0 of 4 in floor, and 25 false ones on four tracks (song-even, floor, slow, speech). It now listens to the band up to about 70 Hz (under a voice): the kick and bass come back after 3.5 s without them and more than 6 s with them before, or after 1.5 s if everything had stopped, or they come in for the first time. Loudness counts only as a second way in. Found: all 19 in the seven tracks that have any, 13 to 79 ms after the beat (60 to 80 when the loudness does not change, because the first kick has to get past its click). False: one in each slow track, the first low note of all; none elsewhere. song.wav: the same generations, settings and drops in all 4 320 frames.
  - At the top of the slider the beats had used up `cap` and at some returns nothing bloomed. While the bass is away (`waits`) ordinary beats now get 0.4 of the cap.
  - `swell`: how much the smoothed bands rose in 0.4 s, against twice the usual; only in music with less than a beat in two seconds. In swells 17 of 22 notes (6 by chance), second version 16 of 24 (6.7). Before, nothing bloomed there for up to 27 s; now at most 8.3 s. It sows small discs with a wide thin edge (`softer`). In slow almost every note already had its bloom.
  - Limits: all of this is synthetic, nothing was tried on a real recording. A bass that only plays above about 70 Hz is not heard as one. Speech is taken for beats, over 160 a minute, and blooms on syllables.

### Runs of three minutes (2026-12-30)

The user asked for runs of three minutes at most, for another way to judge worlds, for a cure for the diagonal stripes, for presets and for fewer controls. All of it was done with `tools/evo-try.py`.

**How they fit.** Many small worlds side by side on the processor instead of one after another on the graphics card: 16 worlds of 192 x 192 reach 20 000 to 25 000 generations in 150 s, and then the run stops whatever it has reached. `tools/evo-fast.c` became more than twice as fast for it (counts of the common genomes from one map per genome; places with only one genome near skip the choice of a parent), with the same bytes out as before.

**How a world is judged.** By the best 10 000 generations it shows, not by how it ends: dying out or turning to grain costs nothing if there was something to see before (the user's idea; the page can restart a worn world by itself, not built yet). Each picture gets the mean of three things, how much places differ in texture, how much in colour, and how unlike everything shown before the texture is; grain, noise, stillness and emptiness shut the gate. `best` is the best stretch, `whole` the mean, `good` the share of pictures above 0.6.

- Against the user's ratings (rating, score): world 32 (8) 0.79, 18 (8) 0.55, 30 (7) 0.38, 22 (6) 0.74, 28 (6) 0.67, 26 (5) 0.65, 31 (4) 0.57, 14 (4) 0.27. The best and the worst are right, the middle is loose. For the later films it gives the user's order in the late part (0.11, 0.59, 0.94) and not in the early one. So it picks what to look at; the pictures decide.
- One world on two seeds differs by up to 0.5. A difference under 0.15 on two seeds means nothing.

**Diagonal stripes** came from the ring weights: on a grid they answer more to diagonals at reach 3 and 5 and more to rows and columns at 6. The even weights of phase 2o cure it. 16 worlds, four seeds each:

| world | share of time locked into one direction | with even weights | best, before and after |
|---|---|---|---|
| ring world | 54% | 0% | 0.64, 0.68 |
| ring world, half the mutation and climate | 40% | 0% | 0.73, 0.70 |

What is left are curved stripes like a fingerprint. One of them can still fill the grid for long: that is another matter than its direction.

**Which settings matter.** 32 random settings (one seed each), mean of `whole`, spread 0.25:

| setting | means |
|---|---|
| mutation, times 139715 | 1: 0.46, 2: 0.59, 4: 0.80, 8: 0.70 |
| climate | 0: 0.42, 25%: 0.67, 50%: 0.70 |
| birth range (`bw`) | 24: 0.56, 36: 0.77, 47: 0.67, 60: 0.50 |
| reach | 1 to 5: 0.68, 1 to 6: 0.57, 2 to 8: 0.50, 3 to 6: 0.66 |
| takeover | 4: 0.53, 8: 0.62, 16: 0.45, 32: 0.65, 96: 0.71 |
| longest life | 60: 0.58, 160: 0.53, 250: 0.66 |
| family | 2: 0.54, 3: 0.60, 4: 0.67, 5: 0.53 |
| update chance | 160: 0.58, 225: 0.60 |
| air | 0: 0.61, 6: 0.54 |
| strangers | -1: 0.60, -2 to -1: 0.66, -2: 0.34 (three worlds) |

Mutation, climate and birth range stand out. The others are within what chance does with so few worlds, so family (3), update chance (225), air (0), strangers (-1/2) and area (disc) are now fixed and have no control; an address can still set them. The climate and its year became one control. More mutation is better here because only the first 25 000 generations count; over 250 000 it is what brings the grain ("Half the mutation, looked at for longer").

**Presets.** The best were run again with the fixed values on two new seeds, and the chosen ones once more on the page's 256 grid with a third (seed 3, up to generation 20 500). `whole` in that last run; the two rows below are the worlds there were before:

| preset | what differs | whole | locked | what it looks like |
|---|---|---|---|---|
| islands | bold, mutation 4, climate 50%, birth 14%, takeover 1.6% | 1.02 | 0% | patterned islands in ring-shaped belts, dense towards the end |
| cells | fine, mutation 2, climate 50%, birth 9%, takeover 3% | 1.06 | 0% | bodies with skins; weaker on one of three seeds (0.61) |
| labyrinth | bold, mutation 4, no climate, birth 18%, takeover 12.5% | 0.90 | 0% | patches of stripes that break up and close again; one of three seeds stays plain stripes for long |
| worms | bold, mutation 4, climate 50%, birth 9%, reach 3 to 8 | 0.80 | 0% | large worms and dots |
| mosaic | fine, mutation 4, no climate, birth 14%, takeover 12.5% | 0.79 | 0% | many small pieces |
| slow stripes | bold, mutation 1, climate 25%, birth 18% | 0.61 | 0% | the calm one: one pattern at a time |
| ring world | old weights | 0.61 | 64% | |
| ring world, slower | old weights, half the mutation, climate 25% | 0.65 | 14% | |

![Eight worlds from seed 3](notes/presets.jpg)

From left to right one picture every 2500 generations, as far as each got in 150 s; rows: islands, labyrinth, worms, slow stripes, cells, mosaic, ring world, ring world slower. Nobody but me has looked at the new ones yet, and none was run beyond 25 000 generations: `islands` is dense by then, so a restart of worn worlds matters more for it.

**The panel** now shows what to start from, texture, reach, mutation and climate; the starting kinds; and under "advanced" birth range, takeover, longest life and seed. The page opens in `islands`; the published version still opens in the ring world.

**Adding kinds.** Colours came from the rule alone, so different kinds could get the same one and none could be changed, and the added presets were rules for the square cut down to a reach of 6, which broke them. Now a kind can have a colour of its own (`col=` in the address), a new kind is the one least like those present with limits that work in this world, and another reach keeps the limits' shares.

### Headings and a seeded climate (2026-12-31)

Phase 2p. The idea and the first tests are from the grounded side session (branch `claude/evo-grounded-9487e0`, `evo/ideas/grounded.md` there).

- **The climate's rich spot started at the same place whatever the seed**, so every world with a climate grew the same bodies in the same corners. It now starts from the seed. The old addresses with a climate still work but give other cells.
- **Headings** are in the page as **direction** (0 to 100% of the reach) and as the preset `whirls` (31%, climate 50%, half the mutation of `islands`): rimmed bodies with a sunburst, rings or a spiral inside. Four seeds at 192 x 192 to generation 8 000 (`notes/whirls.jpg`): bodies in other places on every seed, no locked stripes; `whole` 0.41, 0.47, 0.75, 0.17 (the first 5 000 judged generations only; the side session had 0.69 on four seeds to 20 000). The judge does not see directions. It fills with grain like the others, by 10 000 generations on some seeds.
- The three implementations agree on every cell: with headings at 5, 11 and 16, with a climate and without, all weights, both shapes, `fair` 7, reach to 10. Without climate and heading the CPU stepper writes the same bytes as before.
- For a birth the CPU stepper's shortcut for places with one genome near is not enough once a birth is counted elsewhere: it must still ask whether a parent reaches the cell.

![Whirls on seeds 3, 7, 11 and 21](notes/whirls.jpg)

### Mirrors on Evo's life (2026-12-31)

The fringe side session (branch `claude/evo-fringe-eddd9c`) made pictures in which every lineage is a camera pointed at the screen it is drawn on. The user likes them best and asked how they go together with Evo. Two ways were tried on copies of the page.

- **As a look: works**, and is in the page now (next section). The rule is untouched. Related cells that touch form a *body*; every body is a mirror with a centre (where it was founded), a turn, a zoom, a number of arms and a tint. A body founded on the ground of another inherits its mirror, a little changed. The living cells and the borders of the bodies give the light, and the mirrors show it to each other without end. On `whirls` and `islands`, 28 seconds and 4 200 generations each, the pictures stay rich and keep changing (`notes/mirrors.jpg`).
  - It is Evo that moves it: with Evo's cells frozen the brightness pattern changes by 0.19 of its mean in a second against 0.45 and 0.50, and the bodies stay where they are.
  - Two faults on the way: the picture bleached after some thousand generations (cured by holding its mean light and lifting local contrast), and one body could cover the grid and show a straight seam (a body now reaches 0.22 of the grid and lives 1 400 to 3 400 drawn passes).
  - Large flashes, sixteen areas, films of 30 pictures a second: none. 3.5 ms a picture on the Quadro at a grid of 256.
  - The light must come mostly from the borders. With much light from the cells it is a coloured fog.
- **As a rule: does not work.** The cells counted their neighbours through a mirror, for births only and for births and survival, all the time and for 40 or 90 generations out of 480. The first hundred generations from the start are a fine folded ornament; after that evolution drops the mirror, and where it cannot, the pattern is noise.

![Islands through mirrors](notes/mirrors.jpg)

### Mirrors in the page, all bands of the music, a complete pause (2026-12-31)

- **mirrors** is a button beside **music** (V). It changes only the drawing, restarts nothing, and goes into the address as `&mirrors=1`. A saved performance leaves it out.
- **The middle notes were not shown and not used.** The bar stood still because its id was given twice in the page. Apart from that, bass, middle and treble drove nothing: only loudness and beats did. Now each has something to do:

  | | plain picture | mirrors |
  |---|---|---|
  | bass | pace, up to half more or less (`push`) | zooms the mirrors, lights their borders |
  | middle | turns the hues, up to 0.14 of a circle | turns the mirrors |
  | treble | fuller or paler colours (at first the white of newborn cells) | sharpness |
  | a beat | a bloom | a bloom, and a new mirror founded there |

  Each band is taken against its own mean of the last seconds, so music without a bass does not run slow.
- What it does (`evo-music-follow.mjs`, 14 s of each track, ring world, blooms): in the plain picture motion rises at a beat by 63% of its mean instead of 42% on `floor`, by 20% instead of 16% on `song`. The hues do not show in that number. In the mirrors, with first strengths that were too weak, 0.0012 on `floor`; with a picture that follows faster (`quick`), about five times that. Tiles over three flashes a second: none, in both, on `song`, `floor` and `broken`; the worst had 2.5.
- **Pause left things moving:** the mirrors went on reflecting each other, the calm light of the plain picture went on settling for about a second, and a song played by the page itself went on. All of it stands still now; the view can still be moved. The sound of another program goes on, the page cannot stop it.
- Not known: how it looks on real music, and the frame rate on a full screen.

### Strobe and grain in whirls, and what the light does about it (2026-12-31)

The user, on the page without mirrors, with music and without: much more grain and flashing than before, less change. Right on all three.

- **The world, not the music.** `whirls` as it was (birth range 47, takeover 32) had squares of cells that switch on and off every generation: up to 30 flashes a second in 18 to 106 of 256 squares at generations 1 500 to 6 000, where `islands` had next to none after 3 000. The effects of the music added 2 to 10% to the flicker of single cells. It had been filmed with mirrors and music (two generations a frame) but never measured alone, and `evo-try.py` compared generations two apart, which is blind to a flip on every generation. It has a column `strobe` now.
- Every world strobes in its first few thousand generations; whirls went on (9.6% of the grid on average to 25 000, `islands` 1.4%; four seeds).
- **Air 6 (`D`) against the grain**, as in "What the grain is". `whirls` is now the rule of `worms` (birth range 24, takeover 4) with directions and air: 0.7% strobe, 50 to 83% alive at 40 000 on seeds 1 to 4, which were not used to choose it. Sunbursts and rings on three of the four seeds it was chosen on, fewer on the new ones; about one seed in three is uniform. `islands` with air: q over 0.6 in 93% of the frames instead of 76%, 74 to 81% alive instead of 87 to 91% (seeds 1 to 4, 35 500 and 40 000 generations). The other worlds are as they were.
- **The page takes two generations at a time** at every speed above 4 a second, so a flip on every generation is not drawn. Music did so before.
- **The calm light falls seven times as fast as it rises, and rises slowly where it has just fallen**, so a square that comes and goes stays dim. The old whirls now have at most 1.5 flashes a second (30 before), `islands` 2 (5.5) from generation 300 on, measured on the running page (squares of 16 cells, luminance averaged over all their pixels).
- Music a little stronger: bass moves the pace by up to 70%, the middle turns the hues by up to 0.2 of a circle. Treble no longer whitens newborn cells, which hid the beat (motion at a beat 1% instead of 9%); it makes the colours fuller. Motion rises at a beat by 66% on `floor` (43% without these effects) and by 14% on `song` (15%): on the song only the colours and blooms show more. Larger blooms were tried and taken back: they use up what may flash in a second, and strong beats went without.

### The speed control, and cells that fade in (2026-12-31)

The user: the world looks better now; the speed control works inconsistently, above all with music; and what about cells that are born transparent and become solid as they live?

- **Speed, measured on the running page** (generations a second; set 1 to 480). With music (`song`): 43, 55, 48, 44, 60, 98, 407, 404, 386, 388. The music had a pace of its own (160 to 400) and the control only a factor between 1/8 and 1.2 on it. In silence every setting was true until frames came late: the limit of generations a frame was halved after any five late frames, however far apart, and came back by one every half second, so after twenty stutters 480 gave 390.
- Now the setting is the speed. Music moves it between 0.65 and 1.65 times, with the bass between 0.4 and 2, and never over 480 (`pace`, `push`, `span` in `BLOOM`). The number stands beside the control. Until someone moves it, it stands at 60 in silence and goes to 240 while music plays, which is about the pace music had. At slow settings blooms are at least 4 generations apart (they take two at once). The limit gives way only when several frames running are late with many generations in them, and returns in a second or two (`pacing()`). At 480 the graphics card is at its limit (460 to 500 in silence at 1280 x 720).
- **Fading in** (`fade`, 40): a cell is drawn at a tenth of its colour when born and two thirds of the way to solid after 40 generations. The white flash of the newborn and the darkening with age are gone. What lasts stands out, grain sinks back. Light swings per cell a second, before and with it: `islands` at 20 000 0.50 and 0.08, ring world at 8 000 1.74 and 0.75, under the song `islands` 3.93 and 1.10, `whirls` 5.57 and 1.10. The picture is darker where life is short (ring world: a third of the light). Tried 6 to 150: under 20 grain still shows, over 70 busy worlds go dark.
- Blooms are newborn cells and faded with the rest, so a bloom is drawn solid from the start for 0.3 s and joins the others by 0.8 s (`fresh`). Motion at a beat on `floor`: 103% over the rest, 71% without fading; on `song` as before.
- `fade in` is a control in the world panel; `&fade=0` in the address is the older picture. The mirrors do not use it.
- Check of the speed: `tools/evo-speed.mjs`.

## Prior work

- Larger than Life (Kellie Evans): the rule family. Golly's help page lists named rules in it.
- Flow-Lenia (2023): rule parameters carried by matter in a continuous automaton, several species at once. The closest existing thing to this plan.
- Bedau–Packard evolutionary activity: tells ongoing evolution apart from mutation churn by comparing against a neutral shadow run. Candidate refinement of measure 5.
- MAP-Elites (Mouret and Clune): the search.
