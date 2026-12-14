# Recording a voice pack with OmniVoice

`generate.py` records every line of `assets/voices/voiceLines.json` with a
cloned voice ([OmniVoice](https://github.com/k2-fsa/OmniVoice)) and writes the
clips to `assets/voices/<voice>/<language>/`. What a voice pack is and how the
app uses it: `assets/voices/VOICE_LINES.md` and `helpers/VoiceLineCatalog.ts`.

```bash
cd apps/geonexia/frontend/scripts/voice-lines
VOICE_REF_AUDIO=/path/to/reference.wav \
VOICE_REF_TEXT="What is said in the reference recording." \
  ~/Documents/GitHub/omni-voice/.venv-mps/bin/python generate.py --voice nils --language de
cd ../.. && node scripts/generate-voice-packs.js
```

Existing clips are kept, only missing lines are recorded. `--only id,id` limits
the run, `--force` records a line again. Listen to the result in the app:
Settings, "Sprachclips testen".

The reference recording of the voice is not part of this repository.

## What happens per line

1. The audio is generated (32 diffusion steps, fixed seed). The length is set
   from the number of syllables. Left to itself the model draws out short
   words, "fünf" took 0.9 seconds.
2. Silence at both ends is cut, every clip is brought to the same loudness.
3. Speech recognition transcribes the clip. A clip that says something else or
   is rushed is recorded again with the next seed, up to eight times. A line
   that never passes is marked with `CHECK` in the output.
4. The clip is stored as mono MP3, 24 kHz, 32 kbit/s, without metadata.

`report-<voice>-<language>.json` lists per line what the recognition heard, the
seed and the length.

## Requirements

- OmniVoice environment as in the `omni-voice` repository (`.venv-mps`, model cache in `models/`). Other location: `OMNI_VOICE_REPO`.
- A Python with `mlx_whisper` for the check: `VOICE_ASR_PYTHON` (default `~/Documents/GitHub/live-avatar/.venv/bin/python`).
- `ffmpeg` with `libmp3lame`.
