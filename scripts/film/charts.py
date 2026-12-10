"""Chart House data-visual slates for PlaytestForge / Harbor Guild film (1920x1080, Pillow)."""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

W, H = 1920, 1080

INK = (24, 21, 18, 255)
INK_MUTED = (74, 62, 50, 255)
PAPER = (242, 232, 212, 255)
PAPER_ALT = (232, 220, 196, 255)
BRASS = (182, 142, 68, 255)
BRASS_DIM = (206, 182, 134, 255)
OXBLOOD = (114, 34, 38, 255)
OXBLOOD_DARK = (74, 24, 30, 255)
OXBLOOD_SOFT = (243, 218, 218, 255)
AMBER = (146, 92, 24, 255)
AMBER_SOFT = (246, 231, 200, 255)
EMERALD = (28, 108, 76, 255)
EMERALD_SOFT = (206, 232, 218, 255)
SLATE = (60, 74, 92, 255)
CREAM_TEXT = (244, 236, 218, 255)
GOLD_TEXT = (224, 196, 138, 255)


@lru_cache(maxsize=None)
def font(style: str, size: int) -> ImageFont.FreeTypeFont:
    for p in Path("/usr/share/fonts").rglob(f"Liberation{style}.ttf"):
        return ImageFont.truetype(str(p), size)
    raise FileNotFoundError(f"Missing installed Liberation{style}.ttf")


def shadow_rect(canvas: Image.Image, box: tuple[int, int, int, int], blur: int = 18, alpha: int = 150) -> None:
    sh = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    x0, y0, x1, y1 = box
    ImageDraw.Draw(sh).rectangle((x0 + 8, y0 + 10, x1 + 8, y1 + 10), fill=(8, 6, 4, alpha))
    canvas.alpha_composite(sh.filter(ImageFilter.GaussianBlur(blur)))


def chart_house_frame(playmat: Path, kicker: str, heading: str, right_tag: str, footer: str) -> tuple[Image.Image, ImageDraw.ImageDraw, tuple[int, int, int, int]]:
    bg = ImageOps.fit(Image.open(playmat).convert("RGB"), (W, H), Image.Resampling.LANCZOS)
    bg = ImageEnhance.Brightness(bg).enhance(0.22).convert("RGBA")
    bg.alpha_composite(Image.new("RGBA", (W, H), (16, 14, 18, 120)))
    d = ImageDraw.Draw(bg)

    d.rectangle((56, 44, W - 56, 146), fill=OXBLOOD_DARK)
    for y in range(48, 146, 6):
        d.line((56, y, W - 56, y), fill=(86, 30, 38, 255), width=1)
    d.rectangle((56, 44, W - 56, H - 44), outline=BRASS, width=2)
    d.line((56, 146, W - 56, 146), fill=BRASS, width=2)

    d.text((92, 62), kicker.upper(), font=font("Sans-Bold", 17), fill=GOLD_TEXT)
    d.text((92, 86), heading, font=font("Serif-Bold", 38), fill=CREAM_TEXT)
    d.text((W - 92, 92), right_tag, font=font("Sans-Bold", 21), fill=GOLD_TEXT, anchor="ra")

    sheet = (86, 174, W - 86, H - 102)
    shadow_rect(bg, sheet, blur=16, alpha=165)
    d.rectangle(sheet, fill=PAPER, outline=BRASS, width=2)
    d.rectangle((sheet[0] + 12, sheet[1] + 12, sheet[2] - 12, sheet[3] - 12), outline=BRASS_DIM, width=1)

    d.text((92, H - 76), footer, font=font("Sans-Regular", 20), fill=CREAM_TEXT)
    return bg, d, sheet


def draw_badge(d: ImageDraw.ImageDraw, x: int, y: int, text: str, fill, fg, border=None, sz: int = 20, pad_x: int = 16, pad_y: int = 7) -> int:
    f = font("Sans-Bold", sz)
    tw = int(d.textlength(text, font=f))
    bh = sz + pad_y * 2
    bw = tw + pad_x * 2
    d.rounded_rectangle((x, y, x + bw, y + bh), radius=6, fill=fill, outline=border or fill, width=2)
    d.text((x + pad_x, y + pad_y - 1), text, font=f, fill=fg)
    return bw


def wrap_lines(d: ImageDraw.ImageDraw, text: str, fnt: ImageFont.FreeTypeFont, max_w: int) -> list[str]:
    out: list[str] = []
    for para in text.split("\n"):
        cur = ""
        for w in para.split():
            cand = f"{cur} {w}".strip()
            if d.textlength(cand, font=fnt) <= max_w or not cur:
                cur = cand
            else:
                out.append(cur)
                cur = w
        if cur:
            out.append(cur)
    return out


def _find_by_id(items: list[dict], target_id: str) -> dict:
    for it in items:
        if it.get("id") == target_id:
            return it
    raise KeyError(f"Missing record id={target_id!r} in docs/balance-record.json")


def _exact_pct(frac: float) -> str:
    s = f"{frac * 100:.3f}".rstrip("0").rstrip(".")
    return f"{s}%"


def render_headline_before_after(playmat: Path, record: dict) -> Image.Image:
    """Shot 02: Lead with extreme baseline vs post-eve fresh trial (30401-30600)."""
    hs = record["headlineSummary"]
    batch = _find_by_id(record["primaryMatchedBatches"], "draw-0-batch-30401-30600")
    bg, d, s = chart_house_frame(
        playmat,
        "PlaytestForge · Fresh Matched Holdout (30401–30600)",
        "One card edit pulled an 89.9% deck into 45–55%",
        "1,200 simulated games/arm · earlier batches mixed",
        "Same 200 seeds, seat swaps & heuristic bots · Not proof of human balance · Baseline stays unchanged (see 4-batch check).",
    )
    x0, y0, x1, y1 = s

    cards = [
        ("SMUGGLER WINS (OF 800)", f"{hs['smugglerWinsBefore']} → {hs['smugglerWinsAfter']}",
         f"{_exact_pct(hs['smugglerRateBefore'])} → {_exact_pct(hs['smugglerRateAfter'])}", OXBLOOD),
        ("GUILD SPREAD (MAX–MIN)", f"{hs['spreadBeforePp']:.2f} → {hs['spreadAfterPp']:.3f} pp",
         "3 guilds tightly clustered", EMERALD),
        ("CURRENT 45–55% GATE", "8 of 8 passed",
         "All 3 guilds & 3 matchups in band", EMERALD),
    ]
    cw = (x1 - x0 - 120) // 3
    for i, (lbl, big, sub, accent) in enumerate(cards):
        bx = x0 + 40 + i * (cw + 20)
        by = y0 + 28
        d.rectangle((bx, by, bx + cw, by + 158), fill=PAPER_ALT, outline=BRASS, width=2)
        d.rectangle((bx, by, bx + 10, by + 158), fill=accent)
        d.text((bx + 26, by + 15), lbl, font=font("Sans-Bold", 17), fill=INK_MUTED)
        d.text((bx + 26, by + 44), big, font=font("Serif-Bold", 48), fill=INK)
        d.text((bx + 26, by + 114), sub, font=font("Sans-Bold", 20), fill=accent)

    ax_x0, ax_x1 = x0 + 365, x1 - 245
    ax_y0, ax_y1 = y0 + 228, y1 - 80
    px = lambda frac: int(ax_x0 + frac * (ax_x1 - ax_x0))

    band_x0, band_x1 = px(0.45), px(0.55)
    d.rectangle((band_x0, ax_y0, band_x1, ax_y1), fill=EMERALD_SOFT)
    d.line((band_x0, ax_y0, band_x0, ax_y1), fill=EMERALD, width=2)
    d.line((band_x1, ax_y0, band_x1, ax_y1), fill=EMERALD, width=2)
    d.text(((band_x0 + band_x1) // 2, ax_y0 - 26), "45–55% TARGET", font=font("Sans-Bold", 17), fill=EMERALD, anchor="ma")

    for pct in (0, 25, 50, 75, 100):
        gx = px(pct / 100.0)
        d.line((gx, ax_y0, gx, ax_y1), fill=BRASS_DIM if pct != 50 else BRASS, width=2 if pct == 50 else 1)
        d.text((gx, ax_y1 + 10), f"{pct}%", font=font("Sans-Bold", 18), fill=INK_MUTED, anchor="ma")

    bg_g, pg_g = batch["baselineGuilds"], batch["patchedGuilds"]
    ms = batch["matchups"]
    rows = [
        ("Smuggler  (800)", bg_g["smuggler"]["mean"], pg_g["smuggler"]["mean"], False),
        ("Merchant  (800)", bg_g["merchant"]["mean"], pg_g["merchant"]["mean"], False),
        ("Dockwarden  (800)", bg_g["dockwarden"]["mean"], pg_g["dockwarden"]["mean"], False),
        ("Smuggler vs Merchant  (400)", ms[0]["baselineWinRate"], ms[0]["patchedWinRate"], True),
        ("Smuggler vs Dockwarden  (400)", ms[1]["baselineWinRate"], ms[1]["patchedWinRate"], True),
        ("Merchant vs Dockwarden  (ctrl)", ms[2]["baselineWinRate"], ms[2]["patchedWinRate"], True),
    ]
    step = (ax_y1 - ax_y0) // len(rows)
    for idx, (label, b_val, p_val, is_mu) in enumerate(rows):
        cy = ax_y0 + int((idx + 0.5) * step)
        if idx == 3:
            d.line((x0 + 40, ax_y0 + idx * step, x1 - 40, ax_y0 + idx * step), fill=BRASS, width=1)
        d.text((ax_x0 - 22, cy), label, font=font("Sans-Bold" if not is_mu else "Sans-Regular", 21), fill=INK, anchor="rm")
        bx_p, px_p = px(b_val), px(p_val)
        d.line((bx_p, cy, px_p, cy), fill=SLATE, width=5)
        d.ellipse((bx_p - 11, cy - 11, bx_p + 11, cy + 11), fill=PAPER, outline=OXBLOOD, width=4)
        d.ellipse((px_p - 12, cy - 12, px_p + 12, cy + 12), fill=EMERALD, outline=INK, width=2)
        d.text((ax_x1 + 14, cy), f"{_exact_pct(b_val)} → {_exact_pct(p_val)}", font=font("Sans-Bold", 19), fill=INK, anchor="lm")

    ly = y1 - 36
    d.ellipse((x0 + 46, ly - 9, x0 + 64, ly + 9), fill=PAPER, outline=OXBLOOD, width=4)
    d.text((x0 + 74, ly), "Baseline (draw: 1)", font=font("Sans-Bold", 19), fill=OXBLOOD, anchor="lm")
    d.ellipse((x0 + 300, ly - 9, x0 + 318, ly + 9), fill=EMERALD, outline=INK, width=2)
    d.text((x0 + 328, ly), "Candidate (tide_ledger.draw: 0 · +2 Coin & 3×/turn kept)", font=font("Sans-Bold", 19), fill=EMERALD, anchor="lm")
    d.text((x1 - 40, ly), "0% stalemates both arms", font=font("Sans-Bold", 19), fill=INK_MUTED, anchor="rm")
    return bg.convert("RGB")


def render_why_draw_not_refund(playmat: Path, record: dict) -> Image.Image:
    """Shot 06: Strict same-cohort (10001-10200) comparison of all four arms: baseline, refund->1, refund->0, draw->0."""
    fc_ref1 = _find_by_id(record["failedCandidates"], "failed-refund-1-10001-10200")
    fc_ref0 = _find_by_id(record["failedCandidates"], "failed-refund-0-10001-10200")
    val_draw0 = _find_by_id(record["additionalDrawSplits"], "draw-0-validation-10001-10200")

    r_base = val_draw0["baselineGuilds"]["smuggler"]["mean"]
    r_ref1 = fc_ref1["patchedGuilds"]["smuggler"]["mean"]
    r_ref0 = fc_ref0["patchedGuilds"]["smuggler"]["mean"]
    r_draw0 = val_draw0["patchedGuilds"]["smuggler"]["mean"]
    sm_draw0 = val_draw0["matchups"][0]["patchedWinRate"]

    c_ref1 = fc_ref1["currentGate"]["passedCount"]
    c_ref0 = fc_ref0["currentGate"]["passedCount"]
    c_draw0 = val_draw0["currentGate"]["passedCount"]

    bg, d, s = chart_house_frame(
        playmat,
        "Root-Cause Diagnosis · Same Cohort (Seeds 10001–10200)",
        "Why draw 1→0 is the better candidate (not refund)",
        "All 4 bars on identical seeds 10001–10200",
        "Same-seed comparison (1,200 games/arm): cutting refund fails badly either way; cutting draw keeps +2 Coin identity (still 7 of 8 here).",
    )
    x0, y0, x1, y1 = s

    d.text((x0 + 44, y0 + 26), "Smuggler win rate on the exact same 200 seeds (10001–10200) under the current 45–55% gate:",
           font=font("Sans-Bold", 23), fill=INK)

    ax0, ax1 = x0 + 380, x1 - 365
    ay0, ay1 = y0 + 114, y1 - 122
    px = lambda frac: int(ax0 + frac * (ax1 - ax0))

    d.rectangle((px(0.45), ay0, px(0.55), ay1), fill=EMERALD_SOFT)
    d.line((px(0.45), ay0, px(0.45), ay1), fill=EMERALD, width=2)
    d.line((px(0.55), ay0, px(0.55), ay1), fill=EMERALD, width=2)
    d.text((px(0.50), ay0 - 26), "45–55% TARGET", font=font("Sans-Bold", 18), fill=EMERALD, anchor="ma")

    for pct in (0, 25, 50, 75, 100):
        gx = px(pct / 100.0)
        d.line((gx, ay0, gx, ay1), fill=BRASS_DIM, width=1)
        d.text((gx, ay1 + 12), f"{pct}%", font=font("Sans-Bold", 19), fill=INK_MUTED, anchor="ma")

    bars = [
        ("Original baseline", "draw: 1 · refund: +2c", r_base, OXBLOOD, OXBLOOD_SOFT, "OFF-TARGET", "Runaway free refill loop"),
        ("coinRefund: 2 → 1", "draw: 1 kept", r_ref1, OXBLOOD, OXBLOOD_SOFT, f"{c_ref1} of 8 passed · Blocked", "Bonus draw still refills hand"),
        ("coinRefund: 2 → 0", "draw: 1 kept", r_ref0, OXBLOOD, OXBLOOD_SOFT, f"{c_ref0} of 8 passed · Blocked", "Economy collapses (over-nerf)"),
        ("draw: 1 → 0 (better)", "+2c refund & 3×/turn kept", r_draw0, AMBER, AMBER_SOFT, f"{c_draw0} of 8 passed · Gate failed", f"All 3 guilds in band; S–M {_exact_pct(sm_draw0)}"),
    ]
    step = (ay1 - ay0) // len(bars)
    for i, (title, sub, val, col, soft, tag, why) in enumerate(bars):
        cy = ay0 + int((i + 0.5) * step)
        d.text((x0 + 44, cy - 22), title, font=font("Serif-Bold", 28), fill=INK)
        d.text((x0 + 44, cy + 12), sub, font=font("Sans-Regular", 19), fill=INK_MUTED)
        bh = 44
        d.rectangle((ax0, cy - bh // 2, px(val), cy + bh // 2), fill=col, outline=INK, width=2)
        d.text((px(val) + 12, cy), _exact_pct(val), font=font("Sans-Bold", 24), fill=col, anchor="lm")
        draw_badge(d, ax1 + 18, cy - 30, tag, soft, col, border=col, sz=17, pad_x=12, pad_y=5)
        d.text((ax1 + 18, cy + 14), why, font=font("Sans-Bold" if i == 3 else "Sans-Regular", 18), fill=INK if i == 3 else INK_MUTED)

    d.line((x0 + 44, y1 - 74, x1 - 44, y1 - 74), fill=BRASS, width=1)
    d.text((x0 + 44, y1 - 50), "Better candidate, not a universal fix: draw 1→0 preserves +2 Coin identity; fresh 30401–30600 check follows separately.",
           font=font("Sans-Bold", 20), fill=INK_MUTED)
    return bg.convert("RGB")


def render_eve_approval_card(playmat: Path, harbor_record: dict) -> Image.Image:
    """Shot 07: Exact eve approval request + crystal-clear human vs automated test driver distinction."""
    prompt = str(harbor_record["prompt"])
    driver = str(harbor_record["driver"])
    decision = str(harbor_record["decision"]).upper()
    sess = str(harbor_record["sessionId"])[:16] + "…"
    rcpt = str(harbor_record["outcome"]["receipt"])[:16] + "…"
    ch = harbor_record["outcome"]["change"]
    tr = harbor_record["outcome"]["trial"]

    bg, d, s = chart_house_frame(
        playmat,
        "Approval Gate · Local eve Session",
        "eve paused before testing — who drove & approved?",
        f"Session {sess}",
        "No live game files changed · Receipt authorizes only this exact study digest, session, and single-field comparison.",
    )
    x0, y0, x1, y1 = s
    mid = (x0 + x1) // 2

    lbox = (x0 + 40, y0 + 34, mid - 18, y0 + 390)
    d.rectangle(lbox, fill=PAPER_ALT, outline=BRASS, width=2)
    d.rectangle((lbox[0], lbox[1], lbox[2], lbox[1] + 52), fill=OXBLOOD_DARK)
    d.text((lbox[0] + 22, lbox[1] + 13), "1 · ACTUAL EVE APPROVAL PROMPT", font=font("Sans-Bold", 21), fill=CREAM_TEXT)
    py = lbox[1] + 72
    for ln in prompt.splitlines():
        if ln.startswith("Study/Data Digest:"):
            ln = f"Digest: {ln.split(':', 1)[1].strip()[:24]}…"
        for wl in wrap_lines(d, ln, font("Sans-Bold" if ln.startswith("Edit:") else "Sans-Regular", 22), (lbox[2] - lbox[0]) - 44):
            d.text((lbox[0] + 22, py), wl, font=font("Sans-Bold" if ln.startswith("Edit:") else "Sans-Regular", 22),
                   fill=OXBLOOD if ln.startswith("Edit:") else INK)
            py += 34

    rbox = (mid + 18, y0 + 34, x1 - 40, y0 + 390)
    d.rectangle(rbox, fill=PAPER_ALT, outline=BRASS, width=2)
    d.rectangle((rbox[0], rbox[1], rbox[2], rbox[1] + 52), fill=SLATE)
    d.text((rbox[0] + 22, rbox[1] + 13), "2 · WHO SUPPLIED EDIT & APPROVAL?", font=font("Sans-Bold", 21), fill=CREAM_TEXT)
    draw_badge(d, rbox[0] + 22, rbox[1] + 74, f"DECISION: {decision} (CONTROLLED TEST)", EMERALD_SOFT, EMERALD, border=EMERALD, sz=20)
    d.text((rbox[0] + 22, rbox[1] + 132), "Driver in this recorded run:", font=font("Sans-Bold", 20), fill=INK_MUTED)
    d.text((rbox[0] + 22, rbox[1] + 162), driver, font=font("Serif-Bold", 32), fill=OXBLOOD)
    d.line((rbox[0] + 22, rbox[1] + 214, rbox[2] - 22, rbox[1] + 214), fill=BRASS, width=1)
    d.text((rbox[0] + 22, rbox[1] + 230), "Test driver supplied and approved this edit;", font=font("Sans-Bold", 21), fill=INK)
    d.text((rbox[0] + 22, rbox[1] + 264), "eve paused and ran the matched comparison.", font=font("Sans-Bold", 21), fill=EMERALD)
    d.text((rbox[0] + 22, rbox[1] + 302), "Designer workflow: human decides · Denied runs: 0 sims.", font=font("Sans-Regular", 20), fill=INK_MUTED)

    bbox = (x0 + 40, y0 + 424, x1 - 40, y1 - 36)
    d.rectangle(bbox, fill=(250, 244, 232, 255), outline=BRASS, width=2)
    d.rectangle((bbox[0], bbox[1], bbox[0] + 12, bbox[3]), fill=EMERALD)
    d.text((bbox[0] + 34, bbox[1] + 24), "EXACT SCOPED TRIAL AUTHORIZED", font=font("Sans-Bold", 19), fill=INK_MUTED)
    d.text((bbox[0] + 34, bbox[1] + 56), f"{ch['tunableId']}:  {ch['from']}  →  {ch['to']}    (+2 Coin refund & 3×/turn UNCHANGED)",
           font=font("Serif-Bold", 38), fill=INK)
    d.text((bbox[0] + 34, bbox[1] + 122),
           f"Reserved fresh seeds: {tr['startSeed']}–{tr['endSeed']} ({tr['sampleCountPerArm']:,} games/arm)  ·  Receipt: {rcpt}  ·  Live files: UNCHANGED",
           font=font("Sans-Bold", 21), fill=EMERALD)
    d.text((bbox[0] + 34, bbox[1] + 162),
           "Out-of-bounds edits (cost=0, 3 cards, wrong type, stale digest) are rejected before any prompt or trial.",
           font=font("Sans-Regular", 20), fill=INK_MUTED)
    return bg.convert("RGB")


def render_split_hand_compare(playmat: Path, base_settled: Path, cand_settled: Path) -> Image.Image:
    """Shot 09: Side-by-side matched Seed 10001 real settled hands (5 cards vs 4 cards)."""
    bg, d, s = chart_house_frame(
        playmat,
        "Matched Local Table Proof · Seed 10001 (One Illustrative Replay)",
        "Same two plays, same +2 Coin refund — one fewer free card",
        "Tide Ledger → Bribe Dockmaster",
        "Seed 10001 is one illustrative opening replay (Turn 1 ends 5 vs 1 card; Turn 2 drops +6 to +1 Cargo), not proof alone.",
    )
    x0, y0, x1, y1 = s

    def crop_hand(path: Path, box_w: int, box_h: int) -> Image.Image:
        im = Image.open(path).convert("RGB")
        iw, ih = im.size
        crop = im.crop((int(iw * 0.19), int(ih * 0.54), int(iw * 0.81), int(ih * 0.99)))
        fitted = ImageOps.contain(crop, (box_w, box_h), Image.Resampling.LANCZOS)
        canvas = Image.new("RGB", (box_w, box_h), (12, 26, 39))
        canvas.paste(fitted, ((box_w - fitted.width) // 2, (box_h - fitted.height) // 2))
        return canvas

    pw = (x1 - x0 - 110) // 2
    ph = 445
    left_im = crop_hand(base_settled, pw, ph)
    right_im = crop_hand(cand_settled, pw, ph)

    panels = [
        (x0 + 40, left_im, "ORIGINAL RULE (draw: 1)", "HAND: 5 CARDS  ·  2 COIN  ·  1 CARGO",
         "Tide Ledger + Bribe Dockmaster trigger a double refill.", OXBLOOD, OXBLOOD_SOFT),
        (x0 + 70 + pw, right_im, "REVISED RULE (draw: 0)", "HAND: 4 CARDS  ·  2 COIN  ·  1 CARGO",
         "+2 Coin refund stays intact · zero bonus ledger draw.", EMERALD, EMERALD_SOFT),
    ]
    for px0, im, hdr, stat, note, col, soft in panels:
        py0 = y0 + 28
        d.rectangle((px0, py0, px0 + pw, py0 + 54), fill=col)
        d.text((px0 + 22, py0 + 13), hdr, font=font("Sans-Bold", 24), fill=CREAM_TEXT)
        bg.paste(im, (px0, py0 + 54))
        d.rectangle((px0, py0 + 54, px0 + pw, py0 + 54 + ph), outline=col, width=3)
        sy = py0 + 54 + ph + 16
        d.rectangle((px0, sy, px0 + pw, y1 - 28), fill=soft, outline=col, width=2)
        d.text((px0 + 22, sy + 18), stat, font=font("Serif-Bold", 31), fill=col)
        d.text((px0 + 22, sy + 64), note, font=font("Sans-Bold", 21), fill=INK)

    return bg.convert("RGB")


def render_four_batch_honesty(playmat: Path, record: dict) -> Image.Image:
    """Shot 10: Show improvement AND the limit across all 4 matched 200-seed batches."""
    batches = record["primaryMatchedBatches"]
    bg, d, s = chart_house_frame(
        playmat,
        "Replication & Limits · Four Matched 200-Seed Batches",
        "One fresh pass vs. three earlier failed batches",
        "Current gate: every guild & matchup 45–55%",
        "Archived print PDF/CSV used the older gate (42–58% guild, 36–64% matchup). Under current 45–55%, baseline stays unchanged.",
    )
    x0, y0, x1, y1 = s

    d.text((x0 + 40, y0 + 26), "Same edit (tide_ledger.draw: 1 → 0) across 1,200 matched games/arm per batch. Red values miss 45–55%:",
           font=font("Sans-Bold", 22), fill=INK)

    cols = [
        ("Seeds", x0 + 44, "la"),
        ("Batch", x0 + 235, "la"),
        ("Smuggler", x0 + 580, "ra"),
        ("Merchant", x0 + 735, "ra"),
        ("Dockwarden", x0 + 910, "ra"),
        ("S–M", x0 + 1045, "ra"),
        ("S–D", x0 + 1175, "ra"),
        ("M–D", x0 + 1300, "ra"),
        ("Current Gate", x1 - 40, "ra"),
    ]
    hy = y0 + 80
    d.rectangle((x0 + 30, hy, x1 - 30, hy + 48), fill=OXBLOOD_DARK)
    for title, cx, anc in cols:
        d.text((cx, hy + 13), title, font=font("Sans-Bold", 20), fill=CREAM_TEXT, anchor=anc)

    prov_labels = {
        "draw-0-batch-20001-20200": "Archived print (recheck)",
        "draw-0-batch-30001-30200": "Prior eve slot 0 (recheck)",
        "draw-0-batch-30201-30400": "Prior eve slot 1 (recheck)",
        "draw-0-batch-30401-30600": "Fresh eve holdout (slot 2)",
    }

    def in_band(v: float) -> bool:
        return 0.45 <= v <= 0.55

    ry = hy + 58
    row_h = 104
    for b in batches:
        passed = bool(b["currentGate"]["passed"])
        fill = EMERALD_SOFT if passed else PAPER_ALT
        d.rectangle((x0 + 30, ry, x1 - 30, ry + row_h - 10), fill=fill, outline=EMERALD if passed else BRASS, width=2 if passed else 1)
        cy = ry + (row_h - 10) // 2
        seeds = f"{b['startSeed']}–{b['endSeed']}"
        d.text((x0 + 44, cy), seeds, font=font("Serif-Bold", 25), fill=INK, anchor="lm")
        d.text((x0 + 235, cy), prov_labels.get(b["id"], b["freshness"]), font=font("Sans-Bold" if passed else "Sans-Regular", 20),
               fill=EMERALD if passed else INK_MUTED, anchor="lm")

        pg = b["patchedGuilds"]
        ms = b["matchups"]
        vals = [
            (pg["smuggler"]["mean"], x0 + 580),
            (pg["merchant"]["mean"], x0 + 735),
            (pg["dockwarden"]["mean"], x0 + 910),
            (ms[0]["patchedWinRate"], x0 + 1045),
            (ms[1]["patchedWinRate"], x0 + 1175),
            (ms[2]["patchedWinRate"], x0 + 1300),
        ]
        for v, cx in vals:
            ok = in_band(v)
            d.text((cx, cy), _exact_pct(v), font=font("Sans-Bold", 22 if not ok else 20),
                   fill=EMERALD if (passed and ok) else (INK if ok else OXBLOOD), anchor="rm")

        pc = b["currentGate"]["passedCount"]
        tc = b["currentGate"]["totalChecks"]
        tag = f"{pc} of {tc} passed" + (" · PASS" if passed else " · FAIL")
        badge_w = int(d.textlength(tag, font=font("Sans-Bold", 19))) + 28
        draw_badge(d, x1 - 40 - badge_w, cy - 18, tag, EMERALD if passed else OXBLOOD, CREAM_TEXT, sz=19, pad_x=14, pad_y=6)
        ry += row_h

    vy = y1 - 134
    d.rectangle((x0 + 30, vy, x1 - 30, y1 - 24), fill=OXBLOOD_SOFT, outline=OXBLOOD, width=2)
    d.rectangle((x0 + 30, vy, x0 + 44, y1 - 24), fill=OXBLOOD)
    d.text((x0 + 64, vy + 18), "HOLD THE BASELINE: 1 fresh pass does not override 3 failed batches.", font=font("Serif-Bold", 31), fill=OXBLOOD)
    d.text((x0 + 64, vy + 62), "No live change · No new print export · Refund-only edits (76.5% / 23%) stay blocked.",
           font=font("Sans-Bold", 21), fill=INK)
    return bg.convert("RGB")


def render_portability_diagram(playmat: Path) -> Image.Image:
    """Shot 11: Any genre with win/loss can supply logs & tunables; simulation also needs an adapter."""
    bg, d, s = chart_house_frame(
        playmat,
        "Beyond Card Games · Workflow Portability & Honest Limits",
        "Win/loss travels across genres — simulation needs an adapter",
        "Same eve tools · No fake evaluators",
        "Naming a win condition alone does not create a simulator. Without an adapter, eve proposes an experiment without claiming a fix.",
    )
    x0, y0, x1, y1 = s
    mid = (x0 + x1) // 2

    lb = (x0 + 40, y0 + 36, mid - 20, y1 - 36)
    d.rectangle(lb, fill=PAPER_ALT, outline=BRASS, width=2)
    d.rectangle((lb[0], lb[1], lb[2], lb[1] + 62), fill=SLATE)
    d.text((lb[0] + 26, lb[1] + 17), "ANY GENRE · LOGS + TUNABLES ONLY", font=font("Sans-Bold", 23), fill=CREAM_TEXT)
    l_items = [
        ("1. Define win/loss (or time)", "Named side perspective + target band."),
        ("2. Supply versioned logs", "JSON rows with rules version & group (null ≠ 0)."),
        ("3. Bound the tunables", "Numeric settings with min / max / step limits."),
        ("4. What eve returns", "Measures gap & proposes a scoped experiment."),
    ]
    ly = lb[1] + 92
    for hdr, body in l_items:
        d.text((lb[0] + 28, ly), hdr, font=font("Serif-Bold", 29), fill=INK)
        ly += 38
        for wl in wrap_lines(d, body, font("Sans-Regular", 22), (lb[2] - lb[0]) - 56):
            d.text((lb[0] + 28, ly), wl, font=font("Sans-Regular", 22), fill=INK_MUTED)
            ly += 30
        ly += 20
    d.rectangle((lb[0] + 24, lb[3] - 118, lb[2] - 24, lb[3] - 24), fill=OXBLOOD_SOFT, outline=OXBLOOD, width=2)
    d.text((lb[0] + 42, lb[3] - 102), "OUTPUT: HYPOTHESIS-ONLY (trial: null)", font=font("Sans-Bold", 21), fill=OXBLOOD)
    d.text((lb[0] + 42, lb[3] - 66), "Synthetic example (marked observed): bastion-skirmish 18/24, 1 null → no fix claimed.", font=font("Sans-Regular", 18), fill=INK)

    rb = (mid + 20, y0 + 36, x1 - 40, y1 - 36)
    d.rectangle(rb, fill=PAPER_ALT, outline=EMERALD, width=2)
    d.rectangle((rb[0], rb[1], rb[2], rb[1] + 62), fill=EMERALD)
    d.text((rb[0] + 26, rb[1] + 17), "+ TRUSTED SIMULATOR ADAPTER", font=font("Sans-Bold", 23), fill=CREAM_TEXT)
    r_items = [
        ("1. Register trusted adapter", "Selected by game ID — never paths from logs."),
        ("2. Pause for approval", "Digest-bound approval authorizes one exact edit."),
        ("3. Run matched holdout", "Compare baseline vs edited rules on fresh seeds."),
        ("4. Gate & receipt", "Verify pass/fail; keep live game untouched."),
    ]
    ry = rb[1] + 92
    for hdr, body in r_items:
        d.text((rb[0] + 28, ry), hdr, font=font("Serif-Bold", 29), fill=INK)
        ry += 38
        for wl in wrap_lines(d, body, font("Sans-Regular", 22), (rb[2] - rb[0]) - 56):
            d.text((rb[0] + 28, ry), wl, font=font("Sans-Regular", 22), fill=INK_MUTED)
            ry += 30
        ry += 20
    d.rectangle((rb[0] + 24, rb[3] - 118, rb[2] - 24, rb[3] - 24), fill=EMERALD_SOFT, outline=EMERALD, width=2)
    d.text((rb[0] + 42, rb[3] - 102), "OUTPUT: MATCHED HOLDOUT VERIFICATION", font=font("Sans-Bold", 21), fill=EMERALD)
    d.text((rb[0] + 42, rb[3] - 66), "Verified adapters: Harbor Guild (cards), Arena Duel (win/loss), Trial Race (time).", font=font("Sans-Regular", 18), fill=INK)

    return bg.convert("RGB")


def render_pending_noncard_wireframe(playmat: Path) -> Image.Image:
    """Editorial-only wireframe used ONLY with --dry-run-cards --allow-pending-noncard before lab agent finishes."""
    bg, d, s = chart_house_frame(
        playmat,
        "Editorial Preview Slot · Not For Final Render",
        "Slot 12: Actual Non-Card Win/Loss Trial Receipt",
        "AWAITING LAB AGENT ARTIFACT",
        "Strict rule: final encode refuses to run without verified film-inputs/noncard-trial.json from the lab agent.",
    )
    x0, y0, x1, y1 = s
    box = (x0 + 120, y0 + 130, x1 - 120, y1 - 130)
    d.rectangle(box, fill=OXBLOOD_SOFT, outline=OXBLOOD, width=3)
    d.text(((x0 + x1) // 2, y0 + 210), "PENDING REAL NON-CARD WIN/LOSS RECEIPT", font=font("Serif-Bold", 44), fill=OXBLOOD, anchor="ma")
    d.text(((x0 + x1) // 2, y0 + 290), "Expected file: film-inputs/noncard-trial.json (actual matched eve rerun)", font=font("Sans-Bold", 26), fill=INK, anchor="ma")
    d.text(((x0 + x1) // 2, y0 + 350), "Will render via trial_receipt.py with real before/after win-rate, edit, seeds,", font=font("Sans-Regular", 24), fill=INK_MUTED, anchor="ma")
    d.text(((x0 + x1) // 2, y0 + 388), "automated test driver label, session ID, and digest receipt — zero fabricated data.", font=font("Sans-Regular", 24), fill=INK_MUTED, anchor="ma")
    return bg.convert("RGB")
