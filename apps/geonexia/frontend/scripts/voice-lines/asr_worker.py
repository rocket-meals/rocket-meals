"""Speech recognition worker: reads one audio path per line, prints one JSON line with the transcript."""

import json
import sys

import mlx_whisper

REPO = "mlx-community/whisper-large-v3-turbo"

for line in sys.stdin:
    path = line.strip()
    if not path:
        continue
    try:
        text = mlx_whisper.transcribe(path, path_or_hf_repo=REPO, language="de")["text"].strip()
    except Exception as err:  # noqa: BLE001
        text = f"<error: {err}>"
    print(json.dumps({"path": path, "text": text}), flush=True)
