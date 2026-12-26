# Evo plays along with music

Start the server `evo-music` from `.claude/launch.json`, or:

```bash
python3 -m http.server 8092 --bind 127.0.0.1
```

Open this address (the ring version of the base world):

```
http://127.0.0.1:8092/evo/index.html?n=256#sp=R5,B25..42,S24..46,W-1;R3,B8..14,S6..14,W-1&mu32=279429&r=1..6&w=-1..-1&kin=3&L=160&D=0&P=225&bw=47&sw=0&K=32&shape=1&prof=2&start=patches,0.5&seed=2304955781
```

The panel **music** is at the bottom left.

- **A file:** press **file**, or drop an audio file on the page.
- **YouTube:** play the video in another Chrome tab. Press **tab**, choose that tab, switch on "Also share tab audio". Evo stays in front; keep it so, because a page behind another tab draws about once a second (a video in a tab behind plays on). A window or the whole screen has no sound on Linux.
- **VLC and everything else:** run `tools/evo-music-input.sh` in a terminal and leave it running. Press **input**; the page picks "Evo music" by itself. Ctrl+C in the terminal removes the input again.
- **F** is full screen; the panels hide while the pointer rests.

**speed** is the pace in silence; music lifts it to 480 generations a second. **moves** chooses how the world answers:

| | loudness | a beat | bright or dark sound |
|---|---|---|---|
| beats | pace, update chance `P` | breaks the pattern for about 0.1 s, and a burst of generations knits it again | |
| tone | pace, `P` | a burst | dark ring, middle flat, bright near |
| gentle | pace, `P` | | |

In all three the loudness of a whole section moves the slow settings: life `L` and takeover `K`.

**save** writes a performance: the address, every generation since the seed with its settings, and a fingerprint of the cells. Load it with **file** or drop it. It replays without sound and says at the end whether the cells are the same.

The page analyses the sound itself and sends it nowhere.
