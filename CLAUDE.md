# Two Phases 3D, notes for Claude Code

A 3D port of a 2D canvas piece ("Two Phases"). No framework and no build step for development. `index.html` loads `src/style.css` and `src/main.js` as an ES module. three.js 0.160.0 comes from jsDelivr through the import map.

## Layout

- `src/sim.js` contains the simulation only (`export function createSim(N, hooks, opt)`). It has no DOM and no three.js, so it runs in Node.
- `src/main.js` holds rendering (three.js), sound (Web Audio), controls, HUD and the frame loop. It reads the sim's typed arrays directly.
- `src/style.css` is the HUD overlay.
- `scripts/build.mjs` inlines everything into `dist/two-phases-3d.html` and `dist/artifact.html`, and builds `petri/`, `life/` and `evo/` the same way (every module of their folder goes in, in order), Evo also as `dist/evo-music.html`.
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

A fourth piece: kinds of life with heritable rules compete on one grid, and music can play it. Raw WebGL 2, no shared code with the others. `evo/PLAN.md` is the reference: the exact rule and its amendments, the measures, what was tried and what came of it (progress log, "Own experiments"), next steps. `evo/MUSIC.md` tells how to use the music. Results go into the plan, not here.

**The worlds to start from** are the presets in `WORLDS` in `evo/evo.js` ("Runs of three minutes" in the plan has how they were found); the page opens in the first. The ring world, the one the user could not stop watching, is among them; the published version opens in it:

```
/evo/index.html?n=256#sp=R5,B25..42,S24..46,W-1;R3,B8..14,S6..14,W-1&mu32=279429&r=1..6&w=-1..-1&kin=3&L=160&D=0&P=225&bw=47&sw=0&K=32&shape=1&prof=2&start=patches,0.5&seed=2304955781
```

In the tools it is `4:10:shape=1:L=160:prof=2:K=32` (`seed=5` and any meta-rule can be added); that reads `live/sweep4/runs.jsonl`, so keep `live/sweep1` to `sweep4`.

The ring world tires: past some 100 000 generations dense grain settles in. Half the mutation prevents most of it but can die out (birth limits climb past half of all neighbours); with `clim=64&year=50000` as well it did neither ("Half the mutation, looked at for longer" in the plan). For a candidate default look at 250 000 generations or more.

### The rule

- A live cell carries a genome `(r, b0, b1, s0, s1, w, h)`, written `R5,B31..45,S30..57,W0,H3` (`H` left out at 0: a heading, the direction a kind grows in, measured against the slope of the climate). A rule is outer totalistic: the centre never counts (Golly's `M0`). Meta-rules, the same for the whole world: `mu32`, `rlo`/`rhi`, `wlo`/`whi`, `kin` (what counts as family), `L` (longest life), `D` (air), `P` (update chance), `bw`/`sw` (fixed window widths), `K` (takeover), `shape` (disc), `prof` (distance weights: 0 flat, 1 near, 2 ring, 3 round, the ring made even in every direction; 2 locks into diagonal stripes), `fair` (not in use, address only), `clim`/`year` (a climate that wanders: births easier in one part, harder in another, from a place the seed gives; off by default), `head` (how far headings reach, in 16ths of the radius; 0 turns them off).
- The text in `evo/PLAN.md` ("Phase 2 rule, exact" and the amendments) is followed literally, and the rule lives in three places that must agree bit for bit: the step shader in `evo/evo.js`, `tools/evo-ref.mjs` (written from the text, never from the shader) and `tools/evo-fast.c` (CPU stepper, AVX2, build line at its top). Write the text first.
- After a change to the rule: `check2:` in both shapes with `tools/evo-shot.mjs` (one genome with mu32 0; two species in patches at w -2, 0 and 2; several mutating species with radii up to 10; a grid that is not a power of two), `npm run evo-ref`, and `node tools/evo-fast-test.mjs <binary>`. Also: the r-pentomino gives 116 cells at generation 1103 (`rule:R1,B3..3,S2..3`), Bosco's oscillator has period 166.
- Limits are cell counts of the world's own shape (`M(r)`) and are only clamped when they come from an address, `seedWorld`, `put` or `setRule`. Only the panel converts them, when a kind's reach is changed (`sized()`).
- State: an RG8 texture (alive, age) and an RGBA16UI genome texture (`X = b0 + 512r`, `Y = b1 + 512(w + 2)`, `Z = s0 + 4096h`, `W = s1`, zero when dead), written together. Alive in RG8 and `X != 0` must always agree; every writer keeps them in step.
- The step has several shortcuts (folded wrap, tabled hash, late draws in the parent pick, `2k` for births in a one-genome area) that all give the literal rule's cells. Shaders are compiled per `shape`, `prof`, `fair` and with or without a climate and headings, so what is off costs nothing. Time a change on one fixed state: a changing grid measures the grid.

### The page

- `window.__evo`: `state()`, `setMeta(partial)` (no restart), `seedWorld({seed, species, density, layout, points})`, `put(x, y, rows, genome)`, `species()`, `meta()`, `census()`, `setRule(text)`, `step(n)`, `calm(seconds)`, `flat(on)` (plain colours, for the film tools). Every change in the panel restarts from the seed, and the address replays the run; a meta-rule left out means 0 (`P` 256).
- The panel speaks in per cent where a meta-rule is a share of 256 and in halves for w (`SHOWN`, `READ`); only what a person changes is written back. What to start from, texture, reach, mutation, climate and direction are in view, the rest is under `advanced`. Meta-rules that made no difference have no control (`shape`, `w`, `kin`, `D`, `P`, `sw`, `year`, layout and density) but still work from an address. A kind's colour comes from its rule unless one is chosen (`q.c`, `col=` in the address; `shade()` in the shader and the script must agree). `data-help` on a row makes its "?".
- Zoom out stops where the grid covers 30% of the screen; every change of the view goes through `zclamp` and `hold()`.
- Cells fade in: drawn nearly transparent when born, solid as they live (`fade`, 40 generations; `&fade=0` is the older picture). Blooms are drawn solid at once (`fresh`), or the beat would not be seen.
- The speed control gives the real generations a second; music moves it between 0.4 and 2 times. After a change to the loop or the pace: `tools/evo-speed.mjs` (real GPU, sound.wav and seconds a setting). `pacing()` limits the generations a frame.
- Calm light: each of 16 x 16 areas changes its brightness over 0.35 s, falls faster, and rises slowly where it keeps falling (`LIGHT`, `CALM`, `draw()`); only the drawing changes. The loop takes two generations at a time above 4 a second, so what flips every generation does not flicker. Every new world has to be checked for strobe without music and without mirrors (`strobe` in `evo-try.py`). Check: `tools/evo-light.mjs`.
- **Mirrors** (button, V, `&mirrors=1`, `__evo.mirrors(true)`): another way to draw the same cells (`BODY`, `GLASS`, `SEE`, `mirrored()`); the rule does not know of it. Feedback runs at 60 passes a second, not by frames. Paused means everything stands still, the light and the mirrors too (`still` in `loop()`). Check: `tools/evo-mirrors.mjs`, also on `dist/evo.html`.
- `npm run evo-ui` drives the panel, address and keys; also run it on `dist/evo.html` after a build.

### Music

- `python3 tools/evo-music.py` serves the page on 127.0.0.1 and streams the monitor of the current output to it (never a microphone). The local page has no file to choose, by the user's wish. A page served from anywhere else cannot hear the computer: there **play music** asks for files and the page plays them (`FILES` in `evo/music.js`). `npm run build` writes that version as `dist/evo-music.html` (opens from disk) and `dist/evo-artifact.html` (to publish), both starting in the ring world (`EVO_START`). Check: `tools/evo-music-file.mjs`.
- The music moves the generations per second, `P` and `prof`, and a beat sows a bloom (a disc of a related genome, `BLOOM`). Bass also pushes the pace; bass, middle and treble move the drawing (`feel` from `mapper()`, `hearing()` and `FEEL` in `evo.js`): hues and how full the colours are in the plain picture, zoom, turn and sharpness in the mirrors, where a beat also founds a mirror. It uses `__evo.music`: `drive(f)`, `play(n, set, touch)` (settings and cells lent for those generations only), `prepare(set)`. `analyser()`, `mapper()` and `recorder()` are plain functions, the same in Node.
- Never let the music touch `L` (every older cell dies in one step), `K` (raised one kind sweeps, lowered it fills with grain), `kin` or `mu32`.
- Keep the four things that hold large flashes under three a second: the calm light, an even number of generations a frame (`due()`), at most one break of the pattern in 0.46 s, blooms of any one second over at most `cap` (20%) of the view.
- After a change: `evo-music-synth.mjs live/music/sound` once, then `evo-music-beats.mjs` and `evo-music-field.mjs` (known answers, no GPU), `evo-music-touch.mjs` (local passes, replay), `evo-music-ui.mjs` (also on `dist/evo.html`), `evo-music-file.mjs`. `EVO_SET='mu32=139715&clim=64&year=50000'` changes the world the music tools play. For what is seen: `evo-music-change`, `-sheet`, `-follow`, `-live` (real time), `-alive` (minutes of loud music), `-film`.

### Experiments

- On the GPU one job at a time: `flock /tmp/evo-gpu.lock <command>`, with `NODE_PATH=$(npm root -g)`; `GPU=1` for `evo-shot.mjs`, `GPU=0` for software in most others.
- **Start here:** `python3 tools/evo-try.py <name> <world>[:k=v,...] ...` compares up to 16 worlds in under three minutes on the CPU, judged on their best stretch, not their end; a self-refreshing page and a sheet of pictures in `live/try/<name>/`. Differences under 0.15 on two seeds mean nothing. The user wants runs of three minutes at most.
- `tools/evo-search.mjs <out> <gens> <every> known|sample|breed …` runs worlds, stores genomes and pictures, and scores them (`lively()` in `tools/evo-measure.mjs`). `EVO_PAGE='live/x/index.html?a=1&'` runs a scratch copy of the page, the way to try a rule before it is written into the three places; with the change off it must give the same `raw/` bytes.
- `tools/evo-timelapse.mjs` makes films with a gallery page, `tools/evo-novelty.py` measures whether new textures still appear late, `tools/evo-cpufilm.mjs` films without a GPU, `tools/evo-sweep.mjs` was the first sweep's runner.
- Judge by pictures and films. The scores are filters: neither `lively()` nor novelty orders good worlds, and both have rated grain or speckle high. A world may wear out late if it was interesting before (the user's view); how long it lasts still takes 100 000 generations and several seeds to tell.
- What goes wrong again and again: a kind that survives in any crowd takes over and the grid becomes dense grain (85% alive and more). Check the share alive and the leaders' upper survival limit.

## Known gaps

- Visual checks so far have been headless SwiftShader screenshots only, not a real GPU.
- The force loop is O(n²) per substep, with up to 24 substeps at high time rates. It runs at about 1 ms per step for N = 80 in Node.
- The on-screen hint names mouse controls on touch screens too.
- Petri has only been seen in headless SwiftShader, and its long-run behaviour is checked to 30 000 steps on a 256 dish. The greed gene drifts slowly toward greedy; what happens far beyond that is not tested.
