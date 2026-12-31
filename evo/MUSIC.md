# Evo plays along with music

1. Start Evo:

   ```bash
   python3 tools/evo-music.py
   ```

2. Open the address it prints and press **music** (or M).
3. Play anything on this computer: VLC, YouTube, a game.

The page hears what the current output device plays, whichever program it comes from, and follows when the output changes. The panel names the device and says so when no sound comes from it. It never listens to a microphone: anything that is not an output is passed on as silence. The volume does not matter, and what you hear does not change. It needs PipeWire (`pw-record`, `pw-dump`).

**Without the server.** `dist/evo-music.html` is the same thing in one file, which opens from disk or can be published: **play music** asks for music files (or drop them on the page) and plays them one after another, with a pause button and a slider for the place in the song. The files stay on the device. A page that does not come from `tools/evo-music.py` cannot hear the rest of the computer.

Keep Evo in front: a page behind another tab or fully covered draws about once a second. Play a YouTube video in another window or a tab behind. **F** is full screen; the panels hide while the pointer rests.

**speed** is in generations a second. Music moves it around that: down to 0.4 times in quiet parts, up to 2 times in loud ones with much bass, never over 480. Until you move the control it stands at 60 in silence and at 240 while music plays. Under **advanced**, **a beat** chooses how the world answers:

| | loudness | a beat | bright or dark sound |
|---|---|---|---|
| sows a bloom (the default) | pace, update chance `P` | in one place the stripes turn into another kind, in a colour of its own; their neighbours take the place back within about half a second, and now and then the new kind stays | low: large, broad stripes; high: small, fine grain |
| breaks the whole pattern | pace, `P` | breaks the whole pattern for about 0.1 s, and a burst of generations knits it again | |
| follows the tone | pace, `P` | a burst | dark ring, middle flat, bright near |
| does nothing | pace, `P` | | |

With blooms, the bass also pushes the pace, the middle notes turn the colours and the treble makes them fuller.

**mirrors** (V) draws the same world as mirrors of itself. There the bass zooms them and lights their borders, the middle notes turn them, the treble sharpens them, and a beat that sows a bloom also founds a new mirror.

**pause** stops the world, the picture and a song the page plays itself. It cannot stop another program's sound.

Stronger beats make larger blooms. When the bass and the kick come in, or come back after some seconds without them, five bloom at once across the view, at most once in 8 seconds; the loudness does not matter. The same happens when everything had stopped, and in music without bass when it is loud again after a long quiet stretch. Music without drums sows a bloom on each note it can tell apart, and small, soft ones where the sound swells slowly. A sound on the left or right lands on that side; others are spread over the part of the grid in view.

**bloom** sets how much of this there is: none at the left, more and larger blooms toward the right, with more of them from hats and notes. It acts at once, and this browser remembers it. Whatever it is set to, the blooms of any one second cover at most a fifth of the view, so that they cannot make the whole picture flash.

However fast the pattern moves, the brightness of each part of the picture changes over about a third of a second, so that the parts do not flash. Colours and shapes change at once. Small patches can still flicker faster than three times a second under very loud, dense music.

A new world is noise for its first few thousand generations. With music on it is grown to generation 6 000 at full pace first, which takes about 12 seconds on a laptop's graphics card; the panel shows how far it is. With reduced motion set in the system it is not.

**save**, under **advanced**, writes a performance: the address, every generation since the seed with its settings, and a fingerprint of the cells. Load it with **load** or drop it on the page. It replays without sound and says at the end whether the cells are the same.

The sound stays on this computer: `tools/evo-music.py` answers on 127.0.0.1 only, reads the output only while a page has music on, and other web sites cannot read it.
