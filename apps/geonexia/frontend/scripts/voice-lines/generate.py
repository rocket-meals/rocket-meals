"""Record a voice pack for the announcements with OmniVoice (voice clone).

Reads the lines to record from assets/voices/voice-lines-<language>.tsv and
writes one small mono MP3 per line to assets/voices/<voice>/<language>/.
Afterwards run `yarn workspace geonexia generate:voices`.

Usage:
    VOICE_REF_AUDIO=/path/reference.wav VOICE_REF_TEXT="..." \
        ~/Documents/GitHub/omni-voice/.venv-mps/bin/python generate.py --voice nils [--only id,id] [--force]

Each clip is generated, cut to the spoken part, levelled, checked with speech
recognition (a wrong or rushed clip is generated again with another seed) and
encoded. See README.md next to this file.
"""

from __future__ import annotations

import argparse
import json
import os
import random
import re
import subprocess
import tempfile
from difflib import SequenceMatcher
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP = HERE.parent.parent
VOICES_DIR = APP / "assets" / "voices"
MODEL_LANGUAGES = {"de": "German", "en": "English"}

OMNI_VOICE_REPO = Path(os.environ.get("OMNI_VOICE_REPO", Path.home() / "Documents/GitHub/omni-voice"))
os.environ.setdefault("HF_HOME", str(OMNI_VOICE_REPO / "models"))
os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

MODEL_ID = "k2-fsa/OmniVoice"
MODEL_REVISION = "c5fdb5ccb189668d56333f77ba2629f4cd7535f4"
SAMPLE_RATE = 24000
NUM_STEP = 32
MAX_ATTEMPTS = 8
TARGET_RMS = 0.11
PEAK_LIMIT = 0.9
EDGE_MARGIN_S = 0.025
FADE_S = 0.008
MP3_BITRATE = "32k"
# Short texts come out drawn-out when the model picks the length itself ("fünf" took 0.9 s).
# The length is therefore set from the number of syllables, at a calm speaking pace.
BASE_SECONDS = 0.56
SECONDS_PER_SYLLABLE = 0.16


def syllables(text: str) -> int:
    """Rough German syllable count: groups of vowels, diphthongs as one."""
    simplified = re.sub(r"ie|ei|eu|äu|au", "a", text.lower())
    return max(1, len(re.findall(r"[aeiouäöüy]+", simplified)))


def target_seconds(text: str, attempt: int = 0) -> float:
    """Length asked from the model. Every further attempt gets a little more room."""
    return round((BASE_SECONDS + SECONDS_PER_SYLLABLE * syllables(text)) * (1 + 0.07 * attempt), 2)


def min_seconds(text: str) -> float:
    """A clip shorter than this is rushed or cut off, even when it is still understood."""
    return 0.32 + 0.115 * syllables(text)


def normalise(text: str) -> str:
    """Lower-case letters and digits only, so punctuation and case do not matter."""
    return re.sub(r"[^a-zäöü0-9]", "", text.lower().replace("ß", "ss"))


def trim_and_level(audio):
    import numpy as np

    audio = np.asarray(audio, dtype=np.float32).squeeze()
    if not audio.size or not np.abs(audio).max():
        return None
    loud = np.flatnonzero(np.abs(audio) > 0.04 * np.abs(audio).max())
    margin = int(SAMPLE_RATE * EDGE_MARGIN_S)
    audio = audio[max(loud[0] - margin, 0) : loud[-1] + margin]
    # Level on the loud frames only, so short and long clips sound equally loud.
    frame = int(SAMPLE_RATE * 0.02)
    frames = audio[: len(audio) // frame * frame].reshape(-1, frame)
    rms = np.sqrt((frames**2).mean(axis=1))
    voiced = rms[rms > 0.25 * rms.max()]
    gain = TARGET_RMS / max(float(np.sqrt((voiced**2).mean())), 1e-6)
    gain = min(gain, PEAK_LIMIT / float(np.abs(audio).max()))
    audio = audio * gain
    fade = int(SAMPLE_RATE * FADE_S)
    ramp = np.linspace(0.0, 1.0, fade, dtype=np.float32)
    audio[:fade] *= ramp
    audio[-fade:] *= ramp[::-1]
    return audio


def encode_mp3(wav: Path, mp3: Path) -> None:
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-ac", "1", "-ar", str(SAMPLE_RATE), "-c:a", "libmp3lame",
         "-b:a", MP3_BITRATE, "-map_metadata", "-1", "-id3v2_version", "0", "-write_xing", "0", str(mp3)],
        check=True,
    )


class Recogniser:
    def __init__(self) -> None:
        python = os.environ.get("VOICE_ASR_PYTHON", str(Path.home() / "Documents/GitHub/live-avatar/.venv/bin/python"))
        # The recogniser has its own model cache: do not hand it OmniVoice's offline cache settings.
        env = {k: v for k, v in os.environ.items() if k not in ("HF_HOME", "HF_HUB_OFFLINE")}
        self.proc = subprocess.Popen(
            [python, str(HERE / "asr_worker.py")], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, text=True, env=env,
        )

    def transcribe(self, path: Path) -> str:
        self.proc.stdin.write(f"{path}\n")
        self.proc.stdin.flush()
        return json.loads(self.proc.stdout.readline())["text"]


def read_lines(language: str) -> list[tuple[str, str, str]]:
    """(line id, text to record, how the line appears in an announcement) per line of the catalogue."""
    catalog = json.loads((VOICES_DIR / "voiceLines.json").read_text(encoding="utf-8"))
    return [(line["id"], line["text"], line["match"]) for line in catalog[language]]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--voice", required=True, help="folder name of the voice, e.g. nils")
    parser.add_argument("--language", default="de", choices=sorted(MODEL_LANGUAGES))
    parser.add_argument("--only", default="", help="comma separated line ids")
    parser.add_argument("--force", action="store_true", help="generate again even if the clip exists")
    args = parser.parse_args()
    out_dir = VOICES_DIR / args.voice / args.language
    report_file = HERE / f"report-{args.voice}-{args.language}.json"

    import numpy as np
    import soundfile as sf

    all_lines = read_lines(args.language)
    only = {i for i in args.only.split(",") if i}
    report = json.loads(report_file.read_text()) if report_file.exists() else {}
    todo = [
        line for line in all_lines
        if (not only or line[0] in only) and (args.force or not (out_dir / f"{line[0]}.mp3").exists())
    ]
    if todo:
        import torch
        from omnivoice import OmniVoice, OmniVoiceGenerationConfig

        device = os.environ.get("VOICE_DEVICE") or ("mps" if torch.backends.mps.is_available() else "cpu")
        model = OmniVoice.from_pretrained(MODEL_ID, revision=MODEL_REVISION, device_map=device, dtype=torch.float16)
        prompt = model.create_voice_clone_prompt(
            ref_audio=os.environ["VOICE_REF_AUDIO"], ref_text=os.environ["VOICE_REF_TEXT"],
        )
        config = OmniVoiceGenerationConfig(num_step=NUM_STEP, guidance_scale=2.0, denoise=True)
        asr = Recogniser()
        out_dir.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory() as tmp:
            for index, (clip_id, text, match) in enumerate(todo):
                # The recognition writes numbers as digits ("47") or as words, both are right.
                accepted = {normalise(text), normalise(match)}
                best = None
                for attempt in range(MAX_ATTEMPTS):
                    seed = 1000 + attempt
                    random.seed(seed)
                    np.random.seed(seed)
                    torch.manual_seed(seed)
                    audio = trim_and_level(
                        model.generate(text=text, language=MODEL_LANGUAGES[args.language], voice_clone_prompt=prompt,
                                       duration=target_seconds(text, attempt), generation_config=config)[0]
                    )
                    if audio is None:
                        continue
                    wav = Path(tmp) / f"{clip_id}_{attempt}.wav"
                    sf.write(wav, audio, SAMPLE_RATE)
                    heard = asr.transcribe(wav)
                    score = max(SequenceMatcher(None, normalise(heard), a).ratio() for a in accepted)
                    if len(audio) / SAMPLE_RATE < min_seconds(text):
                        score = min(score, 0.9)
                        heard += " (too short)"
                    if best is None or score > best[0]:
                        best = (score, wav, heard, seed, len(audio) / SAMPLE_RATE)
                    if score == 1.0:
                        break
                    print(f"    {clip_id} seed {seed}: heard '{heard}', trying another seed", flush=True)
                score, wav, heard, seed, seconds = best
                encode_mp3(wav, out_dir / f"{clip_id}.mp3")
                heard = heard.replace(" (too short)", "")
                report[clip_id] = {"text": text, "heard": heard, "score": round(score, 3), "seed": seed,
                                   "seconds": round(seconds, 3)}
                report_file.write_text(json.dumps(report, ensure_ascii=False, indent=1))
                flag = "" if score == 1.0 else "  <-- CHECK"
                print(f"[{index + 1}/{len(todo)}] {clip_id}: '{heard}' {seconds:.2f}s seed {seed}{flag}", flush=True)

    clips = list(out_dir.glob("*.mp3"))
    print(f"{len(clips)} of {len(all_lines)} lines, {sum(f.stat().st_size for f in clips) / 1024:.0f} KB")


if __name__ == "__main__":
    main()
