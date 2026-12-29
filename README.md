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

`evo/` is a fourth piece: kinds of life with rules of their own compete on one grid, and the rules change by inheritance and mutation. Music can play it.

Every living cell carries a rule. In each generation it counts the living cells within its reach and stays alive if the count fits its rule. An empty cell takes a random living cell that reaches it as its parent; if the count fits the parent's rule, a cell is born there and inherits the rule, now and then with a small change. The rest of the settings are the same for the whole world: who counts as family, how long a cell can live, how the distance of a neighbour matters, how easily one kind takes ground from another. [evo/PLAN.md](evo/PLAN.md) has the exact rule, everything that was tried, and what came of it.

`npm run serve`, then open [a good world to start from](http://localhost:8080/evo/index.html?n=256#sp=R5,B25..42,S24..46,W-1;R3,B8..14,S6..14,W-1&mu32=279429&r=1..6&w=-1..-1&kin=3&L=160&D=0&P=225&bw=47&sw=0&K=32&shape=1&prof=2&start=patches,0.5&seed=2304955781). The first few thousand generations are noise; then stripes, borders and islands form.

The panel at the top right changes the world; the "?" beside a setting explains it, and every change starts the world again from its seed. The address holds the whole world, so a copied link shows the same run. Keys: Space pause, `.` one generation, N new world, B restart, R recentre, M music, F full screen.

**With music.** `python3 tools/evo-music.py` serves the page and lets it hear whatever this computer plays; see [evo/MUSIC.md](evo/MUSIC.md). `dist/evo-music.html` is one file that needs no server: it plays music files you choose.

Checks:

```
NODE_PATH=$(npm root -g) npm run evo -- out n:512 rule:R1,B3..3,S2..3 fill:none put:r-pentomino,256,256 run:1103   # must print pop 116
NODE_PATH=$(npm root -g) npm run evo -- out n:128 rule:R5,B34..45,S33..57 fill:none put:bosco,64,64 period:400   # must print period 166
NODE_PATH=$(npm root -g) npm run evo -- out n:128 rule:R10,B123..170,S122..211 fill:.5 check:30   # one rule: GPU against the phase 1 CPU step, cell for cell
GPU=1 NODE_PATH=$(npm root -g) npm run evo -- out n:128 'meta:{"seed":6,"mu32":1073741824}' 'world:{"seed":6,"species":["R1,B3..3,S2..3,W0","R4,B9..30,S25..60,W0","R7,B75..110,S75..140,W0","R10,B150..250,S120..280,W0"],"density":0.35,"layout":"mixed"}' check2:200   # phase 2: GPU against tools/evo-ref.mjs, alive and genome of every cell
NODE_PATH=$(npm root -g) npm run evo-ref   # the CPU reference's own test
GPU=1 NODE_PATH=$(npm root -g) npm run evo -- out n:512 rule:R5,B34..45,S33..57 bench:2000   # speed on the real GPU
NODE_PATH=$(npm root -g) npm run evo-ui   # the world panel, the address and the keys
```
