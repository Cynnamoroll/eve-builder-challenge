# PlaytestForge Film Build & Finalization (`scripts/film/`)

Reproducible, portable scripts for the locked `78.000 s` (`2,340` frames @ `30 fps CFR`) judge-facing Harbor Guild / PlaytestForge demo film.

- **Zero model inference & zero `.eve/` trace dependency:** Recorded tool calls and results come exclusively from the sanitized shareable `scripts/film/recorded-tool-inputs.json`.
- **Verified numbers only:** Aggregate Harbor Guild and Arena Duel results are cross-checked against `docs/balance-record.json` and the verified local trial receipts (`harbor-trial.json`, `noncard-trial.json`) inside the separate `film-inputs` archive.
- **Disk-backed staging:** Always stage outputs on disk (avoid RAM-backed `/tmp`).

## 1. Locked Silent 1080p30 Picture Cut (`scripts/film/recut.py`)

Extract the `film-inputs` archive to a disk-backed folder, then run from the repository root:

```sh
# Lightweight visual audit (1 still per act, zero video encode)
uv run --offline scripts/film/recut.py \
  --inputs /path/to/film-inputs \
  --preview-stills /path/to/preview-stills

# Full 78.000s 1080p30 silent master (bounded -threads 2)
uv run --offline scripts/film/recut.py \
  --inputs /path/to/film-inputs \
  --out /path/to/recut-v2
```

Locked v2 silent picture SHA-256: `39ab9fa2b9da4c80ed934ab0191354161d482aa7956ce4a96595995c3d4e2c09` (`1920x1080`, `30/1` CFR, `2,340` frames, `78.000 s`, `0` audio streams).

## 2. Final Audio Mux, 720p Web Encode & Packaging (`scripts/film/finalize.py`)

`finalize.py` strictly verifies the locked v2 SHA-256 before writing anything, **stream-copies** (`-c:v copy`) the locked video bitstream into the 1080p AVC/AAC 48 kHz master (proving bit-for-bit identical `framemd5` across all `2,340` video packets), encodes a compact `< 10 MB` 720p30 `+faststart` web MP4, and emits timed WebVTT captions, chapters, poster, unobstructed arena still, and `playtestforge-demo.zip`.

```sh
# Lightweight prep only (captions, chapters, poster, arena still; zero video encoding)
python3 scripts/film/finalize.py \
  --locked-video /path/to/harbor-guild-recut-v2-silent.mp4 \
  --arena-still /path/to/film-inputs/opening.png \
  --stage-out /path/to/final-prep \
  --prepare-only

# Full finalization with mastered 48 kHz stereo score
python3 scripts/film/finalize.py \
  --locked-video /path/to/harbor-guild-recut-v2-silent.mp4 \
  --audio /path/to/mastered-score.wav \
  --arena-still /path/to/film-inputs/opening.png \
  --stage-out /path/to/final-release \
  --showcase-demo-dir showcase/public/demo
```

## Requirements

- Python `3.11+` (`finalize.py` uses Python stdlib only; `recut.py` uses Pillow + NumPy)
- `ffmpeg` and `ffprobe`
- `pdftoppm` (Poppler) and Liberation Serif / Sans fonts under `/usr/share/fonts/` (for `recut.py`)
