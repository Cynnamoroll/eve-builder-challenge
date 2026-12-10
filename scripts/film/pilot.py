#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow"]
# ///
"""
PlaytestForge / Harbor Guild — 18.0s Silent Actual-Motion Pilot (1920x1080 @ 30fps).

One cinematic cause and payoff:
  1. Broken Hand (0.00-5.00s): Real native Seed #10001 play — Tide Ledger moored,
     Bribe Dockmaster dragged, +1 BONUS DRAW burst, hand stays full at 5 cards.
  2. 3D Continuity Pullback (5.00-6.10s): Tide Ledger lifts in 3D perspective out
     of the arena into Panel 1 of the Harbor Chart-House Folio.
  3. Real eve Tool Trace (6.10-7.70s): Persisted legacy diagnostic trace 54e3d375
     (tool calls & results only, zero private reasoning): inspect_game ->
     run_exploration (87.0% Smuggler wins, +91.1 pp Tide Ledger lift).
  4. Staged Kinetic Headline (7.70-9.40s): Model-selected propose_patch builds in
     crisp beats ("TIDE LEDGER" / "DRAW 1 -> 0") as red ink crosses out +1 Draw
     on the anchored Tide Ledger card while +2 Coin locks emerald KEPT.
  5. Hard Pause at agent.approval (9.40-11.30s): Motion halts on the real approval
     boundary with plain attribution (legacy 50-pair diagnostic, test driver approved,
     not human, no live write), then Approve clicks with an emerald test-only seal.
  6. Match-Cut Payoff (11.30-16.30s): Real native candidate play on Seed #10001 —
     +0 DRAW PATCHED struck-through burst, then generous breathing room as the 4-card
     hand settles where 5 cards sat before.
  7. Finished Folio Hold & 3D Recede (16.30-18.00s): The same Tide Ledger card sits
     locatable in Panel 1 beside the bold headline and real 5-vs-4 hand crops, holds
     cleanly, then recedes in 3D perspective into the dark harbor sea.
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
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

W, H, FPS = 1920, 1080, 30
TOTAL_FRAMES = 570  # 19.000s exact

SCRIPT_DIR = Path(__file__).resolve().parent
REPO = SCRIPT_DIR.parents[1]
ART_DIR = REPO / "public/art"
PLAYMAT = ART_DIR / "arena-playmat-1920.webp"
CARD_LEDGER = ART_DIR / "cards/tide_ledger.webp"
RECORDED_TOOLS_JSON = SCRIPT_DIR / "recorded-tool-inputs.json"

# Harbor Guild Chart-House Palette (100% original)
SEA_DEEP = (11, 21, 32, 255)
INK = (23, 19, 15, 255)
INK_SOFT = (66, 54, 42, 255)
PAPER = (244, 234, 212, 255)
PAPER_ALT = (233, 221, 196, 255)
PAPER_BRIGHT = (250, 243, 228, 255)
BRASS = (190, 149, 72, 255)
BRASS_DIM = (209, 186, 138, 255)
OXBLOOD = (132, 34, 38, 255)
OXBLOOD_DARK = (76, 23, 29, 255)
OXBLOOD_SOFT = (244, 218, 218, 255)
EMERALD = (24, 118, 79, 255)
EMERALD_BRIGHT = (34, 152, 102, 255)
EMERALD_SOFT = (206, 235, 220, 255)
SLATE = (42, 57, 74, 255)
CREAM = (246, 239, 224, 255)
GOLD = (230, 199, 134, 255)


_FONT_CACHE: dict[tuple[str, int], ImageFont.FreeTypeFont] = {}


def font(style: str, size: int) -> ImageFont.FreeTypeFont:
    key = (style, size)
    if key not in _FONT_CACHE:
        for p in Path("/usr/share/fonts").rglob(f"Liberation{style}.ttf"):
            _FONT_CACHE[key] = ImageFont.truetype(str(p), size)
            break
        else:
            raise FileNotFoundError(f"Missing installed Liberation{style}.ttf")
    return _FONT_CACHE[key]


def clamp01(x: float) -> float:
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def ease_out_cubic(t: float) -> float:
    t = clamp01(t)
    return 1.0 - (1.0 - t) ** 3


def ease_in_out_cubic(t: float) -> float:
    t = clamp01(t)
    return 4 * t * t * t if t < 0.5 else 1.0 - ((-2 * t + 2) ** 3) / 2.0


def ease_out_back(t: float, s: float = 1.35) -> float:
    t = clamp01(t)
    return 1.0 + (s + 1.0) * ((t - 1.0) ** 3) + s * ((t - 1.0) ** 2)


def solve_perspective_coeffs(src_quad: list[tuple[float, float]], dst_quad: list[tuple[float, float]]) -> list[float]:
    """Compute 8-coefficient perspective transform mapping dst -> src for PIL Image.transform."""
    matrix: list[list[float]] = []
    rhs: list[float] = []
    for (sx, sy), (dx, dy) in zip(src_quad, dst_quad):
        matrix.append([dx, dy, 1.0, 0.0, 0.0, 0.0, -sx * dx, -sx * dy])
        rhs.append(sx)
        matrix.append([0.0, 0.0, 0.0, dx, dy, 1.0, -sy * dx, -sy * dy])
        rhs.append(sy)

    # Gaussian elimination with partial pivoting (8x8)
    n = 8
    aug = [matrix[i] + [rhs[i]] for i in range(n)]
    for col in range(n):
        piv = max(range(col, n), key=lambda r: abs(aug[r][col]))
        aug[col], aug[piv] = aug[piv], aug[col]
        div = aug[col][col]
        if abs(div) < 1e-12:
            raise ValueError("Singular perspective matrix")
        for j in range(col, n + 1):
            aug[col][j] /= div
        for r in range(n):
            if r != col:
                f = aug[r][col]
                for j in range(col, n + 1):
                    aug[r][j] -= f * aug[col][j]
    return [aug[i][n] for i in range(n)]


def paste_perspective(canvas: Image.Image, src: Image.Image, dst_quad: list[tuple[float, float]], shadow_alpha: int = 120) -> None:
    """Warp src RGBA onto canvas using a 4-point destination quad (TL, TR, BR, BL) with subtle drop shadow."""
    sw, sh = src.size
    xs = [p[0] for p in dst_quad]
    ys = [p[1] for p in dst_quad]
    pad = 24
    x0 = max(0, int(math.floor(min(xs))) - pad)
    y0 = max(0, int(math.floor(min(ys))) - pad)
    x1 = min(canvas.width, int(math.ceil(max(xs))) + pad)
    y1 = min(canvas.height, int(math.ceil(max(ys))) + pad)
    bw, bh = x1 - x0, y1 - y0
    if bw <= 2 or bh <= 2:
        return

    local_quad = [(px - x0, py - y0) for px, py in dst_quad]
    if shadow_alpha > 0:
        sh_im = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh_im)
        off_quad = [(px + 10, py + 14) for px, py in local_quad]
        sd.polygon(off_quad, fill=(6, 10, 16, shadow_alpha))
        sh_im = sh_im.filter(ImageFilter.GaussianBlur(10))
        canvas.alpha_composite(sh_im, (x0, y0))

    src_quad = [(0.0, 0.0), (float(sw), 0.0), (float(sw), float(sh)), (0.0, float(sh))]
    coeffs = solve_perspective_coeffs(src_quad, local_quad)
    warped = src.transform((bw, bh), Image.Transform.PERSPECTIVE, coeffs, Image.Resampling.BICUBIC)
    canvas.alpha_composite(warped, (x0, y0))


def rect_to_tilted_quad(cx: float, cy: float, w: float, h: float, yaw_deg: float = 0.0, pitch_deg: float = 0.0, roll_deg: float = 0.0, focal: float = 1600.0) -> list[tuple[float, float]]:
    """Project a centered 3D rectangle (w x h) with yaw/pitch/roll onto 2D screen coordinates."""
    yr = math.radians(yaw_deg)
    pr = math.radians(pitch_deg)
    rr = math.radians(roll_deg)
    cyw, syw = math.cos(yr), math.sin(yr)
    cp, sp = math.cos(pr), math.sin(pr)
    cr, sr = math.cos(rr), math.sin(rr)

    hw, hh = w * 0.5, h * 0.5
    corners = [(-hw, -hh, 0.0), (hw, -hh, 0.0), (hw, hh, 0.0), (-hw, hh, 0.0)]
    out: list[tuple[float, float]] = []
    for x, y, z in corners:
        # Roll around Z
        x1 = x * cr - y * sr
        y1 = x * sr + y * cr
        z1 = z
        # Pitch around X
        y2 = y1 * cp - z1 * sp
        z2 = y1 * sp + z1 * cp
        x2 = x1
        # Yaw around Y
        x3 = x2 * cyw + z2 * syw
        z3 = -x2 * syw + z2 * cyw
        y3 = y2
        scale = focal / max(200.0, focal + z3)
        out.append((cx + x3 * scale, cy + y3 * scale))
    return out


def load_trace_facts(recorded_json: Path) -> dict:
    """Load sanitized shareable tool calls & tool results from scripts/film/recorded-tool-inputs.json (zero .eve dependency; zero private reasoning)."""
    if not recorded_json.is_file():
        raise FileNotFoundError(f"Missing sanitized recorded tool inputs: {recorded_json}")
    payload = json.loads(recorded_json.read_text(encoding="utf-8"))
    leg = payload["legacyDiagnosticTrace"]
    steps = leg["steps"]

    s_inspect = next(s for s in steps if s.get("tool") == "inspect_game")
    s_explore = next(s for s in steps if s.get("tool") == "run_exploration")
    s_propose = next(s for s in steps if s.get("tool") == "propose_patch")
    s_approve = next(s for s in steps if s.get("event") == "agent.approval")

    facts: dict = {
        "traceId": leg["traceIdPrefix"],
        "tools": ["inspect_game", "run_exploration", "propose_patch"],
        "card": {
            "name": s_inspect["result"]["name"],
            "cost": s_inspect["result"]["cost"],
            "coinRefund": s_inspect["result"]["coinRefund"],
            "draw": s_inspect["result"]["draw"],
            "triggersPerTurn": s_inspect["result"]["triggersPerTurn"],
            "rulesText": s_inspect["result"]["rulesText"],
        },
        "exploration": {
            "startSeed": s_explore["arguments"]["startSeed"],
            "pairCount": s_explore["arguments"]["pairCount"],
            "smugglerMean": float(s_explore["result"]["smugglerMean"]),
            "merchantMean": float(s_explore["result"]["merchantMean"]),
            "dockwardenMean": float(s_explore["result"]["dockwardenMean"]),
            "tideLedgerLift": float(s_explore["result"]["tideLedgerWinRateLift"]),
            "tideLedgerGames": int(s_explore["result"]["tideLedgerGamesPlayedIn"]),
        },
        "proposal": {
            "cardId": s_propose["arguments"]["cardId"],
            "field": s_propose["arguments"]["field"],
            "from": s_propose["arguments"]["from"],
            "to": s_propose["arguments"]["to"],
        },
        "approval": {
            "kind": s_approve["kind"],
            "outcome": s_approve["outcome"],
            "responder": s_approve["responder"],
        },
    }

    # Strict assertions so wrong/missing sanitized inputs fail fast
    assert facts["traceId"] == "54e3d375"
    assert facts.get("card", {}).get("draw") == 1 and facts["card"]["coinRefund"] == 2
    assert abs(facts["exploration"]["smugglerMean"] - 0.87) < 1e-6
    assert abs(facts["exploration"]["tideLedgerLift"] - 0.9109947643979057) < 1e-5
    assert (facts["proposal"]["cardId"], facts["proposal"]["field"], facts["proposal"]["from"], facts["proposal"]["to"]) == ("tide_ledger", "draw", 1, 0)
    assert facts["approval"]["outcome"] == "approved"
    return facts


def decode_clip_frames(mp4: Path, start_s: float, count: int) -> list[Image.Image]:
    """Decode exactly `count` frames at 1920x1080 @ 30fps from a real native gameplay MP4."""
    cmd = [
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-threads", "2",
        "-ss", f"{start_s:.3f}", "-i", str(mp4),
        "-vf", f"fps={FPS},tpad=stop_mode=clone:stop_duration=4,scale={W}:{H}:flags=lanczos,setsar=1",
        "-frames:v", str(count),
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
    ]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdout is not None
    frame_bytes = W * H * 3
    frames: list[Image.Image] = []
    for _ in range(count):
        buf = proc.stdout.read(frame_bytes)
        if len(buf) < frame_bytes:
            break
        frames.append(Image.frombytes("RGB", (W, H), buf))
    _, err = proc.communicate()
    if proc.returncode != 0 or len(frames) != count:
        raise RuntimeError(f"Failed decoding {mp4}: got {len(frames)}/{count} frames; {err.decode(errors='ignore')}")
    return frames


def build_backdrop() -> Image.Image:
    bg = ImageOps.fit(Image.open(PLAYMAT).convert("RGB"), (W, H), Image.Resampling.LANCZOS)
    bg = ImageEnhance.Brightness(bg).enhance(0.24).convert("RGBA")
    bg.alpha_composite(Image.new("RGBA", (W, H), (10, 18, 28, 130)))
    return bg


def build_tide_ledger_card(art_im: Image.Image, highlight_draw: float = 0.0, strike_t: float = 0.0, patched_stamp: float = 0.0) -> Image.Image:
    """Render the continuous physical Tide Ledger card (450x630 RGBA) with animated effect highlights & strike."""
    cw, ch = 450, 630
    im = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    # Outer brass-rimmed card stock
    d.rounded_rectangle((0, 0, cw - 1, ch - 1), radius=20, fill=(24, 30, 38, 255), outline=BRASS, width=4)
    d.rounded_rectangle((10, 10, cw - 11, ch - 11), radius=14, fill=PAPER, outline=BRASS_DIM, width=2)

    # Header band
    d.rounded_rectangle((18, 18, cw - 19, 86), radius=10, fill=OXBLOOD_DARK)
    d.text((34, 30), "SMUGGLER · ENGINE", font=font("Sans-Bold", 15), fill=GOLD)
    d.text((34, 49), "Tide Ledger", font=font("Serif-Bold", 28), fill=CREAM)
    # Cost coin badge
    d.ellipse((cw - 74, 24, cw - 26, 72), fill=BRASS, outline=CREAM, width=2)
    d.text((cw - 50, 48), "2", font=font("Serif-Bold", 28), fill=INK, anchor="mm")

    # Original card artwork
    art_box = (24, 98, cw - 24, 336)
    fitted = ImageOps.fit(art_im, (art_box[2] - art_box[0], art_box[3] - art_box[1]), Image.Resampling.LANCZOS)
    im.paste(fitted, (art_box[0], art_box[1]))
    d.rectangle(art_box, outline=BRASS, width=2)

    # Trigger subtitle
    d.text((30, 352), "Engine (up to 3× / turn)", font=font("Sans-Bold", 17), fill=INK_SOFT)
    d.text((30, 376), "When you play a Contraband card:", font=font("Sans-Regular", 18), fill=INK)

    # Effect Pill A: +2 Coin refund (KEPT)
    kept_blend = clamp01(strike_t)
    coin_bg = (
        int(lerp(232, 204, kept_blend)),
        int(lerp(220, 236, kept_blend)),
        int(lerp(195, 220, kept_blend)),
        255,
    )
    coin_border = EMERALD if kept_blend > 0.35 else BRASS
    d.rounded_rectangle((28, 412, cw - 28, 466), radius=8, fill=coin_bg, outline=coin_border, width=2)
    d.text((44, 439), "Gain  +2 Coin", font=font("Serif-Bold", 24), fill=EMERALD if kept_blend > 0.35 else INK, anchor="lm")
    if kept_blend > 0.15:
        badge_a = int(255 * clamp01((kept_blend - 0.15) / 0.5))
        ov = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        od.rounded_rectangle((cw - 122, 424, cw - 40, 454), radius=6, fill=(*EMERALD[:3], badge_a))
        od.text((cw - 81, 439), "KEPT", font=font("Sans-Bold", 15), fill=(*CREAM[:3], badge_a), anchor="mm")
        im.alpha_composite(ov)

    # Effect Pill B: +1 Bonus Draw (ISOLATED -> STRUCK THROUGH)
    hl = clamp01(highlight_draw)
    draw_bg = (
        int(lerp(232, 246, hl)),
        int(lerp(220, 212, hl)),
        int(lerp(195, 212, hl)),
        255,
    )
    draw_border = OXBLOOD if (hl > 0.2 or strike_t > 0.05) else BRASS
    d.rounded_rectangle((28, 480, cw - 28, 538), radius=8, fill=draw_bg, outline=draw_border, width=3 if hl > 0.3 else 2)
    txt_col = OXBLOOD if (hl > 0.2 or strike_t > 0.05) else INK
    d.text((44, 509), "Draw  +1 card", font=font("Serif-Bold", 24), fill=txt_col, anchor="lm")

    # Animated red ink strikethrough across "Draw +1 card"
    if strike_t > 0.01:
        st = ease_out_cubic(strike_t)
        sx0, sx1 = 40, int(lerp(40, 224, st))
        d.line((sx0, 511, sx1, 507), fill=OXBLOOD, width=5)
        if strike_t > 0.45:
            nt = ease_out_back((strike_t - 0.45) / 0.55)
            alpha = int(255 * clamp01((strike_t - 0.45) / 0.35))
            ov = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
            od = ImageDraw.Draw(ov)
            bx0 = int(lerp(cw - 130, cw - 170, clamp01(nt)))
            od.rounded_rectangle((bx0, 493, cw - 38, 525), radius=6, fill=(*OXBLOOD[:3], alpha))
            od.text(((bx0 + cw - 38) // 2, 509), "DRAW: 0", font=font("Sans-Bold", 16), fill=(*CREAM[:3], alpha), anchor="mm")
            im.alpha_composite(ov)

    # Flavor footer
    d.line((28, 558, cw - 28, 558), fill=BRASS_DIM, width=1)
    d.text((cw // 2, 584), "“Two sets of ink for every berth.”", font=font("Serif-Italic", 16), fill=INK_SOFT, anchor="mm")

    # Approved Emerald Stamp Seal (optional)
    if patched_stamp > 0.02:
        st = clamp01(patched_stamp)
        alpha = int(235 * st)
        ov = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        od.rounded_rectangle((172, 266, cw - 34, 322), radius=8, fill=(*EMERALD[:3], alpha), outline=(*CREAM[:3], alpha), width=2)
        od.text(((172 + cw - 34) // 2, 294), "TRIAL: DRAW 1 → 0", font=font("Sans-Bold", 18), fill=(*CREAM[:3], alpha), anchor="mm")
        im.alpha_composite(ov)

    return im


def draw_upper_ribbon(canvas: Image.Image, kicker: str, headline: str, pill: str = "", accent=BRASS, enter_t: float = 1.0, y_base: int = 112) -> None:
    """Sleek minimal dark-ink ribbon in the quiet upper harbor water — zero HUD or burst overlap."""
    t = ease_out_cubic(enter_t)
    if t <= 0.01:
        return
    y_off = int(lerp(-28, 0, t))
    alpha = int(238 * t)

    f_k = font("Sans-Bold", 17)
    f_h = font("Serif-Bold", 34)
    f_p = font("Sans-Bold", 17)

    probe = ImageDraw.Draw(canvas)
    kw = int(probe.textlength(kicker, font=f_k))
    hw = int(probe.textlength(headline, font=f_h))
    pw = int(probe.textlength(pill, font=f_p)) + 32 if pill else 0

    bw = min(1180, max(kw, hw, pw) + 72)
    bh = 88 if not pill else 120
    x0 = (W - bw) // 2
    y0 = y_base + y_off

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


def refocus_on_hand(frame_rgb: Image.Image, zoom_t: float, anchor_x: float = 960.0, anchor_y: float = 840.0, max_zoom: float = 1.22) -> Image.Image:
    """Smoothly refocus camera onto the actual hand + player HUD (zoom_t in 0..1)."""
    u = ease_in_out_cubic(zoom_t)
    z = lerp(1.0, max_zoom, u)
    if z <= 1.001:
        return frame_rgb.convert("RGBA")
    cw = W / z
    ch = H / z
    # Interpolate center from screen center toward hand anchor, clamped inside frame
    cx = lerp(W * 0.5, anchor_x, u)
    cy = lerp(H * 0.5, anchor_y, u)
    x0 = max(0.0, min(W - cw, cx - cw * 0.5))
    y0 = max(0.0, min(H - ch, cy - ch * 0.5))
    cropped = frame_rgb.crop((x0, y0, x0 + cw, y0 + ch))
    return cropped.resize((W, H), Image.Resampling.BICUBIC).convert("RGBA")


def draw_hand_focus_callout(canvas: Image.Image, label: str, sublabel: str, accent, enter_t: float, box_x0: int, box_x1: int) -> None:
    """Crisp architectural bracket framing the actual settled hand with zero overlap over cards."""
    t = ease_out_cubic(enter_t)
    if t <= 0.02:
        return
    a = int(242 * t)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)

    # Subtle top-edge bracket right above the player HUD pill (y=536..584) so cards stay 100% unobstructed
    by0 = 516
    od.line((box_x0, by0 + 36, box_x0, by0 + 8, box_x0 + 38, by0 + 8), fill=(*accent[:3], a), width=4)
    od.line((box_x1, by0 + 36, box_x1, by0 + 8, box_x1 - 38, by0 + 8), fill=(*accent[:3], a), width=4)

    f_main = font("Sans-Bold", 24)
    f_sub = font("Sans-Bold", 17)
    w1 = int(od.textlength(label, font=f_main))
    w2 = int(od.textlength(sublabel, font=f_sub))
    pw = max(w1, w2) + 56
    px0 = (W - pw) // 2
    py0 = by0 - 24
    od.rounded_rectangle((px0, py0, px0 + pw, py0 + 68), radius=9, fill=(14, 22, 32, a), outline=(*accent[:3], a), width=3)
    od.text((W // 2, py0 + 22), label, font=f_main, fill=(*CREAM[:3], a), anchor="mm")
    od.text((W // 2, py0 + 50), sublabel, font=f_sub, fill=(*GOLD[:3], a), anchor="mm")
    canvas.alpha_composite(ov)


def build_folio_shell(header_right: str, footer_text: str) -> Image.Image:
    """Create the 1760x940 Harbor Chart-House Folio surface (transparent outside)."""
    fw, fh = 1760, 940
    im = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    # Outer folio cover + parchment sheet
    d.rounded_rectangle((0, 0, fw - 1, fh - 1), radius=14, fill=OXBLOOD_DARK, outline=BRASS, width=3)
    d.rectangle((0, 82, fw - 1, fh - 58), fill=PAPER)
    d.line((0, 82, fw - 1, 82), fill=BRASS, width=2)
    d.line((0, fh - 58, fw - 1, fh - 58), fill=BRASS, width=2)

    # Header bar
    for y in range(6, 80, 6):
        d.line((4, y, fw - 5, y), fill=(88, 29, 36, 255), width=1)
    d.text((34, 41), "PLAYTESTFORGE  ·  HARBOR GUILD FOLIO", font=font("Sans-Bold", 20), fill=GOLD, anchor="lm")
    d.text((fw - 34, 41), header_right, font=font("Sans-Bold", 19), fill=CREAM, anchor="rm")

    # Inner parchment border + 3 panel grid guides
    d.rectangle((18, 98, fw - 19, fh - 74), outline=BRASS_DIM, width=1)
    d.text((34, fh - 29), footer_text, font=font("Sans-Regular", 18), fill=CREAM, anchor="lm")
    return im


def crop_settled_hand(path: Path, box_w: int, box_h: int) -> Image.Image:
    im = Image.open(path).convert("RGB")
    iw, ih = im.size
    crop = im.crop((int(iw * 0.21), int(ih * 0.56), int(iw * 0.79), int(ih * 0.99)))
    fitted = ImageOps.contain(crop, (box_w, box_h), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (box_w, box_h), (12, 24, 36))
    canvas.paste(fitted, ((box_w - fitted.width) // 2, (box_h - fitted.height) // 2))
    return canvas


def render_investigation_folio(
    t_local: float,
    facts: dict,
    art_im: Image.Image,
    folio_base: Image.Image,
    include_card: bool = True,
) -> Image.Image:
    """
    Render the animated Chart-House Folio (1760x940 RGBA) for Acts 3-5 (t_local in [0.0, 5.20s]):
      0.00-1.60s: inspect_game + run_exploration bar sweep (87.0%, +91.1 pp)
      1.60-3.30s: Staged kinetic headline (TIDE LEDGER / DRAW 1 -> 0 / Model-selected edit) + card strikethrough
      3.30-5.20s: Hard motion freeze at agent.approval -> Approve click at 4.45s
    """
    folio = folio_base.copy()
    d = ImageDraw.Draw(folio)
    fw, fh = folio.size

    # Panel 1 (Left, x=34..514): Anchored Tide Ledger Card (continuous object!)
    hl_draw = clamp01(t_local / 0.55)
    strike_t = clamp01((t_local - 2.15) / 0.65)
    approved_t = clamp01((t_local - 4.85) / 0.45)

    p1_box = (34, 114, 514, 850)
    d.rectangle(p1_box, fill=PAPER_ALT, outline=BRASS, width=2)
    d.rectangle((p1_box[0], p1_box[1], p1_box[2], p1_box[1] + 44), fill=SLATE)
    d.text((p1_box[0] + 18, p1_box[1] + 22), "PANEL 1 · ANCHOR CARD", font=font("Sans-Bold", 17), fill=GOLD, anchor="lm")

    if include_card:
        card_im = build_tide_ledger_card(art_im, highlight_draw=hl_draw, strike_t=strike_t, patched_stamp=approved_t)
        card_scaled = card_im.resize((420, 588), Image.Resampling.LANCZOS)
        folio.alpha_composite(card_scaled, (p1_box[0] + 30, p1_box[1] + 64))
    else:
        # Clean recessed slot while the single physical Tide Ledger card is in 3D flight
        slot = (p1_box[0] + 34, p1_box[1] + 68, p1_box[0] + 446, p1_box[1] + 648)
        d.rounded_rectangle(slot, radius=16, fill=(224, 212, 188, 255), outline=BRASS_DIM, width=2)

    status_lbl = (
        "TRIAL APPROVED · DRAW: 0" if approved_t > 0.35
        else ("PROPOSED EDIT · DRAW 1 → 0" if strike_t > 0.25 else "SUSPECTED LOOP · DRAW: 1")
    )
    status_col = EMERALD if approved_t > 0.35 else OXBLOOD
    d.rounded_rectangle((p1_box[0] + 30, p1_box[3] - 66, p1_box[2] - 30, p1_box[3] - 18), radius=8, fill=status_col)
    d.text(((p1_box[0] + p1_box[2]) // 2, p1_box[3] - 42), status_lbl, font=font("Sans-Bold", 18), fill=CREAM, anchor="mm")

    # Right Area (x=540..1726, y=114..850): Two-tier animated eve Investigation & Approval Stage
    rx0, ry0, rx1, ry1 = 540, 114, fw - 34, 850

    # Top Strip (y=114..326): Persisted Tool Calls & Exploration Result (trace 54e3d375, tool calls/results ONLY)
    d.rectangle((rx0, ry0, rx1, 326), fill=PAPER_ALT, outline=BRASS, width=2)
    d.rectangle((rx0, ry0, rx1, ry0 + 44), fill=OXBLOOD_DARK)
    d.text((rx0 + 20, ry0 + 22), "PANEL 2 · RECORDED EVE TOOL TRACE (NO PRIVATE REASONING)", font=font("Sans-Bold", 17), fill=GOLD, anchor="lm")
    d.text((rx1 - 20, ry0 + 22), f"trace {facts['traceId']} · 50-pair diagnostic", font=font("Sans-Bold", 16), fill=CREAM, anchor="rm")

    # Step 1 pill: inspect_game
    s1_t = ease_out_cubic(t_local / 0.45)
    if s1_t > 0.01:
        y1 = int(lerp(ry0 + 78, ry0 + 62, s1_t))
        d.rounded_rectangle((rx0 + 22, y1, rx0 + 410, y1 + 44), radius=7, fill=EMERALD_SOFT, outline=EMERALD, width=2)
        d.text((rx0 + 38, y1 + 22), "1. inspect_game()  →  tide_ledger (draw: 1)", font=font("Sans-Bold", 17), fill=EMERALD, anchor="lm")

    # Step 2 pill + animated Smuggler win-rate bar: run_exploration
    s2_t = ease_out_cubic((t_local - 0.35) / 0.85)
    if s2_t > 0.01:
        y2 = ry0 + 62
        d.rounded_rectangle((rx0 + 428, y2, rx1 - 22, y2 + 44), radius=7, fill=OXBLOOD_SOFT, outline=OXBLOOD, width=2)
        d.text((rx0 + 446, y2 + 22), "2. run_exploration(seeds 1–50)  →  Smuggler 87.0%  ·  Tide Ledger lift +91.1 pp",
               font=font("Sans-Bold", 17), fill=OXBLOOD, anchor="lm")

        # Single crisp animated bar (0% -> 87.0% Smuggler wins, simulated)
        bx0, bx1, by0, by1 = rx0 + 24, rx1 - 240, ry0 + 134, ry0 + 186
        d.rectangle((bx0, by0, bx1, by1), fill=(224, 212, 188, 255), outline=BRASS_DIM, width=1)
        # 50% marker line
        mx50 = int(lerp(bx0, bx1, 0.50))
        d.line((mx50, by0 - 6, mx50, by1 + 6), fill=EMERALD, width=2)
        d.text((mx50, by0 - 16), "50%", font=font("Sans-Bold", 14), fill=EMERALD, anchor="mm")

        cur_val = lerp(0.0, facts["exploration"]["smugglerMean"], s2_t)
        fill_x = int(lerp(bx0, bx1, cur_val))
        d.rectangle((bx0, by0, fill_x, by1), fill=OXBLOOD)
        d.text((bx0 + 14, (by0 + by1) // 2), "SMUGGLER WIN RATE (SIMULATED BOTS)", font=font("Sans-Bold", 16), fill=CREAM, anchor="lm")
        # Clean non-overlapping right readout stack
        d.text((rx1 - 24, by0 + 16), f"{cur_val * 100:.1f}%", font=font("Serif-Bold", 38), fill=OXBLOOD, anchor="rm")
        d.text((rx1 - 24, by1 - 2), f"+{facts['exploration']['tideLedgerLift'] * 100:.1f} pp Tide Ledger lift", font=font("Sans-Bold", 15), fill=INK_SOFT, anchor="rm")

    # Main Centerpiece Stage (y=346..850): Staged Headline -> Hard Pause at agent.approval
    my0 = 346
    d.rectangle((rx0, my0, rx1, ry1), fill=PAPER_BRIGHT, outline=BRASS, width=2)

    # Subtle diagonal corner ticks (architectural chart framing)
    for cx, cy, dx, dy in ((rx0 + 14, my0 + 14, 22, 22), (rx1 - 14, my0 + 14, -22, 22), (rx0 + 14, ry1 - 14, 22, -22), (rx1 - 14, ry1 - 14, -22, -22)):
        d.line((cx, cy, cx + dx, cy), fill=BRASS, width=2)
        d.line((cx, cy, cx, cy + dy), fill=BRASS, width=2)

    cx_mid = (rx0 + rx1) // 2

    # Beat 1 (1.70s): TIDE LEDGER
    b1 = ease_out_cubic((t_local - 1.70) / 0.35)
    # Beat 2 (2.15s): DRAW  1 → 0
    b2 = ease_out_cubic((t_local - 2.15) / 0.38)
    # Beat 3 (2.65s): Subtitle pill ("Model-selected propose_patch · +2 Coin refund unchanged")
    b3 = ease_out_cubic((t_local - 2.65) / 0.35)

    # Full-size headline holds cleanly (2.65-3.50s), then shifts up when approval gate clasps in at 3.50s
    gate_t = ease_out_cubic((t_local - 3.50) / 0.32)
    head_shift = int(lerp(0, -48, gate_t))

    if b1 > 0.01:
        y_b1 = int(lerp(my0 + 160, my0 + 116, b1)) + head_shift
        a1 = int(255 * b1)
        ov = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        od.text((cx_mid, y_b1), "TIDE LEDGER", font=font("Serif-Bold", 82), fill=(*INK[:3], a1), anchor="mm")
        folio.alpha_composite(ov)

    if b2 > 0.01:
        y_b2 = int(lerp(my0 + 266, my0 + 216, b2)) + head_shift
        a2 = int(255 * b2)
        ov = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        od.text((cx_mid, y_b2), "DRAW  1  →  0", font=font("Serif-Bold", 94), fill=(*OXBLOOD[:3], a2), anchor="mm")
        folio.alpha_composite(ov)

    if b3 > 0.01:
        y_b3 = int(lerp(my0 + 324, my0 + 294, b3)) + head_shift
        a3 = int(255 * b3)
        ov = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        od.rounded_rectangle((cx_mid - 375, y_b3 - 22, cx_mid + 375, y_b3 + 22), radius=8, fill=(*EMERALD_SOFT[:3], a3), outline=(*EMERALD[:3], a3), width=2)
        od.text((cx_mid, y_b3), "3. propose_patch (model-selected)  ·  +2 Coin & 3×/turn KEPT", font=font("Sans-Bold", 20), fill=(*EMERALD[:3], a3), anchor="mm")
        folio.alpha_composite(ov)

    # Hard Pause Approval Gate (3.30s -> 5.20s; click Approve at 4.45s)
    if gate_t > 0.01:
        gy0 = int(lerp(ry1 - 150, ry1 - 216, gate_t))
        ga = int(255 * gate_t)
        ov = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)

        gate_border = EMERALD if approved_t > 0.35 else OXBLOOD
        gate_bg = (232, 244, 236, ga) if approved_t > 0.35 else (249, 237, 233, ga)
        od.rounded_rectangle((rx0 + 28, gy0, rx1 - 28, ry1 - 24), radius=10, fill=gate_bg, outline=(*gate_border[:3], ga), width=3)

        # Top tag inside approval gate
        tag_txt = "APPROVED · RUNNING MATCHED TEST (NO LIVE WRITE)" if approved_t > 0.35 else "EVE PAUSED · agent.approval  (WAIT FOR DECISION)"
        od.text((rx0 + 52, gy0 + 30), tag_txt, font=font("Sans-Bold", 21), fill=(*gate_border[:3], ga), anchor="lm")

        # Real Approve / Deny option buttons from agent.approval.request
        btn_y0, btn_y1 = gy0 + 62, gy0 + 118
        app_x0, app_x1 = rx0 + 52, rx0 + 332
        den_x0, den_x1 = rx0 + 356, rx0 + 540

        click_pulse = math.sin(clamp01((t_local - 4.85) / 0.25) * math.pi) if t_local >= 4.85 else 0.0
        grow = int(click_pulse * 5)
        app_fill = EMERALD_BRIGHT if approved_t > 0.1 else EMERALD
        od.rounded_rectangle((app_x0 - grow, btn_y0 - grow, app_x1 + grow, btn_y1 + grow), radius=8,
                             fill=(*app_fill[:3], ga), outline=(*CREAM[:3], ga) if click_pulse > 0.2 else (*EMERALD[:3], ga), width=3)
        if approved_t > 0.2:
            # Crisp vector checkmark (zero missing-glyph risk in LiberationSans)
            cy_b = (btn_y0 + btn_y1) // 2
            cx_k = app_x0 + 40
            od.line((cx_k - 10, cy_b + 1, cx_k - 2, cy_b + 9, cx_k + 12, cy_b - 9), fill=(*CREAM[:3], ga), width=4, joint="curve")
            od.text(((app_x0 + app_x1) // 2 + 12, cy_b), "Approved (Trial)", font=font("Sans-Bold", 22), fill=(*CREAM[:3], ga), anchor="mm")
        else:
            od.text(((app_x0 + app_x1) // 2, (btn_y0 + btn_y1) // 2), "Approve", font=font("Sans-Bold", 23), fill=(*CREAM[:3], ga), anchor="mm")

        den_alpha = int(ga * (0.45 if approved_t > 0.2 else 1.0))
        od.rounded_rectangle((den_x0, btn_y0, den_x1, btn_y1), radius=8, fill=(238, 226, 212, den_alpha), outline=(*OXBLOOD[:3], den_alpha), width=2)
        od.text(((den_x0 + den_x1) // 2, (btn_y0 + btn_y1) // 2), "Deny", font=font("Sans-Bold", 22), fill=(*OXBLOOD[:3], den_alpha), anchor="mm")

        # Right-side status note
        od.text((rx1 - 52, (btn_y0 + btn_y1) // 2), "Live game files: UNCHANGED", font=font("Sans-Bold", 21), fill=(*INK[:3], ga), anchor="rm")

        # Plain, honest attribution bar inside the gate
        od.text((rx0 + 52, ry1 - 46),
                "Legacy 50-pair diagnostic (trace 54e3d375) · Model-selected edit · Automated test driver approved (not human) · Simulated bots",
                font=font("Sans-Bold", 17), fill=(*INK_SOFT[:3], ga), anchor="lm")

        folio.alpha_composite(ov)

    return folio


def render_finished_folio(
    facts: dict,
    art_im: Image.Image,
    base_hand_im: Image.Image,
    cand_hand_im: Image.Image,
    folio_base: Image.Image,
) -> Image.Image:
    """Render the finished 3-panel Harbor Chart-House Folio where Tide Ledger is still locatable in Panel 1."""
    folio = folio_base.copy()
    d = ImageDraw.Draw(folio)
    fw, fh = folio.size

    # Panel 1 (Left, x=34..494): That exact same Tide Ledger card (stamped DRAW 1 -> 0)
    p1 = (34, 114, 494, 850)
    d.rectangle(p1, fill=PAPER_ALT, outline=BRASS, width=2)
    d.rectangle((p1[0], p1[1], p1[2], p1[1] + 44), fill=SLATE)
    d.text((p1[0] + 18, p1[1] + 22), "PANEL 1 · EDITED CARD", font=font("Sans-Bold", 17), fill=GOLD, anchor="lm")
    card_im = build_tide_ledger_card(art_im, highlight_draw=1.0, strike_t=1.0, patched_stamp=1.0)
    card_scaled = card_im.resize((410, 574), Image.Resampling.LANCZOS)
    folio.alpha_composite(card_scaled, (p1[0] + 25, p1[1] + 66))
    d.rounded_rectangle((p1[0] + 25, p1[3] - 66, p1[2] - 25, p1[3] - 18), radius=8, fill=EMERALD)
    d.text(((p1[0] + p1[2]) // 2, p1[3] - 42), "DRAW 1 → 0 · +2 COIN KEPT", font=font("Sans-Bold", 17), fill=CREAM, anchor="mm")

    # Panel 2 (Center, x=516..1130): Bold Full-Size Payoff Headline
    p2 = (516, 114, 1130, 850)
    d.rectangle(p2, fill=PAPER_BRIGHT, outline=BRASS, width=2)
    cx2 = (p2[0] + p2[2]) // 2
    d.text((cx2, 178), "PLAYTESTFORGE  ·  BUILT WITH EVE", font=font("Sans-Bold", 19), fill=OXBLOOD, anchor="mm")
    d.line((cx2 - 140, 206, cx2 + 140, 206), fill=BRASS, width=2)
    d.text((cx2, 320), "ONE EDIT.", font=font("Serif-Bold", 82), fill=INK, anchor="mm")
    d.text((cx2, 424), "ONE PAUSE.", font=font("Serif-Bold", 82), fill=OXBLOOD, anchor="mm")
    d.text((cx2, 528), "FOUR CARDS.", font=font("Serif-Bold", 82), fill=EMERALD, anchor="mm")
    d.line((cx2 - 180, 610, cx2 + 180, 610), fill=BRASS, width=2)
    d.text((cx2, 658), "Same Seed #10001 plays · Same +2 Coin refund", font=font("Sans-Bold", 21), fill=INK, anchor="mm")
    d.text((cx2, 696), "Bonus refill loop cut without breaking deck identity.", font=font("Sans-Regular", 20), fill=INK_SOFT, anchor="mm")
    d.rounded_rectangle((p2[0] + 34, 756, p2[2] - 34, 822), radius=8, fill=PAPER_ALT, outline=BRASS_DIM, width=1)
    d.text((cx2, 779), f"Trace {facts['traceId']} (legacy 50-pair diagnostic) · Model-selected edit", font=font("Sans-Bold", 15), fill=INK_SOFT, anchor="mm")
    d.text((cx2, 804), "Test driver approved (not human) · Simulated · No live game writes", font=font("Sans-Regular", 15), fill=INK_SOFT, anchor="mm")

    # Panel 3 (Right, x=1152..1726): Stacked Real Seed #10001 Hand Payoff (5 vs 4)
    p3 = (1152, 114, fw - 34, 850)
    d.rectangle(p3, fill=PAPER_ALT, outline=BRASS, width=2)
    d.rectangle((p3[0], p3[1], p3[2], p3[1] + 44), fill=OXBLOOD_DARK)
    d.text((p3[0] + 18, p3[1] + 22), "PANEL 3 · MATCHED SEED #10001 HAND", font=font("Sans-Bold", 17), fill=GOLD, anchor="lm")

    iw, ih = (p3[2] - p3[0]) - 40, 272
    # Top: Baseline 5 cards
    b_y = p3[1] + 62
    d.rectangle((p3[0] + 20, b_y, p3[2] - 20, b_y + 38), fill=OXBLOOD)
    d.text((p3[0] + 34, b_y + 19), "BEFORE (draw: 1)  ·  5 CARDS · 2 COIN · 1 CARGO", font=font("Sans-Bold", 16), fill=CREAM, anchor="lm")
    folio.paste(base_hand_im.resize((iw, ih), Image.Resampling.LANCZOS), (p3[0] + 20, b_y + 38))
    d.rectangle((p3[0] + 20, b_y + 38, p3[2] - 20, b_y + 38 + ih), outline=OXBLOOD, width=2)

    # Bottom: Candidate 4 cards
    c_y = b_y + 38 + ih + 24
    d.rectangle((p3[0] + 20, c_y, p3[2] - 20, c_y + 38), fill=EMERALD)
    d.text((p3[0] + 34, c_y + 19), "AFTER (draw: 0)  ·  4 CARDS · 2 COIN · 1 CARGO", font=font("Sans-Bold", 16), fill=CREAM, anchor="lm")
    folio.paste(cand_hand_im.resize((iw, ih), Image.Resampling.LANCZOS), (p3[0] + 20, c_y + 38))
    d.rectangle((p3[0] + 20, c_y + 38, p3[2] - 20, c_y + 38 + ih), outline=EMERALD, width=3)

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
    ap = argparse.ArgumentParser(description="PlaytestForge 18.0s Silent Actual-Motion Pilot Builder")
    ap.add_argument("--inputs", type=Path, default=None, help="Verified film-inputs directory.")
    ap.add_argument("--out", required=True, type=Path, help="Fresh disk-backed output directory.")
    args = ap.parse_args()

    if args.out.exists():
        sys.exit(f"Refusing to overwrite existing output directory: {args.out}")
    for tool in ("ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            sys.exit(f"Missing required tool: {tool}")

    inputs_dir = (args.inputs or Path(os.environ.get("PLAYTESTFORGE_FILM_INPUTS", "film-inputs"))).resolve()
    base_clip = inputs_dir / "baseline/harbor_native.mp4"
    cand_clip = inputs_dir / "candidate/harbor_native.mp4"
    base_settled = inputs_dir / "baseline/dockmaster/settled.png"
    cand_settled = inputs_dir / "candidate/dockmaster/settled.png"
    for p in (base_clip, cand_clip, base_settled, cand_settled, PLAYMAT, CARD_LEDGER):
        if not p.is_file():
            sys.exit(f"Missing required asset: {p}")

    facts = load_trace_facts(RECORDED_TOOLS_JSON)
    args.out.mkdir(parents=True, exist_ok=False)

    # Decode exact verified native clip slices (zero Hidden Cove toast artifact; clean full plays + hand holds)
    # Baseline: 3.50s..9.70s (Tide Ledger moored at 3.5-4.5s, Bribe Dockmaster played at 6.3-8.0s, 5-card hand held 8.1-9.1s+)
    # Candidate: 8.65s..13.55s (Tide Ledger already moored, Bribe Dockmaster hovered/played 8.8-10.5s, 4-card hand held 10.6-13.05s+)
    base_frames = decode_clip_frames(base_clip, start_s=3.50, count=198)
    cand_frames = decode_clip_frames(cand_clip, start_s=8.65, count=150)

    backdrop = build_backdrop()
    art_im = Image.open(CARD_LEDGER).convert("RGB")
    base_hand_im = crop_settled_hand(base_settled, 534, 272)
    cand_hand_im = crop_settled_hand(cand_settled, 534, 272)

    inv_folio_shell = build_folio_shell(
        "SEED #10001  ·  LOCAL EVE INVESTIGATION",
        "Persisted trace 54e3d375 (legacy 50-pair diagnostic) · Tool calls & results only · Automated test driver approved (not human) · No live write.",
    )
    end_folio_shell = build_folio_shell(
        "ONE EDIT  ·  ONE PAUSE  ·  FOUR CARDS",
        "Genuine local mouse captures on Seed #10001 · Simulated heuristic bots · Live game configuration unchanged.",
    )
    finished_folio = render_finished_folio(facts, art_im, base_hand_im, cand_hand_im, end_folio_shell)
    card_plain = build_tide_ledger_card(art_im, highlight_draw=0.0, strike_t=0.0, patched_stamp=0.0)
    card_approved = build_tide_ledger_card(art_im, highlight_draw=1.0, strike_t=1.0, patched_stamp=1.0)

    out_mp4 = args.out / "pilot-silent.mp4"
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
    assert enc.stdin is not None

    # Exact target screen coordinates of Panel 1 card inside the centered 1760x940 folio (folio at x=80, y=70)
    FOLIO_X, FOLIO_Y = (W - 1760) // 2, (H - 940) // 2
    P1_CARD_CX = FOLIO_X + 34 + 30 + 210
    P1_CARD_CY = FOLIO_Y + 114 + 64 + 294

    # Cache card-free entry/exit folio frames so the single physical Tide Ledger card never duplicates in flight
    last_inv_folio = render_investigation_folio(5.60, facts, art_im, inv_folio_shell, include_card=False)
    first_inv_folio = render_investigation_folio(0.0, facts, art_im, inv_folio_shell, include_card=False)

    poster_saved = False
    for f in range(TOTAL_FRAMES):
        t = f / FPS

        # ACT 1: 0.00 - 5.60s (frames 0..167) — Real Native Broken Hand + Refocus on Actual 5-Card Hand
        if f < 168:
            # Smoothly refocus onto the actual 5-card hand once the 2nd drawn card lands (4.55-5.60s)
            hand_zoom = clamp01((t - 4.45) / 0.55)
            canvas = refocus_on_hand(base_frames[f], hand_zoom, anchor_x=960.0, anchor_y=845.0, max_zoom=1.20)
            if t < 3.00:
                draw_upper_ribbon(
                    canvas,
                    "Harbor Guild · Seed #10001 (Baseline · draw: 1)",
                    "One guild wins nearly nine games in ten",
                    pill="Simulated 50-pair diagnostic: Smuggler 87.0% wins",
                    accent=BRASS,
                    enter_t=clamp01((t - 0.12) / 0.35),
                )
            else:
                draw_upper_ribbon(
                    canvas,
                    "Tide Ledger Engine · +1 Bonus Draw Fires",
                    "Extra card arrives — the hand won’t empty",
                    accent=OXBLOOD,
                    enter_t=clamp01((t - 3.00) / 0.32),
                    y_base=int(lerp(112, 34, ease_in_out_cubic(hand_zoom))),
                )
            if t >= 4.55:
                draw_hand_focus_callout(
                    canvas,
                    "5 CARDS IN HAND  ·  DECK 5",
                    "Tide Ledger refilled the hand after Bribe Dockmaster",
                    accent=OXBLOOD,
                    enter_t=clamp01((t - 4.55) / 0.30),
                    box_x0=365,
                    box_x1=1555,
                )
            frame_rgb = canvas.convert("RGB")

        # ACT 2: 5.60 - 6.60s (frames 168..197) — 3D Continuity Pullback: Tide Ledger lifts into Folio Panel 1
        elif f < 198:
            u = ease_in_out_cubic((f - 168) / 29.0)
            bf_idx = min(len(base_frames) - 1, f)
            bg_live = refocus_on_hand(base_frames[bf_idx], 1.0 - u, anchor_x=960.0, anchor_y=845.0, max_zoom=1.20)
            canvas = Image.blend(bg_live, backdrop, clamp01(u * 1.15))

            fu = ease_out_cubic(clamp01((u - 0.12) / 0.88))
            if fu > 0.01:
                fq = rect_to_tilted_quad(
                    W * 0.5,
                    lerp(H * 0.62, H * 0.50, fu),
                    lerp(1380.0, 1760.0, fu),
                    lerp(740.0, 940.0, fu),
                    yaw_deg=lerp(-14.0, 0.0, fu),
                    pitch_deg=lerp(18.0, 0.0, fu),
                )
                paste_perspective(canvas, first_inv_folio, fq, shadow_alpha=int(145 * fu))

            # Hero Tide Ledger card lifts from Engine Berth (458, 370) and arcs into Panel 1
            cu = ease_out_back(u, s=0.65)
            cx = lerp(458.0, P1_CARD_CX, u)
            cy = lerp(370.0, P1_CARD_CY, u) - math.sin(u * math.pi) * 65.0
            cw_now = lerp(210.0, 420.0, clamp01(cu))
            ch_now = cw_now * (630.0 / 450.0)
            cq = rect_to_tilted_quad(
                cx, cy, cw_now, ch_now,
                yaw_deg=lerp(-22.0, 0.0, u),
                pitch_deg=lerp(14.0, 0.0, u),
                roll_deg=lerp(-8.0, 0.0, u),
            )
            paste_perspective(canvas, card_plain, cq, shadow_alpha=155)
            frame_rgb = canvas.convert("RGB")

        # ACTS 3-5: 6.60 - 12.20s (frames 198..365, 5.60s local) — Real eve Tool Trace -> Staged Headline -> Hard Approval Pause
        elif f < 366:
            t_loc = (f - 198) / FPS
            canvas = backdrop.copy()
            folio = render_investigation_folio(t_loc, facts, art_im, inv_folio_shell)
            # Subtle micro-push during staged headline, dead-still during approval pause (3.50-4.85s)
            if 1.70 <= t_loc < 3.50:
                zoom = 1.0 + 0.012 * ease_in_out_cubic((t_loc - 1.70) / 1.80)
            elif t_loc >= 3.50:
                zoom = 1.012
            else:
                zoom = 1.0
            if zoom > 1.0005:
                zw, zh = int(round(1760 * zoom)), int(round(940 * zoom))
                f_scaled = folio.resize((zw, zh), Image.Resampling.BICUBIC)
                canvas.alpha_composite(f_scaled, ((W - zw) // 2, (H - zh) // 2))
            else:
                canvas.alpha_composite(folio, (FOLIO_X, FOLIO_Y))
            if f == 296 and not poster_saved:
                canvas.convert("RGB").save(args.out / "poster.jpg", quality=92, subsampling=0)
                poster_saved = True
            frame_rgb = canvas.convert("RGB")

        # ACT 6: 12.20 - 16.60s (frames 366..497, 4.40s) — Motivated Match-Cut into Real Native Changed Hand + Generous 4-Card Hold
        elif f < 498:
            c_idx = f - 366  # 0..131 (4.40s)
            t_c = c_idx / FPS
            # Refocus onto the actual 4-card hand from 1.95s..4.40s (2.45s full settled hand hold!)
            hand_zoom = clamp01((t_c - 1.95) / 0.55)
            cand_rgba = refocus_on_hand(cand_frames[c_idx], hand_zoom, anchor_x=960.0, anchor_y=845.0, max_zoom=1.22)

            if c_idx < 14:
                # Smooth 0.45s motivated match-cut: approved Tide Ledger card glides back into the Engine Berth (458, 370)
                u = ease_in_out_cubic(c_idx / 13.0)
                bg_inv = backdrop.copy()
                bg_inv.alpha_composite(last_inv_folio, (FOLIO_X, FOLIO_Y))
                canvas = Image.blend(bg_inv, cand_rgba, u)
                if u < 0.85:
                    cx = lerp(P1_CARD_CX, 458.0, u)
                    cy = lerp(P1_CARD_CY, 370.0, u)
                    cw_now = lerp(420.0, 150.0, u)
                    ch_now = cw_now * (630.0 / 450.0)
                    cq = rect_to_tilted_quad(cx, cy, cw_now, ch_now, yaw_deg=lerp(0.0, 18.0, u))
                    paste_perspective(canvas, card_approved, cq, shadow_alpha=int(130 * (1.0 - u)))
            else:
                canvas = cand_rgba

            if t_c < 1.95:
                draw_upper_ribbon(
                    canvas,
                    "Same Seed #10001 Play · Candidate (draw: 0)",
                    "Same mouse play — Tide Ledger bonus draw removed",
                    accent=EMERALD,
                    enter_t=clamp01((t_c - 0.25) / 0.30),
                )
            else:
                draw_upper_ribbon(
                    canvas,
                    "Payoff · +2 Coin Refund Kept · +0 Bonus Draw",
                    "Four cards settle where five sat before",
                    accent=EMERALD,
                    enter_t=clamp01((t_c - 1.95) / 0.32),
                    y_base=int(lerp(112, 34, ease_in_out_cubic(hand_zoom))),
                )
                draw_hand_focus_callout(
                    canvas,
                    "4 CARDS IN HAND  ·  DECK 6",
                    "Same 2 Coin · Same 1 Cargo · Refill loop cut",
                    accent=EMERALD,
                    enter_t=clamp01((t_c - 2.10) / 0.35),
                    box_x0=460,
                    box_x1=1460,
                )
            frame_rgb = canvas.convert("RGB")

        # ACT 7: 16.60 - 19.00s (frames 498..569, 2.40s) — Finished Folio Hold (Tide Ledger Locatable!) & 3D Recede
        else:
            e_idx = f - 498  # 0..71 (2.40s)
            canvas = backdrop.copy()
            if e_idx < 14:
                # Pullback from candidate 4-card hand into the finished 3-panel folio (0.47s)
                u = ease_out_cubic(e_idx / 13.0)
                c_end = refocus_on_hand(cand_frames[min(len(cand_frames) - 1, 132 + e_idx)], 1.0 - u, anchor_x=960.0, anchor_y=845.0, max_zoom=1.22)
                canvas = Image.blend(c_end, backdrop, u)
                fq = rect_to_tilted_quad(
                    W * 0.5, H * 0.5,
                    lerp(2040.0, 1760.0, u),
                    lerp(1090.0, 940.0, u),
                    yaw_deg=lerp(8.0, 0.0, u),
                    pitch_deg=lerp(-8.0, 0.0, u),
                )
                paste_perspective(canvas, finished_folio, fq, shadow_alpha=int(140 * u))
            elif e_idx < 53:
                # Rock-steady 1.30s full-size hold so viewer reads headline + locates Tide Ledger + 5 vs 4 hands
                canvas.alpha_composite(finished_folio, (FOLIO_X, FOLIO_Y))
            else:
                # Signature 3D perspective recede into dark harbor water (0.63s)
                u = ease_in_out_cubic((e_idx - 53) / 18.0)
                scale = lerp(1.0, 0.24, u)
                fq = rect_to_tilted_quad(
                    W * 0.5,
                    lerp(H * 0.50, H * 0.54, u),
                    1760.0 * scale,
                    940.0 * scale,
                    yaw_deg=lerp(0.0, -24.0, u),
                    pitch_deg=lerp(0.0, 16.0, u),
                )
                paste_perspective(canvas, finished_folio, fq, shadow_alpha=int(140 * (1.0 - u)))
                if u > 0.55:
                    fade = clamp01((u - 0.55) / 0.45)
                    canvas = Image.blend(canvas, Image.new("RGBA", (W, H), SEA_DEEP), fade)
            frame_rgb = canvas.convert("RGB")

        enc.stdin.write(frame_rgb.tobytes())

    enc.stdin.close()
    assert enc.stderr is not None
    err = enc.stderr.read()
    enc.wait()
    if enc.returncode != 0:
        raise RuntimeError(f"ffmpeg encode failed ({enc.returncode}): {err.decode(errors='ignore')}")

    verified = verify_mp4(out_mp4)
    meta = {
        "title": "PlaytestForge / Harbor Guild — 19.0s Silent Actual-Motion Pilot",
        "trace_source": "sanitized shareable scripts/film/recorded-tool-inputs.json (tool calls & results only; zero .eve dependency; zero private reasoning)",
        "attribution": "Legacy 50-pair diagnostic · Model-selected edit (tide_ledger.draw: 1 -> 0) · Automated test driver approved (not human) · Simulated bots · No live game writes",
        "verified": verified,
        "acts": [
            {"id": "01_broken_hand", "start": 0.0, "end": 5.6, "source": "baseline/harbor_native.mp4 @ 3.50s (zero Hidden Cove artifact; Tide Ledger moored -> Bribe Dockmaster -> 5-card hand refocus)"},
            {"id": "02_tide_ledger_pullback", "start": 5.6, "end": 6.6, "source": "3D perspective lift from Engine Berth -> Folio Panel 1"},
            {"id": "03_eve_tool_trace", "start": 6.6, "end": 8.3, "source": "trace 54e3d375 inspect_game + run_exploration (87.0%, +91.1 pp)"},
            {"id": "04_staged_headline", "start": 8.3, "end": 10.1, "source": "trace 54e3d375 model-selected propose_patch (draw 1 -> 0) + card ink strikethrough"},
            {"id": "05_approval_pause", "start": 10.1, "end": 12.2, "source": "trace 54e3d375 agent.approval 1.35s hard freeze -> Approve click"},
            {"id": "06_changed_hand_payoff", "start": 12.2, "end": 16.6, "source": "candidate/harbor_native.mp4 @ 8.65s (matched play + 2.45s 4-card hand refocus & hold)"},
            {"id": "07_finished_folio_recede", "start": 16.6, "end": 19.0, "source": "3-panel folio 1.30s hold (Tide Ledger locatable) + 3D recede"},
        ],
    }
    (args.out / "pilot-meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
