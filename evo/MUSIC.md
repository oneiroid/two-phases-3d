# Evo plays along with music

1. Start Evo:

   ```bash
   python3 tools/evo-music.py
   ```

2. Open the address it prints and press **music** (or M).
3. Play anything on this computer: VLC, YouTube, a game.

The page hears what the current output device plays, whichever program it comes from, and follows when the output changes. The panel names the device and says so when no sound comes from it. It never listens to a microphone: anything that is not an output is passed on as silence. The volume does not matter, and what you hear does not change. It needs PipeWire (`pw-record`, `pw-dump`).

Keep Evo in front: a page behind another tab or fully covered draws about once a second. Play a YouTube video in another window or a tab behind. **F** is full screen; the panels hide while the pointer rests.

**speed** is the pace in silence; music lifts it to 480 generations a second. **moves** chooses how the world answers:

| | loudness | a beat | bright or dark sound |
|---|---|---|---|
| ripples (the default) | pace, update chance `P` | drops a ring that runs out from one place and breaks the pattern only where it passes; the pace swells and falls | low: wide, slow and far; high: small and quick |
| beats | pace, `P` | breaks the whole pattern for about 0.1 s, and a burst of generations knits it again | |
| tone | pace, `P` | a burst | dark ring, middle flat, bright near |
| gentle | pace, `P` | | |

Stronger beats make stronger and wider ripples. A sound on the left or right lands on that side; others are spread over the part of the grid in view.

In all four the loudness of a whole section moves the slow settings: life `L` and takeover `K`.

**save** writes a performance: the address, every generation since the seed with its settings, and a fingerprint of the cells. Load it with **load** or drop it on the page. It replays without sound and says at the end whether the cells are the same.

The sound stays on this computer: `tools/evo-music.py` answers on 127.0.0.1 only, reads the output only while a page has music on, and other web sites cannot read it.
