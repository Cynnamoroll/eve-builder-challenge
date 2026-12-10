#!/usr/bin/env python3
"""PlaytestForge static release verifier (static checks only; no runtime safety claim)."""
import argparse, os, struct, sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

BAD_DIRS = {"api", "_api", "functions", "edge-functions", "server", ".vercel", ".netlify"}
BAD_EXTS = {".map", ".pt", ".pth", ".safetensors", ".ckpt", ".onnx", ".gguf", ".h5", ".pb", ".tflite", ".pkl", ".pem", ".key"}
BAD_NAMES = {".env", ".npmrc", ".netrc", "_worker.js", "server.js", "server.mjs", "server.cjs", "server.py", "wsgi.py", "asgi.py"}
IMG_EXTS, SKIP_SCHEMES = {".jpg", ".jpeg", ".png", ".webp", ".avif"}, {"mailto", "tel", "javascript", "data", "blob"}

class HtmlRefs(HTMLParser):
    def __init__(self):
        super().__init__(); self.refs, self.forms = [], []
    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "").strip() for k, v in attrs}
        if tag == "form": self.forms.append((a.get("action", ""), a.get("method", "").lower()))
        self.refs.extend((tag, k, a[k]) for k in ("src", "href", "poster") if a.get(k))

def mp4_faststart(path: Path, max_atoms: int = 64) -> bool:
    total, pos, moov = path.stat().st_size, 0, False
    with path.open("rb") as fh:
        for _ in range(max_atoms):
            fh.seek(pos)
            if pos + 8 > total or len(hdr := fh.read(8)) < 8: break
            sz, typ = struct.unpack(">I4s", hdr)
            if sz == 1:
                if len(ext := fh.read(8)) < 8 or (sz := struct.unpack(">Q", ext)[0]) < 16: return False
            elif sz == 0: sz = total - pos
            elif sz < 8: return False
            if pos + sz > total: return False
            if typ == b"moov": moov = True
            elif typ == b"mdat": return moov
            pos += sz
    return False

def resolve_static(root: Path, base: Path, upath: str):
    cand = (root / upath.lstrip("/")).resolve() if upath.startswith("/") else (base / upath).resolve()
    try: cand.relative_to(root)
    except ValueError: return None
    cands = (cand, cand / "index.html", cand.with_suffix(".html") if cand != root and not cand.suffix else None)
    return next((p for p in cands if p and p.is_file() and not p.is_symlink()), None)

def main() -> int:
    ap = argparse.ArgumentParser(description="PlaytestForge static release verifier.")
    ap.add_argument("out_dir", type=Path); ap.add_argument("--require-film", action="store_true"); args = ap.parse_args()
    if not args.out_dir.is_dir() or args.out_dir.is_symlink(): return print("error: target must be a real directory", file=sys.stderr) or 2
    root = args.out_dir.resolve()
    is_ext = lambda u, r: u.scheme.lower() in {"http", "https"} or r.startswith("//")
    is_api = lambda up: bool({"api", "_api"} & {s.lower() for s in Path(up).parts})
    bad, ext_js, api_h, miss_h, form_h, mp4s, posters, vtts, chaps = (set() for _ in range(9)); n_files = n_html = 0
    for dp, dirs, files in os.walk(root, followlinks=False):
        cur = Path(dp)
        bad.update((cur / d).relative_to(root).as_posix() + "/" for d in dirs if d.lower() in BAD_DIRS or (cur / d).is_symlink())
        dirs[:] = sorted(d for d in dirs if d.lower() not in BAD_DIRS and not (cur / d).is_symlink())
        for fn in sorted(files):
            p, low = cur / fn, fn.lower()
            rel, suf, stem = p.relative_to(root).as_posix(), Path(low).suffix, Path(low).stem
            n_files += 1
            if p.is_symlink() or low in BAD_NAMES or low.startswith(".env.") or low.endswith((".env", ".server.js", ".server.mjs", ".server.cjs")) or "server-bundle" in low or suf in BAD_EXTS:
                bad.add(rel); continue
            if suf == ".mp4": mp4s.add(rel)
            elif suf == ".vtt": vtts.add(rel)
            elif suf == ".json" and "chapter" in stem: chaps.add(rel)
            elif suf in IMG_EXTS and "poster" in stem: posters.add(rel)
            if suf not in {".html", ".htm"}: continue
            n_html += 1; hp = HtmlRefs(); hp.feed(p.read_text("utf-8", errors="replace")); hp.close()
            for tag, attr, raw in hp.refs:
                u = urlsplit(raw); ext = is_ext(u, raw)
                if tag == "script" and attr == "src" and ext: ext_js.add(rel)
                if ext or u.scheme.lower() in SKIP_SCHEMES or not (up := unquote(u.path)): continue
                if is_api(up): api_h.add(rel)
                tgt = resolve_static(root, cur, up)
                if tgt is None: miss_h.add(rel)
                elif tag == "video" and attr == "poster": posters.add(tgt.relative_to(root).as_posix())
            for act, mth in hp.forms:
                u = urlsplit(act); up = unquote(u.path)
                if mth == "post" or is_ext(u, act) or u.scheme.lower() == "javascript" or (up and (is_api(up) or resolve_static(root, cur, up) is None)): form_h.add(rel)
    f_miss = [k for k, v in (("mp4", mp4s), ("poster", posters), ("vtt", vtts), ("chapter_json", chaps)) if not v] if args.require_film else []
    bad_mp4 = sorted(r for r in mp4s if not mp4_faststart(root / r)) if args.require_film else []
    checks = [("forbidden", bad), ("api_html", api_h), ("missing_assets", miss_h), ("bad_forms", form_h), ("external_scripts", ext_js)] + ([("non_faststart_mp4", bad_mp4), ("missing_film_kinds", f_miss)] if args.require_film else [])
    print(f"files={n_files} html={n_html} film_assets=mp4:{len(mp4s)},poster:{len(posters)},vtt:{len(vtts)},chapter_json:{len(chaps)} film_check={'pending (--require-film not set)' if not args.require_film else ('fail' if (f_miss or bad_mp4) else 'ok')}")
    for k, v in checks: print(f"{k}={len(v)}" + (f" [{', '.join(sorted(v))}]" if v else ""))
    print("note=static audit only; does not claim runtime safety")
    return 1 if any(v for _, v in checks) else 0

if __name__ == "__main__": raise SystemExit(main())
