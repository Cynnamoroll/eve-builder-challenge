# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "pillow>=11.0.0",
#   "numpy>=2.0.0",
# ]
# ///
"""
Harbor Guild / PlaytestForge — 78.0s Silent 1080p30 Actual-Motion Recut (v2).

Revisions for v2 (addressing designer review):
  1. Zero upper-left PlaytestForge overview wordmark anywhere (including inherited layers).
  2. Three distinct visual worlds so viewers always know which game is on screen:
       - Harbor Guild (card game): warm maritime water backdrop, oxblood/brass/parchment shell.
       - Arena Duel (different game, non-card 1v1 combat): clean departure to a cool steel
         tactical-grid backdrop, dedicated 3.6s intro BEFORE results, original geometric fighter
         emblems, zero Harbor Guild headers or card backdrops.
       - Portability Rule (general): neutral charcoal blueprint backdrop, zero Harbor headers,
         zero gratuitous extra game names (only Harbor Guild & Arena Duel appear on screen).
  3. Visually marked return to Harbor Guild for the archived print-sheet note and summary folio.
  4. Radically simplified copy across all overviews: one main point per beat, named subjects
     instead of jargon/deictics, and no repetitive tiny bottom footer bars.
  5. Preserves genuine local mouse captures, Tide Ledger card continuity, accurate
     model-selected vs. automated-test-driver attribution, all 3 guild win rates on a common
     0-100% scale, and the 1-of-4 replication hold decision.

Usage:
  # Lightweight visual audit (1 still per act, zero video encode; safe off heavy slot):
  uv run --offline scripts/film/recut.py --inputs <dir> --preview-stills <dir>

  # Full 78.0s 1080p30 silent encode (bounded -threads 2; run only with heavy slot):
  uv run --offline scripts/film/recut.py --inputs <dir> --out <fresh-dir>
"""

from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

REPO = Path(__file__).resolve().parents[2]
PLAYMAT = REPO / "public/art/arena-playmat-1920.webp"
CARD_LEDGER = REPO / "public/art/cards/tide_ledger.webp"
RECORDED_TOOLS_JSON = REPO / "scripts/film/recorded-tool-inputs.json"
BALANCE_RECORD_JSON = REPO / "docs/balance-record.json"
ARCHIVED_PDF = REPO / "shared/sample-exports/harbor-guild-tide-ledger-draw-0.pdf"

W, H, FPS = 1920, 1080, 30
TOTAL_FRAMES = 2340  # 78.000 s exact

FOLIO_W, FOLIO_H = 1760, 940
FOLIO_X, FOLIO_Y = (W - FOLIO_W) // 2, (H - FOLIO_H) // 2

# Panel 1 anchor card geometry (shared across Harbor Guild panels)
P1_X0, P1_Y0, P1_X1, P1_Y1 = 34, 108, 504, FOLIO_H - 30
P1_CARD_CX = FOLIO_X + P1_X0 + 235
P1_CARD_CY = FOLIO_Y + P1_Y0 + 358

# World 1: Harbor Guild warm maritime parchment palette
SEA_DEEP = (11, 23, 35, 255)
PAPER = (247, 241, 229, 255)
PAPER_ALT = (239, 230, 211, 255)
PAPER_BRIGHT = (252, 248, 238, 255)
INK = (26, 22, 18, 255)
INK_SOFT = (92, 80, 68, 255)
OXBLOOD = (138, 36, 44, 255)
OXBLOOD_DARK = (74, 22, 28, 255)
OXBLOOD_SOFT = (248, 232, 229, 255)
EMERALD = (24, 112, 74, 255)
EMERALD_BRIGHT = (34, 146, 94, 255)
EMERALD_SOFT = (218, 240, 228, 255)
AMBER = (176, 114, 24, 255)
AMBER_SOFT = (250, 238, 214, 255)
BRASS = (182, 144, 82, 255)
BRASS_DIM = (206, 188, 156, 255)
GOLD = (232, 198, 126, 255)
CREAM = (248, 243, 233, 255)
SLATE = (38, 56, 74, 255)

# World 2: Arena Duel cool tactical steel palette (non-card 1v1 combat)
ARENA_BG = (14, 23, 34, 255)
STEEL_DARK = (24, 42, 64, 255)
STEEL_MID = (52, 86, 120, 255)
STEEL_TRIM = (116, 154, 190, 255)
STEEL_DIM = (186, 204, 220, 255)
COOL_PAPER = (243, 247, 251, 255)
COOL_ALT = (230, 238, 246, 255)
COOL_BRIGHT = (250, 252, 255, 255)
COOL_INK = (18, 28, 40, 255)
COOL_SOFT = (74, 92, 112, 255)
CYAN_ACCENT = (142, 206, 248, 255)

# World 3: Neutral editorial blueprint palette (Portability Rule)
NEUTRAL_BG = (24, 27, 32, 255)
CHARCOAL_DARK = (38, 43, 50, 255)
CHARCOAL_TRIM = (132, 140, 150, 255)
NEUTRAL_PAPER = (248, 248, 246, 255)
NEUTRAL_ALT = (238, 239, 236, 255)

FONT_CACHE: dict[tuple[str, int], ImageFont.FreeTypeFont] = {}


def font(style: str, size: int) -> ImageFont.FreeTypeFont:
    key = (style, size)
    if key not in FONT_CACHE:
        for p in Path("/usr/share/fonts").rglob(f"Liberation{style}.ttf"):
            FONT_CACHE[key] = ImageFont.truetype(str(p), size)
            break
        else:
            raise FileNotFoundError(f"Missing installed Liberation{style}.ttf")
    return FONT_CACHE[key]


def clamp01(x: float) -> float:
    return 0.0 if x <= 0.0 else (1.0 if x >= 1.0 else x)


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def ease_out_cubic(t: float) -> float:
    t = clamp01(t)
    return 1.0 - (1.0 - t) ** 3


def ease_in_out_cubic(t: float) -> float:
    t = clamp01(t)
    return 4 * t * t * t if t < 0.5 else 1 - ((-2 * t + 2) ** 3) / 2


def ease_out_back(t: float, s: float = 1.15) -> float:
    t = clamp01(t)
    c3 = s + 1.0
    return 1.0 + c3 * ((t - 1.0) ** 3) + s * ((t - 1.0) ** 2)


def pct1(rate: float) -> str:
    return f"{rate * 100.0:.1f}%"


def find_perspective_coeffs(src_pts, dst_pts) -> list[float]:
    matrix = []
    for (x, y), (u, v) in zip(dst_pts, src_pts):
        matrix.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        matrix.append([0, 0, 0, x, y, 1, -v * x, -v * y])
    a = np.asarray(matrix, dtype=np.float64)
    b = np.asarray([c for pt in src_pts for c in pt], dtype=np.float64)
    return np.linalg.solve(a, b).tolist()


def paste_perspective(
    canvas: Image.Image,
    src: Image.Image,
    dst_quad: list[tuple[float, float]],
    shadow_alpha: int = 120,
    shadow_offset: tuple[int, int] = (0, 22),
) -> None:
    xs = [p[0] for p in dst_quad]
    ys = [p[1] for p in dst_quad]
    pad = 44
    x0 = max(0, int(math.floor(min(xs))) - pad)
    y0 = max(0, int(math.floor(min(ys))) - pad)
    x1 = min(canvas.width, int(math.ceil(max(xs))) + pad)
    y1 = min(canvas.height, int(math.ceil(max(ys))) + pad)
    bw, bh = x1 - x0, y1 - y0
    if bw <= 4 or bh <= 4:
        return

    local_dst = [(x - x0, y - y0) for x, y in dst_quad]
    if shadow_alpha > 0:
        sh = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh)
        off_poly = [(x + shadow_offset[0], y + shadow_offset[1]) for x, y in local_dst]
        sd.polygon(off_poly, fill=(4, 8, 14, shadow_alpha))
        sh = sh.filter(ImageFilter.GaussianBlur(18))
        canvas.alpha_composite(sh, (x0, y0))

    sw, sh_src = src.size
    src_pts = [(0.0, 0.0), (float(sw), 0.0), (float(sw), float(sh_src)), (0.0, float(sh_src))]
    coeffs = find_perspective_coeffs(src_pts, local_dst)
    warped = src.transform((bw, bh), Image.Transform.PERSPECTIVE, coeffs, resample=Image.Resampling.BICUBIC)
    canvas.alpha_composite(warped, (x0, y0))


def rect_to_tilted_quad(
    cx: float,
    cy: float,
    w: float,
    h: float,
    yaw_deg: float = 0.0,
    pitch_deg: float = 0.0,
    roll_deg: float = 0.0,
    focal: float = 1900.0,
) -> list[tuple[float, float]]:
    yaw, pitch, roll = map(math.radians, (yaw_deg, pitch_deg, roll_deg))
    cy_a, sy_a = math.cos(yaw), math.sin(yaw)
    cp, sp = math.cos(pitch), math.sin(pitch)
    cr, sr = math.cos(roll), math.sin(roll)
    out = []
    for lx, ly in ((-w * 0.5, -h * 0.5), (w * 0.5, -h * 0.5), (w * 0.5, h * 0.5), (-w * 0.5, h * 0.5)):
        rx, ry = lx * cr - ly * sr, lx * sr + ly * cr
        x1, z1 = rx * cy_a, -rx * sy_a
        y2, z2 = ry * cp - z1 * sp, ry * sp + z1 * cp
        scale = focal / (focal + z2)
        out.append((cx + x1 * scale, cy + y2 * scale))
    return out


# ---------------------------------------------------------------------------
# Verified Data Loading (Zero .eve/ dependency; strict cross-check)
# ---------------------------------------------------------------------------
def load_verified_data(inputs_dir: Path) -> dict:
    tools_data = json.loads(RECORDED_TOOLS_JSON.read_text(encoding="utf-8"))
    br = json.loads(BALANCE_RECORD_JSON.read_text(encoding="utf-8"))
    harbor_trial = json.loads((inputs_dir / "harbor-trial.json").read_text(encoding="utf-8"))
    arena_trial = json.loads((inputs_dir / "noncard-trial.json").read_text(encoding="utf-8"))

    # Legacy 50-pair diagnostic trace 54e3d375 (sanitized recorded tool calls/results only)
    leg = tools_data["legacyDiagnosticTrace"]
    assert leg["traceIdPrefix"] == "54e3d375"
    step2 = next(s for s in leg["steps"] if s.get("tool") == "run_exploration")
    sm_mean = float(step2["result"]["smugglerMean"])
    assert abs(sm_mean - 0.87) < 1e-6
    tr = {"traceId": leg["traceIdPrefix"], "smugglerMeanWinRate": sm_mean}

    # Same-cohort 10001-10200 why-draw-not-refund comparison
    draw_10k = next(b for b in br["additionalDrawSplits"] if b["id"] == "draw-0-validation-10001-10200")
    ref1_10k = next(b for b in br["failedCandidates"] if b["id"] == "failed-refund-1-10001-10200")
    ref0_10k = next(b for b in br["failedCandidates"] if b["id"] == "failed-refund-0-10001-10200")

    # Separate controlled fresh holdout 30401-30600 (cross-check against harbor-trial.json)
    fresh_b = next(b for b in br["primaryMatchedBatches"] if b["id"] == "draw-0-batch-30401-30600")
    assert fresh_b["baselineGuilds"]["smuggler"]["wins"] == 719
    assert fresh_b["patchedGuilds"]["smuggler"]["wins"] == 422
    assert fresh_b["baselineGuilds"]["merchant"]["wins"] == 252
    assert fresh_b["patchedGuilds"]["merchant"]["wins"] == 401
    assert fresh_b["baselineGuilds"]["dockwarden"]["wins"] == 229
    assert fresh_b["patchedGuilds"]["dockwarden"]["wins"] == 377
    h_tr = harbor_trial["outcome"]["trial"]
    assert abs(h_tr["before"] - 0.89875) < 1e-6 and abs(h_tr["after"] - 0.5275) < 1e-6

    # 4-batch replication
    batches = br["primaryMatchedBatches"]
    assert len(batches) == 4
    assert sum(1 for b in batches if b["currentGate"]["passed"]) == 1

    # Non-card Arena Duel 30001-30200
    a_tr = arena_trial["outcome"]["trial"]
    a_n = int(a_tr["sampleCountPerArm"])
    assert a_n == 400 and abs(a_tr["before"] - 0.8675) < 1e-6 and abs(a_tr["after"] - 0.4875) < 1e-6
    v_bef, v_aft = round(a_tr["before"] * a_n), round(a_tr["after"] * a_n)
    r_bef, r_aft = a_n - v_bef, a_n - v_aft
    assert (v_bef, v_aft, r_bef, r_aft) == (347, 195, 53, 205)

    return {
        "trace": {
            "traceId": tr["traceId"],
            "smugglerMean": tr["smugglerMeanWinRate"],
        },
        "sameCohort": {
            "baseline": draw_10k["baselineGuilds"]["smuggler"]["mean"],
            "refund1": ref1_10k["patchedGuilds"]["smuggler"]["mean"],
            "refund0": ref0_10k["patchedGuilds"]["smuggler"]["mean"],
            "draw0": draw_10k["patchedGuilds"]["smuggler"]["mean"],
        },
        "fresh": {
            "guilds": [
                {
                    "name": gname.capitalize(),
                    "beforeRate": fresh_b["baselineGuilds"][gname]["mean"],
                    "afterRate": fresh_b["patchedGuilds"][gname]["mean"],
                    "beforeWins": fresh_b["baselineGuilds"][gname]["wins"],
                    "afterWins": fresh_b["patchedGuilds"][gname]["wins"],
                    "denom": fresh_b["baselineGuilds"][gname]["appearances"],
                }
                for gname in ("smuggler", "merchant", "dockwarden")
            ],
        },
        "fourBatches": [
            {
                "label": ["Batch 1", "Batch 2", "Batch 3", "Batch 4 (fresh)"][idx],
                "sub": "1,200 games / arm",
                "smBefore": b["baselineGuilds"]["smuggler"]["mean"],
                "smAfter": b["patchedGuilds"]["smuggler"]["mean"],
                "passedCount": b["currentGate"]["passedCount"],
                "passed": b["currentGate"]["passed"],
                "missReason": (
                    "All 8 checks in 45–55%" if b["currentGate"]["passed"]
                    else ("Smuggler fell below 45%" if b["patchedGuilds"]["smuggler"]["mean"] < 0.45
                          else "1 matchup missed 45–55%")
                ),
            }
            for idx, b in enumerate(batches)
        ],
        "arena": {
            "sides": [
                {
                    "name": "Vanguard",
                    "beforeRate": a_tr["before"],
                    "afterRate": a_tr["after"],
                    "beforeWins": v_bef,
                    "afterWins": v_aft,
                    "denom": a_n,
                },
                {
                    "name": "Ranger",
                    "beforeRate": 1.0 - a_tr["before"],
                    "afterRate": 1.0 - a_tr["after"],
                    "beforeWins": r_bef,
                    "afterWins": r_aft,
                    "denom": a_n,
                },
            ],
        },
    }


def decode_clip_frames(clip_path: Path, start_s: float, count: int) -> list[Image.Image]:
    cmd = [
        "ffmpeg", "-v", "error", "-ss", f"{start_s:.3f}", "-i", str(clip_path),
        "-vf", f"fps={FPS},scale={W}:{H}:flags=lanczos",
        "-frames:v", str(count), "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
    ]
    raw = subprocess.check_output(cmd)
    frame_bytes = W * H * 3
    n = len(raw) // frame_bytes
    if n < 10:
        raise RuntimeError(f"Decoded only {n} frames from {clip_path} @ {start_s}s")
    frames = [Image.frombytes("RGB", (W, H), raw[i * frame_bytes:(i + 1) * frame_bytes]) for i in range(n)]
    while len(frames) < count:
        frames.append(frames[-1])
    return frames


def rasterize_archived_pdf(pdf_path: Path) -> Image.Image:
    cache_root = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache"))
    tmp_dir = cache_root / "playtestforge-film-stage" / "pdf-raster-cache"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    out_prefix = tmp_dir / "archived-sheet-p1"
    out_png = Path(f"{out_prefix}-1.png")
    if not out_png.is_file():
        subprocess.run(
            ["pdftoppm", "-png", "-r", "150", "-f", "1", "-l", "1", str(pdf_path), str(out_prefix)],
            check=True,
        )
    return Image.open(out_png).convert("RGBA")


# ---------------------------------------------------------------------------
# THREE DISTINCT BACKDROPS & CLEAN HEADER-ONLY SHELLS (NO PlaytestForge, NO Tiny Footer)
# ---------------------------------------------------------------------------
def build_harbor_backdrop() -> Image.Image:
    bg = ImageOps.fit(Image.open(PLAYMAT).convert("RGB"), (W, H), Image.Resampling.LANCZOS)
    bg = ImageEnhance.Brightness(bg).enhance(0.24).convert("RGBA")
    bg.alpha_composite(Image.new("RGBA", (W, H), (10, 18, 28, 130)))
    return bg


def build_arena_backdrop() -> Image.Image:
    """Original cool steel tactical grid backdrop for non-card Arena Duel (zero Harbor Guild imagery)."""
    bg = Image.new("RGBA", (W, H), ARENA_BG)
    d = ImageDraw.Draw(bg)
    # Subtle geometric tactical grid + arena rings
    for x in range(0, W, 64):
        d.line((x, 0, x, H), fill=(26, 42, 60, 255), width=1)
    for y in range(0, H, 64):
        d.line((0, y, W, y), fill=(26, 42, 60, 255), width=1)
    for rad in (260, 460, 680):
        d.ellipse((W // 2 - rad, H // 2 - rad, W // 2 + rad, H // 2 + rad), outline=(34, 58, 84, 180), width=2)
    # Soft corner accent lines
    d.line((0, 0, 320, 320), fill=(36, 62, 88, 160), width=2)
    d.line((W, 0, W - 320, 320), fill=(36, 62, 88, 160), width=2)
    d.line((0, H, 320, H - 320), fill=(36, 62, 88, 160), width=2)
    d.line((W, H, W - 320, H - 320), fill=(36, 62, 88, 160), width=2)
    return bg


def build_neutral_backdrop() -> Image.Image:
    """Clean neutral charcoal blueprint backdrop for general Portability Rule."""
    bg = Image.new("RGBA", (W, H), NEUTRAL_BG)
    d = ImageDraw.Draw(bg)
    for y in range(24, H, 48):
        for x in range(24, W, 48):
            d.ellipse((x - 1, y - 1, x + 1, y + 1), fill=(52, 58, 68, 255))
    return bg


def build_harbor_shell(header_left: str, header_right: str, return_badge: bool = False) -> Image.Image:
    """Clean Harbor Guild shell: ZERO PlaytestForge top-left text, ZERO repetitive tiny footer bar."""
    im = Image.new("RGBA", (FOLIO_W, FOLIO_H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, FOLIO_W - 1, FOLIO_H - 1), radius=14, fill=OXBLOOD_DARK, outline=BRASS, width=3)
    d.rounded_rectangle((10, 82, FOLIO_W - 11, FOLIO_H - 11), radius=8, fill=PAPER)
    d.line((0, 82, FOLIO_W - 1, 82), fill=BRASS, width=2)
    for y in range(6, 80, 6):
        d.line((4, y, FOLIO_W - 5, y), fill=(88, 29, 36, 255), width=1)
    if return_badge:
        pw = int(d.textlength(header_left, font=font("Sans-Bold", 19))) + 40
        d.rounded_rectangle((28, 20, 28 + pw, 62), radius=8, fill=BRASS, outline=GOLD, width=2)
        d.text((28 + pw // 2, 41), header_left, font=font("Sans-Bold", 19), fill=INK, anchor="mm")
    else:
        d.text((34, 41), header_left, font=font("Sans-Bold", 20), fill=GOLD, anchor="lm")
    d.text((FOLIO_W - 34, 41), header_right, font=font("Sans-Bold", 19), fill=CREAM, anchor="rm")
    d.rectangle((18, 96, FOLIO_W - 19, FOLIO_H - 19), outline=BRASS_DIM, width=1)
    return im


def build_arena_shell(header_left: str, header_right: str) -> Image.Image:
    """Cool steel shell for Arena Duel — visibly distinct from Harbor Guild."""
    im = Image.new("RGBA", (FOLIO_W, FOLIO_H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, FOLIO_W - 1, FOLIO_H - 1), radius=14, fill=STEEL_DARK, outline=STEEL_TRIM, width=3)
    d.rounded_rectangle((10, 82, FOLIO_W - 11, FOLIO_H - 11), radius=8, fill=COOL_PAPER)
    d.line((0, 82, FOLIO_W - 1, 82), fill=STEEL_TRIM, width=2)
    pw = int(d.textlength(header_left, font=font("Sans-Bold", 19))) + 38
    d.rounded_rectangle((28, 20, 28 + pw, 62), radius=8, fill=STEEL_MID, outline=CYAN_ACCENT, width=2)
    d.text((28 + pw // 2, 41), header_left, font=font("Sans-Bold", 19), fill=CREAM, anchor="mm")
    d.text((FOLIO_W - 34, 41), header_right, font=font("Sans-Bold", 19), fill=CYAN_ACCENT, anchor="rm")
    d.rectangle((18, 96, FOLIO_W - 19, FOLIO_H - 19), outline=STEEL_DIM, width=1)
    return im


def build_neutral_shell(header_left: str, header_right: str) -> Image.Image:
    """Neutral charcoal shell for general Portability Rule — not tied to any single game."""
    im = Image.new("RGBA", (FOLIO_W, FOLIO_H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, FOLIO_W - 1, FOLIO_H - 1), radius=14, fill=CHARCOAL_DARK, outline=CHARCOAL_TRIM, width=3)
    d.rounded_rectangle((10, 82, FOLIO_W - 11, FOLIO_H - 11), radius=8, fill=NEUTRAL_PAPER)
    d.line((0, 82, FOLIO_W - 1, 82), fill=CHARCOAL_TRIM, width=2)
    d.text((34, 41), header_left, font=font("Sans-Bold", 20), fill=CREAM, anchor="lm")
    d.text((FOLIO_W - 34, 41), header_right, font=font("Sans-Bold", 19), fill=(210, 216, 224, 255), anchor="rm")
    d.rectangle((18, 96, FOLIO_W - 19, FOLIO_H - 19), outline=(210, 212, 214, 255), width=1)
    return im


def crop_settled_hand(path: Path, box_w: int, box_h: int) -> Image.Image:
    im = Image.open(path).convert("RGB")
    iw, ih = im.size
    crop = im.crop((int(iw * 0.21), int(ih * 0.56), int(iw * 0.79), int(ih * 0.99)))
    fitted = ImageOps.contain(crop, (box_w, box_h), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (box_w, box_h), (12, 24, 36))
    canvas.paste(fitted, ((box_w - fitted.width) // 2, (box_h - fitted.height) // 2))
    return canvas


def build_tide_ledger_card(
    art_im: Image.Image,
    highlight_draw: float = 0.0,
    strike_t: float = 0.0,
    patched_stamp: float = 0.0,
    stamp_text: str = "TRIAL: DRAW 1 → 0",
    stamp_col=EMERALD,
) -> Image.Image:
    cw, ch = 450, 630
    im = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, cw - 1, ch - 1), radius=20, fill=(24, 30, 38, 255), outline=BRASS, width=4)
    d.rounded_rectangle((10, 10, cw - 11, ch - 11), radius=14, fill=PAPER, outline=BRASS_DIM, width=2)
    d.rounded_rectangle((18, 18, cw - 19, 86), radius=10, fill=OXBLOOD_DARK)
    d.text((34, 30), "SMUGGLER · ENGINE", font=font("Sans-Bold", 15), fill=GOLD)
    d.text((34, 49), "Tide Ledger", font=font("Serif-Bold", 28), fill=CREAM)
    d.ellipse((cw - 74, 24, cw - 26, 72), fill=BRASS, outline=CREAM, width=2)
    d.text((cw - 50, 48), "2", font=font("Serif-Bold", 28), fill=INK, anchor="mm")

    art_box = (24, 98, cw - 24, 336)
    im.paste(ImageOps.fit(art_im, (art_box[2] - art_box[0], art_box[3] - art_box[1]), Image.Resampling.LANCZOS), (art_box[0], art_box[1]))
    d.rectangle(art_box, outline=BRASS, width=2)
    d.text((30, 352), "Engine (up to 3× / turn)", font=font("Sans-Bold", 17), fill=INK_SOFT)
    d.text((30, 376), "When you play a Contraband card:", font=font("Sans-Regular", 18), fill=INK)

    kept_blend = clamp01(strike_t)
    coin_bg = (int(lerp(232, 204, kept_blend)), int(lerp(220, 236, kept_blend)), int(lerp(195, 220, kept_blend)), 255)
    coin_border = EMERALD if kept_blend > 0.35 else BRASS
    d.rounded_rectangle((28, 412, cw - 28, 466), radius=8, fill=coin_bg, outline=coin_border, width=2)
    d.text((44, 439), "Gain  +2 Coin", font=font("Serif-Bold", 24), fill=EMERALD if kept_blend > 0.35 else INK, anchor="lm")
    if kept_blend > 0.15:
        ba = int(255 * clamp01((kept_blend - 0.15) / 0.5))
        ov = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        od.rounded_rectangle((cw - 122, 424, cw - 40, 454), radius=6, fill=(*EMERALD[:3], ba))
        od.text((cw - 81, 439), "KEPT", font=font("Sans-Bold", 15), fill=(*CREAM[:3], ba), anchor="mm")
        im.alpha_composite(ov)

    hl = clamp01(highlight_draw)
    draw_bg = (int(lerp(232, 246, hl)), int(lerp(220, 212, hl)), int(lerp(195, 212, hl)), 255)
    draw_border = OXBLOOD if (hl > 0.2 or strike_t > 0.05) else BRASS
    d.rounded_rectangle((28, 480, cw - 28, 538), radius=8, fill=draw_bg, outline=draw_border, width=3 if hl > 0.3 else 2)
    d.text((44, 509), "Draw  +1 card", font=font("Serif-Bold", 24), fill=OXBLOOD if (hl > 0.2 or strike_t > 0.05) else INK, anchor="lm")

    if strike_t > 0.01:
        st = ease_out_cubic(strike_t)
        d.line((40, 511, int(lerp(40, 224, st)), 507), fill=OXBLOOD, width=5)
        if strike_t > 0.45:
            nt = ease_out_back((strike_t - 0.45) / 0.55)
            alpha = int(255 * clamp01((strike_t - 0.45) / 0.35))
            ov = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
            od = ImageDraw.Draw(ov)
            bx0 = int(lerp(cw - 130, cw - 170, clamp01(nt)))
            od.rounded_rectangle((bx0, 493, cw - 38, 525), radius=6, fill=(*OXBLOOD[:3], alpha))
            od.text(((bx0 + cw - 38) // 2, 509), "DRAW: 0", font=font("Sans-Bold", 16), fill=(*CREAM[:3], alpha), anchor="mm")
            im.alpha_composite(ov)

    d.line((28, 558, cw - 28, 558), fill=BRASS_DIM, width=1)
    d.text((cw // 2, 584), "“Two sets of ink for every berth.”", font=font("Serif-Italic", 16), fill=INK_SOFT, anchor="mm")

    if patched_stamp > 0.02:
        alpha = int(235 * clamp01(patched_stamp))
        ov = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        od.rounded_rectangle((156, 266, cw - 34, 322), radius=8, fill=(*stamp_col[:3], alpha), outline=(*CREAM[:3], alpha), width=2)
        od.text(((156 + cw - 34) // 2, 294), stamp_text, font=font("Sans-Bold", 18), fill=(*CREAM[:3], alpha), anchor="mm")
        im.alpha_composite(ov)

    return im


def draw_panel1_anchor_card(folio: Image.Image, card_im: Image.Image | None, header_label: str, bottom_label: str, bottom_col) -> None:
    d = ImageDraw.Draw(folio)
    p1 = (P1_X0, P1_Y0, P1_X1, P1_Y1)
    d.rectangle(p1, fill=PAPER_ALT, outline=BRASS, width=2)
    d.rectangle((p1[0], p1[1], p1[2], p1[1] + 46), fill=SLATE)
    d.text((p1[0] + 18, p1[1] + 23), header_label, font=font("Sans-Bold", 17), fill=GOLD, anchor="lm")
    if card_im is not None:
        folio.alpha_composite(card_im.resize((420, 588), Image.Resampling.LANCZOS), (p1[0] + 25, p1[1] + 68))
    else:
        d.rounded_rectangle((p1[0] + 29, p1[1] + 72, p1[0] + 441, p1[1] + 652), radius=16, fill=(224, 212, 188, 255), outline=BRASS_DIM, width=2)
    d.rounded_rectangle((p1[0] + 25, p1[3] - 76, p1[2] - 25, p1[3] - 22), radius=8, fill=bottom_col)
    d.text(((p1[0] + p1[2]) // 2, p1[3] - 49), bottom_label, font=font("Sans-Bold", 18), fill=CREAM, anchor="mm")


def draw_upper_ribbon(canvas: Image.Image, kicker: str, headline: str, pill: str = "", accent=BRASS, enter_t: float = 1.0, y_base: int = 112) -> None:
    t = ease_out_cubic(enter_t)
    if t <= 0.01:
        return
    y_off = int(lerp(-28, 0, t))
    alpha = int(238 * t)
    f_k, f_h, f_p = font("Sans-Bold", 17), font("Serif-Bold", 36), font("Sans-Bold", 17)
    probe = ImageDraw.Draw(canvas)
    kw, hw = int(probe.textlength(kicker, font=f_k)), int(probe.textlength(headline, font=f_h))
    pw = int(probe.textlength(pill, font=f_p)) + 32 if pill else 0
    bw = min(1180, max(kw, hw, pw) + 72)
    bh = 88 if not pill else 120
    x0, y0 = (W - bw) // 2, y_base + y_off
    ov = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    od.rounded_rectangle((0, 0, bw - 1, bh - 1), radius=10, fill=(14, 22, 32, alpha), outline=(*accent[:3], alpha), width=2)
    od.rectangle((0, 12, 8, bh - 12), fill=(*accent[:3], alpha))
    od.text((bw // 2, 21), kicker.upper(), font=f_k, fill=(*GOLD[:3], alpha), anchor="mm")
    od.text((bw // 2, 56), headline, font=f_h, fill=(*CREAM[:3], alpha), anchor="mm")
    if pill:
        od.rounded_rectangle(((bw - pw) // 2, 84, (bw + pw) // 2, 112), radius=6, fill=(*accent[:3], int(alpha * 0.92)))
        od.text((bw // 2, 98), pill, font=f_p, fill=(*CREAM[:3], alpha), anchor="mm")
    canvas.alpha_composite(ov, (x0, y0))


def refocus_on_hand(frame_rgb: Image.Image, zoom_t: float, anchor_x: float = 960.0, anchor_y: float = 845.0, max_zoom: float = 1.22) -> Image.Image:
    u = ease_in_out_cubic(zoom_t)
    z = lerp(1.0, max_zoom, u)
    if z <= 1.001:
        return frame_rgb.convert("RGBA")
    cw, ch = W / z, H / z
    cx, cy = lerp(W * 0.5, anchor_x, u), lerp(H * 0.5, anchor_y, u)
    x0 = max(0.0, min(W - cw, cx - cw * 0.5))
    y0 = max(0.0, min(H - ch, cy - ch * 0.5))
    return frame_rgb.crop((x0, y0, x0 + cw, y0 + ch)).resize((W, H), Image.Resampling.BICUBIC).convert("RGBA")


def draw_hand_focus_callout(canvas: Image.Image, label: str, sublabel: str, accent, enter_t: float, box_x0: int, box_x1: int) -> None:
    t = ease_out_cubic(enter_t)
    if t <= 0.02:
        return
    a = int(242 * t)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    by0 = 516
    od.line((box_x0, by0 + 36, box_x0, by0 + 8, box_x0 + 38, by0 + 8), fill=(*accent[:3], a), width=4)
    od.line((box_x1, by0 + 36, box_x1, by0 + 8, box_x1 - 38, by0 + 8), fill=(*accent[:3], a), width=4)
    f_main, f_sub = font("Sans-Bold", 24), font("Sans-Bold", 18)
    pw = max(int(od.textlength(label, font=f_main)), int(od.textlength(sublabel, font=f_sub))) + 56
    px0, py0 = (W - pw) // 2, by0 - 24
    od.rounded_rectangle((px0, py0, px0 + pw, py0 + 68), radius=9, fill=(14, 22, 32, a), outline=(*accent[:3], a), width=3)
    od.text((W // 2, py0 + 22), label, font=f_main, fill=(*CREAM[:3], a), anchor="mm")
    od.text((W // 2, py0 + 50), sublabel, font=f_sub, fill=(*GOLD[:3], a), anchor="mm")
    canvas.alpha_composite(ov)


# ---------------------------------------------------------------------------
# ACT 2: Animated Legacy Trace -> Staged Headline -> Hard Approval Pause
# ---------------------------------------------------------------------------
def render_act2_investigation(t_local: float, data: dict, art_im: Image.Image, shell: Image.Image, include_card: bool = True) -> Image.Image:
    """t_local in [0.0, 8.2s]: 0-2.2s trace, 2.2-4.6s headline + strike, 4.6-8.2s pause + click at 6.7s."""
    folio = shell.copy()
    d = ImageDraw.Draw(folio)
    tr = data["trace"]

    hl_draw = clamp01(t_local / 0.60)
    strike_t = clamp01((t_local - 2.65) / 0.65)
    approved_t = clamp01((t_local - 6.70) / 0.45)

    card_im = build_tide_ledger_card(art_im, highlight_draw=hl_draw, strike_t=strike_t, patched_stamp=approved_t) if include_card else None
    status_lbl = (
        "TRIAL APPROVED · DRAW: 0" if approved_t > 0.35
        else ("PROPOSED EDIT · DRAW 1 → 0" if strike_t > 0.25 else "SUSPECTED CARD · DRAW: 1")
    )
    draw_panel1_anchor_card(folio, card_im, "TIDE LEDGER CARD", status_lbl, EMERALD if approved_t > 0.35 else OXBLOOD)

    rx0, ry0, rx1, ry1 = 530, 108, FOLIO_W - 34, FOLIO_H - 30
    # Top Strip: Clean 2-step recorded tool trace (animated excerpt, zero jargon)
    d.rectangle((rx0, ry0, rx1, 322), fill=PAPER_ALT, outline=BRASS, width=2)
    d.rectangle((rx0, ry0, rx1, ry0 + 46), fill=OXBLOOD_DARK)
    d.text((rx0 + 22, ry0 + 23), "ANIMATED EXCERPT  ·  RECORDED EVE TOOL TRACE", font=font("Sans-Bold", 17), fill=GOLD, anchor="lm")
    d.text((rx1 - 22, ry0 + 23), f"Legacy diagnostic · trace {tr['traceId']}", font=font("Sans-Bold", 17), fill=CREAM, anchor="rm")

    s1_t = ease_out_cubic(t_local / 0.48)
    if s1_t > 0.01:
        y1 = int(lerp(ry0 + 80, ry0 + 64, s1_t))
        d.rounded_rectangle((rx0 + 24, y1, rx0 + 508, y1 + 46), radius=7, fill=EMERALD_SOFT, outline=EMERALD, width=2)
        d.text((rx0 + 42, y1 + 23), "1. inspect_game()  →  Tide Ledger draws +1", font=font("Sans-Bold", 19), fill=EMERALD, anchor="lm")

    s2_t = ease_out_cubic((t_local - 0.45) / 1.05)
    if s2_t > 0.01:
        y2 = ry0 + 64
        d.rounded_rectangle((rx0 + 528, y2, rx1 - 24, y2 + 46), radius=7, fill=OXBLOOD_SOFT, outline=OXBLOOD, width=2)
        d.text((rx0 + 546, y2 + 23), "2. simulate 50 pairs  →  Smuggler wins 87.0%", font=font("Sans-Bold", 19), fill=OXBLOOD, anchor="lm")

        bx0, bx1, by0, by1 = rx0 + 26, rx1 - 220, ry0 + 138, ry0 + 190
        d.rectangle((bx0, by0, bx1, by1), fill=(224, 212, 188, 255), outline=BRASS_DIM, width=1)
        mx50 = int(lerp(bx0, bx1, 0.50))
        d.line((mx50, by0 - 6, mx50, by1 + 6), fill=EMERALD, width=2)
        d.text((mx50, by0 - 16), "50%", font=font("Sans-Bold", 15), fill=EMERALD, anchor="mm")
        cur_val = lerp(0.0, tr["smugglerMean"], s2_t)
        d.rectangle((bx0, by0, int(lerp(bx0, bx1, cur_val)), by1), fill=OXBLOOD)
        d.text((bx0 + 16, (by0 + by1) // 2), "SMUGGLER WIN RATE (SIMULATED BOTS)", font=font("Sans-Bold", 17), fill=CREAM, anchor="lm")
        d.text((rx1 - 26, (by0 + by1) // 2), f"{cur_val * 100:.1f}%", font=font("Serif-Bold", 44), fill=OXBLOOD, anchor="rm")

    # Centerpiece Stage
    my0 = 344
    d.rectangle((rx0, my0, rx1, ry1), fill=PAPER_BRIGHT, outline=BRASS, width=2)
    for cx, cy, dx, dy in ((rx0 + 14, my0 + 14, 22, 22), (rx1 - 14, my0 + 14, -22, 22), (rx0 + 14, ry1 - 14, 22, -22), (rx1 - 14, ry1 - 14, -22, -22)):
        d.line((cx, cy, cx + dx, cy), fill=BRASS, width=2)
        d.line((cx, cy, cx, cy + dy), fill=BRASS, width=2)

    cx_mid = (rx0 + rx1) // 2
    b1 = ease_out_cubic((t_local - 2.20) / 0.35)
    b2 = ease_out_cubic((t_local - 2.65) / 0.38)
    b3 = ease_out_cubic((t_local - 3.15) / 0.35)
    gate_t = ease_out_cubic((t_local - 4.60) / 0.35)
    head_shift = int(lerp(0, -48, gate_t))

    if b1 > 0.01:
        ov = Image.new("RGBA", folio.size, (0, 0, 0, 0))
        ImageDraw.Draw(ov).text((cx_mid, int(lerp(my0 + 178, my0 + 132, b1)) + head_shift), "TIDE LEDGER", font=font("Serif-Bold", 88), fill=(*INK[:3], int(255 * b1)), anchor="mm")
        folio.alpha_composite(ov)
    if b2 > 0.01:
        ov = Image.new("RGBA", folio.size, (0, 0, 0, 0))
        ImageDraw.Draw(ov).text((cx_mid, int(lerp(my0 + 292, my0 + 238, b2)) + head_shift), "DRAW  1  →  0", font=font("Serif-Bold", 98), fill=(*OXBLOOD[:3], int(255 * b2)), anchor="mm")
        folio.alpha_composite(ov)
    if b3 > 0.01:
        y_b3 = int(lerp(my0 + 360, my0 + 326, b3)) + head_shift
        a3 = int(255 * b3)
        ov = Image.new("RGBA", folio.size, (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        od.rounded_rectangle((cx_mid - 370, y_b3 - 24, cx_mid + 370, y_b3 + 24), radius=8, fill=(*EMERALD_SOFT[:3], a3), outline=(*EMERALD[:3], a3), width=2)
        od.text((cx_mid, y_b3), "Model proposed this edit  ·  +2 Coin refund kept", font=font("Sans-Bold", 21), fill=(*EMERALD[:3], a3), anchor="mm")
        folio.alpha_composite(ov)

    if gate_t > 0.01:
        gy0 = int(lerp(ry1 - 156, ry1 - 224, gate_t))
        ga = int(255 * gate_t)
        ov = Image.new("RGBA", folio.size, (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        g_col = EMERALD if approved_t > 0.35 else OXBLOOD
        g_bg = (232, 244, 236, ga) if approved_t > 0.35 else (249, 237, 233, ga)
        od.rounded_rectangle((rx0 + 28, gy0, rx1 - 28, ry1 - 26), radius=10, fill=g_bg, outline=(*g_col[:3], ga), width=3)
        tag = "APPROVED  ·  RUNNING TEST TRIAL (NO LIVE WRITE)" if approved_t > 0.35 else "EVE PAUSED  ·  agent.approval (WAITING)"
        od.text((rx0 + 54, gy0 + 32), tag, font=font("Sans-Bold", 22), fill=(*g_col[:3], ga), anchor="lm")

        btn_y0, btn_y1 = gy0 + 64, gy0 + 122
        app_x0, app_x1 = rx0 + 54, rx0 + 336
        den_x0, den_x1 = rx0 + 360, rx0 + 544
        pulse = math.sin(clamp01((t_local - 6.70) / 0.25) * math.pi) if t_local >= 6.70 else 0.0
        grow = int(pulse * 5)
        od.rounded_rectangle((app_x0 - grow, btn_y0 - grow, app_x1 + grow, btn_y1 + grow), radius=8,
                             fill=(*(EMERALD_BRIGHT if approved_t > 0.1 else EMERALD)[:3], ga),
                             outline=(*(CREAM if pulse > 0.2 else EMERALD)[:3], ga), width=3)
        if approved_t > 0.2:
            cy_b = (btn_y0 + btn_y1) // 2
            cx_k = app_x0 + 40
            od.line((cx_k - 10, cy_b + 1, cx_k - 2, cy_b + 9, cx_k + 12, cy_b - 9), fill=(*CREAM[:3], ga), width=4, joint="curve")
            od.text(((app_x0 + app_x1) // 2 + 12, cy_b), "Approved (Trial)", font=font("Sans-Bold", 22), fill=(*CREAM[:3], ga), anchor="mm")
        else:
            od.text(((app_x0 + app_x1) // 2, (btn_y0 + btn_y1) // 2), "Approve", font=font("Sans-Bold", 23), fill=(*CREAM[:3], ga), anchor="mm")

        den_a = int(ga * (0.45 if approved_t > 0.2 else 1.0))
        od.rounded_rectangle((den_x0, btn_y0, den_x1, btn_y1), radius=8, fill=(238, 226, 212, den_a), outline=(*OXBLOOD[:3], den_a), width=2)
        od.text(((den_x0 + den_x1) // 2, (btn_y0 + btn_y1) // 2), "Deny", font=font("Sans-Bold", 22), fill=(*OXBLOOD[:3], den_a), anchor="mm")
        od.text((rx1 - 54, (btn_y0 + btn_y1) // 2), "Live game unchanged", font=font("Sans-Bold", 22), fill=(*INK[:3], ga), anchor="rm")
        od.text((rx0 + 54, ry1 - 48),
                "Automated test driver approved (not human)  ·  No private model reasoning shown",
                font=font("Sans-Bold", 18), fill=(*INK_SOFT[:3], ga), anchor="lm")
        folio.alpha_composite(ov)
    return folio


# ---------------------------------------------------------------------------
# ACT 3: Why Cut Bonus Draw — Not the +2 Coin Refund? (Radically simplified)
# ---------------------------------------------------------------------------
def render_act3_why_draw(t_local: float, data: dict, card_approved: Image.Image, shell: Image.Image) -> Image.Image:
    folio = shell.copy()
    d = ImageDraw.Draw(folio)
    sc = data["sameCohort"]

    draw_panel1_anchor_card(folio, card_approved, "TIDE LEDGER CARD", "+2 COIN KEPT  ·  DRAW: 0", EMERALD)

    rx0, ry0, rx1, ry1 = 530, 108, FOLIO_W - 34, FOLIO_H - 30
    d.rectangle((rx0, ry0, rx1, ry1), fill=PAPER_BRIGHT, outline=BRASS, width=2)
    d.rectangle((rx0, ry0, rx1, ry0 + 52), fill=OXBLOOD_DARK)
    d.text((rx0 + 26, ry0 + 26), "WHY CUT BONUS DRAW — NOT THE +2 COIN REFUND?", font=font("Sans-Bold", 19), fill=GOLD, anchor="lm")

    d.text((rx0 + 28, ry0 + 88), "Smuggler win rate across four candidate edits (same 200 seeds):", font=font("Serif-Bold", 26), fill=INK, anchor="lm")

    ax0, ax1 = rx0 + 295, rx1 - 280
    ay0, ay1 = ry0 + 162, ry1 - 128
    px = lambda frac: int(ax0 + frac * (ax1 - ax0))

    b45, b55 = px(0.45), px(0.55)
    d.rectangle((b45, ay0, b55, ay1), fill=EMERALD_SOFT)
    d.line((b45, ay0, b45, ay1), fill=EMERALD, width=3)
    d.line((b55, ay0, b55, ay1), fill=EMERALD, width=3)
    d.text(((b45 + b55) // 2, ay0 - 22), "45–55% TARGET", font=font("Sans-Bold", 17), fill=EMERALD, anchor="mm")

    for pct in (0, 25, 50, 75, 100):
        gx = px(pct / 100.0)
        d.line((gx, ay0, gx, ay1), fill=BRASS_DIM if pct != 50 else BRASS, width=2 if pct == 50 else 1)
        d.text((gx, ay1 + 22), f"{pct}%", font=font("Sans-Bold", 18), fill=INK_SOFT, anchor="mm")

    rows = [
        ("Original rules", "+2 Coin · Draw 1", sc["baseline"], OXBLOOD, "TOO HIGH", "Hand keeps refilling", 0.20),
        ("Cut refund: +2 → +1", "Draw 1 kept", sc["refund1"], OXBLOOD, "TOO HIGH", "Hand still refills", 0.80),
        ("Cut refund: +2 → 0", "Draw 1 kept", sc["refund0"], OXBLOOD, "TOO LOW", "Economy breaks", 1.40),
        ("Cut draw: 1 → 0", "+2 Coin kept", sc["draw0"], EMERALD, "IN TARGET", "Keeps +2 Coin", 2.00),
    ]
    step = (ay1 - ay0) // len(rows)
    for i, (title, sub, val, col, badge, why, t0) in enumerate(rows):
        cy = ay0 + int((i + 0.5) * step)
        bt = ease_out_cubic((t_local - t0) / 0.68)
        d.text((rx0 + 28, cy - 14), title, font=font("Serif-Bold", 25), fill=EMERALD if i == 3 else INK, anchor="lm")
        d.text((rx0 + 28, cy + 18), sub, font=font("Sans-Regular", 18), fill=INK_SOFT, anchor="lm")

        cur = lerp(0.0, val, bt)
        bh = 50
        bx_end = max(ax0 + 4, px(cur))
        d.rectangle((ax0, cy - bh // 2, bx_end, cy + bh // 2), fill=col, outline=INK, width=2)

        if bt > 0.20:
            lbl = pct1(cur)
            if cur >= 0.36:
                d.text((bx_end - 12, cy), lbl, font=font("Sans-Bold", 23), fill=CREAM, anchor="rm")
            else:
                d.text((bx_end + 12, cy), lbl, font=font("Sans-Bold", 23), fill=col, anchor="lm")

        if bt > 0.65:
            ba = int(255 * clamp01((bt - 0.65) / 0.35))
            ov = Image.new("RGBA", folio.size, (0, 0, 0, 0))
            od = ImageDraw.Draw(ov)
            soft = EMERALD_SOFT if i == 3 else OXBLOOD_SOFT
            tx0 = ax1 + 22
            od.rounded_rectangle((tx0, cy - 30, rx1 - 24, cy + 4), radius=6, fill=(*soft[:3], ba), outline=(*col[:3], ba), width=2)
            od.text(((tx0 + rx1 - 24) // 2, cy - 13), badge, font=font("Sans-Bold", 18), fill=(*col[:3], ba), anchor="mm")
            od.text((tx0 + 4, cy + 24), why, font=font("Sans-Bold" if i == 3 else "Sans-Regular", 18), fill=(*(INK if i == 3 else INK_SOFT)[:3], ba), anchor="lm")
            folio.alpha_composite(ov)

    d.line((rx0 + 28, ry1 - 74, rx1 - 28, ry1 - 74), fill=BRASS, width=1)
    d.text((rx0 + 28, ry1 - 38),
           "Cutting Coin misses the refill loop or breaks Smuggler. Cutting draw lands on target.",
           font=font("Sans-Bold", 21), fill=INK, anchor="lm")
    return folio


# ---------------------------------------------------------------------------
# ACT 4B: Crisp Side-by-Side 5-vs-4 Bridge (One Play -> 1,200 Simulated Games)
# ---------------------------------------------------------------------------
def render_act4_bridge_hands(t_local: float, base_hand: Image.Image, cand_hand: Image.Image, shell: Image.Image) -> Image.Image:
    folio = shell.copy()
    d = ImageDraw.Draw(folio)
    x0, y0, x1, y1 = 34, 108, FOLIO_W - 34, FOLIO_H - 30
    pw = (x1 - x0 - 36) // 2
    ph = 410

    left_t = 1.0
    right_t = ease_out_cubic((t_local + 0.15) / 0.35)

    for px0, im, hdr, stat, note, col, soft, et in [
        (x0, base_hand, "BEFORE  ·  ORIGINAL (DRAW 1)", "5 CARDS IN HAND  ·  DECK 5", "Tide Ledger refilled the hand", OXBLOOD, OXBLOOD_SOFT, left_t),
        (x0 + pw + 36, cand_hand, "AFTER  ·  CANDIDATE (DRAW 0)", "4 CARDS IN HAND  ·  DECK 6", "Same +2 Coin · Refill loop stopped", EMERALD, EMERALD_SOFT, right_t),
    ]:
        if et <= 0.01:
            continue
        dy = int(lerp(20, 0, et))
        py0 = y0 + 14 + dy
        d.rectangle((px0, py0, px0 + pw, py0 + 52), fill=col)
        d.text((px0 + 24, py0 + 26), hdr, font=font("Sans-Bold", 22), fill=CREAM, anchor="lm")
        folio.paste(im.resize((pw, ph), Image.Resampling.LANCZOS), (px0, py0 + 52))
        d.rectangle((px0, py0 + 52, px0 + pw, py0 + 52 + ph), outline=col, width=3)
        sy = py0 + 52 + ph + 14
        d.rectangle((px0, sy, px0 + pw, sy + 122), fill=soft, outline=col, width=2)
        d.text((px0 + 24, sy + 40), stat, font=font("Serif-Bold", 36), fill=col, anchor="lm")
        d.text((px0 + 24, sy + 88), note, font=font("Sans-Bold", 21), fill=INK, anchor="lm")

    bt = ease_out_cubic((t_local - 0.55) / 0.40)
    if bt > 0.01:
        by0 = y1 - 126
        d.rounded_rectangle((x0, by0, x1, y1 - 10), radius=10, fill=SLATE, outline=BRASS, width=2)
        d.text(((x0 + x1) // 2, by0 + 38), "That was ONE matched play.", font=font("Sans-Bold", 23), fill=GOLD, anchor="mm")
        d.text(((x0 + x1) // 2, by0 + 80), "Now test 1,200 matched simulated games per arm  →", font=font("Serif-Bold", 32), fill=CREAM, anchor="mm")
    return folio


# ---------------------------------------------------------------------------
# SHARED COMMON-SCALE BEFORE -> AFTER GRAMMAR (Themed cleanly for Harbor or Arena!)
# ---------------------------------------------------------------------------
def draw_common_scale_before_after(
    folio: Image.Image,
    box: tuple[int, int, int, int],
    header_left: str,
    header_right: str,
    subtitle: str,
    rows: list[dict],
    t_local: float,
    before_tag: str,
    after_tag: str,
    summary_strip: str,
    summary_sub: str,
    theme: str = "harbor",
    before_appear_end: float = 0.70,
    sweep_start: float = 1.50,
    sweep_dur: float = 1.90,
) -> None:
    d = ImageDraw.Draw(folio)
    rx0, ry0, rx1, ry1 = box

    is_arena = theme == "arena"
    bg_fill = COOL_BRIGHT if is_arena else PAPER_BRIGHT
    hdr_fill = STEEL_DARK if is_arena else OXBLOOD_DARK
    hdr_accent = CYAN_ACCENT if is_arena else GOLD
    border_col = STEEL_TRIM if is_arena else BRASS
    grid_dim = STEEL_DIM if is_arena else BRASS_DIM
    ink_col = COOL_INK if is_arena else INK
    soft_col = COOL_SOFT if is_arena else INK_SOFT
    track_col = (206, 218, 230, 255) if is_arena else (216, 206, 186, 255)

    d.rectangle(box, fill=bg_fill, outline=border_col, width=2)
    d.rectangle((rx0, ry0, rx1, ry0 + 52), fill=hdr_fill)
    d.text((rx0 + 26, ry0 + 26), header_left, font=font("Sans-Bold", 19), fill=hdr_accent, anchor="lm")
    if header_right:
        d.text((rx1 - 26, ry0 + 26), header_right, font=font("Sans-Bold", 17), fill=CREAM, anchor="rm")

    d.text((rx0 + 28, ry0 + 88), subtitle, font=font("Sans-Bold", 21), fill=ink_col, anchor="lm")
    leg_y = ry0 + 132
    d.ellipse((rx0 + 28, leg_y - 10, rx0 + 48, leg_y + 10), fill=bg_fill, outline=OXBLOOD, width=4)
    d.text((rx0 + 58, leg_y), f"BEFORE ({before_tag})", font=font("Sans-Bold", 20), fill=OXBLOOD, anchor="lm")
    d.ellipse((rx0 + 365, leg_y - 10, rx0 + 385, leg_y + 10), fill=EMERALD, outline=ink_col, width=2)
    d.text((rx0 + 395, leg_y), f"AFTER ({after_tag})", font=font("Sans-Bold", 20), fill=EMERALD, anchor="lm")
    d.rectangle((rx1 - 300, leg_y - 10, rx1 - 270, leg_y + 10), fill=EMERALD_SOFT, outline=EMERALD, width=2)
    d.text((rx1 - 260, leg_y), "45–55% TARGET", font=font("Sans-Bold", 19), fill=EMERALD, anchor="lm")

    ax0, ax1 = rx0 + 220, rx1 - 315
    ay0, ay1 = ry0 + 190, ry1 - 168
    px = lambda frac: int(ax0 + frac * (ax1 - ax0))

    b45, b55 = px(0.45), px(0.55)
    d.rectangle((b45, ay0, b55, ay1), fill=EMERALD_SOFT)
    d.line((b45, ay0, b45, ay1), fill=EMERALD, width=3)
    d.line((b55, ay0, b55, ay1), fill=EMERALD, width=3)
    d.text(((b45 + b55) // 2, ay0 - 22), "45–55%", font=font("Sans-Bold", 18), fill=EMERALD, anchor="mm")

    for pct in (0, 25, 50, 75, 100):
        gx = px(pct / 100.0)
        d.line((gx, ay0, gx, ay1), fill=grid_dim if pct != 50 else border_col, width=2 if pct == 50 else 1)
        d.text((gx, ay1 + 24), f"{pct}%", font=font("Sans-Bold", 19), fill=soft_col, anchor="mm")

    n_rows = len(rows)
    step = (ay1 - ay0) // n_rows
    bef_t = ease_out_cubic(t_local / before_appear_end)
    sw_t = ease_in_out_cubic((t_local - sweep_start) / sweep_dur)

    for i, r in enumerate(rows):
        cy = ay0 + int((i + 0.5) * step)
        if i > 0:
            d.line((rx0 + 24, ay0 + i * step, rx1 - 24, ay0 + i * step), fill=grid_dim, width=1)

        d.text((rx0 + 28, cy - 14), r["name"], font=font("Serif-Bold", 34), fill=ink_col, anchor="lm")
        d.text((rx0 + 28, cy + 22), f"of {r['denom']} games", font=font("Sans-Regular", 18), fill=soft_col, anchor="lm")

        d.line((ax0, cy, ax1, cy), fill=track_col, width=4)

        xb = px(r["beforeRate"])
        xa = px(r["afterRate"])
        xc = int(lerp(xb, xa, sw_t))

        if sw_t > 0.01:
            d.line((xb, cy, xc, cy), fill=EMERALD, width=10)
            dir_s = 1 if xa > xb else -1
            if abs(xc - xb) > 18:
                tip = xc - dir_s * 14
                d.polygon([(xc, cy), (tip - dir_s * 12, cy - 11), (tip - dir_s * 12, cy + 11)], fill=EMERALD)

        if bef_t > 0.02:
            rad = int(15 * bef_t)
            d.ellipse((xb - rad, cy - rad, xb + rad, cy + rad), fill=bg_fill, outline=OXBLOOD, width=5)
            d.text((xb, cy - 32), pct1(r["beforeRate"]), font=font("Sans-Bold", 22), fill=OXBLOOD, anchor="mm")

        if sw_t > 0.02:
            d.ellipse((xc - 16, cy - 16, xc + 16, cy + 16), fill=EMERALD, outline=ink_col, width=2)
            cur_r = lerp(r["beforeRate"], r["afterRate"], sw_t)
            cur_w = int(round(lerp(r["beforeWins"], r["afterWins"], sw_t)))
            d.text((xc, cy + 34), pct1(cur_r), font=font("Sans-Bold", 24), fill=EMERALD, anchor="mm")

            rx_col = ax1 + 26
            d.text((rx_col, cy - 16), f"{pct1(r['beforeRate'])}  →  {pct1(cur_r)}", font=font("Serif-Bold", 30), fill=EMERALD if sw_t > 0.85 else ink_col, anchor="lm")
            d.text((rx_col, cy + 22), f"{r['beforeWins']} → {cur_w} / {r['denom']} wins", font=font("Sans-Bold", 20), fill=soft_col, anchor="lm")
        elif bef_t > 0.10:
            rx_col = ax1 + 26
            d.text((rx_col, cy - 16), f"{pct1(r['beforeRate'])}  (before)", font=font("Serif-Bold", 28), fill=OXBLOOD, anchor="lm")
            d.text((rx_col, cy + 22), f"{r['beforeWins']} / {r['denom']} wins", font=font("Sans-Bold", 20), fill=soft_col, anchor="lm")

    st = ease_out_cubic((t_local - (sweep_start + sweep_dur - 0.15)) / 0.45)
    if st > 0.01:
        sy0 = ry1 - 122
        a = int(255 * st)
        ov = Image.new("RGBA", folio.size, (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        od.rounded_rectangle((rx0 + 24, sy0, rx1 - 24, ry1 - 20), radius=10, fill=(*EMERALD_SOFT[:3], a), outline=(*EMERALD[:3], a), width=3)
        od.rectangle((rx0 + 24, sy0, rx0 + 38, ry1 - 20), fill=(*EMERALD[:3], a))
        od.text((rx0 + 58, sy0 + 34), summary_strip, font=font("Serif-Bold", 29), fill=(*EMERALD[:3], a), anchor="lm")
        od.text((rx0 + 58, sy0 + 76), summary_sub, font=font("Sans-Bold", 19), fill=(*ink_col[:3], a), anchor="lm")
        folio.alpha_composite(ov)


def render_act5_fresh_holdout(t_local: float, data: dict, card_approved: Image.Image, shell: Image.Image) -> Image.Image:
    folio = shell.copy()
    fr = data["fresh"]
    draw_panel1_anchor_card(folio, card_approved, "TIDE LEDGER CARD", "FRESH TRIAL  ·  DRAW: 0", EMERALD)
    draw_common_scale_before_after(
        folio,
        box=(530, 108, FOLIO_W - 34, FOLIO_H - 30),
        header_left="ALL THREE GUILD WIN RATES  (BEFORE VS. AFTER)",
        header_right="1,200 matched games / arm",
        subtitle="Separate fresh trial  ·  Automated test driver supplied & approved draw: 1 → 0",
        rows=fr["guilds"],
        t_local=t_local,
        before_tag="draw: 1",
        after_tag="draw: 0",
        summary_strip="All 3 guilds land inside 45–55%  ·  8 of 8 checks PASS",
        summary_sub="Simulated heuristic bots  ·  Live Harbor Guild files remain unchanged.",
        theme="harbor",
    )
    return folio


# ---------------------------------------------------------------------------
# ACT 6: Four-Batch Replication -> Clear Drop Across Batches, Yet 1 of 4 Passed
# ---------------------------------------------------------------------------
def render_act6_four_batches(t_local: float, data: dict, shell: Image.Image) -> Image.Image:
    folio = shell.copy()
    d = ImageDraw.Draw(folio)
    x0, y0, x1, y1 = 34, 108, FOLIO_W - 34, FOLIO_H - 30
    d.rectangle((x0, y0, x1, y1), fill=PAPER_BRIGHT, outline=BRASS, width=2)
    d.rectangle((x0, y0, x1, y0 + 52), fill=OXBLOOD_DARK)
    d.text((x0 + 26, y0 + 26), "REPLICATION CHECK  ·  FOUR SEPARATE 200-SEED BATCHES", font=font("Sans-Bold", 19), fill=GOLD, anchor="lm")
    d.text((x1 - 26, y0 + 26), "Target: 45–55% across all 8 checks", font=font("Sans-Bold", 17), fill=CREAM, anchor="rm")

    d.text((x0 + 28, y0 + 90), "Smuggler drops sharply in every batch — yet only 1 of 4 passed all 8 checks:",
           font=font("Serif-Bold", 30), fill=INK, anchor="lm")

    row_top = y0 + 138
    row_h = 122
    ax0, ax1 = x0 + 410, x1 - 545
    px = lambda frac: int(ax0 + frac * (ax1 - ax0))

    b45, b55 = px(0.45), px(0.55)
    d.text(((b45 + b55) // 2, row_top - 10), "45–55%", font=font("Sans-Bold", 17), fill=EMERALD, anchor="mm")

    for i, b in enumerate(data["fourBatches"]):
        ry = row_top + i * row_h + 12
        et = ease_out_cubic((t_local - (0.30 + i * 0.50)) / 0.65)
        passed = bool(b["passed"])
        bg_c = EMERALD_SOFT if passed else PAPER_ALT
        bd_c = EMERALD if passed else BRASS
        d.rounded_rectangle((x0 + 26, ry, x1 - 26, ry + row_h - 14), radius=8, fill=bg_c, outline=bd_c, width=3 if passed else 2)
        cy = ry + (row_h - 14) // 2

        d.text((x0 + 50, cy - 16), b["label"], font=font("Serif-Bold", 28), fill=EMERALD if passed else INK, anchor="lm")
        d.text((x0 + 50, cy + 18), b["sub"], font=font("Sans-Regular", 18), fill=INK_SOFT, anchor="lm")

        d.rectangle((b45, ry + 12, b55, ry + row_h - 26), fill=(184, 224, 202, 255))
        d.line((b45, ry + 12, b45, ry + row_h - 26), fill=EMERALD, width=2)
        d.line((b55, ry + 12, b55, ry + row_h - 26), fill=EMERALD, width=2)
        d.line((ax0, cy, ax1, cy), fill=BRASS_DIM, width=3)

        xb = px(b["smBefore"])
        xa = px(b["smAfter"])
        xc = int(lerp(xb, xa, et))
        if et > 0.02:
            line_c = EMERALD if passed else AMBER
            d.line((xb, cy, xc, cy), fill=line_c, width=7)
            d.ellipse((xb - 10, cy - 10, xb + 10, cy + 10), fill=PAPER_BRIGHT, outline=OXBLOOD, width=4)
            d.ellipse((xc - 12, cy - 12, xc + 12, cy + 12), fill=EMERALD if passed else (OXBLOOD if b["smAfter"] < 0.45 else AMBER), outline=INK, width=2)

            d.text((ax1 + 26, cy - 16), f"Smuggler: {pct1(b['smBefore'])} → {pct1(b['smAfter'])}", font=font("Sans-Bold", 21), fill=INK, anchor="lm")
            d.text((ax1 + 26, cy + 16), b["missReason"], font=font("Sans-Bold", 18), fill=EMERALD if passed else OXBLOOD, anchor="lm")

            tag = f"{'PASS' if passed else 'FAIL'} ({b['passedCount']}/8)"
            pill_c = EMERALD if passed else OXBLOOD
            d.rounded_rectangle((x1 - 196, cy - 23, x1 - 44, cy + 23), radius=7, fill=pill_c)
            d.text((x1 - 120, cy), tag, font=font("Sans-Bold", 20), fill=CREAM, anchor="mm")

    vt = ease_out_cubic((t_local - 2.85) / 0.45)
    if vt > 0.01:
        vy0 = y1 - 144
        va = int(255 * vt)
        ov = Image.new("RGBA", folio.size, (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        od.rounded_rectangle((x0 + 26, vy0, x1 - 26, y1 - 20), radius=10, fill=(*OXBLOOD_SOFT[:3], va), outline=(*OXBLOOD[:3], va), width=3)
        od.rectangle((x0 + 26, vy0, x0 + 42, y1 - 20), fill=(*OXBLOOD[:3], va))
        od.text((x0 + 66, vy0 + 40), "HOLD THE BASELINE  ·  1 OF 4 BATCHES PASSED", font=font("Serif-Bold", 34), fill=(*OXBLOOD[:3], va), anchor="lm")
        od.text((x0 + 66, vy0 + 88), "Real improvement, not yet consistent — Harbor Guild stays unchanged.",
                font=font("Sans-Bold", 22), fill=(*INK[:3], va), anchor="lm")
        folio.alpha_composite(ov)
    return folio


# ---------------------------------------------------------------------------
# ACT 7A-1: Clean Departure & Explicit Intro for DIFFERENT GAME: ARENA DUEL
# ---------------------------------------------------------------------------
def draw_fighter_emblem(d: ImageDraw.ImageDraw, cx: int, cy: int, kind: str, col) -> None:
    """Original crisp geometric vector emblem (shield/blade for Vanguard, bow/arrow for Ranger)."""
    d.ellipse((cx - 56, cy - 56, cx + 56, cy + 56), fill=STEEL_DARK, outline=col, width=3)
    if kind == "vanguard":
        # Geometric heater shield + vertical blade
        pts = [(cx - 26, cy - 26), (cx + 26, cy - 26), (cx + 26, cy + 4), (cx, cy + 32), (cx - 26, cy + 4)]
        d.polygon(pts, fill=col, outline=CREAM)
        d.line((cx, cy - 34, cx, cy + 26), fill=STEEL_DARK, width=5)
        d.line((cx - 14, cy - 8, cx + 14, cy - 8), fill=STEEL_DARK, width=5)
    else:
        # Geometric bow arc + arrow
        d.arc((cx - 32, cy - 34, cx + 14, cy + 34), start=-75, end=75, fill=col, width=6)
        d.line((cx - 8, cy - 32, cx - 8, cy + 32), fill=CREAM, width=2)
        d.line((cx - 24, cy, cx + 30, cy), fill=col, width=5)
        d.polygon([(cx + 34, cy), (cx + 20, cy - 9), (cx + 20, cy + 9)], fill=col)


def render_act7a_intro(t_local: float, shell: Image.Image) -> Image.Image:
    """t_local in [0.0, 3.6s]: Introduces Arena Duel BEFORE showing its win-rate shift."""
    folio = shell.copy()
    d = ImageDraw.Draw(folio)
    x0, y0, x1, y1 = 34, 108, FOLIO_W - 34, FOLIO_H - 30
    d.rectangle((x0, y0, x1, y1), fill=COOL_BRIGHT, outline=STEEL_TRIM, width=2)
    cx = (x0 + x1) // 2

    t1 = ease_out_cubic(t_local / 0.45)
    t2 = ease_out_cubic((t_local - 0.55) / 0.50)
    t3 = ease_out_cubic((t_local - 1.25) / 0.45)

    # Eyebrow pill: unmistakable genre switch
    if t1 > 0.01:
        y_off = int(lerp(20, 0, t1))
        d.rounded_rectangle((cx - 290, y0 + 68 + y_off, cx + 290, y0 + 118 + y_off), radius=10, fill=STEEL_DARK, outline=STEEL_TRIM, width=2)
        d.text((cx, y0 + 93 + y_off), "DIFFERENT GAME  ·  NOT HARBOR GUILD", font=font("Sans-Bold", 21), fill=CYAN_ACCENT, anchor="mm")
        d.text((cx, y0 + 205 + y_off), "Arena Duel", font=font("Serif-Bold", 94), fill=COOL_INK, anchor="mm")
        d.text((cx, y0 + 286 + y_off), "Vanguard vs. Ranger  ·  simulated 1v1 combat (no cards)", font=font("Sans-Bold", 28), fill=STEEL_MID, anchor="mm")

    # Fighter visual duo
    if t2 > 0.01:
        dy = int(lerp(24, 0, t2))
        # Left fighter: Vanguard
        draw_fighter_emblem(d, cx - 260, y0 + 426 + dy, "vanguard", OXBLOOD)
        d.text((cx - 260, y0 + 514 + dy), "Vanguard", font=font("Serif-Bold", 32), fill=COOL_INK, anchor="mm")
        d.text((cx - 260, y0 + 548 + dy), "Heavy melee fighter", font=font("Sans-Regular", 20), fill=COOL_SOFT, anchor="mm")
        # VS badge
        d.text((cx, y0 + 426 + dy), "VS", font=font("Serif-Bold", 42), fill=STEEL_TRIM, anchor="mm")
        # Right fighter: Ranger
        draw_fighter_emblem(d, cx + 260, y0 + 426 + dy, "ranger", EMERALD)
        d.text((cx + 260, y0 + 514 + dy), "Ranger", font=font("Serif-Bold", 32), fill=COOL_INK, anchor="mm")
        d.text((cx + 260, y0 + 548 + dy), "Ranged skirmisher", font=font("Sans-Regular", 20), fill=COOL_SOFT, anchor="mm")

    # Tested edit banner before showing win rates
    if t3 > 0.01:
        ey0 = y1 - 156
        a = int(255 * t3)
        ov = Image.new("RGBA", folio.size, (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        od.rounded_rectangle((x0 + 180, ey0, x1 - 180, y1 - 30), radius=12, fill=(*COOL_ALT[:3], a), outline=(*STEEL_MID[:3], a), width=3)
        od.text((cx, ey0 + 42), "Tested edit:  Vanguard strike damage  12 → 10", font=font("Serif-Bold", 34), fill=(*OXBLOOD[:3], a), anchor="mm")
        od.text((cx, ey0 + 88), "Armor stays 2  ·  Automated test driver supplied & approved  ·  Live files unchanged",
                font=font("Sans-Bold", 20), fill=(*COOL_SOFT[:3], a), anchor="mm")
        folio.alpha_composite(ov)

    return folio


# ---------------------------------------------------------------------------
# ACT 7A-2: Arena Duel Win Rates (Same Common-Scale Grammar, Non-Card Steel World)
# ---------------------------------------------------------------------------
def render_act7a_results(t_local: float, data: dict, shell: Image.Image) -> Image.Image:
    folio = shell.copy()
    d = ImageDraw.Draw(folio)
    ar = data["arena"]

    # Left panel: clean non-card Arena Duel edit summary (cool steel, zero card borders)
    p1 = (P1_X0, P1_Y0, P1_X1, P1_Y1)
    d.rectangle(p1, fill=COOL_ALT, outline=STEEL_TRIM, width=2)
    d.rectangle((p1[0], p1[1], p1[2], p1[1] + 52), fill=STEEL_DARK)
    d.text((p1[0] + 22, p1[1] + 26), "ARENA DUEL  ·  1v1 COMBAT", font=font("Sans-Bold", 18), fill=CYAN_ACCENT, anchor="lm")

    cx1 = (p1[0] + p1[2]) // 2
    draw_fighter_emblem(d, cx1 - 96, p1[1] + 150, "vanguard", OXBLOOD)
    d.text((cx1, p1[1] + 150), "VS", font=font("Serif-Bold", 28), fill=STEEL_MID, anchor="mm")
    draw_fighter_emblem(d, cx1 + 96, p1[1] + 150, "ranger", EMERALD)

    d.text((cx1, p1[1] + 242), "Vanguard vs. Ranger", font=font("Serif-Bold", 28), fill=COOL_INK, anchor="mm")
    d.text((cx1, p1[1] + 276), "Simulated combat · No cards", font=font("Sans-Regular", 20), fill=COOL_SOFT, anchor="mm")

    # Edited tunable box
    d.rounded_rectangle((p1[0] + 28, p1[1] + 332, p1[2] - 28, p1[1] + 424), radius=10, fill=OXBLOOD_SOFT, outline=OXBLOOD, width=3)
    d.text((p1[0] + 48, p1[1] + 360), "Vanguard strike damage", font=font("Sans-Bold", 19), fill=COOL_SOFT, anchor="lm")
    d.text((p1[0] + 48, p1[1] + 398), "12  →  10", font=font("Serif-Bold", 34), fill=OXBLOOD, anchor="lm")
    d.rounded_rectangle((p1[2] - 138, p1[1] + 362, p1[2] - 44, p1[1] + 398), radius=6, fill=OXBLOOD)
    d.text((p1[2] - 91, p1[1] + 380), "EDITED", font=font("Sans-Bold", 16), fill=CREAM, anchor="mm")

    # Kept tunable box
    d.rounded_rectangle((p1[0] + 28, p1[1] + 448, p1[2] - 28, p1[1] + 532), radius=10, fill=EMERALD_SOFT, outline=EMERALD, width=2)
    d.text((p1[0] + 48, p1[1] + 474), "Vanguard armor", font=font("Sans-Bold", 19), fill=COOL_SOFT, anchor="lm")
    d.text((p1[0] + 48, p1[1] + 508), "2  (unchanged)", font=font("Serif-Bold", 26), fill=EMERALD, anchor="lm")
    d.rounded_rectangle((p1[2] - 120, p1[1] + 474, p1[2] - 44, p1[1] + 510), radius=6, fill=EMERALD)
    d.text((p1[2] - 82, p1[1] + 492), "KEPT", font=font("Sans-Bold", 16), fill=CREAM, anchor="mm")

    d.text((cx1, p1[3] - 134), "Same eve workflow", font=font("Sans-Bold", 20), fill=COOL_INK, anchor="mm")
    d.text((cx1, p1[3] - 104), "Driver supplied & approved", font=font("Sans-Regular", 19), fill=COOL_SOFT, anchor="mm")

    d.rounded_rectangle((p1[0] + 28, p1[3] - 76, p1[2] - 28, p1[3] - 22), radius=8, fill=EMERALD)
    d.text((cx1, p1[3] - 49), "PASS  ·  NON-CARD COMBAT", font=font("Sans-Bold", 18), fill=CREAM, anchor="mm")

    draw_common_scale_before_after(
        folio,
        box=(530, 108, FOLIO_W - 34, FOLIO_H - 30),
        header_left="ARENA DUEL WIN RATES  (BEFORE VS. AFTER)",
        header_right="400 matched duels / arm",
        subtitle="Vanguard strike damage 12 → 10  ·  Same 45–55% target band",
        rows=ar["sides"],
        t_local=t_local,
        before_tag="damage: 12",
        after_tag="damage: 10",
        summary_strip="PASS in 45–55%  ·  Vanguard 86.8% → 48.8% (347 → 195 / 400)",
        summary_sub="Same inspect → pause → matched trial loop works outside card games.",
        theme="arena",
        before_appear_end=0.55,
        sweep_start=1.25,
        sweep_dur=1.70,
    )
    return folio


# ---------------------------------------------------------------------------
# ACT 7B: Portability Rule (Neutral Backdrop, Zero Gratuitous Game Names)
# ---------------------------------------------------------------------------
def render_act7b_portability(t_local: float, shell: Image.Image) -> Image.Image:
    folio = shell.copy()
    d = ImageDraw.Draw(folio)
    x0, y0, x1, y1 = 34, 108, FOLIO_W - 34, FOLIO_H - 30
    d.rectangle((x0, y0, x1, y1), fill=NEUTRAL_PAPER, outline=CHARCOAL_TRIM, width=2)

    mid = (x0 + x1) // 2
    lt = ease_out_cubic(t_local / 0.50)
    rt = ease_out_cubic((t_local - 0.35) / 0.50)

    # Left: With a Simulator
    if lt > 0.01:
        ly = int(lerp(24, 0, lt))
        lb = (x0 + 36, y0 + 38 + ly, mid - 22, y1 - 36 + ly)
        d.rounded_rectangle(lb, radius=14, fill=NEUTRAL_ALT, outline=EMERALD, width=3)
        d.rounded_rectangle((lb[0], lb[1], lb[2], lb[1] + 70), radius=12, fill=EMERALD)
        d.text((lb[0] + 32, lb[1] + 35), "1  ·  WITH A SIMULATOR", font=font("Sans-Bold", 24), fill=CREAM, anchor="lm")

        d.text((lb[0] + 34, lb[1] + 132), "Runs matched before/after trials.", font=font("Serif-Bold", 36), fill=INK, anchor="lm")
        d.text((lb[0] + 34, lb[1] + 180), "Same seeds, zero live writes.", font=font("Sans-Regular", 24), fill=INK_SOFT, anchor="lm")

        examples = [
            ("Harbor Guild  (card game)", "Smuggler 89.9% → 52.8%  ·  1/4 batches → Hold"),
            ("Arena Duel  (1v1 combat)", "Vanguard 86.8% → 48.8%  ·  PASS"),
        ]
        iy = lb[1] + 256
        for title, desc in examples:
            d.rounded_rectangle((lb[0] + 32, iy, lb[2] - 32, iy + 114), radius=10, fill=NEUTRAL_PAPER, outline=(196, 206, 200, 255), width=2)
            d.text((lb[0] + 54, iy + 36), title, font=font("Serif-Bold", 28), fill=EMERALD, anchor="lm")
            d.text((lb[0] + 54, iy + 78), desc, font=font("Sans-Bold", 21), fill=INK, anchor="lm")
            iy += 136

        d.rounded_rectangle((lb[0] + 32, lb[3] - 96, lb[2] - 32, lb[3] - 26), radius=10, fill=EMERALD_SOFT, outline=EMERALD, width=2)
        d.text(((lb[0] + lb[2]) // 2, lb[3] - 61), "RESULT: VERIFIED TRIAL", font=font("Sans-Bold", 24), fill=EMERALD, anchor="mm")

    # Right: Historical Logs Only (No Simulator)
    if rt > 0.01:
        ry = int(lerp(24, 0, rt))
        rb = (mid + 22, y0 + 38 + ry, x1 - 36, y1 - 36 + ry)
        d.rounded_rectangle(rb, radius=14, fill=NEUTRAL_ALT, outline=AMBER, width=3)
        d.rounded_rectangle((rb[0], rb[1], rb[2], rb[1] + 70), radius=12, fill=AMBER)
        d.text((rb[0] + 32, rb[1] + 35), "2  ·  LOGS ONLY (NO SIMULATOR)", font=font("Sans-Bold", 24), fill=CREAM, anchor="lm")

        d.text((rb[0] + 34, rb[1] + 132), "Cannot verify a fix.", font=font("Serif-Bold", 36), fill=INK, anchor="lm")
        d.text((rb[0] + 34, rb[1] + 180), "Past logs never invent a simulator.", font=font("Sans-Regular", 24), fill=INK_SOFT, anchor="lm")

        d.rounded_rectangle((rb[0] + 32, rb[1] + 256, rb[2] - 32, rb[1] + 506), radius=10, fill=NEUTRAL_PAPER, outline=AMBER, width=2)
        d.text((rb[0] + 54, rb[1] + 312), "What Eve does instead:", font=font("Serif-Bold", 28), fill=AMBER, anchor="lm")
        d.text((rb[0] + 54, rb[1] + 368), "•  Proposes a candidate edit from match logs", font=font("Sans-Bold", 22), fill=INK, anchor="lm")
        d.text((rb[0] + 54, rb[1] + 414), "•  Reserves zero holdout runs (trial: null)", font=font("Sans-Bold", 22), fill=INK, anchor="lm")
        d.text((rb[0] + 54, rb[1] + 460), "•  Stops — never claims a balance fix", font=font("Sans-Bold", 22), fill=AMBER, anchor="lm")

        d.rounded_rectangle((rb[0] + 32, rb[3] - 96, rb[2] - 32, rb[3] - 26), radius=10, fill=AMBER_SOFT, outline=AMBER, width=2)
        d.text(((rb[0] + rb[2]) // 2, rb[3] - 61), "RESULT: HYPOTHESIS ONLY", font=font("Sans-Bold", 24), fill=AMBER, anchor="mm")

    return folio


# ---------------------------------------------------------------------------
# ACT 8: Visually Marked Return to Harbor Guild — Archived Print Sheet
# ---------------------------------------------------------------------------
def render_act8_archive_caveat(t_local: float, pdf_page: Image.Image, shell: Image.Image) -> Image.Image:
    folio = shell.copy()
    d = ImageDraw.Draw(folio)
    x0, y0, x1, y1 = 34, 108, FOLIO_W - 34, FOLIO_H - 30
    d.rectangle((x0, y0, x1, y1), fill=PAPER_ALT, outline=BRASS, width=2)

    et = ease_out_cubic(t_local / 0.55)
    pw, ph = 540, 690
    sheet_scaled = ImageOps.contain(pdf_page, (pw, ph), Image.Resampling.LANCZOS)
    framed = Image.new("RGBA", (sheet_scaled.width + 16, sheet_scaled.height + 16), (255, 255, 255, 255))
    framed.alpha_composite(sheet_scaled, (8, 8))
    ImageDraw.Draw(framed).rectangle((0, 0, framed.width - 1, framed.height - 1), outline=BRASS, width=3)
    sd = ImageDraw.Draw(framed)
    sd.rounded_rectangle((framed.width - 255, 22, framed.width - 20, 68), radius=6, fill=(*AMBER[:3], 235), outline=CREAM, width=2)
    sd.text((framed.width - 137, 45), "HISTORICAL ARCHIVE", font=font("Sans-Bold", 17), fill=CREAM, anchor="mm")

    pq = rect_to_tilted_quad(
        lerp(x0 + 270, x0 + 350, et),
        y0 + 398,
        framed.width * lerp(0.92, 0.98, et),
        framed.height * lerp(0.92, 0.98, et),
        yaw_deg=lerp(-10.0, -4.0, et),
        roll_deg=lerp(-3.5, -1.8, et),
    )
    paste_perspective(folio, framed, pq, shadow_alpha=125)

    rx0 = x0 + 680
    d.rounded_rectangle((rx0, y0 + 78, x1 - 44, y1 - 78), radius=14, fill=PAPER_BRIGHT, outline=AMBER, width=3)
    d.rounded_rectangle((rx0 + 40, y0 + 124, rx0 + 380, y0 + 172), radius=8, fill=AMBER_SOFT, outline=AMBER, width=2)
    d.text((rx0 + 210, y0 + 148), "ARCHIVE  ·  NOT A RELEASE", font=font("Sans-Bold", 20), fill=AMBER, anchor="mm")

    d.text((rx0 + 40, y0 + 244), "Old Harbor Guild print sheet", font=font("Serif-Bold", 42), fill=INK, anchor="lm")
    items = [
        ("Earlier rule", "Exported under an older, looser 42–58% gate.", AMBER),
        ("Blocked today", "Current 45–55% code blocks new print exports.", AMBER),
        ("Baseline held", "Harbor Guild stays unchanged.", OXBLOOD),
    ]
    ly = y0 + 324
    for hdr, body, col in items:
        d.text((rx0 + 40, ly), hdr, font=font("Sans-Bold", 24), fill=col, anchor="lm")
        d.text((rx0 + 40, ly + 36), body, font=font("Sans-Regular", 23), fill=INK_SOFT, anchor="lm")
        ly += 108

    return folio


# ---------------------------------------------------------------------------
# ACT 9: Clean Harbor Guild Closing Folio (No Upper-Left Wordmark, Crisp 3-Card Recap)
# ---------------------------------------------------------------------------
def render_act9_closing_folio(card_held: Image.Image, shell: Image.Image) -> Image.Image:
    folio = shell.copy()
    d = ImageDraw.Draw(folio)

    # Panel 1: Same Tide Ledger card still locatable
    draw_panel1_anchor_card(folio, card_held, "TIDE LEDGER CARD", "BASELINE HELD  ·  NO LIVE WRITE", SLATE)

    # Panel 2 (Center): Bold, calm closing takeaway
    p2 = (526, 108, 1148, FOLIO_H - 30)
    d.rectangle(p2, fill=PAPER_BRIGHT, outline=BRASS, width=2)
    cx2 = (p2[0] + p2[2]) // 2
    d.text((cx2, 174), "BUILT WITH EVE", font=font("Sans-Bold", 20), fill=OXBLOOD, anchor="mm")
    d.line((cx2 - 120, 204, cx2 + 120, 204), fill=BRASS, width=2)
    d.text((cx2, 314), "INSPECT.", font=font("Serif-Bold", 86), fill=INK, anchor="mm")
    d.text((cx2, 416), "PAUSE.", font=font("Serif-Bold", 86), fill=OXBLOOD, anchor="mm")
    d.text((cx2, 518), "VERIFY.", font=font("Serif-Bold", 86), fill=EMERALD, anchor="mm")
    d.line((cx2 - 180, 594, cx2 + 180, 594), fill=BRASS, width=2)
    d.text((cx2, 650), "Eve tests a candidate.", font=font("Serif-Bold", 32), fill=INK, anchor="mm")
    d.text((cx2, 694), "The baseline stays.", font=font("Serif-Bold", 32), fill=OXBLOOD, anchor="mm")

    d.rounded_rectangle((p2[0] + 28, 756, p2[2] - 28, FOLIO_H - 54), radius=10, fill=PAPER_ALT, outline=BRASS_DIM, width=2)
    d.text((cx2, 790), "Simulated bots · Test driver approved recorded runs", font=font("Sans-Bold", 18), fill=INK, anchor="mm")
    d.text((cx2, 822), "Legacy trace: model-selected · Fresh trials: driver-supplied", font=font("Sans-Regular", 17), fill=INK_SOFT, anchor="mm")
    d.text((cx2, 852), "Live game files unchanged", font=font("Sans-Bold", 18), fill=EMERALD, anchor="mm")

    # Panel 3 (Right): Clean 3-card recap with generous breathing room
    p3 = (1170, 108, FOLIO_W - 34, FOLIO_H - 30)
    d.rectangle(p3, fill=PAPER_ALT, outline=BRASS, width=2)
    d.rectangle((p3[0], p3[1], p3[2], p3[1] + 48), fill=OXBLOOD_DARK)
    d.text((p3[0] + 22, p3[1] + 24), "VERIFIED RESULTS", font=font("Sans-Bold", 18), fill=GOLD, anchor="lm")

    recap = [
        ("HARBOR GUILD  ·  FRESH TRIAL", "719 → 422 / 800", "Smuggler 89.9% → 52.8%  ·  8/8 PASS", EMERALD),
        ("HARBOR GUILD  ·  REPLICATION", "1 of 4 passed", "Hold baseline  ·  live game unchanged", OXBLOOD),
        ("ARENA DUEL  ·  DIFFERENT GAME", "347 → 195 / 400", "Vanguard 86.8% → 48.8%  ·  PASS", STEEL_MID),
    ]
    ry = p3[1] + 78
    for hdr, big, sub, col in recap:
        d.rounded_rectangle((p3[0] + 24, ry, p3[2] - 24, ry + 206), radius=10, fill=PAPER_BRIGHT, outline=col, width=2)
        d.rectangle((p3[0] + 24, ry, p3[0] + 36, ry + 206), fill=col)
        d.text((p3[0] + 54, ry + 38), hdr, font=font("Sans-Bold", 17), fill=INK_SOFT, anchor="lm")
        d.text((p3[0] + 54, ry + 100), big, font=font("Serif-Bold", 42), fill=col, anchor="lm")
        d.text((p3[0] + 54, ry + 162), sub, font=font("Sans-Bold", 19), fill=INK, anchor="lm")
        ry += 232

    return folio


def verify_mp4(mp4: Path) -> dict:
    raw = subprocess.check_output(
        ["ffprobe", "-v", "error", "-count_frames", "-show_streams", "-show_format", "-of", "json", str(mp4)],
        text=True,
    )
    data = json.loads(raw)
    v_streams = [s for s in data["streams"] if s["codec_type"] == "video"]
    a_streams = [s for s in data["streams"] if s["codec_type"] == "audio"]
    if len(v_streams) != 1 or a_streams:
        raise RuntimeError(f"Bad stream layout: video={len(v_streams)} audio={len(a_streams)}")
    v = v_streams[0]
    nb = int(v.get("nb_read_frames") or v.get("nb_frames") or 0)
    dur = float(data["format"]["duration"])
    if (int(v["width"]), int(v["height"])) != (W, H) or nb != TOTAL_FRAMES or abs(dur - TOTAL_FRAMES / FPS) > 0.05:
        raise RuntimeError(f"Spec mismatch: {v['width']}x{v['height']} frames={nb} dur={dur}")
    return {
        "duration": round(dur, 3),
        "frames": nb,
        "width": W,
        "height": H,
        "avg_frame_rate": v["avg_frame_rate"],
        "pix_fmt": v["pix_fmt"],
        "video_codec": v["codec_name"],
        "audio_streams": 0,
        "size_bytes": int(data["format"]["size"]),
    }


def main() -> None:
    ap = argparse.ArgumentParser(description="Harbor Guild 78.0s Silent 1080p30 Actual-Motion Recut Builder (v2)")
    ap.add_argument("--inputs", type=Path, required=True, help="Verified film-inputs directory.")
    ap.add_argument("--out", type=Path, default=None, help="Fresh disk-backed output directory for full MP4 encode.")
    ap.add_argument("--preview-stills", type=Path, default=None, help="Lightweight visual audit: emit 1 still per act without video encode.")
    args = ap.parse_args()

    if not args.out and not args.preview_stills:
        sys.exit("Specify either --out <dir> or --preview-stills <dir>.")

    inputs_dir = args.inputs.resolve()
    base_clip = inputs_dir / "baseline/harbor_native.mp4"
    cand_clip = inputs_dir / "candidate/harbor_native.mp4"
    base_settled = inputs_dir / "baseline/dockmaster/settled.png"
    cand_settled = inputs_dir / "candidate/dockmaster/settled.png"
    for p in (base_clip, cand_clip, base_settled, cand_settled, PLAYMAT, CARD_LEDGER, RECORDED_TOOLS_JSON, BALANCE_RECORD_JSON, ARCHIVED_PDF):
        if not p.is_file():
            sys.exit(f"Missing required asset: {p}")

    data = load_verified_data(inputs_dir)
    bg_harbor = build_harbor_backdrop()
    bg_arena = build_arena_backdrop()
    bg_neutral = build_neutral_backdrop()

    art_im = Image.open(CARD_LEDGER).convert("RGB")
    base_hand_im = crop_settled_hand(base_settled, 800, 410)
    cand_hand_im = crop_settled_hand(cand_settled, 800, 410)
    pdf_page = rasterize_archived_pdf(ARCHIVED_PDF)

    card_plain = build_tide_ledger_card(art_im, highlight_draw=0.0, strike_t=0.0, patched_stamp=0.0)
    card_approved = build_tide_ledger_card(art_im, highlight_draw=1.0, strike_t=1.0, patched_stamp=1.0, stamp_text="TRIAL: DRAW 1 → 0")
    card_held = build_tide_ledger_card(art_im, highlight_draw=1.0, strike_t=1.0, patched_stamp=1.0, stamp_text="BASELINE HELD", stamp_col=SLATE)

    # Clean world-specific shells: ZERO PlaytestForge top-left text, ZERO Harbor headers on non-Harbor screens
    shells = {
        "inv": build_harbor_shell("HARBOR GUILD  ·  CARD GAME", "LEGACY DIAGNOSTIC  ·  TRACE 54e3d375"),
        "why": build_harbor_shell("HARBOR GUILD  ·  CARD GAME", "COMPARING FOUR CANDIDATE EDITS"),
        "bridge": build_harbor_shell("HARBOR GUILD  ·  CARD GAME", "SAME OPENING PLAY  ·  5 CARDS VS. 4"),
        "fresh": build_harbor_shell("HARBOR GUILD  ·  CARD GAME", "SEPARATE FRESH TRIAL"),
        "four": build_harbor_shell("HARBOR GUILD  ·  CARD GAME", "FOUR-BATCH REPLICATION"),
        "arena_intro": build_arena_shell("DIFFERENT GAME  ·  ARENA DUEL", "SIMULATED 1v1 COMBAT (NO CARDS)"),
        "arena_res": build_arena_shell("DIFFERENT GAME  ·  ARENA DUEL", "SEPARATE FRESH TRIAL"),
        "port": build_neutral_shell("PORTABILITY RULE", "WHEN CAN EVE VERIFY A FIX?"),
        "arch": build_harbor_shell("BACK TO HARBOR GUILD", "ARCHIVED PRINT SHEET", return_badge=True),
        "close": build_harbor_shell("HARBOR GUILD  ·  SUMMARY", "INSPECT  ·  PAUSE  ·  VERIFY"),
    }

    def compose(bg: Image.Image, folio_im: Image.Image) -> Image.Image:
        c = bg.copy()
        c.alpha_composite(folio_im, (FOLIO_X, FOLIO_Y))
        return c.convert("RGB")

    if args.preview_stills:
        args.preview_stills.mkdir(parents=True, exist_ok=True)
        previews = {
            "01_act2_approval_pause.jpg": compose(bg_harbor, render_act2_investigation(5.8, data, art_im, shells["inv"])),
            "02_act2_approved_click.jpg": compose(bg_harbor, render_act2_investigation(7.5, data, art_im, shells["inv"])),
            "03_act3_why_draw.jpg": compose(bg_harbor, render_act3_why_draw(5.0, data, card_approved, shells["why"])),
            "04_act4_bridge_5v4.jpg": compose(bg_harbor, render_act4_bridge_hands(1.8, base_hand_im, cand_hand_im, shells["bridge"])),
            "05_act5_fresh_after.jpg": compose(bg_harbor, render_act5_fresh_holdout(6.5, data, card_approved, shells["fresh"])),
            "06_act6_four_batches_hold.jpg": compose(bg_harbor, render_act6_four_batches(6.0, data, shells["four"])),
            "07_act7a1_arena_intro.jpg": compose(bg_arena, render_act7a_intro(2.8, shells["arena_intro"])),
            "08_act7a2_arena_results.jpg": compose(bg_arena, render_act7a_results(5.5, data, shells["arena_res"])),
            "09_act7b_portability_rule.jpg": compose(bg_neutral, render_act7b_portability(4.0, shells["port"])),
            "10_act8_return_harbor_archive.jpg": compose(bg_harbor, render_act8_archive_caveat(2.5, pdf_page, shells["arch"])),
            "11_act9_closing_folio.jpg": compose(bg_harbor, render_act9_closing_folio(card_held, shells["close"])),
        }
        for name, im in previews.items():
            im.save(args.preview_stills / name, quality=90)
        print(json.dumps({"preview_stills": sorted(previews.keys()), "count": len(previews)}, indent=2))
        return

    # Full 78.0s MP4 render
    assert args.out is not None
    if args.out.exists():
        sys.exit(f"Refusing to overwrite existing output directory: {args.out}")
    for tool in ("ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            sys.exit(f"Missing required tool: {tool}")
    args.out.mkdir(parents=True, exist_ok=False)

    base_frames = decode_clip_frames(base_clip, start_s=3.50, count=215)
    cand_frames = decode_clip_frames(cand_clip, start_s=8.65, count=175)

    first_inv_empty = render_act2_investigation(0.0, data, art_im, shells["inv"], include_card=False)
    last_inv_settled = render_act2_investigation(8.20, data, art_im, shells["inv"], include_card=True)
    act3_end = render_act3_why_draw(7.20, data, card_approved, shells["why"])
    act3_end_empty = act3_end.copy()
    draw_panel1_anchor_card(act3_end_empty, None, "TIDE LEDGER CARD", "+2 COIN KEPT  ·  DRAW: 0", EMERALD)
    act4_bridge_end = render_act4_bridge_hands(2.30, base_hand_im, cand_hand_im, shells["bridge"])
    act5_end = render_act5_fresh_holdout(10.40, data, card_approved, shells["fresh"])
    act6_end = render_act6_four_batches(9.60, data, shells["four"])
    act7a1_end = render_act7a_intro(3.60, shells["arena_intro"])
    act7a2_end = render_act7a_results(7.40, data, shells["arena_res"])
    act7b_end = render_act7b_portability(6.00, shells["port"])
    act8_end = render_act8_archive_caveat(4.40, pdf_page, shells["arch"])
    closing_folio = render_act9_closing_folio(card_held, shells["close"])

    out_mp4 = args.out / "harbor-guild-recut-v2-silent.mp4"
    ff_cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-threads", "2", "-f", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
        "-c:v", "libx264", "-preset", "medium", "-crf", "17",
        "-x264-params", "threads=2", "-pix_fmt", "yuv420p",
        "-r", str(FPS), "-fps_mode", "cfr", "-video_track_timescale", "15360",
        "-g", str(FPS), "-an", "-movflags", "+faststart", str(out_mp4),
    ]
    enc = subprocess.Popen(ff_cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
    assert enc.stdin is not None and enc.stderr is not None

    def blend_same_world(bg: Image.Image, prev_f: Image.Image, cur_f: Image.Image, u: float) -> Image.Image:
        c = bg.copy()
        c.alpha_composite(Image.blend(prev_f, cur_f, clamp01(u)), (FOLIO_X, FOLIO_Y))
        return c

    def depart_world(bg_from: Image.Image, f_from: Image.Image, bg_to: Image.Image, f_to: Image.Image, u: float) -> Image.Image:
        """Crisp 3D slide/departure transition between distinct visual worlds (Harbor <-> Arena <-> Portability)."""
        e = ease_in_out_cubic(u)
        c = Image.blend(bg_from, bg_to, e)
        if e < 0.5:
            t_out = e / 0.5
            q = rect_to_tilted_quad(
                lerp(W * 0.5, -W * 0.35, t_out), H * 0.5,
                FOLIO_W * lerp(1.0, 0.88, t_out), FOLIO_H * lerp(1.0, 0.88, t_out),
                yaw_deg=lerp(0.0, 18.0, t_out),
            )
            paste_perspective(c, f_from, q, shadow_alpha=int(130 * (1.0 - t_out)))
        else:
            t_in = (e - 0.5) / 0.5
            q = rect_to_tilted_quad(
                lerp(W * 1.35, W * 0.5, t_in), H * 0.5,
                FOLIO_W * lerp(0.88, 1.0, t_in), FOLIO_H * lerp(0.88, 1.0, t_in),
                yaw_deg=lerp(-18.0, 0.0, t_in),
            )
            paste_perspective(c, f_to, q, shadow_alpha=int(130 * t_in))
        return c

    poster_saved = False
    for f in range(TOTAL_FRAMES):
        t = f / FPS

        # ACT 1: 0.00 - 6.00s (f 0..179) — Real Native Broken Hand + 5-Card Refocus
        if f < 180:
            hand_zoom = clamp01((t - 4.45) / 0.55)
            canvas = refocus_on_hand(base_frames[f], hand_zoom, anchor_x=960.0, anchor_y=845.0, max_zoom=1.20)
            if t < 3.00:
                draw_upper_ribbon(
                    canvas,
                    "Harbor Guild · Card Game (Original Rules)",
                    "Smuggler wins nearly 9 games in 10",
                    pill="Simulated bots · Tide Ledger draws +1 card",
                    accent=BRASS,
                    enter_t=clamp01((t - 0.12) / 0.35),
                )
            else:
                draw_upper_ribbon(
                    canvas,
                    "Tide Ledger Fires · +1 Bonus Draw",
                    "Extra card arrives — the hand refills",
                    accent=OXBLOOD,
                    enter_t=clamp01((t - 3.00) / 0.32),
                    y_base=int(lerp(112, 34, ease_in_out_cubic(hand_zoom))),
                )
            if t >= 4.55:
                draw_hand_focus_callout(
                    canvas,
                    "5 CARDS IN HAND  ·  DECK 5",
                    "After playing Bribe Dockmaster",
                    accent=OXBLOOD,
                    enter_t=clamp01((t - 4.55) / 0.30),
                    box_x0=365,
                    box_x1=1555,
                )
            frame_rgb = canvas.convert("RGB")

        # ACT 2A: 6.00 - 7.00s (f 180..209) — 3D Pullback: Tide Ledger lifts into Panel 1
        elif f < 210:
            u = ease_in_out_cubic((f - 180) / 29.0)
            bg_live = refocus_on_hand(base_frames[min(len(base_frames) - 1, f)], 1.0 - u, anchor_x=960.0, anchor_y=845.0, max_zoom=1.20)
            canvas = Image.blend(bg_live, bg_harbor, clamp01(u * 1.15))
            fu = ease_out_cubic(clamp01((u - 0.12) / 0.88))
            if fu > 0.01:
                fq = rect_to_tilted_quad(W * 0.5, lerp(H * 0.62, H * 0.50, fu), lerp(1380.0, FOLIO_W, fu), lerp(740.0, FOLIO_H, fu), yaw_deg=lerp(-14.0, 0.0, fu), pitch_deg=lerp(18.0, 0.0, fu))
                paste_perspective(canvas, first_inv_empty, fq, shadow_alpha=int(145 * fu))
            cu = ease_out_back(u, s=0.65)
            cx = lerp(458.0, P1_CARD_CX, u)
            cy = lerp(370.0, P1_CARD_CY, u) - math.sin(u * math.pi) * 65.0
            cw_now = lerp(210.0, 420.0, clamp01(cu))
            cq = rect_to_tilted_quad(cx, cy, cw_now, cw_now * (630.0 / 450.0), yaw_deg=lerp(-22.0, 0.0, u), pitch_deg=lerp(14.0, 0.0, u), roll_deg=lerp(-8.0, 0.0, u))
            paste_perspective(canvas, card_plain, cq, shadow_alpha=155)
            frame_rgb = canvas.convert("RGB")

        # ACT 2B: 7.00 - 15.20s (f 210..455, 8.20s) — Recorded Trace -> Headline -> Hard Pause
        elif f < 456:
            t_loc = (f - 210) / FPS
            canvas = bg_harbor.copy()
            folio = render_act2_investigation(t_loc, data, art_im, shells["inv"])
            if 2.20 <= t_loc < 4.60:
                zoom = 1.0 + 0.012 * ease_in_out_cubic((t_loc - 2.20) / 2.40)
            elif t_loc >= 4.60:
                zoom = 1.012
            else:
                zoom = 1.0
            if zoom > 1.0005:
                zw, zh = int(round(FOLIO_W * zoom)), int(round(FOLIO_H * zoom))
                canvas.alpha_composite(folio.resize((zw, zh), Image.Resampling.BICUBIC), ((W - zw) // 2, (H - zh) // 2))
            else:
                canvas.alpha_composite(folio, (FOLIO_X, FOLIO_Y))
            frame_rgb = canvas.convert("RGB")

        # ACT 3: 15.20 - 22.40s (f 456..671, 7.20s) — Why Cut Bonus Draw, Not +2 Coin?
        elif f < 672:
            t_loc = (f - 456) / FPS
            folio = render_act3_why_draw(t_loc, data, card_approved, shells["why"])
            if t_loc < 0.35:
                canvas = blend_same_world(bg_harbor, last_inv_settled, folio, ease_out_cubic(t_loc / 0.35))
            else:
                canvas = bg_harbor.copy()
                canvas.alpha_composite(folio, (FOLIO_X, FOLIO_Y))
            frame_rgb = canvas.convert("RGB")

        # ACT 4A: 22.40 - 27.50s (f 672..824, 5.10s) — Match-Cut Candidate Play + 4-Card Hold
        elif f < 825:
            c_idx = f - 672
            t_c = c_idx / FPS
            hand_zoom = clamp01((t_c - 1.95) / 0.55)
            cand_rgba = refocus_on_hand(cand_frames[c_idx], hand_zoom, anchor_x=960.0, anchor_y=845.0, max_zoom=1.22)
            if c_idx < 14:
                u = ease_in_out_cubic(c_idx / 13.0)
                bg_inv = bg_harbor.copy()
                bg_inv.alpha_composite(act3_end_empty, (FOLIO_X, FOLIO_Y))
                canvas = Image.blend(bg_inv, cand_rgba, u)
                if u < 0.85:
                    cx, cy = lerp(P1_CARD_CX, 458.0, u), lerp(P1_CARD_CY, 370.0, u)
                    cw_now = lerp(420.0, 150.0, u)
                    cq = rect_to_tilted_quad(cx, cy, cw_now, cw_now * (630.0 / 450.0), yaw_deg=lerp(0.0, 18.0, u))
                    paste_perspective(canvas, card_approved, cq, shadow_alpha=int(130 * (1.0 - u)))
            else:
                canvas = cand_rgba

            if t_c < 1.95:
                draw_upper_ribbon(canvas, "Harbor Guild · Same Play (Draw: 0)", "Bonus draw removed — +2 Coin kept", accent=EMERALD, enter_t=clamp01((t_c - 0.25) / 0.30))
            else:
                draw_upper_ribbon(canvas, "Same Opening Play · Candidate Rules", "Four cards settle where five sat before", accent=EMERALD, enter_t=clamp01((t_c - 1.95) / 0.32), y_base=int(lerp(112, 34, ease_in_out_cubic(hand_zoom))))
                draw_hand_focus_callout(canvas, "4 CARDS IN HAND  ·  DECK 6", "Same +2 Coin · Refill loop stopped", accent=EMERALD, enter_t=clamp01((t_c - 2.10) / 0.35), box_x0=460, box_x1=1460)
            frame_rgb = canvas.convert("RGB")

        # ACT 4B: 27.50 - 29.80s (f 825..893, 2.30s) — Populated 5-vs-4 Bridge -> 1,200 Games
        elif f < 894:
            t_loc = (f - 825) / FPS
            folio = render_act4_bridge_hands(t_loc, base_hand_im, cand_hand_im, shells["bridge"])
            if t_loc < 0.35:
                u = ease_out_cubic(t_loc / 0.35)
                c_end = refocus_on_hand(cand_frames[min(len(cand_frames) - 1, 153 + (f - 825))], 1.0 - u, anchor_x=960.0, anchor_y=845.0, max_zoom=1.22)
                canvas = Image.blend(c_end, bg_harbor, u)
                fq = rect_to_tilted_quad(W * 0.5, H * 0.5, lerp(1960.0, FOLIO_W, u), lerp(1045.0, FOLIO_H, u), yaw_deg=lerp(6.0, 0.0, u))
                paste_perspective(canvas, folio, fq, shadow_alpha=int(140 * u))
            else:
                canvas = bg_harbor.copy()
                canvas.alpha_composite(folio, (FOLIO_X, FOLIO_Y))
            frame_rgb = canvas.convert("RGB")

        # ACT 5: 29.80 - 40.20s (f 894..1205, 10.40s) — Harbor Guild Fresh Holdout (3 Guilds)
        elif f < 1206:
            t_loc = (f - 894) / FPS
            folio = render_act5_fresh_holdout(t_loc, data, card_approved, shells["fresh"])
            if t_loc < 0.35:
                canvas = blend_same_world(bg_harbor, act4_bridge_end, folio, ease_out_cubic(t_loc / 0.35))
            else:
                canvas = bg_harbor.copy()
                canvas.alpha_composite(folio, (FOLIO_X, FOLIO_Y))
            if f == 1090 and not poster_saved:
                canvas.convert("RGB").save(args.out / "poster.jpg", quality=92, subsampling=0)
                poster_saved = True
            frame_rgb = canvas.convert("RGB")

        # ACT 6: 40.20 - 49.80s (f 1206..1493, 9.60s) — Four-Batch Replication -> Hold Baseline
        elif f < 1494:
            t_loc = (f - 1206) / FPS
            folio = render_act6_four_batches(t_loc, data, shells["four"])
            if t_loc < 0.35:
                canvas = blend_same_world(bg_harbor, act5_end, folio, ease_out_cubic(t_loc / 0.35))
            else:
                canvas = bg_harbor.copy()
                canvas.alpha_composite(folio, (FOLIO_X, FOLIO_Y))
            frame_rgb = canvas.convert("RGB")

        # ACT 7A-1: 49.80 - 53.40s (f 1494..1601, 3.60s) — Clean 3D Departure to DIFFERENT GAME: ARENA DUEL
        elif f < 1602:
            t_loc = (f - 1494) / FPS
            folio = render_act7a_intro(t_loc, shells["arena_intro"])
            if t_loc < 0.55:
                canvas = depart_world(bg_harbor, act6_end, bg_arena, render_act7a_intro(0.55, shells["arena_intro"]), t_loc / 0.55)
            else:
                canvas = bg_arena.copy()
                canvas.alpha_composite(folio, (FOLIO_X, FOLIO_Y))
            frame_rgb = canvas.convert("RGB")

        # ACT 7A-2: 53.40 - 60.80s (f 1602..1823, 7.40s) — Arena Duel Win Rates (Cool Steel World)
        elif f < 1824:
            t_loc = (f - 1602) / FPS
            folio = render_act7a_results(t_loc, data, shells["arena_res"])
            if t_loc < 0.35:
                canvas = blend_same_world(bg_arena, act7a1_end, folio, ease_out_cubic(t_loc / 0.35))
            else:
                canvas = bg_arena.copy()
                canvas.alpha_composite(folio, (FOLIO_X, FOLIO_Y))
            frame_rgb = canvas.convert("RGB")

        # ACT 7B: 60.80 - 66.80s (f 1824..2003, 6.00s) — Portability Rule (Neutral Blueprint World)
        elif f < 2004:
            t_loc = (f - 1824) / FPS
            folio = render_act7b_portability(t_loc, shells["port"])
            if t_loc < 0.50:
                canvas = depart_world(bg_arena, act7a2_end, bg_neutral, render_act7b_portability(0.50, shells["port"]), t_loc / 0.50)
            else:
                canvas = bg_neutral.copy()
                canvas.alpha_composite(folio, (FOLIO_X, FOLIO_Y))
            frame_rgb = canvas.convert("RGB")

        # ACT 8: 66.80 - 71.20s (f 2004..2135, 4.40s) — Visually Marked Return to Harbor Guild (Archived Print Sheet)
        elif f < 2136:
            t_loc = (f - 2004) / FPS
            folio = render_act8_archive_caveat(t_loc, pdf_page, shells["arch"])
            if t_loc < 0.50:
                canvas = depart_world(bg_neutral, act7b_end, bg_harbor, render_act8_archive_caveat(0.50, pdf_page, shells["arch"]), t_loc / 0.50)
            else:
                canvas = bg_harbor.copy()
                canvas.alpha_composite(folio, (FOLIO_X, FOLIO_Y))
            frame_rgb = canvas.convert("RGB")

        # ACT 9: 71.20 - 78.00s (f 2136..2339, 6.80s) — Harbor Guild Summary (5.4s Hold + 1.0s 3D Recede)
        else:
            t_loc = (f - 2136) / FPS
            canvas = bg_harbor.copy()
            if t_loc < 0.40:
                canvas = blend_same_world(bg_harbor, act8_end, closing_folio, ease_out_cubic(t_loc / 0.40))
            elif t_loc < 5.80:
                canvas.alpha_composite(closing_folio, (FOLIO_X, FOLIO_Y))
            else:
                u = ease_in_out_cubic((t_loc - 5.80) / 1.00)
                scale = lerp(1.0, 0.24, u)
                fq = rect_to_tilted_quad(
                    W * 0.5, lerp(H * 0.50, H * 0.54, u),
                    FOLIO_W * scale, FOLIO_H * scale,
                    yaw_deg=lerp(0.0, -24.0, u), pitch_deg=lerp(0.0, 16.0, u),
                )
                paste_perspective(canvas, closing_folio, fq, shadow_alpha=int(140 * (1.0 - u)))
                if u > 0.55:
                    canvas = Image.blend(canvas, Image.new("RGBA", (W, H), SEA_DEEP), clamp01((u - 0.55) / 0.45))
            frame_rgb = canvas.convert("RGB")

        enc.stdin.write(frame_rgb.tobytes())

    enc.stdin.close()
    err = enc.stderr.read()
    enc.wait()
    if enc.returncode != 0:
        raise RuntimeError(f"ffmpeg encode failed ({enc.returncode}): {err.decode(errors='ignore')}")

    verified = verify_mp4(out_mp4)
    meta = {
        "title": "Harbor Guild / PlaytestForge — 78.0s Silent 1080p30 Actual-Motion Recut (v2)",
        "trace_source": "sanitized shareable scripts/film/recorded-tool-inputs.json (tool calls & results only; zero .eve dependency; zero private reasoning)",
        "balance_source": "docs/balance-record.json + verified film-inputs/{harbor,noncard}-trial.json",
        "verified": verified,
        "acts": [
            {"id": "01_broken_hand", "start": 0.0, "end": 6.0, "summary": "Harbor Guild native Seed #10001 baseline play (3.50s, zero Hidden Cove artifact) + 5-card hand refocus"},
            {"id": "02_legacy_trace_approval", "start": 6.0, "end": 15.2, "summary": "3D Tide Ledger pullback -> sanitized legacy trace 54e3d375 -> headline + strike -> hard agent.approval pause -> test driver click"},
            {"id": "03_why_draw_not_refund", "start": 15.2, "end": 22.4, "summary": "Simplified 4-edit comparison (87.2%, 76.5%, 23.0%, 46.2%) showing why cutting draw beats cutting +2 Coin"},
            {"id": "04_matched_hand_payoff", "start": 22.4, "end": 29.8, "summary": "Match-cut to Seed #10001 candidate play (8.65s) + 4-card hand hold + populated 5-vs-4 bridge to 1,200 games/arm"},
            {"id": "05_harbor_fresh_holdout", "start": 29.8, "end": 40.2, "summary": "Separate fresh Harbor Guild trial on common 0-100% scale: Smuggler 89.9->52.8% (719->422), Merchant 31.5->50.1% (252->401), Dockwarden 28.6->47.1% (229->377)"},
            {"id": "06_four_batch_hold", "start": 40.2, "end": 49.8, "summary": "Four-batch replication check: Smuggler drops sharply across batches, yet 1 of 4 passed all 8 checks -> HOLD THE BASELINE"},
            {"id": "07a1_arena_duel_intro", "start": 49.8, "end": 53.4, "summary": "Clean 3D departure to cool-steel non-card world introducing Different Game: Arena Duel (Vanguard vs Ranger, 1v1 combat, no cards) & strike damage 12->10 edit BEFORE results"},
            {"id": "07a2_arena_duel_results", "start": 53.4, "end": 60.8, "summary": "Arena Duel win rates on same common 0-100% scale: Vanguard 86.8->48.8% (347->195/400), Ranger 13.2->51.2% (53->205/400) -> PASS"},
            {"id": "07b_portability_rule", "start": 60.8, "end": 66.8, "summary": "Neutral blueprint portability rule: With a Simulator (Harbor Guild, Arena Duel -> Verified Trial) vs Logs Only (no simulator -> Hypothesis Only, trial: null); zero gratuitous game names"},
            {"id": "08_return_harbor_archive", "start": 66.8, "end": 71.2, "summary": "Visually marked return to Harbor Guild (BACK TO HARBOR GUILD badge + maritime backdrop) for archived print-sheet PDF caveat"},
            {"id": "09_harbor_summary_folio", "start": 71.2, "end": 78.0, "summary": "Clean 3-panel Harbor Guild summary folio (5.4s rock-steady reading hold + 1.0s 3D recede; zero upper-left PlaytestForge wordmark)"},
        ],
    }
    (args.out / "recut-meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
