# Brief: round neighbourhood in the app

Step 1 of "Next steps" in `evo/PLAN.md`, and only that step: no films, no distance weights.

Branch off `claude/eager-montalcini-661364` (not `main`, which lacks this work). Commit to a new branch and push it. Do not push to `claude/eager-montalcini-661364` or `main`, do not merge, do not open a pull request.

Read first: `CLAUDE.md` (section Evo); in `evo/PLAN.md` "Phase 2 rule, exact", the amendments 2b to 2g, "Next steps", and the log entry "review of the rules and of earlier decisions".

## What to build

1. A world-wide meta-rule `shape`: square (0, default) or disc (1). The disc of radius `r` is every offset `(i, j)` other than `(0, 0)` with `i*i + j*j <= r*r + r`. No hexagon.
2. First the text, "Phase 2h amendment, exact" in `evo/PLAN.md`: the cell count `M(r)` of the disc and every place that uses `M` (clamps, mutation steps, kin distance step, `bw` and `sw`, colour); the cells a count reads; the parent candidates (live cells whose own disc, with their own radius, contains the cell), in the unchanged scan order, for births and for takeover `K`. Air (`D`) stays along rows and columns. Hash, salts and the order of draws do not change. Shape 0 gives exactly the cells of before.
3. The page: shader and script in `evo/evo.js`, the panel control, `setMeta({shape})`, `state()`, `meta()`, and the address key `shape` (left out means 0).
4. Limits given in an address, `seedWorld`, `put` or `setMeta` are taken as they are, never silently rescaled. Decide what the panel does with the species' limits when the shape is switched, and write it down; keeping their share of the neighbourhood is the likely right choice.
5. The CPU reference `tools/evo-ref.mjs` and `tools/evo-ref-test.mjs`, written from the amendment's text and not translated from the shader.
6. `evo-shot`, `evo-search`, `evo-sweep`, `evo-timelapse` and `evo-ui` in `tools/` accept `shape` where they accept the other meta-rules. The random draws of existing sweeps stay the same: `shape` is not sampled.

`evo/notes/lab-shape.patch` is a working sketch (`?shape=1` is the disc). A hint, not the design: it fixes the shape at load, rescales limits inside `seedWorld`, and has a hexagon mode.

New base world at `n=256`, limits already the disc's; record it in `evo/PLAN.md`:
`sp=R5,B25..42,S24..46,W-1;R3,B8..14,S6..14,W-1&mu32=279429&r=1..6&w=-1..-1&kin=3&L=160&D=0&P=225&bw=47&sw=0&K=32&shape=1&start=patches,0.5&seed=2304955781`

## Checks

Software WebGL is enough. Playwright with Chromium is needed (head of `tools/evo-shot.mjs`); install it if it is missing. Name any check that could not run; never report it as passed.

- `npm run evo-ref`.
- `tools/evo-shot.mjs`, square: the r-pentomino gives 116 cells at generation 1103 under `rule:R1,B3..3,S2..3` at n 512; Bosco's oscillator has period 166; `check:` on several rules, radius 10 included.
- `check2:` with shape 0 and 1: one genome with mu32 0; two species in patches at w -2, 0 and 2; several mutating species with radii up to 10; `kin`, `L`, `D`, `P`, `bw`, `sw` and `K` switched on; a grid size that is not a power of two. At radius 1 both shapes are the same cells and must agree.
- Show that `check2:` can fail: break the disc test on one side, see the mismatch, undo it.
- Old worlds: three old addresses give the same cells and genomes after a few hundred generations as the page did before the change.
- Disc against the sketch: the patched page in a copy outside the repository, same genomes, limits, seed and meta-rules, same cells after a few hundred generations.
- `npm run evo-ui` on the source and, after `npm run build`, on `dist/evo.html`.
- Speed of shape 0 before and after on one fixed state. Software rendering shows the direction only.
- Look at screenshots of the base world with shape 1: curved borders, no stripes along rows and columns.

## Done

Amendment, both implementations, page, tools and docs (`evo/PLAN.md`, a "Phase 2h" bullet in `CLAUDE.md`, step 1 marked done) committed and pushed. Final message in simple words: branch, what was built, results of the checks, choices made where this brief left room, anything noticed wrong or missing. The repository is public: no personal details in files or commit messages.
