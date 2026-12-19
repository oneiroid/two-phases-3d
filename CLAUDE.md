# Two Phases 3D, notes for Claude Code

A 3D port of a 2D canvas piece ("Two Phases"). No framework and no build step for development. `index.html` loads `src/style.css` and `src/main.js` as an ES module. three.js 0.160.0 comes from jsDelivr through the import map.

## Layout

- `src/sim.js` contains the simulation only (`export function createSim(N, hooks, opt)`). It has no DOM and no three.js, so it runs in Node.
- `src/main.js` holds rendering (three.js), sound (Web Audio), controls, HUD and the frame loop. It reads the sim's typed arrays directly.
- `src/style.css` is the HUD overlay.
- `scripts/build.mjs` inlines everything into `dist/two-phases-3d.html` and `dist/artifact.html`, and builds `petri/`, `life/` and `evo/` the same way.
- `tools/headless-sim.mjs` runs the physics without rendering and logs phase transitions, with D at the end of each growth phase and the depth of each revolution.
- `tools/delay-sweep.mjs` is the Deus ex Futuro delay test (`npm run sweep`).
- `tools/screenshot.mjs` serves the repo, opens it in headless Chromium (SwiftShader WebGL) and steps the sim through `window.__tp3d.sim` to reach a phase, then saves screenshots.
- `Two Phases 3D Link Rules.md` documents every link and phase rule with its constants. Keep it in step with `src/sim.js`.

## Commands

- `npm run serve` serves the folder on port 8080.
- `npm run sim [-- N seconds gs maxdeg rs]` is the regression check for physics changes.
- `npm run sweep [-- runs seconds tau0,tau0,...]` repeats the Deus ex Futuro delay test (several minutes).
- `NODE_PATH=$(npm root -g) node tools/screenshot.mjs <out-prefix> until:0 warp:3 crawl:12 snap:growth until:1 wait:700 snap:collapse` checks the look of each phase (steps are listed at the top of the file; `VW`/`VH` set the viewport). Use it after any rendering change.
- `npm run build` must be run before publishing or sharing a single file. `dist/` is committed, so rebuild before committing a change to `index.html` or `src/`.

## Simulation

States (`view().state`): 0 growth, 1 collapse (fission chain), 2 dispersal, 3 consolidation.

- Node arrays are preallocated with `NM = 3N` slots. `act[i]` marks live slots, `abs[i] >= 0` marks a node being absorbed by node `abs[i]`.
- Links are objects in `bonds` with `u = tension / strength` as the load ratio. The load limits are `u > 1` (tension) and `u < -1.4` (compression). In growth an overloaded link yields (its rest length gives way, the load holds at the limit) and never breaks. Collapse starts when at least 10% of links have yielded within 0.5 s and one of them touches a hub. Links break only in collapse and dispersal.
- The drive `D` (the structure's might) grows superlinearly during growth and is capped at `3 + 0.3·level`. A growth phase that has not ended after 80 s collapses at its heaviest node (`gT` marks its start). This is only a safety net and does not fire in normal runs.
- Self-regulation (from the Deus ex Futuro two-phase law): the brake acts on the 97th-percentile link load as it was `tauD` seconds ago. `tauD` grows with total link stiffness and shrinks by `1 + 0.4·level`. `Dk = kG·tauD` (`view().Dk`) is the indicator, with π/2 as the stability limit. `brake` scales contraction by `1 − 2·brake` and gravity through `Deff = D·(1 − brake)`. The percentile matters: with the 85th, collapses start at hotspots around heavy hubs that the signal misses, and the collapse share no longer depends on the delay.
- Collapse: the crack runs into loaded links (chance `0.04 + 0.9·min(1, 1.2·su²)`), the intact part stays bound, and `depth` (share of heavy mass split) decides how many levels a revolution loses.
- In 2D, new links could not cross existing ones (a planar graph). In 3D, `crossesAny(i, j)` rejects a link that passes within `rad(k) + 0.1·SP` of another node, or within `0.16·SP` of an existing link (segment–segment distance). `MAXDEG` (default 6) caps links per node.
- The container is a sphere of radius `R = cbrt(N·SP³·3/4π)·rs`, with `SP = 100`. During collapse and dispersal the walls switch off ("leak") and nodes beyond `R + 50` are removed.
- Gravity is scaled by `gs = 0.42` against the 2D constants, because a 3D neighbourhood within the same cutoff holds about 3× more nodes.
- Sound and visual events go out through `hooks` (`pluck`, `tick`, `glide`, `pop`, `bif`, `hubs`, `creak`), so the sim stays silent in Node.

Reference run (`npm run sim`, N = 80, 480 s): cycles of about 6 to 35 s (median about 17 s), mean degree 4 to 6, a mix of collapses and consolidations (typically about 7 and 13). `npm run sweep` runs the delay experiment: the share of phases that end in collapse against the base delay `tau0`. The original 2D version had mean degree about 3 and similar cycle lengths. After any physics change, check that both outcomes still occur and that growth restarts.

## Rendering

- Every custom shader writes linear colour, and `OutputPass` converts to sRGB once at the end. Convert sRGB constants with `lin()` before passing them in.
- The renderer clear colour is 0 on purpose. Through the composer, three 0.160 encodes the clear colour twice (`#04060b` came out as `#222a3b`). The dark backdrop is the `sky` sphere instead.
- Ribbons (links, snapped halves, fragment tracks, motion streaks) are one instanced quadratic-Bézier strip, expanded toward the camera in the vertex shader. The material needs `side: DoubleSide`, because the strip's winding depends on view direction. Thin ribbons keep a 1.4 px minimum width and fade their alpha instead.
- Billboards (halos, flashes, level rings, link growth tips, and the rings for reach, fission shock fronts and the inward load-signal pulses) use additive `One/One` blending with premultiplied output. A sphere seen from outside is a circle, so those three are camera-facing rings, not sphere meshes, which washed the frame out when several overlapped.
- Motion: a new collapse plays in bullet time (`cine`, about 2.6 s, rate down to ×0.2) with the view leaning toward the hub that split; during consolidation the view leans toward the heaviest node. Both are off under `prefers-reduced-motion`.
- Pass order is RenderPass → AfterimagePass (trails, stronger in slow motion, cut while the view turns fast) → UnrealBloomPass → OutputPass.

## Controls and camera

- The camera orientation is the quaternion `camQ`. Drags rotate it about the camera's own axes through `turn(pitch, yaw, roll)`, so there is no fixed up direction and no pole. After 4 s without input the view tumbles slowly about a drifting axis (disabled under `prefers-reduced-motion`).
- Mouse input: left rotates, right or Shift + left rolls, middle held gives slow motion. Touch input: one finger rotates, two fingers pinch and twist.
- Time rate: `ts` eases toward `tsT`. `tsT = base`, or `base · SLOW · 2^(dy/70)` while slow motion is held, and at most `base · 0.2` at the start of bullet time. `base` is the slider value (log scale ×0.05 to ×1.5, default 1). Slow-motion visuals (letterbox, vignette, streaks, longer trails) follow `ts` through `es`.

## Publishing as a claude.ai Artifact

`dist/artifact.html` is the page without a document skeleton, which the Artifact publisher adds. External scripts may only come from cdnjs, jsDelivr `/npm/`, unpkg and a few others, pinned to exact versions. Fonts come from Google Fonts.

The live page is https://claude.ai/artifact/LroFEqexzxDVSuBSZ1v8ut. Republish `dist/artifact.html` there (same URL) after a change.

## Related documents

These are Claude Docs docs, edited through the Claude Docs connector, not by publishing files.

- Two Phases 3D: Link Rules, https://claude.ai/artifact/VHHuAyxi5KFVopZnsiLSe6. The published copy of the rules file. It points to the Deus ex Futuro doc for the delay-test results instead of repeating the table.
- Deus ex Futuro: Core Beliefs and the Dynamics of Transition, https://claude.ai/code/artifact/bc68a28d-1108-4411-bb46-ff3c73e643ee. This is the source of the two-phase law the sim follows. Section 9 holds the delay-test chart.

## Petri (`petri/`)

A separate piece: an evolving Gray-Scott automaton in raw WebGL 2, with no three.js and no shared code with `src/`. `petri/index.html` loads `petri.css` and `petri.js`. `npm run build` also writes `dist/petri.html` and `dist/petri-artifact.html`.

- State is two RGBA32F textures, stepped by one fragment shader into two render targets. A holds `U` food, `V` life, `S` soil, `T` trail. B holds the lineage gene (a hue, circular), the greed gene, and `own`, a vector on the hue circle that records which lineage spent the soil.
- The feed rate is not a gene. It comes from `rain(u)`, a drifting map (`P.year` steps per turn). The kill rate is `kMid(f) + (greed − 0.5)·KW`, which follows the patterned band of Gray-Scott. An earlier version made feed and kill the genes: the strain that survives on the least food (lowest feed + kill) always swept the dish, and below f ≈ 0.024 the travelling-wave strains overran everything. Do not move form back into the genes without a mechanism that counters this.
- Inheritance is particulate: each step a cell takes the genes of one source of its `V`, chosen in proportion to the matter received, with the resident weighted fourfold. Blending genes instead dilutes every mutant.
- Diversity is kept by soil sickness: on spent soil (`1 − S` past 0.25) the kill rate of the lineage that spent it rises by up to `kP`, falling off with hue distance (`kin`). Without it one lineage sweeps within a few thousand steps.
- The display blends strain colours, never gene values, because averaging hues invents colours that are not there.
- `tools/petri-shot.mjs` (`npm run petri`) is the regression check: it steps the dish headless, prints life, soil and the number of lineages, and saves screenshots. After a change to the sim, run 30 000 steps at the default 256 and check that `kinds` stays above about 10 and life stays between 20% and 60%.
- The live page is https://claude.ai/artifact/6arLMAg2mTku3WRzQHjjZr. Republish `dist/petri-artifact.html` there after a change.

## Life Rules (`life/`)

A third piece, on the branch `claude/life-rules`: the Game of Life and its family (outer-totalistic rules on eight neighbours), in raw WebGL 2. It shares no code with `src/` or `petri/`. It was written because Petri had too many rules to read as a cellular automaton, so keep it to the one rule.

- The rule is two bit masks over the neighbour count, `born` and `surv`. Birth on zero neighbours is disabled, because it makes the whole grid flash every generation.
- State is one RG8 texture: `r` alive, `g` generations in the current state (capped at 255). Age never feeds back into the rule; it drives the display (birth flash, cooling, dead trails) and the "changing" count. The step shader reads the eight neighbours with `textureOffset` on a `REPEAT` texture, which wraps the grid.
- The page has no editing tools: drag pans, wheel and pinch zoom. Tests write cells through `__life.put(x, y, rows)` (`texSubImage2D`).
- The census reads the grid back as `RG` when `IMPLEMENTATION_COLOR_READ_FORMAT` allows it, because converting RG8 to RGBA on readback cost more than the read. It adds to the history only when the generation has moved, so a paused grid is not called settled.
- The page counts on generations that are multiples of six, so blinkers and pulsars give the same numbers every time. "settled" means population and change held steady for eight counts.
- `tools/life-shot.mjs` (`npm run life`) is the regression check. After a change to the step shader: an r-pentomino on an empty 512 grid must have exactly 116 cells at generation 1103 (`n:512 fill:none put:r-pentomino,256,256 run:1103`), and a glider must keep 5.
- The grid wraps, so zoom out stops where it spans the screen's longer side (`zmin`); below that the same cells would show twice. Every way of setting the zoom goes through `zclamp`, resizes included.
- `tools/life-ui.mjs` (`npm run life-ui`) drives every control with real mouse, keyboard and touch input (pinch included) and checks the zoom limit and panning. Run it after a change to the page, and on `dist/life.html` after a build.
- The live page is https://claude.ai/artifact/EzDio9Bk2dEDBgn9UR6BWc. Republish `dist/life-artifact.html` there after a change.
- It has only been seen in headless SwiftShader, where a 512 grid runs at about 40 generations a second. Rules other than Life were checked by eye for a few hundred generations. The controls are checked by `npm run life-ui`, but not yet by hand on a real touch screen.

## Evo (`evo/`)

A fourth piece, toward rules that evolve: species with heritable rules competing on one grid, then an automated search for the settings that keep it open-ended. `evo/PLAN.md` is the plan (goal, world, meta-rules, the five measures of a healthy run, phases) and holds the exact phase 2 update rule. Keep it in step with the code. `life/` stays the exact radius-1 viewer.

- Phase 1 (done): Larger than Life, one rule for the grid. A rule is `{r, b0, b1, s0, s1}`, written `R5,B34..45,S33..57`: outer totalistic, the centre never counts (Golly's `M0`). `parseRule` also reads Golly's strings; `M1` lowers both survival limits by one. `r` goes up to `RMAX = 10`.
- Phase 2 (done): every live cell carries a genome `(r, b0, b1, s0, s1, w)`, written `R5,B31..45,S30..57,W0` (`W` left out means 2). The update is the text in `evo/PLAN.md`, "Phase 2 rule, exact", followed literally: integer counts doubled so `w/2` stays whole, the reservoir parent pick in the given scan order, the `pcg`/`rnd` hash, the mutation and clamp order. Do not "improve" it: `tools/evo-ref.mjs` (another session's CPU reference, written from the same text) must agree bit for bit. `tools/evo-ref.mjs` holds the phase 2 `step` and the phase 1 `stepPlain`; `npm run evo-ref` tests it. After a change to the step shader, run `check2:` on one genome with mu32 0, on two species in patches at w −2, 0 and 2, and on several mutating species with radii up to 10.
- Phase 2b (done): the meta-rule `kin` (0 to 15, default 0), from "Phase 2b amendment, exact" in `evo/PLAN.md`. A live neighbour counts 2 when `d(G, genome) <= kin`, where `d` counts mutation notches as the counting genome `G` sees them (limit differences in units of `G`'s limit step, rounded up); otherwise `G.w`. `kin = 0` is the phase 2 rule and keeps its own equality loop behind a uniform branch, at the same speed as before; the kin loop rounds up with a float reciprocal plus 1e-3, exact for the value ranges here. On one fixed dense state, kin 2 costs 17% more with one genome and 58% more with the default pair mixed.
- Phase 2c (done): the meta-rule `L` (lifespan, 0 to 255, default 0 = none), from "Phase 2c amendment, exact" in `evo/PLAN.md`. A live cell of age `a` (the RG8 `g` channel × 255) also needs `a + 1 < L` to survive; a cell at the end of its lifespan skips the count. `seedWorld` gives live cells age `rnd(x, y, 0, 0, 7) mod L` (255 when `L = 0`), `put` writes age 0, `setMeta` leaves ages alone. On one fixed state L 0 and L 64 cost the same as phase 2b.
- Phase 2d (done, exploratory): the meta-rule `D` (air, 0 to 8, default 0 = off), from "Phase 2d amendment, exact" in `evo/PLAN.md`. A live cell also needs a dead cell within `D` steps along its row or column (`air()` in the step, up to `4D` genome reads, run before the count). D 3 costs under 1% on one fixed state.
- Phase 3 census (in progress): `__evo.census(o)` (async) from "Phase 3 census" in `evo/PLAN.md`. It reads the RG8 state at `t − 1` (kept by `snap()`) and `t`; age 0 at `t − 1` marks a flip from `t − 2`, so two readbacks give three states. With no snapshot of `t − 1` it snaps and steps one generation. It also reads the genomes and returns alive and `aliveMean`, `change`, `blink`, `structure` (deflate through `CompressionStream` against a hashed random bitmap), `genomes`/`genomesEff`, `kinds`/`kindsEff` (single-link within `max(kin, 1)` over the top 1 500 genomes), `top`, `lead`, `leadChanges`, `novelty` (5 000-generation window), `bodies`, `bodyMean`, `bodyMax`, `of` (shares of given genomes) and `ms`. About 70 to 100 ms at 512², a few percent of 500 generations of stepping. The readout runs one every 3 s while playing and draws eight sparklines (`SPARK`). `tools/evo-census.mjs` logs it (the line, the jsonl with the old fields kept, screenshots).
- State: the RG8 texture (alive, age) and an RGBA16UI genome texture (`X = b0 + 512r`, `Y = b1 + 512(w + 2)`, `Z = s0`, `W = s1`, zero when dead), ping-ponged together; the step writes both through two draw buffers. Alive in RG8 and `X != 0` must always agree: every writer (`upload`, `setRule`) keeps them in step, and the shader reads aliveness from the genome.
- Speed tricks in the step, all giving the same cells as the literal rule: the torus wraps by one compare-and-fold per coordinate (`wx`) instead of `%` (16% faster; `texture()` on REPEAT textures was 8%); the `k`- and `gen`-dependent half of `rnd` is tabled on the CPU each generation (`T`, 443 uniforms; an R32UI table texture was no faster); the parent scan runs to `min(rhi, rcap)`, where `rcap` is the largest radius any genome on the grid can have (reset on a full rewrite, raised to `rhi` once μ > 0); draws start at the first candidate whose genome differs from the first candidate's; and when every live cell in the scanned square has one genome, the birth count is `2k` without a second pass. Time any change on one fixed state, and check the cells it produces: a timing on a changing grid mostly measures how the grid changed.
- Page interface (`window.__evo`): `state()` (alive, age and genome of every cell, `gen`, meta), `setMeta(partial)` (`seed`, `mu32` or `mu`, `rlo`, `rhi`, `wlo`, `whi`, `kin`, `L`, `D`; no restart), `seedWorld({seed, species, density, layout: 'patches' | 'mixed', points})` (from the seed with `rnd` salts 3 to 6; sets the seed meta-rule; options left out keep their values), `put(x, y, rows, genome)`, `species()`, `meta()`. Phase 1 calls still work: `setRule(text)` gives every live cell that one genome and leaves the cells where they are, `rule()` is the first species, `reset(d)` starts a new seed at density `d` (`null` clears).
- Display: a newborn flashes toward white, cells darken with age, dead cells leave grey trails. Colour is `gcol(genome)` in the display shader, a fixed smooth function: hue from the birth range's centre as a share of `M(r)`, plus the survival centre, radius and w; saturation from the survival width. `gcol` in the script is the same function, for the panel's swatches.
- Panel and address: species rows, μ (log slider, 0 then 1e-7 to 1e-1 in quarter decades), the radius and w ranges, kin, life (`L`), air (`D`), start layout and density, seed. Every change restarts from the seed, and the address (`#sp=…;…&mu32=…&r=1..10&w=-2..2&kin=0&L=0&D=0&start=patches,0.5&seed=…`; `kin`, `L` or `D` left out means 0) replays the run. A phase 1 address with one rule still loads.
- `tools/evo-shot.mjs` (`npm run evo`) is the regression check (the other session owns it). After a change to the step shader: the r-pentomino gives 116 at 1103 under Life (`rule:R1,B3..3,S2..3` is needed now that the default world is not Life), Bosco's oscillator has period 166, `check:` agrees on several rules including radius 10, and `check2:` agrees with the CPU reference on worlds with several species, every `w`, mutation and a grid size that is not a power of two. `GPU=1` launches Chromium on the real GPU through Vulkan (a Quadro RTX 3000 here).
- Speed on that GPU at 512² (`bench`, one genome, a soup that thins out): 7 700 generations a second at r = 1, 1 200 at r = 5 and 380 at r = 10 (phase 1: 20 000, 2 900 and 820). The default two-species world runs at about 590, and at about 210 with μ > 0, because the parent scan then reaches `rhi` = 10; a lower `rhi` keeps it fast. On one fixed dense soup a step at r = 5 costs 4.7 times phase 1: every tap reads an 8-byte genome and compares four channels, where phase 1 added one byte.
- `tools/evo-ui.mjs` (`npm run evo-ui`) drives the world panel, the address (including a replay check) and the keys. Run it after a change to the page, and on `dist/evo.html` after a build.
- Findings so far: Bosco (`R5,B34..45,S33..57`) dies out from a soup, so it cannot be a competing species. The default pair `R5,B31..45,S30..57,W0` and `R3,B11..17,S8..18,W0` coexists for at least 10 000 generations at about 90/10. Most other pairs tried sweep within 500 generations or freeze. With μ > 0: with w kept at or below 0, mutants appear but never establish (a lone mutant counts its neighbours as foreign); with w allowed up to 1 or 2, mutants spread and then the grid freezes (w = 1) or fills (w = 2) within about 1 000 to 5 000 generations. With kin (default pair, μ = 1e-4, rhi 6, w −1..1, seed 1, 20 000 generations): at kin 1, 2 and 3 mutant lineages do take hold (75%, 82% and 91% of the grid, 48 to 56 genomes; the top genome is a mutant with a lower birth limit or a larger radius), but the grid is 80 to 88% alive by generation 1 000 and frozen (under 0.1% of cells changed per 500 generations) by generation 3 000, at 87%, 90% and 96% alive. Kin lets a mutant that is born more easily count its parent species as its own, so the greediest rule floods the grid. kin 0 freezes at 77% by generation 1 500. Screenshots: `evo/notes/phase2b-kin{1,2,3}.png` (generations 1 000 and 20 000). With a lifespan (same world, kin 2, L = 8, 16, 32, 64, 128): no run freezes or dies, and every run fills: alive settles at 1 − 1/L to within 0.003 (88% at L 8, 99% at L 128), the mean age of live cells at about (L − 1)/2, and 84 to 95% of deaths are of age. Cells live out their span and the cell is reborn within a generation or a few, so the grid is a clock. The leading genome changes every few thousand generations, but among near-equals (top share 6 to 20%). At L 8 to 64 the leaders end near the most permissive corner: radius 6 (= `rhi`), birth from 1 to 11, survival from 0 to 5 (for example `R6,B1..65,S0..77,W0` at L 8). At L 128 they are `R4` with `W1` and birth from 23 to 31. Screenshots: `evo/notes/phase2c-L{8,16,32,64,128}.png` (generations 2 500 and 20 000). With air (same world, kin 2, L 0, one seed, 10 000 generations) the grid neither fills nor freezes: at D 1, 2 and 3 it holds 64%, 67% and 59% alive, 27%, 24% and 38% of cells change per 500 generations, 36 to 38 genomes, mean live age 9, 19 and 28. It forms bodies: D 1 a continent full of round holes, D 2 islands and a holed continent, D 3 winding bands about 10 to 20 cells wide, with small crosses between them at D 2 and 3. Adding L 32 at D 3 gives much the same (60% alive, 47% changing, 21 genomes, mean age 4.5, so cells die of air, not age). The leaders are still the permissive corner (`R6,B1..45..55,S0..65..82,W0`): air shapes the grid but does not make permissive rules costly. Screenshots: `evo/notes/phase2d-D{1,2,3}.png` and `phase2d-D3-L32.png` (generations 2 500 and 10 000).

## Known gaps

- Visual checks so far have been headless SwiftShader screenshots only, not a real GPU.
- The force loop is O(n²) per substep, with up to 24 substeps at high time rates. It runs at about 1 ms per step for N = 80 in Node.
- The on-screen hint names mouse controls on touch screens too.
- Petri has only been seen in headless SwiftShader, and its long-run behaviour is checked to 30 000 steps on a 256 dish. The greed gene drifts slowly toward greedy; what happens far beyond that is not tested.
