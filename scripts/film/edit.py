#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""
PlaytestForge / Harbor Guild — 84.0s Silent Chart House Picture Editor (1920x1080 @ 30fps).

Leads with the extreme Harbor Guild baseline vs. post-eve balance result (719 -> 422 / 800,
61.25 -> 5.625 pp, 8/8 checks inside 45-55% on fresh 30401-30600 holdout vs 3 earlier failed
batches), proves mechanism with genuine local mouse plays on Seed 10001, clarifies human vs.
automated test driver approval, explains why draw (not refund), demonstrates cross-genre
win/loss portability + simulator-adapter boundary, and preserves Trial Race separately.

Supports:
  --dry-run-cards          Low-memory editorial check: writes PNG previews + VTT/chapters/cue-sheet
                           with ZERO ffmpeg video encoding.
  --inputs <dir>           Directory holding verified native media & trial JSONs
                           (defaults to $PLAYTESTFORGE_FILM_INPUTS or ./film-inputs).
  --allow-pending-noncard  Only allowed with --dry-run-cards when noncard-trial.json is still
                           awaiting delivery from the lab agent (never allowed for final encode).
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from charts import (
    render_eve_approval_card,
    render_four_batch_honesty,
    render_headline_before_after,
    render_pending_noncard_wireframe,
    render_portability_diagram,
    render_split_hand_compare,
    render_why_draw_not_refund,
)
from trial_receipt import compose_trial_receipt

W, H, FPS = 1920, 1080, 30
REPO = SCRIPT_DIR.parents[1]
ART_DIR = REPO / "public/art"
PLAYMAT = ART_DIR / "arena-playmat-1440.webp"
CARD_LEDGER = ART_DIR / "cards/tide_ledger.webp"
PDF_PATH = REPO / "shared/sample-exports/harbor-guild-tide-ledger-draw-0.pdf"
DEFAULT_RECORD = REPO / "docs/balance-record.json"
FONT_SERIF = Path("/usr/share/fonts/liberation/LiberationSerif-Bold.ttf")
FONT_SANS = Path("/usr/share/fonts/liberation/LiberationSans-Regular.ttf")

INK = (25, 20, 16, 255)
INK_MUTED = (58, 45, 35, 255)
PAPER_SOLID = (242, 229, 203, 255)
BRASS = (186, 144, 68, 255)
OXBLOOD = (107, 36, 33, 255)


@dataclass(frozen=True)
class Shot:
    id: str
    chapter: str
    frames: int
    kind: str  # still | clip | card | before_after | why_draw | eve_approval | split_compare | four_batches | portability | noncard_receipt | race_receipt | doc | slate
    title: str
    sub: str
    caption: str
    source_key: str | None = None
    clip_start: float = 0.0
    note: str = ""
    center: bool = False


SHOTS: list[Shot] = [
    Shot(
        "01_cold_open_arena", "Harbor Guild", 105, "still",
        "Harbor Guild · PlaytestForge",
        "First to 12 Cargo. Can one single-field edit fix an 89.9% runaway deck?",
        "Harbor Guild (first to 12 Cargo): PlaytestForge investigates an 89.9% runaway Smuggler deck.",
        source_key="opening",
    ),
    Shot(
        "02_headline_before_after", "Before vs. After (30401–30600)", 195, "before_after",
        "719 → 422 / 800 Smuggler Wins",
        "Guild spread narrowed 61.25 → 5.625 pp; all 3 guilds & 3 matchups inside 45–55%.",
        "Matched holdout 30401–30600 (1,200 simulated games/arm): Smuggler drops 719 to 422 of 800 (89.9% to 52.8%), spread narrows 61.25 to 5.625 pp, all 3 guilds and 3 matchups land inside 45–55%.",
        source_key="balance_record",
    ),
    Shot(
        "03_tide_ledger_culprit", "Tide Ledger Engine", 150, "card",
        "The Culprit: Tide Ledger",
        "Engine (up to 3×/turn): after any Contraband play, refund +2 Coin AND draw +1 card — turning one opening hand into an unbounded refill loop.",
        "Tide Ledger refunds +2 Coin and draws +1 card after Contraband plays, up to three times per turn.",
        source_key="card_ledger",
    ),
    Shot(
        "04_baseline_native_play", "Real Baseline Play (Seed 10001)", 240, "clip",
        "Baseline — Seed 10001 (draw: 1)",
        "Real local mouse play: Tide Ledger moored, then Bribe Dockmaster triggers a double card refill.",
        "Genuine local mouse play on Seed 10001 (one illustrative replay): mooring Tide Ledger then playing Bribe Dockmaster triggers a double refill.",
        source_key="base_clip", clip_start=2.8,
    ),
    Shot(
        "05_baseline_settled", "Baseline Settled Hand", 120, "still",
        "Original Rule After Two Plays",
        "Hand stays full at 5 cards · 2 Coin · 1 Cargo (illustrative Seed 10001).",
        "Original rule after two plays on Seed 10001: hand stays full at 5 cards with 2 Coin and 1 Cargo.",
        source_key="base_settled",
    ),
    Shot(
        "06_why_draw_not_refund", "Why Draw, Not Refund (10001–10200)", 180, "why_draw",
        "Why draw 1→0 is the better candidate",
        "Same seeds 10001–10200: baseline 87.25%, refund→1 76.5% (3 of 8), refund→0 23% (3 of 8), draw→0 46.25% (7 of 8; S–M 43.75%).",
        "Same-seed 10001–10200 comparison: baseline 87.25%, coinRefund 2 to 1 76.5% (3 of 8 passed), coinRefund 2 to 0 23% (3 of 8 passed), draw 1 to 0 46.25% (7 of 8 passed; all 3 guilds in band, S–M 43.75%, gate failed).",
        source_key="balance_record",
    ),
    Shot(
        "07_eve_approval_decision", "eve Pause & Approval Scope", 195, "eve_approval",
        "eve Paused for Scoped Approval",
        "Test driver supplied and approved tide_ledger.draw: 1 → 0; eve paused and ran the comparison. Live game unchanged.",
        "Local eve paused for approval on tide_ledger.draw 1 to 0. An automated test driver, not a human, supplied and approved this edit; eve ran the matched comparison and changed no live game file.",
        source_key="harbor_trial",
    ),
    Shot(
        "08_patched_native_play", "Real Candidate Play (Seed 10001)", 225, "clip",
        "Candidate — Seed 10001 (draw: 0)",
        "Same real mouse plays and +2 Coin refund — zero bonus draw from Tide Ledger.",
        "Genuine local mouse play under the revised rule on Seed 10001: same two plays and +2 Coin refund, with zero bonus ledger draw.",
        source_key="cand_clip", clip_start=5.0,
    ),
    Shot(
        "09_matched_hand_compare", "Matched Hand Proof (5 vs. 4)", 180, "split_compare",
        "Matched Hand: 5 Cards vs. 4 Cards",
        "Same +2 Coin refund, 1 fewer free card after play #2 (Turn 1 ends 5 vs. 1 card on Seed 10001).",
        "Side-by-side Seed 10001 comparison (one illustrative replay): same 2 Coin and 1 Cargo, but 5 cards in hand versus 4 cards without the bonus draw.",
        source_key="cand_settled",
    ),
    Shot(
        "10_four_batch_honesty", "4-Batch Consistency Limit", 210, "four_batches",
        "1 Fresh Pass vs. 3 Earlier Failed Batches",
        "30401–30600 passed 8/8; 20001, 30001 & 30201 missed 45–55%. Keep baseline unchanged.",
        "Replication honesty: fresh holdout 30401–30600 passed 8 of 8 checks, but three earlier matched batches failed under the 45–55% gate. Baseline stays unchanged with no new export.",
        source_key="balance_record",
    ),
    Shot(
        "11_portability_boundary", "Cross-Genre Win/Loss & Adapter", 180, "portability",
        "Any Genre With Win/Loss — Plus the Adapter Boundary",
        "Logs + tunables yield a hypothesis; testing a change on fresh matches also requires a simulator adapter.",
        "Any game genre with a defined win/loss can supply logs, tunables, bounds, and a target; running matched verification trials also requires a trusted simulator adapter.",
        source_key=None,
    ),
    Shot(
        "12_noncard_winloss_proof", "Non-Card Win/Loss: Arena Duel", 180, "noncard_receipt",
        "Arena Duel — Vanguard 86.75% → 48.75%",
        "Test driver supplied & approved vanguard.strike_damage 12 → 10; eve ran 200 fresh initiative-swapped seeds (347/400 → 195/400).",
        "Non-card win/loss trial (Arena Duel, simulated): test driver supplied and approved vanguard.strike_damage 12 to 10; eve ran the matched comparison on 200 fresh initiative-swapped seeds 30001–30200 (86.75% / 347 of 400 to 48.75% / 195 of 400); no live writes.",
        source_key="noncard_trial",
    ),
    Shot(
        "13_trial_race_separate", "Separate Objective: Trial Race", 150, "race_receipt",
        "Trial Race — Duration Target (50–54s)",
        "Separate finish-time objective: test driver supplied & approved pace 8 → 10; eve ran the comparison (65.02s → 52.02s).",
        "Separate finish-time objective in Trial Race (simulated): test driver supplied and approved pace 8 to 10; eve ran the matched comparison across 200 courses per arm (65.02s to 52.02s); no live writes.",
        source_key="race_trial",
    ),
    Shot(
        "14_archived_print_sheet", "Archived Print Edition", 135, "doc",
        "Archived Print Sheet (Historical Only)",
        "From older gate (42–58% guild, 36–64% matchup) on 20001–20200. Not a new export; baseline stays unchanged.",
        "Historical print-and-play sheet from the archived gate (42–58% guild and 36–64% matchup) on seeds 20001–20200; no new export was issued.",
        source_key="pdf",
    ),
    Shot(
        "15_closing_slate", "PlaytestForge", 75, "slate",
        "PlaytestForge",
        "Inspect · Pause for approval · Verify on fresh holdouts · Built with eve",
        "PlaytestForge — inspect, approve, and verify balance edits on fresh holdouts. Built with eve.",
        note="Simulated verification runs (test driver supplied & approved edits; eve ran comparisons) · No live writes.",
        center=True,
    ),
]

TOTAL_FRAMES = sum(s.frames for s in SHOTS)


def resolve_sources(inputs_dir: Path, balance_record: Path) -> dict[str, Path]:
    return {
        "opening": inputs_dir / "opening.png",
        "base_clip": inputs_dir / "baseline/harbor_native.mp4",
        "base_settled": inputs_dir / "baseline/dockmaster/settled.png",
        "cand_clip": inputs_dir / "candidate/harbor_native.mp4",
        "cand_settled": inputs_dir / "candidate/dockmaster/settled.png",
        "harbor_trial": inputs_dir / "harbor-trial.json",
        "race_trial": inputs_dir / "race-trial.json",
        "noncard_trial": inputs_dir / "noncard-trial.json",
        "card_ledger": CARD_LEDGER,
        "pdf": PDF_PATH,
        "balance_record": balance_record,
    }


def run_cmd(cmd: list[str]) -> str:
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"Command failed ({res.returncode}): {' '.join(cmd)}\n{res.stderr.strip()}")
    return res.stdout


def fit_text(draw: ImageDraw.ImageDraw, text: str, font_path: Path, max_w: int, max_h: int,
             start_sz: int, min_sz: int = 24, lead: float = 1.24):
    for sz in range(start_sz, min_sz - 1, -2):
        f = ImageFont.truetype(str(font_path), sz)
        lines: list[str] = []
        for para in text.split("\n"):
            cur = ""
            for word in para.split():
                cand = f"{cur} {word}".strip()
                if draw.textbbox((0, 0), cand, font=f)[2] <= max_w or not cur:
                    cur = cand
                else:
                    lines.append(cur)
                    cur = word
            if cur:
                lines.append(cur)
        lh = int(sz * lead)
        if lines and lh * len(lines) <= max_h:
            max_line = max(draw.textbbox((0, 0), ln, font=f)[2] for ln in lines)
            if max_line <= max_w:
                return f, lines, lh, max_line, lh * len(lines)
    f = ImageFont.truetype(str(font_path), min_sz)
    return f, [text], int(min_sz * lead), max_w, int(min_sz * lead)


def draw_shadow_box(canvas: Image.Image, box: tuple[int, int, int, int], blur: int = 16, alpha: int = 155) -> None:
    sh = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    x0, y0, x1, y1 = box
    ImageDraw.Draw(sh).rectangle((x0 + 8, y0 + 10, x1 + 8, y1 + 10), fill=(10, 7, 5, alpha))
    canvas.alpha_composite(sh.filter(ImageFilter.GaussianBlur(blur)))


def draw_plate(canvas: Image.Image, title: str, sub: str) -> Image.Image:
    title, sub = (title or "").strip(), (sub or "").strip()
    if not title and not sub:
        return canvas
    pad_x, pad_y, max_w, max_h = 34, 14, 920, 168
    probe = ImageDraw.Draw(canvas)
    tw = th = sw = sh = 0
    if title:
        tf, tlines, tlh, tw, th = fit_text(probe, title, FONT_SERIF, max_w, 72 if sub else 128, 42, 26, 1.15)
    gap = 14 if (title and sub) else 8
    if sub:
        sf, slines, slh, sw, sh = fit_text(probe, sub, FONT_SANS, max_w, max(30, max_h - pad_y * 2 - th - (gap if title else 0)), 26, 20, 1.18)
    bw = int(min(1020, max(280, max(tw, sw) + pad_x * 2)))
    bh = int(min(max_h, pad_y * 2 + th + sh + gap))
    x0, y0 = (W - bw) // 2, 114
    draw_shadow_box(canvas, (x0, y0, x0 + bw, y0 + bh), blur=14, alpha=145)
    plate = Image.new("RGBA", (bw, bh), (*PAPER_SOLID[:3], 242))
    pd = ImageDraw.Draw(plate)
    pd.rectangle((0, 0, bw - 1, bh - 1), outline=(*INK[:3], 55), width=1)
    if title:
        for i, ln in enumerate(tlines):
            pd.text(((bw - pd.textlength(ln, font=tf)) / 2, pad_y + i * tlh), ln, font=tf, fill=INK)
    rw = int(max(110, min(300, max(tw, sw) * 0.52)))
    ry = int(pad_y + (th if title else sh) + 4)
    pd.rectangle(((bw - rw) // 2, ry, (bw + rw) // 2, ry + 1), fill=BRASS)
    if sub:
        sy = (ry + 9) if title else pad_y
        for i, ln in enumerate(slines):
            pd.text(((bw - pd.textlength(ln, font=sf)) / 2, sy + i * slh), ln, font=sf, fill=INK_MUTED)
    if canvas.mode == "RGBA":
        canvas.alpha_composite(plate, (x0, y0))
    else:
        canvas.paste(plate, (x0, y0), plate)
    return canvas


def make_backdrop(brightness: float = 0.28) -> Image.Image:
    bg = ImageOps.fit(Image.open(PLAYMAT).convert("RGB"), (W, H), Image.Resampling.LANCZOS)
    bg = ImageEnhance.Brightness(bg).enhance(brightness).convert("RGBA")
    bg.alpha_composite(Image.new("RGBA", (W, H), (20, 14, 10, 95)))
    return bg


def render_still(path: Path, title: str, sub: str) -> Image.Image:
    base = ImageOps.fit(Image.open(path).convert("RGB"), (W, H), Image.Resampling.LANCZOS).convert("RGBA")
    draw_plate(base, title, sub)
    return base.convert("RGB")


def render_overlay(title: str, sub: str) -> Image.Image:
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw_plate(ov, title, sub)
    return ov


def render_card(card_path: Path, title: str, sub: str) -> Image.Image:
    bg = make_backdrop(0.32)
    card = ImageOps.contain(Image.open(card_path).convert("RGBA"), (680, 840), Image.Resampling.LANCZOS)
    cx, cy = 120 + (680 - card.width) // 2, (H - card.height) // 2
    cbox = (cx, cy, cx + card.width, cy + card.height)
    draw_shadow_box(bg, cbox, blur=20, alpha=190)
    bg.alpha_composite(card, (cx, cy))
    d = ImageDraw.Draw(bg)
    d.rectangle((cbox[0] - 4, cbox[1] - 4, cbox[2] + 4, cbox[3] + 4), outline=BRASS, width=3)
    pbox = (880, 210, 1800, 870)
    draw_shadow_box(bg, pbox, blur=18, alpha=170)
    d.rectangle(pbox, fill=PAPER_SOLID, outline=BRASS, width=3)
    d.rectangle((pbox[0], pbox[1], pbox[0] + 14, pbox[3]), fill=OXBLOOD)
    d.rectangle((pbox[0] + 24, pbox[1] + 20, pbox[2] - 20, pbox[3] - 20), outline=BRASS, width=1)
    tf, tlines, tlh, _, _ = fit_text(d, title, FONT_SERIF, 800, 170, 56, 34, 1.16)
    sf, slines, slh, _, _ = fit_text(d, sub, FONT_SANS, 800, 340, 34, 24, 1.32)
    y = pbox[1] + 76
    for ln in tlines:
        d.text((pbox[0] + 64, y), ln, font=tf, fill=INK)
        y += tlh
    d.line((pbox[0] + 64, y + 18, pbox[0] + 320, y + 18), fill=OXBLOOD, width=3)
    y += 46
    for ln in slines:
        d.text((pbox[0] + 64, y), ln, font=sf, fill=INK_MUTED)
        y += slh
    # Stat pills highlighting the two effects
    py = pbox[3] - 110
    for bx, lbl, fill in ((pbox[0] + 64, "REFUND: +2 COIN (KEPT)", (28, 108, 76, 255)), (pbox[0] + 430, "BONUS DRAW: +1 (LOOP CAUSE)", OXBLOOD)):
        d.rounded_rectangle((bx, py, bx + 350, py + 52), radius=8, fill=fill)
        d.text((bx + 175, py + 26), lbl, font=ImageFont.truetype(str(FONT_SANS), 20), fill=(246, 238, 222, 255), anchor="mm")
    return bg.convert("RGB")


def render_slate(title: str, sub: str, note: str = "", center: bool = False) -> Image.Image:
    bg = make_backdrop(0.24)
    ox = (150, 120, W - 150, H - 120)
    draw_shadow_box(bg, ox, blur=22, alpha=195)
    d = ImageDraw.Draw(bg)
    d.rectangle(ox, fill=OXBLOOD, outline=BRASS, width=3)
    pa = (ox[0] + 34, ox[1] + 34, ox[2] - 34, ox[3] - 34)
    d.rectangle(pa, fill=PAPER_SOLID, outline=BRASS, width=2)
    d.rectangle((pa[0] + 18, pa[1] + 18, pa[2] - 18, pa[3] - 18), outline=BRASS, width=1)
    mw = (pa[2] - pa[0]) - 180
    tf, tlines, tlh, _, th = fit_text(d, title, FONT_SERIF, mw, 200, 74 if center else 58, 36, 1.18)
    sf, slines, slh, _, sh = fit_text(d, sub, FONT_SANS, mw, 320, 36 if center else 34, 24, 1.34)
    nf, nlines, nlh, _, nh = fit_text(d, note, FONT_SANS, mw, 110, 26, 20, 1.25) if note else (None, [], 0, 0, 0)
    total_h = th + 54 + sh + (48 + nh if note else 0)
    y = (pa[1] + pa[3] - total_h) // 2
    for ln in tlines:
        lw = d.textbbox((0, 0), ln, font=tf)[2]
        d.text(((W - lw) // 2 if center else pa[0] + 90, y), ln, font=tf, fill=INK)
        y += tlh
    lx = (W - 280) // 2 if center else pa[0] + 90
    d.line((lx, y + 20, lx + 280, y + 20), fill=OXBLOOD, width=3)
    y += 54
    for ln in slines:
        lw = d.textbbox((0, 0), ln, font=sf)[2]
        d.text(((W - lw) // 2 if center else pa[0] + 90, y), ln, font=sf, fill=INK_MUTED)
        y += slh
    if note and nf:
        y += 42
        for ln in nlines:
            lw = d.textbbox((0, 0), ln, font=nf)[2]
            d.text(((W - lw) // 2 if center else pa[0] + 90, y), ln, font=nf, fill=OXBLOOD)
            y += nlh
    return bg.convert("RGB")


def render_doc(img_path: Path, title: str, sub: str) -> Image.Image:
    page = Image.open(img_path).convert("RGB")
    pw, ph = page.size
    card = page.crop((round(pw * 35 / 612), round(ph * 79 / 792), round(pw * 209 / 612), round(ph * 294 / 792)))
    card_im = ImageOps.contain(card, (720, 890), Image.Resampling.LANCZOS)
    page_im = ImageOps.contain(page, (496, 660), Image.Resampling.LANCZOS)
    bg = make_backdrop(0.52)
    d = ImageDraw.Draw(bg)
    for im, bx, bw, blur, alpha, edge in ((card_im, 76, 720, 18, 175, BRASS), (page_im, 1348, 496, 16, 160, INK_MUTED)):
        iw, ih = im.size
        ix, iy = bx + (bw - iw) // 2, (H - ih) // 2
        draw_shadow_box(bg, (ix, iy, ix + iw, iy + ih), blur=blur, alpha=alpha)
        bg.paste(im, (ix, iy))
        d.rectangle((ix, iy, ix + iw - 1, iy + ih - 1), outline=edge, width=1)
    heading, body = (title or "Archived Print Sheet").strip(), (sub or "").strip()
    lx, lw, pad = 844, 456, 34
    tf, tlines, tlh, _, th = fit_text(d, heading, FONT_SERIF, lw - pad * 2, 180, 42, 28, 1.18)
    slines, bh_t = [], 0
    if body:
        sf, slines, slh, _, bh_t = fit_text(d, body, FONT_SANS, lw - pad * 2, 300, 26, 20, 1.28)
    lh = int(pad * 2 + th + (26 + bh_t if body else 14) + 52)
    ly = (H - lh) // 2
    draw_shadow_box(bg, (lx, ly, lx + lw, ly + lh), blur=16, alpha=165)
    d.rectangle((lx, ly, lx + lw - 1, ly + lh - 1), fill=PAPER_SOLID, outline=OXBLOOD, width=2)
    d.rectangle((lx, ly, lx + lw - 1, ly + 42), fill=OXBLOOD)
    d.text((lx + pad, ly + 10), "ARCHIVED GATE (42–58% / 36–64%)", font=ImageFont.truetype(str(FONT_SANS), 18), fill=(246, 238, 222, 255))
    ty = ly + 56
    for i, ln in enumerate(tlines):
        d.text((lx + pad, ty + i * tlh), ln, font=tf, fill=INK)
    ry = int(ty + th + 10)
    d.rectangle((lx + pad, ry, lx + pad + 96, ry + 2), fill=BRASS)
    for i, ln in enumerate(slines):
        d.text((lx + pad, ry + 16 + i * slh), ln, font=sf, fill=INK_MUTED)
    return bg.convert("RGB")


def ff_base() -> list[str]:
    return ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-threads", "2", "-filter_threads", "2", "-filter_complex_threads", "2"]


def ff_enc(frames: int, out_path: Path) -> list[str]:
    return ["-frames:v", str(frames), "-c:v", "libx264", "-preset", "medium", "-crf", "18",
            "-x264-params", "threads=2", "-pix_fmt", "yuv420p", "-r", str(FPS),
            "-fps_mode", "cfr", "-video_track_timescale", "15360", "-g", str(FPS), "-an", str(out_path)]


def fmt_vtt(sec: float) -> str:
    ms = int(round(sec * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"


def verify_output(mp4: Path) -> dict:
    raw = run_cmd(["ffprobe", "-v", "error", "-count_frames", "-show_streams", "-show_format", "-of", "json", str(mp4)])
    data = json.loads(raw)
    v_streams = [s for s in data["streams"] if s["codec_type"] == "video"]
    a_streams = [s for s in data["streams"] if s["codec_type"] == "audio"]
    if len(v_streams) != 1 or a_streams:
        raise RuntimeError(f"Invalid stream layout: video={len(v_streams)} audio={len(a_streams)}")
    v = v_streams[0]
    nb_frames = int(v.get("nb_read_frames") or v.get("nb_frames") or 0)
    dur = float(data["format"]["duration"])
    if (int(v["width"]), int(v["height"])) != (W, H) or nb_frames != TOTAL_FRAMES:
        raise RuntimeError(f"Spec mismatch: {v['width']}x{v['height']} frames={nb_frames} expected={TOTAL_FRAMES}")
    if abs(dur - TOTAL_FRAMES / FPS) > 0.05:
        raise RuntimeError(f"Duration mismatch: {dur:.4f}s")
    return {
        "duration": round(dur, 3), "frames": nb_frames, "width": W, "height": H,
        "avg_frame_rate": v["avg_frame_rate"], "video_codec": v["codec_name"], "audio_streams": 0,
    }


def validate_inputs(sources: dict[str, Path], dry_run: bool, allow_pending_noncard: bool) -> list[str]:
    required_tools = ("pdftoppm",) if dry_run else ("ffmpeg", "ffprobe", "pdftoppm")
    for tool in required_tools:
        if not shutil.which(tool):
            sys.exit(f"Missing required tool: {tool}")

    needed = {FONT_SERIF, FONT_SANS, PLAYMAT, PDF_PATH, sources["balance_record"], sources["base_settled"], sources["cand_settled"]}
    pending_notes: list[str] = []
    for s in SHOTS:
        if not s.source_key:
            continue
        p = sources[s.source_key]
        if s.source_key == "noncard_trial" and not p.is_file():
            if dry_run and allow_pending_noncard:
                pending_notes.append(f"noncard-trial.json pending ({p}) — editorial wireframe only")
                continue
            sys.exit(f"Missing verified non-card win/loss trial receipt: {p}\n"
                     f"Refusing to render without real non-card proof (never fabricate data).")
        needed.add(p)

    missing = [str(p) for p in sorted(needed) if not p.is_file() or p.stat().st_size == 0]
    if missing:
        sys.exit("Missing or empty required assets:\n  " + "\n  ".join(missing))
    if not (60.0 <= TOTAL_FRAMES / FPS <= 90.0):
        sys.exit(f"Runtime {TOTAL_FRAMES / FPS:.2f}s outside required 60-90s window")

    # Strict wrong-receipt guards so stale or mismatched JSONs fail fast before rendering.
    record = json.loads(sources["balance_record"].read_text(encoding="utf-8"))
    hs = record["headlineSummary"]
    harbor = json.loads(sources["harbor_trial"].read_text(encoding="utf-8"))
    h_tr = harbor.get("outcome", {}).get("trial", {})
    h_ch = harbor.get("outcome", {}).get("change", {})
    if (
        harbor.get("profile", {}).get("gameId") != "harbor-guild"
        or harbor.get("decision") != "approve"
        or harbor.get("outcome", {}).get("state") != "validated"
        or "68c06b11e077408a504c0a4b64f215419d6d5c11e866871883dbe1fa1447aa1f" not in harbor.get("prompt", "")
        or (h_ch.get("tunableId"), h_ch.get("from"), h_ch.get("to")) != ("tide_ledger.draw", 1, 0)
        or (h_tr.get("startSeed"), h_tr.get("endSeed"), h_tr.get("sampleCountPerArm")) != (30401, 30600, 1200)
        or abs(float(h_tr.get("before", -1)) - float(hs["smugglerRateBefore"])) > 1e-6
        or abs(float(h_tr.get("after", -1)) - float(hs["smugglerRateAfter"])) > 1e-6
    ):
        sys.exit(f"Wrong or stale harbor-trial.json ({sources['harbor_trial']}): expected current 30401-30600 Harbor receipt matching docs/balance-record.json")

    if sources["noncard_trial"].is_file():
        nc = json.loads(sources["noncard_trial"].read_text(encoding="utf-8"))
        n_tr = nc.get("outcome", {}).get("trial", {})
        n_ch = nc.get("outcome", {}).get("change", {})
        if (
            nc.get("profile", {}).get("gameId") != "arena-duel"
            or nc.get("decision") != "approve"
            or nc.get("outcome", {}).get("state") != "validated"
            or (n_ch.get("tunableId"), n_ch.get("from"), n_ch.get("to")) != ("vanguard.strike_damage", 12, 10)
            or (n_tr.get("startSeed"), n_tr.get("endSeed"), n_tr.get("sampleCountPerArm")) != (30001, 30200, 400)
            or abs(float(n_tr.get("before", -1)) - 0.8675) > 1e-6
            or abs(float(n_tr.get("after", -1)) - 0.4875) > 1e-6
        ):
            sys.exit(f"Wrong or stale noncard-trial.json ({sources['noncard_trial']}): expected verified Arena Duel 30001-30200 receipt (86.75% -> 48.75%)")

    race = json.loads(sources["race_trial"].read_text(encoding="utf-8"))
    r_tr = race.get("outcome", {}).get("trial", {})
    r_ch = race.get("outcome", {}).get("change", {})
    if (
        race.get("profile", {}).get("gameId") != "trial-race"
        or race.get("decision") != "approve"
        or race.get("outcome", {}).get("state") != "validated"
        or (r_ch.get("tunableId"), r_ch.get("from"), r_ch.get("to")) != ("pace", 8, 10)
        or (r_tr.get("startSeed"), r_tr.get("endSeed"), r_tr.get("sampleCountPerArm")) != (30201, 30400, 200)
        or not (50.0 <= float(r_tr.get("after", -1)) <= 54.0)
    ):
        sys.exit(f"Wrong or stale race-trial.json ({sources['race_trial']}): expected verified Trial Race 30201-30400 receipt")

    return pending_notes


def render_shot_image(shot: Shot, sources: dict[str, Path], record: dict, pdf_png: Path, work_dir: Path, allow_pending_noncard: bool) -> Image.Image:
    if shot.kind == "still":
        return render_still(sources[shot.source_key], shot.title, shot.sub)
    if shot.kind == "card":
        return render_card(sources[shot.source_key], shot.title, shot.sub)
    if shot.kind == "before_after":
        return render_headline_before_after(PLAYMAT, record)
    if shot.kind == "why_draw":
        return render_why_draw_not_refund(PLAYMAT, record)
    if shot.kind == "eve_approval":
        harbor_rec = json.loads(sources["harbor_trial"].read_text(encoding="utf-8"))
        if harbor_rec.get("decision") != "approve" or "tide_ledger.draw (1 -> 0)" not in harbor_rec.get("prompt", ""):
            raise ValueError("Unexpected Harbor approval record in harbor-trial.json")
        return render_eve_approval_card(PLAYMAT, harbor_rec)
    if shot.kind == "split_compare":
        return render_split_hand_compare(PLAYMAT, sources["base_settled"], sources["cand_settled"])
    if shot.kind == "four_batches":
        return render_four_batch_honesty(PLAYMAT, record)
    if shot.kind == "portability":
        return render_portability_diagram(PLAYMAT)
    if shot.kind == "noncard_receipt":
        p = sources["noncard_trial"]
        if not p.is_file() and allow_pending_noncard:
            return render_pending_noncard_wireframe(PLAYMAT)
        exhibit = work_dir / "noncard-receipt.png"
        compose_trial_receipt(json.loads(p.read_text(encoding="utf-8")), None, exhibit, header_kicker="Non-card win/loss trial · same eve tools")
        return Image.open(exhibit).convert("RGB")
    if shot.kind == "race_receipt":
        exhibit = work_dir / "race-receipt.png"
        compose_trial_receipt(json.loads(sources["race_trial"].read_text(encoding="utf-8")), "trial-race", exhibit, header_kicker="Separate finish-time objective · Trial Race")
        return Image.open(exhibit).convert("RGB")
    if shot.kind == "doc":
        return render_doc(pdf_png, shot.title, shot.sub)
    if shot.kind == "slate":
        return render_slate(shot.title, shot.sub, shot.note, shot.center)
    raise ValueError(f"Unsupported shot kind: {shot.kind}")


def main() -> None:
    ap = argparse.ArgumentParser(description="PlaytestForge / Harbor Guild 84.0s silent picture editor.")
    ap.add_argument("--out", required=True, type=Path, help="Fresh disk-backed output directory (must not exist).")
    ap.add_argument("--inputs", type=Path, default=None, help="Film inputs directory (default: $PLAYTESTFORGE_FILM_INPUTS or ./film-inputs).")
    ap.add_argument("--balance-record", type=Path, default=DEFAULT_RECORD, help="Path to docs/balance-record.json.")
    ap.add_argument("--dry-run-cards", action="store_true", help="Low-memory editorial mode: generate PNG previews + VTT/chapters/cue-sheet only (no ffmpeg encoding).")
    ap.add_argument("--allow-pending-noncard", action="store_true", help="Only with --dry-run-cards: render explicit pending wireframe if noncard-trial.json is not yet delivered.")
    args = ap.parse_args()

    if args.allow_pending_noncard and not args.dry_run_cards:
        sys.exit("--allow-pending-noncard is forbidden during full video encoding; wait for real noncard-trial.json.")
    if args.out.exists():
        sys.exit(f"Refusing to overwrite existing output directory: {args.out}")

    inputs_dir = (args.inputs or Path(os.environ.get("PLAYTESTFORGE_FILM_INPUTS", "film-inputs"))).resolve()
    sources = resolve_sources(inputs_dir, args.balance_record.resolve())
    pending_notes = validate_inputs(sources, args.dry_run_cards, args.allow_pending_noncard)

    args.out.mkdir(parents=True, exist_ok=False)
    work_dir = args.out / ".work"
    work_dir.mkdir(parents=True, exist_ok=True)
    record = json.loads(sources["balance_record"].read_text(encoding="utf-8"))

    try:
        pdf_prefix = work_dir / "pnp_page"
        run_cmd(["pdftoppm", "-png", "-r", "200", "-f", "1", "-l", "1", "-singlefile", str(PDF_PATH), str(pdf_prefix)])
        pdf_png = pdf_prefix.with_suffix(".png")

        preview_dir = args.out / "cards" if args.dry_run_cards else None
        if preview_dir:
            preview_dir.mkdir(parents=True, exist_ok=True)

        segments: list[Path] = []
        timeline: list[dict] = []
        cursor = 0

        for idx, shot in enumerate(SHOTS):
            src_name = sources[shot.source_key].name if shot.source_key else "generated"
            if shot.kind == "clip":
                ov_png = (preview_dir / f"{idx:02d}_{shot.id}_overlay.png") if preview_dir else (work_dir / f"ov_{idx:02d}.png")
                render_overlay(shot.title, shot.sub).save(ov_png)
                if not args.dry_run_cards:
                    seg = work_dir / f"seg_{idx:02d}_{shot.id}.mp4"
                    fc = (f"[0:v]fps={FPS},tpad=stop_mode=clone:stop_duration=10,"
                          f"scale={W}:{H}:flags=lanczos,setsar=1[v];[v][1:v]overlay=0:0:eof_action=repeat[out]")
                    run_cmd(ff_base() + ["-ss", f"{shot.clip_start:.3f}", "-i", str(sources[shot.source_key]), "-i", str(ov_png),
                                         "-filter_complex", fc, "-map", "[out]"] + ff_enc(shot.frames, seg))
                    segments.append(seg)
            else:
                img = render_shot_image(shot, sources, record, pdf_png, work_dir, args.allow_pending_noncard)
                frame_png = (preview_dir / f"{idx:02d}_{shot.id}.png") if preview_dir else (work_dir / f"frame_{idx:02d}.png")
                img.save(frame_png)
                if idx == 0:
                    img.save(args.out / "poster.jpg", quality=92, subsampling=0)
                if not args.dry_run_cards:
                    seg = work_dir / f"seg_{idx:02d}_{shot.id}.mp4"
                    run_cmd(ff_base() + ["-loop", "1", "-framerate", str(FPS), "-i", str(frame_png),
                                         "-vf", f"scale={W}:{H},setsar=1"] + ff_enc(shot.frames, seg))
                    segments.append(seg)

            timeline.append({
                "id": shot.id, "title": shot.chapter, "kind": shot.kind,
                "start_frame": cursor, "end_frame": cursor + shot.frames, "frames": shot.frames,
                "start": round(cursor / FPS, 3), "end": round((cursor + shot.frames) / FPS, 3),
                "duration": round(shot.frames / FPS, 3), "caption": shot.caption,
                "source": src_name, "clip_start": shot.clip_start if shot.kind == "clip" else None,
            })
            cursor += shot.frames

        if not args.dry_run_cards:
            concat_list = work_dir / "concat.txt"
            concat_list.write_text("".join(f"file '{p.as_posix()}'\n" for p in segments), encoding="utf-8")
            out_mp4 = args.out / "silent.mp4"
            run_cmd(ff_base() + ["-f", "concat", "-safe", "0", "-i", str(concat_list),
                                 "-c", "copy", "-an", "-movflags", "+faststart", str(out_mp4)])
            verified = verify_output(out_mp4)
            timeline[-1]["end"] = verified["duration"]
            timeline[-1]["duration"] = round(verified["duration"] - timeline[-1]["start"], 3)
        else:
            verified = {
                "mode": "dry_run_cards_only",
                "planned_duration": round(TOTAL_FRAMES / FPS, 3),
                "planned_frames": TOTAL_FRAMES,
                "width": W, "height": H, "fps": FPS,
                "pending_inputs": pending_notes,
            }
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)

    vtt = ["WEBVTT", ""]
    for t in timeline:
        vtt.extend([f"{fmt_vtt(t['start'])} --> {fmt_vtt(t['end'])}", t["caption"], ""])
    (args.out / "captions.vtt").write_text("\n".join(vtt), encoding="utf-8")

    chapters = [{"id": t["id"], "title": t["title"], "start": t["start"], "end": t["end"]} for t in timeline]
    (args.out / "chapters.json").write_text(json.dumps(chapters, indent=2) + "\n", encoding="utf-8")

    cue_sheet = {
        "title": "PlaytestForge / Harbor Guild — Silent Chart House Cut",
        "fps": FPS, "resolution": f"{W}x{H}",
        "picture_locked": False,
        "verified": verified,
        "approval_source": "actual local eve session receipt (automated test driver supplied and approved edit; eve paused and ran the comparison; not a human)",
        "shots": timeline,
    }
    (args.out / "cue-sheet.json").write_text(json.dumps(cue_sheet, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"out": str(args.out), "shots": len(timeline), "verified": verified}, indent=2))


if __name__ == "__main__":
    main()
