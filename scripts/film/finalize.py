#!/usr/bin/env python3
"""
PlaytestForge — Locked-v2 Finalization, Audio Mux, Web Encode & Packaging Pipeline.

Operates strictly against the designer-locked 78.000 s silent v2 picture cut:
  - Expected locked SHA-256: 39ab9fa2b9da4c80ed934ab0191354161d482aa7956ce4a96595995c3d4e2c09
  - Expected video geometry: 1920x1080 progressive, 30/1 CFR, 2,340 frames, 78.000 s

Modes:
  1. Lightweight prep (zero video encoding; safe while another job holds the heavy slot):
       python3 scripts/film/finalize.py \
         --locked-video /path/to/harbor-guild-recut-v2-silent.mp4 \
         --arena-still /path/to/film-inputs/opening.png \
         --stage-out /path/to/final-prep \
         --prepare-only

  2. Full finalization (stream-copy 1080p master + 2-pass 720p <10MB web encode + ZIP):
       python3 scripts/film/finalize.py \
         --locked-video /path/to/harbor-guild-recut-v2-silent.mp4 \
         --audio /path/to/mastered-score.wav \
         --arena-still /path/to/film-inputs/opening.png \
         --stage-out /path/to/final-release \
         --showcase-demo-dir showcase/public/demo
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import struct
import subprocess
import sys
import zipfile
from pathlib import Path
from typing import Any

REPO = Path(__file__).resolve().parents[2]

LOCKED_V2_SHA256 = "39ab9fa2b9da4c80ed934ab0191354161d482aa7956ce4a96595995c3d4e2c09"
LOCKED_W = 1920
LOCKED_H = 1080
LOCKED_FPS = 30
LOCKED_FRAMES = 2340
LOCKED_DURATION = 78.000
POSTER_TIME_SEC = 38.00  # Frame 1140: settled Act 5 Harbor Guild 3-guild holdout

MAX_WEB_BYTES = 10_000_000  # Strictly under 10 MB (decimal and binary)
MAX_ZIP_BYTES = 50 * 1024 * 1024  # Shared File Space 50 MiB limit

# Locked v2 (78.000 s, 2,340 frames @ 30 fps) chapter map
CHAPTERS: list[dict[str, Any]] = [
    {
        "id": "ch-01",
        "title": "Harbor Guild: Broken Hand",
        "startSec": 0.0,
        "endSec": 6.0,
        "summary": "Original rules on Seed #10001: Tide Ledger fires +1 bonus draw and refills the hand to 5 cards.",
    },
    {
        "id": "ch-02",
        "title": "Trace & Approval Gate",
        "startSec": 6.0,
        "endSec": 15.2,
        "summary": "Legacy trace 54e3d375 flags Tide Ledger draw: 1 -> 0; eve pauses at agent.approval (test driver approved).",
    },
    {
        "id": "ch-03",
        "title": "Why Cut Draw, Not +2 Coin",
        "startSec": 15.2,
        "endSec": 22.4,
        "summary": "Four-edit check shows draw: 1 -> 0 lands at 46.2% while keeping Tide Ledger's +2 Coin identity.",
    },
    {
        "id": "ch-04",
        "title": "Same Opening Play (4 Cards)",
        "startSec": 22.4,
        "endSec": 29.8,
        "summary": "Candidate rules on Seed #10001 settle at 4 cards with +2 Coin kept, bridging to 1,200 simulated games.",
    },
    {
        "id": "ch-05",
        "title": "Fresh 200-Seed Holdout",
        "startSec": 29.8,
        "endSec": 40.2,
        "summary": "All 3 guilds land inside 45-55%: Smuggler 89.9% -> 52.8%, Merchant 31.5% -> 50.1%, Dockwarden 28.6% -> 47.1% (8/8 PASS).",
    },
    {
        "id": "ch-06",
        "title": "Four-Batch Replication: Hold",
        "startSec": 40.2,
        "endSec": 49.8,
        "summary": "Across four 200-seed batches, only 1 of 4 passes all 8 checks; baseline is held and live files stay unchanged.",
    },
    {
        "id": "ch-07",
        "title": "Different Game: Arena Duel",
        "startSec": 49.8,
        "endSec": 60.8,
        "summary": "Non-card 1v1 combat (Vanguard strike 12 -> 10, armor 2 kept): Vanguard 86.8% -> 48.8%, Ranger 13.2% -> 51.2% (PASS).",
    },
    {
        "id": "ch-08",
        "title": "Portability Rule",
        "startSec": 60.8,
        "endSec": 66.8,
        "summary": "With a simulator (Harbor Guild, Arena Duel): Verified Trial. Logs only (no simulator): Hypothesis Only (trial: null).",
    },
    {
        "id": "ch-09",
        "title": "Back to Harbor: Archive Caveat",
        "startSec": 66.8,
        "endSec": 71.2,
        "summary": "Archived sample print-sheet PDF reflects an older 42-58% rule and is blocked under today's 45-55% policy.",
    },
    {
        "id": "ch-10",
        "title": "Harbor Guild Summary",
        "startSec": 71.2,
        "endSec": 78.0,
        "summary": "Inspect, pause, verify: eve tests candidates on locked holdouts while live Harbor Guild files stay unchanged.",
    },
]

# Locked v2 (78.000 s) mute-friendly editorial captions (no narration; strictly <= 78.000 s)
CAPTIONS: list[tuple[float, float, str]] = [
    (0.20, 3.00, "[Harbor Guild · Original Rules]\nSmuggler wins nearly 9 games in 10 (simulated bots)."),
    (3.10, 5.90, "Tide Ledger fires +1 bonus draw after Bribe Dockmaster:\nthe hand refills to 5 cards (Deck 5)."),
    (6.20, 9.20, "Tide Ledger lifts into eve's audit view.\nLegacy trace 54e3d375 measures Smuggler at 87.0%."),
    (9.30, 11.60, "Model proposes Tide Ledger draw: 1 -> 0,\nkeeping the +2 Coin refund intact."),
    (11.70, 15.10, "Hard pause at agent.approval: automated test driver approved\n(not human). Live Harbor Guild files stay unchanged."),
    (15.40, 18.80, "Why cut bonus draw instead of +2 Coin?\nOriginal: 87.2%. Cutting coin refund misses target (76.5% / 23.0%)."),
    (18.90, 22.30, "Cutting bonus draw (1 -> 0) lands Smuggler at 46.2%\nwhile keeping Tide Ledger's +2 Coin engine."),
    (22.50, 25.00, "[Same Opening Play · Candidate Rules (draw: 0)]\nBonus draw is removed; +2 Coin refund still fires."),
    (25.10, 27.45, "Four cards settle where five sat before (Deck 6).\nThe hand-refill loop stops."),
    (27.55, 29.75, "5 cards vs. 4 cards on one matched play.\nNext: test 1,200 matched simulated games per arm."),
    (30.00, 34.40, "[Separate Fresh Trial · Driver Supplied & Approved]\nTesting Tide Ledger draw: 1 -> 0 across all three guilds."),
    (34.50, 40.00, "Smuggler 89.9% -> 52.8%, Merchant 31.5% -> 50.1%,\nDockwarden 28.6% -> 47.1%. All 3 inside 45-55% (8/8 PASS)."),
    (40.40, 45.20, "Four-batch replication (1,200 games/arm each):\nBatch 1-3 fail strict 8/8 checks; only Batch 4 passes."),
    (45.30, 49.65, "Decision: HOLD THE BASELINE (1 of 4 batches passed).\nNo live game files are modified."),
    (49.95, 53.30, "[Different Game · Arena Duel (1v1 combat, no cards)]\nVanguard vs. Ranger · Edit: Vanguard strike damage 12 -> 10."),
    (53.50, 57.60, "Arena Duel holdout (400 simulated duels/arm):\nVanguard 86.8% -> 48.8% (347 -> 195 / 400)."),
    (57.70, 60.65, "Ranger rises 13.2% -> 51.2% (53 -> 205 / 400).\nBoth fighters land inside 45-55% (PASS)."),
    (61.00, 64.00, "[Portability Rule] With a simulator (Harbor Guild,\nArena Duel): eve runs a verified holdout trial."),
    (64.10, 66.65, "With logs only (no simulator adapter):\neve records a hypothesis only (trial: null)."),
    (67.00, 71.05, "[Back to Harbor Guild · Archived Print-Sheet PDF]\nBuilt under an older 42-58% rule; blocked under 45-55%."),
    (71.40, 74.60, "[Harbor Guild Summary] Inspect. Pause. Verify.\nEve tests a candidate; the baseline stays."),
    (74.70, 77.60, "Simulated bots · Test driver approved recorded runs.\nLive Harbor Guild files remain unchanged."),
]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def run_cmd(cmd: list[str], *, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, text=True, capture_output=True, check=check)


def ffprobe_json(path: Path) -> dict[str, Any]:
    res = run_cmd([
        "ffprobe",
        "-v", "error",
        "-show_format",
        "-show_streams",
        "-show_chapters",
        "-count_frames",
        "-print_format", "json",
        str(path),
    ])
    return json.loads(res.stdout)


def mp4_faststart(path: Path, max_atoms: int = 64) -> bool:
    """Identical top-level atom check to showcase/scripts/verify-static.py."""
    total, pos, moov = path.stat().st_size, 0, False
    with path.open("rb") as fh:
        for _ in range(max_atoms):
            fh.seek(pos)
            if pos + 8 > total:
                break
            hdr = fh.read(8)
            if len(hdr) < 8:
                break
            sz, typ = struct.unpack(">I4s", hdr)
            if sz == 1:
                ext = fh.read(8)
                if len(ext) < 8:
                    return False
                sz = struct.unpack(">Q", ext)[0]
                if sz < 16:
                    return False
            elif sz == 0:
                sz = total - pos
            elif sz < 8:
                return False
            if pos + sz > total:
                return False
            if typ == b"moov":
                moov = True
            elif typ == b"mdat":
                return moov
            pos += sz
    return False


def fmt_vtt_time(sec: float) -> str:
    ms = int(round(sec * 1000.0))
    hours, rem = divmod(ms, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    seconds, millis = divmod(rem, 1000)
    return f"{hours:02d}:{minutes:02d}:{seconds:02d}.{millis:03d}"


def build_vtt() -> str:
    lines = ["WEBVTT", ""]
    prev_end = -1.0
    for idx, (start, end, body) in enumerate(CAPTIONS, start=1):
        if start < 0.0 or end <= start or end > LOCKED_DURATION + 1e-6:
            raise ValueError(f"Invalid caption cue {idx}: {start}..{end}")
        if start < prev_end - 1e-6:
            raise ValueError(f"Overlapping caption cue {idx}: {start} < {prev_end}")
        prev_end = end
        lines.append(str(idx))
        lines.append(f"{fmt_vtt_time(start)} --> {fmt_vtt_time(end)}")
        lines.append(body)
        lines.append("")
    return "\n".join(lines)


def build_chapters_json() -> dict[str, Any]:
    prev_end = 0.0
    for ch in CHAPTERS:
        if abs(ch["startSec"] - prev_end) > 1e-6 or ch["endSec"] <= ch["startSec"]:
            raise ValueError(f"Non-contiguous chapter: {ch}")
        prev_end = ch["endSec"]
    if abs(prev_end - LOCKED_DURATION) > 1e-6:
        raise ValueError(f"Chapters end at {prev_end}, expected {LOCKED_DURATION}")
    return {
        "version": "v2-locked",
        "title": "PlaytestForge — The Tide Ledger Trial",
        "durationSec": LOCKED_DURATION,
        "fps": LOCKED_FPS,
        "frames": LOCKED_FRAMES,
        "lockedVideoSha256": LOCKED_V2_SHA256,
        "chapters": CHAPTERS,
    }


def escape_ffmeta(val: str) -> str:
    return val.replace("\\", "\\\\").replace("=", "\\=").replace(";", "\\;").replace("#", "\\#").replace("\n", "\\\n")


def build_chapters_ffmeta() -> str:
    lines = [
        ";FFMETADATA1",
        "title=PlaytestForge — The Tide Ledger Trial (Harbor Guild & Arena Duel)",
        "comment=Locked 78.000s v2 picture cut; no narration; verified simulated-bot trial receipts",
        "",
    ]
    for ch in CHAPTERS:
        start_ms = int(round(ch["startSec"] * 1000.0))
        end_ms = int(round(ch["endSec"] * 1000.0))
        lines.extend([
            "[CHAPTER]",
            "TIMEBASE=1/1000",
            f"START={start_ms}",
            f"END={end_ms}",
            f"title={escape_ffmeta(ch['title'])}",
            "",
        ])
    return "\n".join(lines)


def stream_copy_framemd5(path: Path) -> tuple[str, int]:
    """Hash every compressed video packet in order without re-encoding."""
    res = run_cmd([
        "ffmpeg", "-v", "error", "-i", str(path),
        "-map", "0:v:0", "-c", "copy", "-f", "framemd5", "-",
    ])
    packet_lines = [ln for ln in res.stdout.splitlines() if ln and not ln.startswith("#")]
    digest = hashlib.sha256("\n".join(packet_lines).encode("utf-8")).hexdigest()
    return digest, len(packet_lines)


def verify_decode(path: Path) -> None:
    res = run_cmd(["ffmpeg", "-v", "error", "-xerror", "-i", str(path), "-f", "null", "-"], check=False)
    if res.returncode != 0 or res.stderr.strip():
        raise RuntimeError(f"Decode check failed for {path} (exit {res.returncode}): {res.stderr.strip()}")


def measure_audio_levels(path: Path) -> dict[str, Any]:
    res_l = run_cmd(
        ["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"],
        check=False,
    )
    if res_l.returncode != 0:
        raise RuntimeError(f"ebur128 failed on {path}: {res_l.stderr[-600:]}")
    err = res_l.stderr

    def grab(pattern: str) -> float | None:
        matches = re.findall(pattern, err)
        return float(matches[-1]) if matches else None

    res_v = run_cmd(
        ["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-vn", "-af", "volumedetect", "-f", "null", "-"],
        check=False,
    )
    max_vol = None
    mean_vol = None
    if res_v.returncode == 0:
        m_max = re.findall(r"max_volume:\s*([-\d.]+)\s*dB", res_v.stderr)
        m_mean = re.findall(r"mean_volume:\s*([-\d.]+)\s*dB", res_v.stderr)
        if m_max:
            max_vol = float(m_max[-1])
        if m_mean:
            mean_vol = float(m_mean[-1])

    return {
        "integrated_lufs": grab(r"I:\s*([-\d.]+)\s*LUFS"),
        "lra_lu": grab(r"LRA:\s*([-\d.]+)\s*LU"),
        "true_peak_dbtp": grab(r"Peak:\s*([-\d.]+)\s*dBFS"),
        "max_volume_db": max_vol,
        "mean_volume_db": mean_vol,
    }


def verify_locked_video(path: Path) -> dict[str, Any]:
    if not path.is_file():
        raise FileNotFoundError(f"Locked v2 video not found: {path}")
    actual_sha = sha256_file(path)
    if actual_sha != LOCKED_V2_SHA256:
        raise RuntimeError(f"Locked v2 SHA-256 mismatch! got {actual_sha}, expected {LOCKED_V2_SHA256}")
    info = ffprobe_json(path)
    vstreams = [s for s in info["streams"] if s["codec_type"] == "video"]
    astreams = [s for s in info["streams"] if s["codec_type"] == "audio"]
    if len(vstreams) != 1 or len(astreams) != 0:
        raise RuntimeError(f"Locked v2 must have 1 video and 0 audio streams (got v={len(vstreams)}, a={len(astreams)})")
    v = vstreams[0]
    w, h = int(v["width"]), int(v["height"])
    nb = int(v.get("nb_read_frames") or v.get("nb_frames") or 0)
    dur = float(info["format"]["duration"])
    if (w, h) != (LOCKED_W, LOCKED_H) or nb != LOCKED_FRAMES or abs(dur - LOCKED_DURATION) > 0.01:
        raise RuntimeError(f"Locked v2 spec mismatch: {w}x{h}, frames={nb}, dur={dur}")
    pkt_sha, pkt_count = stream_copy_framemd5(path)
    if pkt_count != LOCKED_FRAMES:
        raise RuntimeError(f"Expected {LOCKED_FRAMES} video packets in locked v2, got {pkt_count}")
    return {
        "path": str(path),
        "bytes": path.stat().st_size,
        "sha256": actual_sha,
        "width": w,
        "height": h,
        "r_frame_rate": v["r_frame_rate"],
        "avg_frame_rate": v["avg_frame_rate"],
        "pix_fmt": v["pix_fmt"],
        "frames": nb,
        "duration_s": round(dur, 6),
        "video_framemd5_sha256": pkt_sha,
        "video_packet_count": pkt_count,
    }


def extract_poster(locked_video: Path, out_poster: Path) -> dict[str, Any]:
    run_cmd([
        "ffmpeg", "-v", "error", "-y",
        "-ss", f"{POSTER_TIME_SEC:.2f}",
        "-i", str(locked_video),
        "-frames:v", "1",
        "-q:v", "2",
        str(out_poster),
    ])
    info = ffprobe_json(out_poster)
    v = info["streams"][0]
    if (int(v["width"]), int(v["height"])) != (LOCKED_W, LOCKED_H):
        raise RuntimeError(f"Poster dimension mismatch: {v['width']}x{v['height']}")
    return {
        "file": out_poster.name,
        "source_time_s": POSTER_TIME_SEC,
        "width": int(v["width"]),
        "height": int(v["height"]),
        "bytes": out_poster.stat().st_size,
        "sha256": sha256_file(out_poster),
    }


def stage_arena_still(src_png: Path, out_png: Path) -> dict[str, Any]:
    if not src_png.is_file():
        raise FileNotFoundError(f"Unobstructed arena still not found: {src_png}")
    shutil.copy2(src_png, out_png)
    info = ffprobe_json(out_png)
    v = info["streams"][0]
    w, h = int(v["width"]), int(v["height"])
    if v["codec_name"] != "png" or w < 1280 or abs((w / h) - (16.0 / 9.0)) > 0.01:
        raise RuntimeError(f"Arena still must be >=1280px wide 16:9 PNG, got {v['codec_name']} {w}x{h}")
    return {
        "file": out_png.name,
        "width": int(v["width"]),
        "height": int(v["height"]),
        "bytes": out_png.stat().st_size,
        "sha256": sha256_file(out_png),
    }


def verify_audio_input(audio_path: Path) -> dict[str, Any]:
    if not audio_path.is_file():
        raise FileNotFoundError(f"Mastered audio not found: {audio_path}")
    info = ffprobe_json(audio_path)
    astreams = [s for s in info["streams"] if s["codec_type"] == "audio"]
    if len(astreams) != 1:
        raise RuntimeError(f"Expected 1 audio stream in {audio_path}, got {len(astreams)}")
    a = astreams[0]
    dur = float(info["format"]["duration"])
    sr = int(a["sample_rate"])
    ch = int(a["channels"])
    if abs(dur - LOCKED_DURATION) > 0.10:
        raise RuntimeError(f"Mastered audio duration {dur:.3f}s deviates >0.10s from locked {LOCKED_DURATION:.3f}s")
    levels = measure_audio_levels(audio_path)
    return {
        "file": audio_path.name,
        "bytes": audio_path.stat().st_size,
        "sha256": sha256_file(audio_path),
        "codec": a["codec_name"],
        "sample_rate": sr,
        "channels": ch,
        "duration_s": round(dur, 6),
        "levels": levels,
    }


def mux_1080p_master(
    locked_video: Path,
    audio_path: Path,
    chapters_ffmeta: Path,
    out_master: Path,
    audio_dur: float,
    locked_framemd5_sha: str,
) -> dict[str, Any]:
    af_args: list[str] = []
    if audio_dur > LOCKED_DURATION + 0.01:
        af_args = ["-af", f"atrim=0:{LOCKED_DURATION:.3f},asetpts=PTS-STARTPTS"]

    cmd = [
        "ffmpeg", "-v", "error", "-y",
        "-i", str(locked_video),
        "-i", str(audio_path),
        "-i", str(chapters_ffmeta),
        "-map", "0:v:0",
        "-map", "1:a:0",
        "-map_metadata", "2",
        "-map_chapters", "2",
        "-c:v", "copy",
        "-c:a", "aac",
        "-ar", "48000",
        "-ac", "2",
        "-b:a", "192k",
        *af_args,
        "-movflags", "+faststart",
        str(out_master),
    ]
    run_cmd(cmd)

    verify_decode(out_master)
    pkt_sha, pkt_count = stream_copy_framemd5(out_master)
    if pkt_sha != locked_framemd5_sha or pkt_count != LOCKED_FRAMES:
        raise RuntimeError(
            f"Master video stream identity check FAILED! "
            f"master={pkt_sha} ({pkt_count}) vs locked={locked_framemd5_sha} ({LOCKED_FRAMES})"
        )
    if not mp4_faststart(out_master):
        raise RuntimeError(f"Master MP4 failed faststart (moov before mdat) check: {out_master}")

    info = ffprobe_json(out_master)
    v = next(s for s in info["streams"] if s["codec_type"] == "video")
    a = next(s for s in info["streams"] if s["codec_type"] == "audio")
    v_dur = float(v["duration"])
    a_dur = float(a["duration"])
    c_dur = float(info["format"]["duration"])
    nb = int(v.get("nb_read_frames") or v.get("nb_frames") or 0)
    if nb != LOCKED_FRAMES or abs(v_dur - LOCKED_DURATION) > 0.02 or abs(a_dur - v_dur) > 0.06:
        raise RuntimeError(f"Master A/V duration/frame check failed: frames={nb}, v={v_dur}, a={a_dur}")

    levels = measure_audio_levels(out_master)
    return {
        "file": out_master.name,
        "bytes": out_master.stat().st_size,
        "sha256": sha256_file(out_master),
        "width": int(v["width"]),
        "height": int(v["height"]),
        "r_frame_rate": v["r_frame_rate"],
        "avg_frame_rate": v["avg_frame_rate"],
        "pix_fmt": v["pix_fmt"],
        "frames": nb,
        "video_duration_s": round(v_dur, 6),
        "audio_duration_s": round(a_dur, 6),
        "container_duration_s": round(c_dur, 6),
        "av_delta_ms": round(abs(v_dur - a_dur) * 1000.0, 2),
        "audio_codec": a["codec_name"],
        "audio_sample_rate": int(a["sample_rate"]),
        "audio_channels": int(a["channels"]),
        "chapters_embedded": len(info.get("chapters", [])),
        "faststart_moov_before_mdat": True,
        "video_stream_identical_to_locked_v2": True,
        "video_framemd5_sha256": pkt_sha,
        "audio_levels": levels,
        "decode_errors": 0,
    }


def encode_720p_web(
    master_mp4: Path,
    chapters_ffmeta: Path,
    out_web: Path,
    work_dir: Path,
    threads: int = 2,
) -> dict[str, Any]:
    work_dir.mkdir(parents=True, exist_ok=True)
    passlog = work_dir / "x264_2pass"

    chosen_vbitrate = None
    for v_kbps in (760, 680, 600):
        for p in work_dir.glob("x264_2pass*"):
            p.unlink(missing_ok=True)
        vf = "scale=1280:720:flags=lanczos,format=yuv420p"
        common_v = [
            "-vf", vf,
            "-r", str(LOCKED_FPS),
            "-fps_mode", "cfr",
            "-c:v", "libx264",
            "-profile:v", "high",
            "-level:v", "4.1",
            "-preset", "slow",
            "-threads", str(threads),
            "-b:v", f"{v_kbps}k",
            "-maxrate", f"{int(v_kbps * 1.5)}k",
            "-bufsize", f"{int(v_kbps * 3.0)}k",
            "-g", "60",
            "-keyint_min", "30",
            "-color_primaries", "bt709",
            "-color_trc", "bt709",
            "-colorspace", "bt709",
            "-passlogfile", str(passlog),
        ]
        # Pass 1 (video analysis only)
        run_cmd([
            "ffmpeg", "-v", "error", "-y",
            "-i", str(master_mp4),
            "-map", "0:v:0",
            *common_v,
            "-pass", "1",
            "-an",
            "-f", "null",
            "/dev/null",
        ])
        # Pass 2 (mux video + AAC 48k 128k + chapters + faststart)
        run_cmd([
            "ffmpeg", "-v", "error", "-y",
            "-i", str(master_mp4),
            "-i", str(chapters_ffmeta),
            "-map", "0:v:0",
            "-map", "0:a:0",
            "-map_metadata", "1",
            "-map_chapters", "1",
            *common_v,
            "-pass", "2",
            "-c:a", "aac",
            "-ar", "48000",
            "-ac", "2",
            "-b:a", "128k",
            "-movflags", "+faststart",
            str(out_web),
        ])
        if out_web.stat().st_size < MAX_WEB_BYTES:
            chosen_vbitrate = v_kbps
            break

    if chosen_vbitrate is None or out_web.stat().st_size >= MAX_WEB_BYTES:
        raise RuntimeError(f"Web encode exceeded {MAX_WEB_BYTES} bytes: {out_web.stat().st_size}")

    verify_decode(out_web)
    if not mp4_faststart(out_web):
        raise RuntimeError(f"Web MP4 failed faststart (moov before mdat) check: {out_web}")

    info = ffprobe_json(out_web)
    v = next(s for s in info["streams"] if s["codec_type"] == "video")
    a = next(s for s in info["streams"] if s["codec_type"] == "audio")
    nb = int(v.get("nb_read_frames") or v.get("nb_frames") or 0)
    v_dur = float(v["duration"])
    a_dur = float(a["duration"])
    c_dur = float(info["format"]["duration"])
    if (int(v["width"]), int(v["height"])) != (1280, 720):
        raise RuntimeError(f"Web resolution mismatch: {v['width']}x{v['height']}")
    if nb != LOCKED_FRAMES or abs(v_dur - LOCKED_DURATION) > 0.02 or abs(a_dur - v_dur) > 0.06:
        raise RuntimeError(f"Web frame/duration check failed: frames={nb}, v={v_dur}, a={a_dur}")

    levels = measure_audio_levels(out_web)
    return {
        "file": out_web.name,
        "bytes": out_web.stat().st_size,
        "megabytes_decimal": round(out_web.stat().st_size / 1_000_000.0, 3),
        "mib": round(out_web.stat().st_size / (1024 * 1024), 3),
        "sha256": sha256_file(out_web),
        "target_video_kbps": chosen_vbitrate,
        "width": int(v["width"]),
        "height": int(v["height"]),
        "r_frame_rate": v["r_frame_rate"],
        "avg_frame_rate": v["avg_frame_rate"],
        "pix_fmt": v["pix_fmt"],
        "frames": nb,
        "video_duration_s": round(v_dur, 6),
        "audio_duration_s": round(a_dur, 6),
        "container_duration_s": round(c_dur, 6),
        "av_delta_ms": round(abs(v_dur - a_dur) * 1000.0, 2),
        "audio_codec": a["codec_name"],
        "audio_sample_rate": int(a["sample_rate"]),
        "audio_channels": int(a["channels"]),
        "chapters_embedded": len(info.get("chapters", [])),
        "faststart_moov_before_mdat": True,
        "audio_levels": levels,
        "decode_errors": 0,
    }


def build_package_readme(manifest: dict[str, Any]) -> str:
    m = manifest["master_1080p"]
    w = manifest["web_720p"]
    return f"""# PlaytestForge — Judge Demo Package (`v2-locked`)

No-narration judge-facing demo film (`78.000 s`, `30 fps CFR`, `2,340` frames) built on the designer-locked v2 silent picture cut and scored with original music.

## Files Included

- `playtestforge-demo-1080p.mp4` — **1080p30 Master** (`{m['width']}x{m['height']}`, stream-copied locked v2 H.264 video, AAC 48 kHz 192 kbps stereo, `{m['chapters_embedded']}` embedded chapters, `+faststart`, `{m['bytes']:,}` bytes)
- `playtestforge-demo-web.mp4` — **Compact 720p30 Web Encode** (`{w['width']}x{w['height']}`, H.264 High@L4.1 `yuv420p` `bt709`, AAC 48 kHz 128 kbps stereo, `+faststart`, `{w['bytes']:,}` bytes / `{w['megabytes_decimal']} MB`)
- `playtestforge-poster.jpg` — `1920x1080` poster extracted from locked v2 at `{POSTER_TIME_SEC:.2f} s`
- `playtestforge-captions.vtt` — Timed WebVTT English captions (`00:00.200`–`01:17.600`, no narration)
- `playtestforge-chapters.json` — 10-chapter timeline metadata matching the showcase player
- `chapters.ffmeta` — FFmetadata chapter table embedded into the MP4 files
- `harbor-arena-still.png` — Unobstructed native 16:9 Harbor Guild arena capture (`{manifest["arena_still"]["width"]}x{manifest["arena_still"]["height"]}` lossless PNG)
- `verification-manifest.json` — Machine-readable hashes, frame counts, `framemd5` picture-identity proof, faststart checks, A/V sync deltas, and EBU R128 loudness measurements

## Verified Integrity

- **Locked v2 picture identity:** Master video packet `framemd5` SHA-256 (`{m['video_framemd5_sha256']}`) matches the locked silent v2 MP4 (`{LOCKED_V2_SHA256}`) across all `2,340 / 2,340` frames (`-c:v copy`).
- **Frame count & duration:** Master `{m['frames']}` frames / `{m['video_duration_s']} s` (A/V delta `{m['av_delta_ms']} ms`); Web `{w['frames']}` frames / `{w['video_duration_s']} s` (A/V delta `{w['av_delta_ms']} ms`).
- **Loudness & peaks:** Master integrated `{m['audio_levels']['integrated_lufs']} LUFS` (true peak `{m['audio_levels']['true_peak_dbtp']} dBTP`); Web integrated `{w['audio_levels']['integrated_lufs']} LUFS` (true peak `{w['audio_levels']['true_peak_dbtp']} dBTP`).
- **Decode & faststart:** Both MP4s pass `ffmpeg -v error -xerror -f null -` with `0` errors and place `moov` ahead of `mdat`.

## Exact Secondary Evidence & Provenance

- **Policy gate precision:** On-screen rates are rounded to `0.1%`; the verification gate checks unrounded rates (`45.000%–55.000%` inclusive across all 3 guilds and 3 pairwise matchups + stalemate checks = `8` checks total).
- **Harbor Guild fresh holdout (`30401–30600`, `1,200` simulated games/arm):** Smuggler `89.875% -> 52.750%` (`719 -> 422 / 800`), Merchant `31.500% -> 50.125%` (`252 -> 401 / 800`), Dockwarden `28.625% -> 47.125%` (`229 -> 377 / 800`); `8/8 PASS`.
- **Four-batch replication:** Batch 1 (`20001–20200`) `90.125% -> 47.125%` (`7/8`), Batch 2 (`30001–30200`) `87.875% -> 46.375%` (`7/8`), Batch 3 (`30201–30400`) `87.250% -> 37.375%` (`3/8`), Batch 4 (`30401–30600`) `89.875% -> 52.750%` (`8/8`) -> `1 of 4 passed -> HOLD THE BASELINE`.
- **Arena Duel holdout (`30001–30200`, `400` simulated duels/arm):** `vanguard.strike_damage: 12 -> 10` (`armor: 2` unchanged); Vanguard `86.750% -> 48.750%` (`347 -> 195 / 400`), Ranger `13.250% -> 51.250%` (`53 -> 205 / 400`), `PASS`.
- **Provenance boundary:** Legacy 50-pair diagnostic (`trace 54e3d375`) was model-selected and approved by an automated test driver (not human). Fresh 200-seed holdouts were supplied and approved by the automated test driver and verified by `eve`. All simulations use deterministic heuristic bots; zero live game files were modified.

## Portable Reproduction

```sh
# 1. Re-run silent picture cut (requires film-inputs archive, Liberation fonts, pdftoppm, ffmpeg)
uv run --offline scripts/film/recut.py --inputs /path/to/film-inputs --out /path/to/recut-out

# 2. Finalize with mastered score (stream-copies locked video, encodes 720p web MP4, writes showcase/public/demo)
python3 scripts/film/finalize.py \\
  --locked-video /path/to/harbor-guild-recut-v2-silent.mp4 \\
  --audio /path/to/mastered-score.wav \\
  --arena-still /path/to/film-inputs/opening.png \\
  --stage-out /path/to/final-release \\
  --showcase-demo-dir showcase/public/demo
```
"""


def build_zip(stage_out: Path, zip_path: Path, files: list[Path]) -> dict[str, Any]:
    store_exts = {".mp4", ".jpg", ".jpeg", ".png"}
    with zipfile.ZipFile(zip_path, "w") as zf:
        for f in files:
            comp = zipfile.ZIP_STORED if f.suffix.lower() in store_exts else zipfile.ZIP_DEFLATED
            zf.write(f, arcname=f.name, compress_type=comp)
    with zipfile.ZipFile(zip_path, "r") as zf:
        bad = zf.testzip()
        if bad is not None:
            raise RuntimeError(f"Corrupt ZIP entry: {bad}")
        entries = zf.namelist()
    sz = zip_path.stat().st_size
    if sz >= MAX_ZIP_BYTES:
        raise RuntimeError(f"ZIP exceeds 50 MiB Shared File Space limit: {sz} bytes")
    return {
        "file": zip_path.name,
        "bytes": sz,
        "mib": round(sz / (1024 * 1024), 3),
        "sha256": sha256_file(zip_path),
        "entries": entries,
    }


def main() -> int:
    ap = argparse.ArgumentParser(description="PlaytestForge locked-v2 finalizer (mux, web encode, package).")
    ap.add_argument("--locked-video", type=Path, required=True, help="Designer-locked 78.000s silent v2 MP4")
    ap.add_argument("--arena-still", type=Path, required=True, help="Unobstructed 1920x1080 native Harbor Guild PNG")
    ap.add_argument("--stage-out", type=Path, required=True, help="Disk-backed output directory (avoid /tmp)")
    ap.add_argument("--audio", type=Path, help="Mastered 48kHz stereo score (required unless --prepare-only)")
    ap.add_argument("--showcase-demo-dir", type=Path, help="Optional showcase/public/demo destination")
    ap.add_argument("--threads", type=int, default=2, help="Max x264 threads for 720p web encode (default: 2)")
    ap.add_argument("--prepare-only", action="store_true", help="Lightweight prep only: verify locked v2, write VTT/chapters/stills, zero video encoding")
    args = ap.parse_args()

    if not args.prepare_only and not args.audio:
        ap.error("--audio is required unless --prepare-only is set")

    args.stage_out.mkdir(parents=True, exist_ok=True)
    work_dir = args.stage_out / ".work"

    locked_info = verify_locked_video(args.locked_video)

    vtt_path = args.stage_out / "playtestforge-captions.vtt"
    vtt_text = build_vtt()
    vtt_path.write_text(vtt_text, encoding="utf-8")

    chapters_json_path = args.stage_out / "playtestforge-chapters.json"
    chapters_obj = build_chapters_json()
    chapters_json_path.write_text(json.dumps(chapters_obj, indent=2) + "\n", encoding="utf-8")

    chapters_ffmeta_path = args.stage_out / "chapters.ffmeta"
    chapters_ffmeta_path.write_text(build_chapters_ffmeta(), encoding="utf-8")

    poster_path = args.stage_out / "playtestforge-poster.jpg"
    poster_info = extract_poster(args.locked_video, poster_path)

    still_path = args.stage_out / "harbor-arena-still.png"
    still_info = stage_arena_still(args.arena_still, still_path)

    manifest: dict[str, Any] = {
        "mode": "prepare-only" if args.prepare_only else "final",
        "locked_v2": locked_info,
        "captions": {
            "file": vtt_path.name,
            "cues": len(CAPTIONS),
            "last_end_s": CAPTIONS[-1][1],
            "bytes": vtt_path.stat().st_size,
            "sha256": sha256_file(vtt_path),
        },
        "chapters": {
            "file": chapters_json_path.name,
            "count": len(CHAPTERS),
            "ffmeta": chapters_ffmeta_path.name,
            "sha256": sha256_file(chapters_json_path),
        },
        "poster": poster_info,
        "arena_still": still_info,
    }

    if args.prepare_only:
        manifest_path = args.stage_out / "prep-manifest.json"
        manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(manifest, indent=2))
        return 0

    audio_info = verify_audio_input(args.audio)
    manifest["mastered_audio_input"] = audio_info

    master_path = args.stage_out / "playtestforge-demo-1080p.mp4"
    master_info = mux_1080p_master(
        args.locked_video,
        args.audio,
        chapters_ffmeta_path,
        master_path,
        audio_info["duration_s"],
        locked_info["video_framemd5_sha256"],
    )
    manifest["master_1080p"] = master_info

    web_path = args.stage_out / "playtestforge-demo-web.mp4"
    web_info = encode_720p_web(master_path, chapters_ffmeta_path, web_path, work_dir, threads=args.threads)
    manifest["web_720p"] = web_info

    if args.showcase_demo_dir:
        args.showcase_demo_dir.mkdir(parents=True, exist_ok=True)
        web_copies = [web_path, poster_path, vtt_path, chapters_json_path]
        for src in web_copies:
            shutil.copy2(src, args.showcase_demo_dir / src.name)
        manifest["showcase_demo_dir"] = {
            "path": str(args.showcase_demo_dir),
            "files": [p.name for p in web_copies],
        }

    readme_path = args.stage_out / "README.md"
    readme_path.write_text(build_package_readme(manifest), encoding="utf-8")

    manifest_path = args.stage_out / "verification-manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    zip_path = args.stage_out / "playtestforge-demo.zip"
    zip_info = build_zip(
        args.stage_out,
        zip_path,
        [
            master_path,
            web_path,
            poster_path,
            vtt_path,
            chapters_json_path,
            chapters_ffmeta_path,
            still_path,
            readme_path,
            manifest_path,
        ],
    )
    manifest["package_zip"] = zip_info
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    shutil.rmtree(work_dir, ignore_errors=True)

    print(json.dumps(manifest, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
