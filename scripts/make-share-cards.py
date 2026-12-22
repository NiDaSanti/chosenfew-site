#!/usr/bin/env python3
"""Draw the link preview cards and home-screen icons.

    python3 scripts/make-share-cards.py

Link cards are the large image shown when someone shares a page link: in
iMessage or WhatsApp on a phone or tablet, and on Facebook, LinkedIn, X,
Slack or email on the web. Each card is 1200x630 JPEG (the size every
platform supports) with the page's photo, title and the ministry's name.

Writes:
  public/img/share/<page>.jpg       one card per main page
  public/img/share/ministry-<slug>.jpg  one card per ministry (data/ministries.json)
  public/img/ui/icon-192.png, icon-512.png  home-screen icons (site.webmanifest)

Run again after changing a ministry's name, description or photo. Needs
Pillow, and macOS for the San Francisco font (falls back to Helvetica/Arial).
"""
import json
import sys
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFont, ImageOps
except ImportError:
    sys.exit("Pillow is required: pip3 install Pillow")

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
OUT = PUBLIC / "img" / "share"
LOGO = PUBLIC / "img" / "cr=w_833,h_500.webp"
W, H = 1200, 630
PAD = 72
FOOT = "501(c)(3) nonprofit  ·  Long Beach, CA"

PAGES = [
    ("home", "/img/Messenger_creation_AD00FF75-0F73-46BA-A970-A3.webp", "Outreach ministry",
     "Our Mission, Our Outreach, Our Community",
     "Restoring hope through counseling, discipleship, and practical community support.", 0.14),
    ("about", "/img/IMG_20260512_072106.webp", "About us",
     "Enhancing and restoring individuals and families",
     "Counseling, guidance and support for people in their hardest seasons.", 0.3),
    ("events", "/img/IMG_20260512_072106.webp", "Get involved",
     "Events & Outings",
     "Monthly giveaways, community events and retreats across Long Beach.", 0.33),
    ("gallery", "/img/IMG_20260310_223500.webp", "Our work",
     "Gallery",
     "Moments from our outreach, mentorship and community work.", 0.3),
    ("give", "/img/IMG_20260620_232030.webp", "Support",
     "Support Our Work",
     "Your gift helps us serve families and continue outreach in the community.", 0.32),
    ("contact", "/img/Messenger_creation_AD00FF75-0F73-46BA-A970-A3.webp", "Contact",
     "Connect With Us",
     "Need help, want prayer, or want to serve alongside us? We'd love to hear from you.", 0.14),
]


def font(weight, size):
    for path in ["/System/Library/Fonts/SFNS.ttf"]:
        try:
            f = ImageFont.truetype(path, size)
            f.set_variation_by_name(weight)
            return f
        except (OSError, ValueError):
            pass
    bold = weight in ("Bold", "Semibold", "Heavy")
    for path in ["/System/Library/Fonts/Supplemental/Arial Bold.ttf" if bold else "/System/Library/Fonts/Supplemental/Arial.ttf",
                 "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"]:
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            pass
    return ImageFont.load_default()


def spaced(draw, xy, text, fnt, fill, tracking):
    # Letter-spaced text for small uppercase labels.
    x, y = xy
    for ch in text:
        draw.text((x, y), ch, font=fnt, fill=fill)
        x += draw.textlength(ch, font=fnt) + tracking


def wrap(draw, text, fnt, width, max_lines):
    words, lines, line = text.split(), [], ""
    for word in words:
        test = f"{line} {word}".strip()
        if draw.textlength(test, font=fnt) <= width:
            line = test
        else:
            lines.append(line)
            line = word
    lines.append(line)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        while draw.textlength(lines[-1] + "…", font=fnt) > width:
            lines[-1] = lines[-1].rsplit(" ", 1)[0]
        lines[-1] += "…"
    return lines


def cover(photo, focus_y):
    image = ImageOps.exif_transpose(Image.open(photo)).convert("RGB")
    scale = max(W / image.width, H / image.height)
    image = image.resize((round(image.width * scale), round(image.height * scale)), Image.LANCZOS)
    x = (image.width - W) // 2
    y = round((image.height - H) * focus_y)
    return image.crop((x, y, x + W, y + H))


def shade():
    # Deep purple on the left fading to clear on the right, like the site hero.
    mask = Image.new("L", (W, 1))
    for x in range(W):
        t = x / W
        alpha = 242 if t < 0.36 else max(30, round(242 - (t - 0.36) / 0.64 * 212))
        mask.putpixel((x, 0), alpha)
    mask = mask.resize((W, H))
    return Image.new("RGB", (W, H), (16, 8, 34)), mask


def logo_disc(size):
    logo = Image.open(LOGO).convert("RGB")
    side = min(logo.size)
    left = (logo.width - side) // 2
    top = (logo.height - side) // 2
    logo = logo.crop((left, top, left + side, top + side)).resize((size, size), Image.LANCZOS)
    mask = Image.new("L", (size * 4, size * 4), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size * 4 - 1, size * 4 - 1), fill=255)
    return logo, mask.resize((size, size), Image.LANCZOS)


def card(photo, eyebrow, title, subtitle, focus_y, out):
    image = cover(PUBLIC / photo.lstrip("/"), focus_y)
    color, mask = shade()
    image.paste(color, (0, 0), mask)
    draw = ImageDraw.Draw(image)
    text_w = 700

    disc, disc_mask = logo_disc(64)
    draw.ellipse((PAD - 3, PAD - 3, PAD + 67, PAD + 67), fill=(255, 255, 255))
    image.paste(disc, (PAD, PAD), disc_mask)
    draw.text((PAD + 86, PAD + 8), "Chosen Few", font=font("Bold", 30), fill=(255, 255, 255))
    spaced(draw, (PAD + 87, PAD + 44), "OUTREACH MINISTRIES", font("Semibold", 14), (201, 188, 236), 2.2)

    title_font = font("Bold", 64 if len(title) < 34 else 56)
    lines = wrap(draw, title, title_font, text_w, 3)
    sub_font = font("Regular", 26)
    sub_lines = wrap(draw, subtitle, sub_font, 620, 2)
    line_h = round(title_font.size * 1.08)
    block_h = 36 + len(lines) * line_h + 22 + len(sub_lines) * 36
    y = (H - block_h) // 2 + 34

    spaced(draw, (PAD, y), eyebrow.upper(), font("Semibold", 17), (196, 181, 253), 2.6)
    y += 36
    for line in lines:
        draw.text((PAD, y), line, font=title_font, fill=(255, 255, 255))
        y += line_h
    y += 22
    for line in sub_lines:
        draw.text((PAD, y), line, font=sub_font, fill=(226, 218, 243))
        y += 36

    draw.text((PAD, H - PAD - 18), FOOT, font=font("Medium", 18), fill=(201, 188, 236))
    image.save(out, "JPEG", quality=84, optimize=True, progressive=True)
    print(f"{out.relative_to(ROOT)}  {out.stat().st_size // 1024} KB")


def icons():
    for size in (192, 512):
        disc, mask = logo_disc(size)
        icon = Image.new("RGB", (size, size), (255, 255, 255))
        icon.paste(disc, (0, 0), mask)
        out = PUBLIC / "img" / "ui" / f"icon-{size}.png"
        icon.save(out, "PNG", optimize=True)
        print(f"{out.relative_to(ROOT)}  {out.stat().st_size // 1024} KB")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for key, photo, eyebrow, title, subtitle, focus in PAGES:
        card(photo, eyebrow, title, subtitle, focus, OUT / f"{key}.jpg")
    ministries = json.loads((ROOT / "data" / "ministries.json").read_text(encoding="utf-8"))
    for m in ministries:
        card(m["image"], "Ministry", m["name"], m.get("description", ""), 0.32, OUT / f"ministry-{m['slug']}.jpg")
    icons()


if __name__ == "__main__":
    main()
