# Field recordings

The original recordings below were released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). No connection to Freesound is needed at runtime.

- [Kayak or Canoe, Paddling on Lake](https://freesound.org/people/CHallSmith/sounds/870597/) by CHallSmith. Eight entries and separate blade lifts were selected from the stereo recording, filtered and centred for positional playback.
- [Water lapping at shore on McClintock Bay](https://freesound.org/people/SoundsLikeYukon/sounds/758708/) by SoundsLikeYukon. A stereo passage from Marsh Lake, Yukon, was filtered, levelled and crossfaded into a continuous shoreline layer.

The resulting compact asset is `src/lake-sounds.mp3`. To reproduce it, save the [paddle](https://cdn.freesound.org/previews/870/870597_18412227-hq.mp3) and [Marsh Lake](https://cdn.freesound.org/previews/758/758708_1544275-hq.mp3) previews in a folder as `870597.mp3` and `758708.mp3`. With NumPy, SciPy and FFmpeg installed, run `python tools/prepare-audio.py path-to-folder` from the repo root. The procedural fallback and engine use the same local Web Audio graph.
