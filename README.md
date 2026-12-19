# Two Phases 3D

A 3D simulation of a network under load. Nodes link when they touch, links carry force, and the structure alternates between two outcomes:

- **Collapse.** A heavy hub tears, splits into fragments (fission), and a crack runs through the loaded links while the fragments split other heavy nodes. The structure disperses. A shallow collapse keeps its level, and a deep one falls back by one level or to level 0.
- **Consolidation.** A node passes the mass threshold, heavy nodes absorb the light nodes within their reach, the surviving hubs link to each other, and their masses are rescaled. The hubs become the units of the next level.

While it grows, the structure regulates its own contraction from its load, which it sees with a delay that lengthens as it grows. The readout under the phase name shows D = k·τ against the π/2 stability limit and a 20 s trace of the load next to the delayed load. This follows the two-phase law in *Deus ex Futuro*.

Colour shows how close a part is to failing: grey-blue is safe, amber is loaded, red is about to break. Link thickness shows the force a link carries. A bowed link is compressed and a sagging one is slack.

## Run

ES modules do not load from `file://`, so serve the folder:

```
npm run serve        # http://localhost:8080
```

Any static server works (`python -m http.server 8080` too). three.js 0.160.0 loads from jsDelivr through the import map in `index.html`, so there is nothing to install.

## Controls

| Input | Action |
|---|---|
| Left drag | rotate the view (free 3D trackball) |
| Right drag, or Shift + left drag | roll around the view axis |
| Wheel, pinch | zoom |
| Middle button held, or Space held | slow motion (×1/3 of the base rate); drag up or down while holding to change it |
| Time slider | base time rate, ×0.05 to ×1.5, default ×1 |
| `1×` button | reset the base rate |
| Arrow keys, Q / E | rotate, roll |
| R | reset the view |
| M | mute |

On touch screens, one finger rotates and two fingers zoom and twist (roll). Slow motion on touch is set with the slider.

## Scripts

```
npm run build        # dist/two-phases-3d.html (single file) and dist/artifact.html (Artifact fragment)
npm run sim          # headless physics run that logs phase transitions
npm run sweep        # delay experiment: share of phases ending in collapse against the regulator's delay
NODE_PATH=$(npm root -g) node tools/screenshot.mjs out until:1 wait:700 snap:collapse   # headless screenshots (needs Playwright)
```

`npm run sim -- 80 480 0.42 6 0.8` takes nodes, seconds, gravity scale, max link degree and container scale.

## Petri

`petri/` is a second piece in the same repo: a cellular automaton with heredity, in raw WebGL 2 (no three.js). Open `http://localhost:8080/petri/` after `npm run serve`.

Every cell runs Gray-Scott reaction-diffusion. The feed rate belongs to the land, as a rainfall map that drifts over the torus, so each region grows its own body plan: waves in the dry, then spots, worms and mazes toward the wet. Each bit of life carries two genes that travel with it and mutate: its lineage (the hue) and its greed (how low its kill rate is). Soil remembers which lineage spent it and sickens that lineage there. A dense bloom therefore crashes on its own ground and another lineage takes the land, while sparse life can settle. That is the two-phase idea carried over from Two Phases: growth regulated late, ending in collapse or in consolidation.

| Input | Action |
|---|---|
| Drag | paint the lineage chosen on the gene map (`seed`), or erase (`wipe`) |
| Click the gene map | choose the lineage and greed to paint |
| Alt-click, or the `pick` tool | take the strain under the cursor |
| Right drag, two fingers, or the `move` tool | pan (the world wraps) |
| Wheel, pinch | zoom |
| 1 / 2 / 3 | life, genes, land (rainfall, and spent soil in the colour of who spent it) |
| P or Space | pause |
| [ and ] | brush size |
| C, N, R | cataclysm, new dish, reset the view |

`?n=256` (or 1024) sets the world size; the default is 512. An empty dish is reseeded.

```
NODE_PATH=$(npm root -g) npm run petri -- out run:20000 snap:life view:2 snap:land   # headless census and screenshots
```

## Life Rules

`life/` is a third piece: Conway's Game of Life and the rest of its family, in raw WebGL 2. Open `http://localhost:8080/life/` after `npm run serve`.

The rule is two rows of switches, shown on the page. Count the live cells among a cell's eight neighbours: an empty cell is born when that count is lit in the first row, and a live cell stays when it is lit in the second row. `B3/S23` is Life. Nothing else acts on the cells. A cell that has just been born flashes white and cools as it ages; a cell that has just died leaves a short teal trail.

| Input | Action |
|---|---|
| The switches | change the rule while it runs |
| The rule list | load a known rule with a start that suits it |
| Drag, two fingers | pan (the grid wraps) |
| Wheel, pinch | zoom, out to where the grid fills the screen once |
| Space or P, and `.` | pause, and one generation |
| N, C, R | new soup, clear, reset the view |

`?n=1024` sets the grid size (default 512), and the rule is kept in the address as `#B3/S23`.

```
NODE_PATH=$(npm root -g) npm run life -- out n:512 fill:none put:r-pentomino,256,256 run:1103   # must print pop 116
NODE_PATH=$(npm root -g) npm run life-ui   # every control, through real mouse, keyboard and touch input
```

## Evo

`evo/` is a fourth piece, on the way to rules that evolve. [evo/PLAN.md](evo/PLAN.md) has the goal, the phases and the exact update rule. Open `http://localhost:8080/evo/` after `npm run serve`.

Phase 2: every live cell carries a genome, a Larger than Life rule plus a kin weight, written `R5,B31..45,S30..57,W0`. A cell counts the live cells in the square of radius `r` around it, without itself. A neighbour with another genome counts `w/2`, with `w` from −2 to 2: `W2` counts it in full, `W0` ignores it, `W-2` subtracts it. A live cell stays when its own count is in the stays range. An empty cell takes a random live cell whose square reaches it as parent. It is born when the count by the parent's genome is in the born range, and inherits that genome; with chance μ one gene moves one notch. With one genome and μ = 0 this is phase 1. Phase 2b adds `kin`: a neighbour whose genome is within `kin` mutation notches of the counting cell's counts as its own kind (`kin = 0`, the default, means only the same genome). Phase 2c adds a lifespan `L`: a cell lives at most `L` generations (`L = 0`, the default, means no limit). Phase 2d adds air `D`: a live cell dies unless an empty cell lies within `D` steps along its row or column (`D = 0`, the default, means off). Phase 2e adds an update chance `P`: each generation a cell updates with chance `P/256` and otherwise keeps its state (256, the default, is every cell every time). Phase 2f adds fixed window widths `bw` and `sw`: above 0, the born and stays windows are `bw/256` and `sw/256` of the neighbourhood wide, and mutation only moves them. A cell's colour is a fixed smooth function of its genome, so related genomes look alike.

The readout (top left) shows the census as sparklines: alive (mean of the last two generations), change, blink (cells flipping on both of the last two steps, a period-2 strobe), structure (how much better the grid compresses than random cells at its density; 1 is noise), the effective numbers of genomes and of kinds, new genomes that took hold, and bodies (connected groups of live cells). `__evo.census()` returns the same numbers.

`npm run evo-sweep` runs many worlds headless with random meta-rules and scores each from the census; its live page lists the runs by score with thumbnails and replay links. The first sweep (200 runs) found that the score rewards the period-2 strobe, and that without it the best worlds are territories of kinds with striped interiors ([sweep1-noblink-top3.png](evo/notes/sweep1-noblink-top3.png)). Some worlds turn almost every cell over each step, so the odd step is close to the negative of the even one; the **×2** button (key 2) shows them on even generations only, where they are slow structured worlds ([twostep-view-run113.png](evo/notes/twostep-view-run113.png)). The score now checks alive on both steps and counts change over two steps.

The world panel (top right) holds the species (radius, w, born, stays; the menu adds a named Golly rule, × removes one), μ, the radius and w ranges that bound mutation, kin, the lifespan, air, the update chance, the window widths, how the grid starts (Voronoi patches or mixed cells, and the density) and the seed. Every change restarts from the seed. The address carries all of it, so a link replays the same run: `#sp=R5,B31..45,S30..57,W0;R3,B11..17,S8..18,W0&mu32=0&r=1..10&w=-2..2&kin=0&L=0&D=0&P=256&bw=0&sw=0&start=patches,0.5&seed=1`. A phase 1 address with one rule (`#R5,B34..45,S33..57`, or a Golly string such as `R5,C0,M1,S34..58,B34..45,NM`) still loads. Keys: Space or P pause, `.` one generation, N new seed, B restart, C clear, R recentre.

The default world, `R5,B31..45,S30..57,W0` against `R3,B11..17,S8..18,W0`, keeps both species: after 10 000 generations the first holds about 90% of the live cells and the second lives on in moving pockets ([phase2-compete.png](evo/notes/phase2-compete.png), generations 300, 3 000 and 10 000). With μ = 1e-4, new genomes appear and spread within a few hundred generations, but `W1` mutants then freeze the grid at about 77% alive by generation 1 000 ([phase2-mutation.png](evo/notes/phase2-mutation.png), generations 200, 450, 700 and 1 200). With kin 1 to 3 (μ = 1e-4, radius up to 6, w −1..1), mutant lineages take over 75 to 91% of the grid, but it fills to 87 to 96% alive and freezes by generation 3 000 ([phase2b-kin2.png](evo/notes/phase2b-kin2.png), generations 1 000 and 20 000). Adding a lifespan of 8 to 128 generations (kin 2) stops the freezing but not the filling: the grid stays at 1 − 1/L alive, most cells die of age and are replaced within a few generations, and up to L 64 the most permissive rules lead ([phase2c-L32.png](evo/notes/phase2c-L32.png), generations 2 500 and 20 000). Air of 1 to 3 cells keeps the grid at about 60 to 67% alive and moving, in bodies: a holed continent at D 1, islands at D 2, winding bands at D 3 ([phase2d-D3.png](evo/notes/phase2d-D3.png), generations 2 500 and 10 000). The leading rules are still the most permissive ones. Those air worlds end in a whole-grid period-2 strobe; an update chance below 1 breaks it, but leaves a frozen maze at P 128 and a noisy boil at P 200 to 240 ([phase2e-D3P128.png](evo/notes/phase2e-D3P128.png), [phase2e-D3P200.png](evo/notes/phase2e-D3P200.png)). With the window widths fixed (bw 31, sw 55), leaders can no longer be permissive: their windows move instead, down at D 3 and up at D 3 with P 200, and the grid keeps changing without a strobe, but it still reads close to noise ([phase2f-c-D3P200.png](evo/notes/phase2f-c-D3P200.png)).

```
NODE_PATH=$(npm root -g) npm run evo -- out n:512 rule:R1,B3..3,S2..3 fill:none put:r-pentomino,256,256 run:1103   # must print pop 116
NODE_PATH=$(npm root -g) npm run evo -- out n:128 rule:R5,B34..45,S33..57 fill:none put:bosco,64,64 period:400   # must print period 166
NODE_PATH=$(npm root -g) npm run evo -- out n:128 rule:R10,B123..170,S122..211 fill:.5 check:30   # one rule: GPU against the phase 1 CPU step, cell for cell
GPU=1 NODE_PATH=$(npm root -g) npm run evo -- out n:128 'meta:{"seed":6,"mu32":1073741824}' 'world:{"seed":6,"species":["R1,B3..3,S2..3,W0","R4,B9..30,S25..60,W0","R7,B75..110,S75..140,W0","R10,B150..250,S120..280,W0"],"density":0.35,"layout":"mixed"}' check2:200   # phase 2: GPU against tools/evo-ref.mjs, alive and genome of every cell
NODE_PATH=$(npm root -g) npm run evo-ref   # the CPU reference's own test
GPU=1 NODE_PATH=$(npm root -g) npm run evo -- out n:512 rule:R5,B34..45,S33..57 bench:2000   # speed on the real GPU
NODE_PATH=$(npm root -g) npm run evo-ui   # the world panel, the address and the keys
```
