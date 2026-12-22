#!/usr/bin/env python3
"""Make smaller copies of the site's photos so phones and thumbnails load fast.

    python3 scripts/optimize-images.py

For every .webp/.jpg/.png under public/img (except public/img/ui) it writes
resized WebP copies next to the original, e.g. photo-640.webp, and records them
in data/image-variants.json. Templates use that file to build srcset lists, so
the browser downloads the smallest copy that looks sharp on the visitor's
screen. Photos not processed yet still work; they just load full size.

Needs Pillow (pip3 install Pillow). Safe to run again: existing copies are
reused unless the original is newer.
"""
import json
import re
import sys
from pathlib import Path

try:
    from PIL import Image, ImageOps
except ImportError:
    sys.exit("Pillow is required: pip3 install Pillow")

ROOT = Path(__file__).resolve().parent.parent
IMG_DIR = ROOT / "public" / "img"
MANIFEST = ROOT / "data" / "image-variants.json"
WIDTHS = [320, 640, 1024, 1600]
QUALITY = 78
SKIP_DIRS = {"ui", "share"}  # icons and link cards are used at one size
VARIANT_RE = re.compile(r"-(\d+)$")


def is_variant(path):
    match = VARIANT_RE.search(path.stem)
    return bool(match) and int(match.group(1)) in WIDTHS


def public_url(path):
    return "/" + path.relative_to(ROOT / "public").as_posix()


def is_referenced(url, texts):
    return any(url in text for text in texts)


def main():
    # Only process photos the site actually uses (views and data files).
    texts = [p.read_text(encoding="utf-8") for p in (ROOT / "views").rglob("*.njk")]
    texts += [p.read_text(encoding="utf-8") for p in (ROOT / "data").glob("*.json") if p != MANIFEST]

    manifest = {}
    for path in sorted(IMG_DIR.rglob("*")):
        if path.suffix.lower() not in {".webp", ".jpg", ".jpeg", ".png"}:
            continue
        if SKIP_DIRS.intersection(path.relative_to(IMG_DIR).parts[:-1]) or is_variant(path):
            continue
        url = public_url(path)
        if not is_referenced(url, texts):
            continue

        with Image.open(path) as source:
            image = ImageOps.exif_transpose(source)
            width, height = image.size
            entries = []
            for target in WIDTHS:
                if target >= width * 0.9:
                    break
                out = path.with_name(f"{path.stem}-{target}.webp")
                if not out.exists() or out.stat().st_mtime < path.stat().st_mtime:
                    resized = image.convert("RGB").resize((target, round(height * target / width)), Image.LANCZOS)
                    resized.save(out, "WEBP", quality=QUALITY, method=6)
                entries.append({"src": public_url(out), "width": target})
            entries.append({"src": url, "width": width})
            manifest[url] = {"width": width, "height": height, "variants": entries}
            print(f"{url}: {', '.join(str(e['width']) for e in entries)}")

    MANIFEST.write_text(json.dumps(manifest, indent="\t") + "\n", encoding="utf-8")
    print(f"Wrote {MANIFEST.relative_to(ROOT)} ({len(manifest)} images)")


if __name__ == "__main__":
    main()
