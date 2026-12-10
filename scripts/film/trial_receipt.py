from functools import lru_cache
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

TITLES = {
    "harbor-guild": "Harbor Guild",
    "harbor_guild": "Harbor Guild",
    "arena-duel": "Arena Duel",
    "arena_duel": "Arena Duel",
    "trial-race": "Trial Race",
    "trial_race": "Trial Race",
}


@lru_cache(maxsize=None)
def _font(style: str, size: int) -> ImageFont.FreeTypeFont:
    for p in Path("/usr/share/fonts").rglob(f"Liberation{style}.ttf"):
        return ImageFont.truetype(str(p), size)
    raise FileNotFoundError(f"Missing installed Liberation{style}.ttf")


def _num(v: object, label: str) -> float:
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise ValueError(f"Non-numeric {label}: {v!r}")
    return float(v)


def _fmt(v: float, unit: str, race: bool, signed: bool = False) -> str:
    u, s = unit.strip().lower(), "+" if signed else ""
    if "fraction" in u:
        num = f"{v * 100:{s}.2f}".rstrip("0").rstrip(".")
        return f"{num}{' pp' if signed else '%'}"
    if u in {"s", "sec", "second", "seconds", "race"} or (race and u not in {"ms", "%", "percent"}):
        return f"{v:{s}.2f}s"
    return f"{v / 1000:{s}.2f}s" if u == "ms" else (f"{v:{s}.1f}%" if u in {"%", "percent"} else f"{v:{s}.3g} {unit}")


def _short(v: object, n: int = 14) -> str:
    if isinstance(v, dict):
        v = v.get("digest") or v.get("id") or v.get("hash") or v.get("receiptId") or ""
    t = str(v or "").strip()
    return t if len(t) <= n else f"{t[:n]}…"


def compose_trial_receipt(result: dict, game: str | None, output: Path, header_kicker: str = "Recorded eve trial") -> Path:
    metric = result["profile"]["metric"]
    summary = result["summary"]
    outcome = result["outcome"]
    change = outcome["change"]
    trial = outcome["trial"]
    gid = str(result["profile"]["gameId"]).strip()
    if not gid:
        raise ValueError("Missing profile.gameId in trial receipt")
    if game is not None and gid.lower() != game.strip().lower():
        raise ValueError(f"Game mismatch: {gid!r} != {game!r}")
    decision = str(result["decision"]).strip()
    state = str(outcome["state"]).strip()
    rcpt = _short(outcome.get("receipt"), 16)
    sess = _short(result["sessionId"], 14)
    if decision.lower() not in {"approve", "approved"} or state.lower() not in {"validated", "failed"} or not rcpt or not sess:
        raise ValueError(f"Missing approval or receipt (decision={decision!r}, state={state!r})")

    unit = str(metric["unit"])
    race = "race" in gid.lower()
    before = _num(trial["before"], "before")
    after = _num(trial["after"], "after")
    mean = _num(summary["mean"], "mean")
    tgt = " – ".join(_fmt(float(v), unit, race) for v in metric["target"])
    title = TITLES.get(gid.lower(), gid.replace("-", " ").replace("_", " ").title())
    note = str(trial.get("note") or result.get("prompt") or "").strip()

    img = Image.new("RGB", (1920, 1080), "#151828")
    d = ImageDraw.Draw(img)
    d.rectangle((48, 44, 1872, 148), fill="#4A1D26")
    for y in range(48, 148, 6):
        d.line((48, y, 1872, y), fill="#582530", width=1)
    for box, fill, out, w in [
        ((48, 44, 1872, 1036), None, "#B8965A", 2),
        ((104, 198, 1832, 934), "#26131B", None, 1),
        ((96, 190, 1824, 926), "#EFE7D6", "#B8965A", 2),
        ((110, 204, 1810, 912), None, "#D2BC92", 1),
        ((1240, 360, 1764, 548), "#E6DCC7", "#C5A66D", 1),
    ]:
        d.rectangle(box, fill=fill, outline=out, width=w)
    for seg, col, w in [
        ((48, 148, 1872, 148), "#B8965A", 2),
        ((156, 326, 1764, 326), "#C5A66D", 2),
        ((156, 578, 1764, 578), "#C5A66D", 1),
        ((156, 704, 1764, 704), "#D8C7A6", 1),
    ]:
        d.line(seg, fill=col, width=w)

    for xy, txt, fnt, col, anc in [
        ((96, 76), header_kicker, _font("Serif-Bold", 36), "#F3ECDC", "la"),
        ((1824, 86), "Test driver supplied & approved edit · eve ran comparison", _font("Sans-Regular", 22), "#DEC99B", "ra"),
        ((156, 236), title, _font("Serif-Bold", 64), "#181A24", "la"),
        ((1764, 266), f"{gid}  ·  rules {result['profile']['rulesVersion']}  ·  {state.upper()}", _font("Sans-Bold", 20), "#6E2330", "ra"),
        ((156, 358), "BEFORE", _font("Sans-Bold", 20), "#6A6255", "la"),
        ((156, 392), _fmt(before, unit, race), _font("Serif-Bold", 96 if len(_fmt(before, unit, race)) > 5 else 112), "#3B3C46", "la"),
        ((156, 512), f"{round(before * int(trial['sampleCountPerArm']))} / {int(trial['sampleCountPerArm'])} wins" if ("fraction" in unit.lower() and gid.lower() != "harbor-guild") else "", _font("Sans-Bold", 22), "#5A544A", "la"),
        ((592, 420), "→", _font("Serif-Regular", 82), "#9F7D43", "la"),
        ((710, 358), "AFTER", _font("Sans-Bold", 20), "#6A6255", "la"),
        ((710, 392), _fmt(after, unit, race), _font("Serif-Bold", 96 if len(_fmt(after, unit, race)) > 5 else 112), "#181A24", "la"),
        ((710, 512), f"{round(after * int(trial['sampleCountPerArm']))} / {int(trial['sampleCountPerArm'])} wins" if ("fraction" in unit.lower() and gid.lower() != "harbor-guild") else "", _font("Sans-Bold", 22), "#181A24", "la"),
        ((1268, 380), f"DELTA  {_fmt(after - before, unit, race, True)}", _font("Sans-Bold", 22), "#6E2330", "la"),
        ((1268, 418), f"Metric: {metric['id']} ({unit})", _font("Sans-Regular", 20), "#1C1E28", "la"),
        ((1268, 454), f"Group: {metric['group']}", _font("Sans-Regular", 20), "#4B463D", "la"),
        ((1268, 490), f"Target: {tgt}", _font("Sans-Regular", 20), "#4B463D", "la"),
        ((156, 600), "EXACT FIELD CHANGE", _font("Sans-Bold", 19), "#6A6255", "la"),
        ((156, 630), f"{change['tunableId']}:  {change['from']}  →  {change['to']}", _font("Serif-Bold", 36), "#181A24", "la"),
        ((156, 728), f"Matched trials: {trial['sampleCountPerArm']} per rule  ·  Seeds {trial['startSeed']}–{trial['endSeed']}  ·  Summary: n={summary['sampleCount']}, missing {summary['missing']}, mean {_fmt(mean, unit, race)}, source {summary['source']}", _font("Sans-Regular", 20), "#2E2D2A", "la"),
        ((156, 766), f"Driver: {result['driver']}  ·  Session: {sess}  ·  Receipt: {rcpt}  ·  Decision: {decision}", _font("Sans-Regular", 20), "#5A544A", "la"),
        ((156, 806), note if len(note) <= 190 else f"{note[:189]}…", _font("Sans-Regular", 18), "#6A6255", "la"),
        ((96, 968), "Actual local eve session · Simulated (not human playtest) · No live game file changed", _font("Serif-Regular", 23), "#E6DAC3", "la"),
        ((1824, 972), f"session {sess}  ·  receipt {rcpt}", _font("Sans-Regular", 20), "#B8965A", "ra"),
    ]:
        if txt:
            d.text(xy, txt, font=fnt, fill=col, anchor=anc)

    out = Path(output)
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out)
    return out
