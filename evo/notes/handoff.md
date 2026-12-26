# Hand-off, 2026-12-26: Evo, from the cloud session to a local one

Branch `claude/eager-montalcini-661364`. The plan is `evo/PLAN.md`, "Next steps".

**Done**
- Step 1, the disc neighbourhood (`shape=1`), is in the page, the CPU reference and the tools.
- Step 2, the new base world and child 10, filmed to 100 000 generations on two seeds. Both stay alive to the end. On both seeds the base is calmer (2% of cells change per two steps, against 6 to 8%), fuller, and has no favoured direction; child 10 keeps its straight stripes. Score and novelty do not separate them. Numbers: progress log, 2026-12-25; picture: `evo/notes/base-vs-child10.jpg`.
- Suggestion: take the disc as the base and go on. A blind vote is pointless here, the stripes show which is which.

**Next: step 3, distance weights**, the global test first (flat, near, ring; same worlds, at least two seeds). Nothing is written yet.
- Write the exact text in `evo/PLAN.md` first. The rule then changes in three places: `evo/evo.js`, `tools/evo-ref.mjs`, `tools/evo-fast.c`.
- An idea to save work, not tested: with radii up to 6 (as in the base world) the disc has at most 136 cells, so weights 0 to 3 keep every limit at 408 or less, inside the present 9 bits. The global test then needs no new genome packing; limits scale with the total weight.
- Flat must give exactly the cells of today.

**Check on your GPU first**, since the cloud only had software rendering: `GPU=1` with `check2:` in both shapes, and the speed of the disc against the square.

**Good to know**
- `live/` is only on your computer. `4:10:shape=1:L=160` in the tools is the base world, `4:10` is child 10.
- With a GPU use `tools/evo-timelapse.mjs`. `tools/evo-fast.c` and `tools/evo-cpufilm.mjs` are for machines without one.
- To open the base world: `npm run serve`, then `/evo/index.html?n=256#` and the address in step 1 of the plan.
