#!/usr/bin/env python3
"""Regenerate ArcEscrow brand PNGs in the cinematic-gradient design.

Ocean Solitude palette: #EAF3F5 #78B0BE #244A73 #07111F.
Mark: arc stroke p2, end dots p1, top dot p2. Wordmark: Arc ink + Escrow p2.
Display serif (Cormorant Garamond) + Manrope when available, else Liberation
Serif / DejaVu Sans fallbacks.

Usage: python3 scripts/generate-brand-assets.py
Requires: Pillow. PNGs are binary, so they cannot travel through the
text-only GitHub snapshot push; run this locally and commit/upload the
results through a binary-capable route, or serve via api/*.js base64 routes
(api/icon.js, api/email-logo.js, api/og.js).
"""
import math
import os

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.join(os.path.dirname(__file__), "..")
P1 = (234, 243, 245)
P2 = (120, 176, 190)
P3 = (36, 74, 115)
P4 = (7, 17, 31)

FONT_CANDIDATES = {
    "serif": ["CormorantGaramond-SemiBold.ttf",
              "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf"],
    "serif_i": ["CormorantGaramond-SemiBoldItalic.ttf",
                "/usr/share/fonts/truetype/liberation/LiberationSerif-BoldItalic.ttf"],
    "sans": ["Manrope-ExtraBold.ttf",
             "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"],
    "sans_r": ["Manrope-Regular.ttf",
               "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"],
}


def font(kind, size):
    for path in FONT_CANDIDATES[kind]:
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default()


def gradient(w, h):
    """Ocean Solitude silk-ish gradient: p3 glow top-left into p4."""
    small = Image.new("RGB", (64, 64))
    px = small.load()
    for y in range(64):
        for x in range(64):
            d1 = math.hypot(x - 10, y - 6) / 70
            d2 = math.hypot(x - 58, y - 20) / 70
            t = min(1.0, d1 * 0.85)
            base = tuple(int(P3[i] + (P4[i] - P3[i]) * t) for i in range(3))
            glow = max(0.0, 1 - d2) ** 2 * 0.35
            px[x, y] = tuple(min(255, int(base[i] + (P2[i] - base[i]) * glow))
                              for i in range(3))
    return small.resize((w, h), Image.BICUBIC).filter(ImageFilter.GaussianBlur(2))


def draw_mark(d, cx, cy, scale, end=P1, arc=P2, top=P2):
    """Arc mark centred at cx,cy; scale = half-width in px."""
    pts = []
    for i in range(41):
        t = i / 40
        x = cx - scale + 2 * scale * t
        y = cy + scale * 0.38 - math.sin(math.pi * t) * scale * 0.78
        pts.append((x, y))
    d.line(pts, fill=arc, width=max(3, int(scale * 0.20)), joint="curve")
    r = max(3, int(scale * 0.26))
    for (x, y), c in [(pts[0], end), (pts[-1], end),
                      ((cx, cy + scale * 0.38 - scale * 0.78), top)]:
        d.ellipse([x - r, y - r, x + r, y + r], fill=c)


def wordmark(d, x, y, size, arc_color=P1, escrow_color=P2):
    f = font("sans", size)
    d.text((x, y), "Arc", font=f, fill=arc_color)
    d.text((x + d.textlength("Arc", font=f), y), "Escrow", font=f, fill=escrow_color)
    return d.textlength("ArcEscrow", font=f)


def save(im, rel):
    path = os.path.normpath(os.path.join(ROOT, rel))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path)
    print("wrote", rel, im.size)


def tile(size, rel, rounded=True):
    im = gradient(size, size).convert("RGBA")
    if rounded:
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).rounded_rectangle(
            [0, 0, size - 1, size - 1], radius=int(size * 0.22), fill=255)
        out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        out.paste(im, (0, 0), mask)
        im = out
    draw_mark(ImageDraw.Draw(im), size / 2, size / 2, size * 0.30)
    save(im, rel)


def email_logo(rel):
    # Transparent, for white email bodies: dark Arc, p3 Escrow, p3 end dots.
    im = Image.new("RGBA", (660, 160), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    draw_mark(d, 62, 78, 46, end=P3, arc=P2, top=P2)
    wordmark(d, 132, 48, 62, arc_color=P4, escrow_color=P3)
    save(im, rel)


def banner():
    im = gradient(1500, 500)
    d = ImageDraw.Draw(im)
    draw_mark(d, 612, 196, 40)
    w = wordmark(d, 672, 168, 56)
    sub = "Turn any deal into a link you can send."
    f = font("sans_r", 27)
    d.text(((1500 - d.textlength(sub, font=f)) / 2, 268), sub, font=f, fill=P1)
    d.line([690, 330, 810, 330], fill=P2, width=3)
    save(im, "brand/arcescrow-x-banner-1500x500.png")


def social(rel, kicker, lines, sub):
    im = gradient(1600, 900)
    d = ImageDraw.Draw(im)
    draw_mark(d, 150, 118, 34)
    wordmark(d, 202, 92, 42)
    d.text((110, 300), kicker, font=font("sans", 24), fill=P2)
    y = 350
    for line in lines:
        d.text((108, y), line, font=font("serif", 92), fill=P1)
        y += 108
    d.text((110, y + 24), sub, font=font("sans_r", 30), fill=(200, 216, 224))
    d.text((110, 812), "arcescrow.xyz", font=font("sans", 26), fill=P2)
    save(im, rel)


def demo_frame(rel, title, body, step):
    im = gradient(1200, 675)
    d = ImageDraw.Draw(im)
    draw_mark(d, 116, 96, 30)
    wordmark(d, 162, 74, 36)
    d.text((90, 210), f"SCENE {step} / 7", font=font("sans", 22), fill=P2)
    y = 262
    words, line = title.split(), ""
    for word in words + [""]:
        if d.textlength(line + word, font=font("serif", 64)) > 980 and line:
            d.text((88, y), line.strip(), font=font("serif", 64), fill=P1)
            y += 78
            line = ""
        line += word + " "
    d.text((90, y + 16), body, font=font("sans_r", 28), fill=(200, 216, 224))
    save(im, rel)


def og_preview():
    im = gradient(1200, 630)
    d = ImageDraw.Draw(im)
    draw_mark(d, 104, 92, 34)
    wordmark(d, 154, 66, 40)
    d.text((72, 176), "O N E   L I N K ,   O N E   E S C R O W",
           font=font("sans", 19), fill=P2)
    fh, fhi = font("serif", 84), font("serif_i", 84)
    x = 70
    for text, f, c in [("Turn ", fh, P1), ("any", fhi, P2), (" deal", fh, P1)]:
        d.text((x, 214), text, font=f, fill=c)
        x += d.textlength(text, font=f)
    d.text((70, 308), "into a link you can", font=fh, fill=P1)
    d.text((70, 402), "send in one message.", font=fh, fill=P1)
    d.text((72, 516), "Seller shares it. Buyer funds it. Settled on Arc.",
           font=font("sans_r", 25), fill=(200, 216, 224))
    d.rounded_rectangle([70, 554, 268, 604], radius=25, fill=P1)
    fp = font("sans", 22)
    d.text((70 + (198 - d.textlength("arcescrow.xyz", font=fp)) / 2, 566),
           "arcescrow.xyz", font=fp, fill=P4)
    save(im, "public/og-preview.png")


def main():
    tile(512, "brand/arcescrow-logo-dark-512.png")
    tile(400, "brand/arcescrow-x-avatar-400.png", rounded=False)
    tile(180, "/tmp/arcescrow-apple-touch-icon.png")
    # Transparent mark (dark-background use: p1 end dots).
    im = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    draw_mark(ImageDraw.Draw(im), 256, 256, 160)
    save(im, "brand/arcescrow-mark-transparent-512.png")
    email_logo("brand/arcescrow-email-logo-660x160.png")
    email_logo("public/arcescrow-email-logo.png")
    email_logo("/tmp/arcescrow-email-logo.png")
    banner()
    social("brand/social/post-1-whats-new.png", "PRODUCT UPDATE",
           ["A new look, and a", "handful of real fixes."],
           "Cinematic gradients, pill navigation, branded verification emails.")
    social("brand/social/post-2-new-look.png", "ONE LINK, ONE ESCROW",
           ["Turn any deal into", "a link you can send", "in one message."],
           "The new ArcEscrow.")
    social("brand/social/post-3-branded-email.png", "VERIFICATION",
           ["Sign-in emails", "now look like us."],
           "Email login codes carry the ArcEscrow mark.")
    scenes = [
        ("Trust is the missing layer in p2p payments",
         "ArcEscrow adds programmable settlement to buyer-seller deals on Arc."),
        ("Seller creates the payment link",
         "Deal details are bundled into a buyer-ready link."),
        ("Buyer opens the link and reviews the deal",
         "The app preloads the seller and amount before escrow creation."),
        ("Buyer approves USDC and funds escrow",
         "The contract receives funds only after allowance is granted."),
        ("Funds stay locked until settlement",
         "Escrow records remain visible and inspectable onchain."),
        ("Release to seller or refund buyer",
         "The escrow lifecycle completes through contract actions."),
        ("Programmable trust for digital payments on Arc",
         "ArcEscrow is built for safer peer-to-peer settlement with USDC."),
    ]
    for i, (title, body) in enumerate(scenes, 1):
        demo_frame(f"public/demo-frames/slide-0{i}.png", title, body, i)
    og_preview()


if __name__ == "__main__":
    main()
