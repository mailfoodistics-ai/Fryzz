"""Draws the FRYZ app icon: a red carton of french fries with the FRYZ wordmark.

Run: python scripts/make-icons.py
Writes assets/icon.png, android-icon-foreground.png, android-icon-background.png,
splash-icon.png and favicon.png.
"""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os

S = 1024
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(HERE, 'assets')
FONT_BOLD = 'C:/Windows/Fonts/ariblk.ttf'
FONT_ALT = 'C:/Windows/Fonts/impact.ttf'

RED_TOP = (232, 58, 46)
RED_BOTTOM = (158, 20, 16)
RED_BAND = (255, 90, 68)
GOLD_TOP = (255, 219, 128)
GOLD_BOTTOM = (238, 160, 40)
YELLOW = (255, 200, 61)


def vertical_gradient(width, height, top, bottom):
    img = Image.new('RGB', (1, height), top)
    for y in range(height):
        t = y / max(1, height - 1)
        img.putpixel((0, y), tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)))
    return img.resize((width, height))


def background():
    # Soft radial light in the middle, deep charcoal at the edges.
    img = Image.new('RGB', (S, S), (16, 18, 20))
    glow = Image.new('L', (S, S), 0)
    d = ImageDraw.Draw(glow)
    d.ellipse((60, 40, S - 60, S - 40), fill=90)
    glow = glow.filter(ImageFilter.GaussianBlur(180))
    lit = Image.new('RGB', (S, S), (46, 50, 55))
    img = Image.composite(lit, img, glow)
    return img.convert('RGBA')


def fry(length, width, angle, top_color, bottom_color):
    stick = Image.new('RGBA', (width, length), (0, 0, 0, 0))
    grad = vertical_gradient(width, length, top_color, bottom_color).convert('RGBA')
    mask = Image.new('L', (width, length), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, width - 1, length - 1), radius=width // 2 - 2, fill=255)
    stick.paste(grad, (0, 0), mask)
    # Thin warm edge for depth.
    ImageDraw.Draw(stick).rounded_rectangle((0, 0, width - 1, length - 1), radius=width // 2 - 2, outline=(196, 120, 24, 130), width=3)
    return stick.rotate(angle, expand=True, resample=Image.BICUBIC)


def sparkle(draw, cx, cy, r, color):
    draw.polygon([(cx, cy - r), (cx + r * 0.22, cy - r * 0.22), (cx + r, cy), (cx + r * 0.22, cy + r * 0.22),
                  (cx, cy + r), (cx - r * 0.22, cy + r * 0.22), (cx - r, cy), (cx - r * 0.22, cy - r * 0.22)], fill=color)


def font(size):
    for path in (FONT_BOLD, FONT_ALT, 'C:/Windows/Fonts/arialbd.ttf'):
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def fries_art() -> Image.Image:
    """Red carton with fries and the FRYZ wordmark, transparent 1024 canvas."""
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))

    # Warm glow behind the carton.
    glow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(glow).ellipse((180, 340, 844, 900), fill=(255, 170, 60, 55))
    img.alpha_composite(glow.filter(ImageFilter.GaussianBlur(70)))

    # Ground shadow.
    shadow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).ellipse((250, 878, 774, 962), fill=(0, 0, 0, 130))
    img.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(26)))

    # Fries, back row first.
    sticks = [
        (352, 356, 58, 380, -14),
        (430, 316, 60, 424, -7),
        (508, 292, 60, 450, 0),
        (588, 322, 60, 420, 8),
        (664, 366, 56, 376, 16),
        (394, 392, 54, 344, 13),
        (628, 386, 54, 348, -13),
        (470, 372, 54, 356, -17),
        (552, 360, 54, 364, 18),
    ]
    for x, y, w, h, angle in sticks:
        art = fry(h, w, angle, GOLD_TOP, GOLD_BOTTOM)
        img.alpha_composite(art, (x, y))

    # Carton body (slight taper).
    top_l, top_r = 236, 788
    bot_l, bot_r = 300, 724
    body_mask = Image.new('L', (S, S), 0)
    ImageDraw.Draw(body_mask).polygon([(top_l, 612), (top_r, 612), (bot_r, 906), (bot_l, 906)], fill=255)
    body_mask = body_mask.filter(ImageFilter.GaussianBlur(1))
    body = vertical_gradient(S, S, RED_TOP, RED_BOTTOM).convert('RGBA')
    img.paste(body, (0, 0), body_mask)

    # Glossy left highlight, kept inside the carton.
    gloss = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(gloss).polygon([(258, 620), (352, 620), (372, 900), (292, 900)], fill=(255, 255, 255, 40))
    gloss = gloss.filter(ImageFilter.GaussianBlur(18))
    img.alpha_composite(Image.composite(gloss, Image.new('RGBA', (S, S), (0, 0, 0, 0)), body_mask))

    # Top band of the carton.
    band = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(band).polygon([(top_l, 596), (top_r, 596), (top_r - 6, 650), (top_l + 6, 650)], fill=RED_BAND)
    img.alpha_composite(band.filter(ImageFilter.GaussianBlur(1)))
    ImageDraw.Draw(img).polygon([(top_l, 596), (top_r, 596), (top_r - 2, 614), (top_l + 2, 614)], fill=(255, 116, 96, 130))

    # Wordmark.
    draw = ImageDraw.Draw(img)
    text = 'FRYZ'
    fnt = font(134)
    bbox = draw.textbbox((0, 0), text, font=fnt)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx = (S - tw) // 2 - bbox[0]
    ty = 712 - th // 2 - bbox[1]
    draw.text((tx + 5, ty + 7), text, font=fnt, fill=(84, 6, 4, 170))
    draw.text((tx, ty), text, font=fnt, fill=(255, 255, 255))

    # Yellow curved underline.
    draw.arc((S // 2 - 132, 800, S // 2 + 132, 852), start=18, end=162, fill=YELLOW, width=14)

    # Accent sparkles.
    sparkle(draw, 258, 300, 34, YELLOW)
    sparkle(draw, 786, 372, 26, YELLOW)
    sparkle(draw, 812, 262, 18, (255, 236, 170))

    return img


def write(path, image):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    image.save(path, 'PNG')
    print('wrote', path, image.size)


def main():
    source = os.path.join(HERE, 'scripts', 'icon-source.jpg')
    if os.path.exists(source):
        base = Image.open(source).convert('RGB').resize((S, S), Image.LANCZOS)
        corner = base.getpixel((6, 6))
        print('background', corner)
        icon = base
        write(os.path.join(ASSETS, 'icon.png'), icon)

        fg = Image.new('RGB', (S, S), corner)
        art = base.copy()
        art.thumbnail((int(S * 0.78), int(S * 0.78)), Image.LANCZOS)
        fg.paste(art, ((S - art.width) // 2, (S - art.height) // 2))
        write(os.path.join(ASSETS, 'android-icon-foreground.png'), fg)
        write(os.path.join(ASSETS, 'android-icon-background.png'), Image.new('RGB', (S, S), corner))
        write(os.path.join(ASSETS, 'icon-monochrome.png'), Image.new('RGBA', (S, S), (0, 0, 0, 0)))
        write(os.path.join(ASSETS, 'splash-icon.png'), base.resize((640, 640), Image.LANCZOS))
        write(os.path.join(ASSETS, 'favicon.png'), base.resize((48, 48), Image.LANCZOS))
        return

    art = fries_art()

    icon = background()
    icon.alpha_composite(art)
    write(os.path.join(ASSETS, 'icon.png'), icon.convert('RGB'))

    # Adaptive icon: art inside the safe zone, dark background layer.
    fg = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    scaled = art.copy()
    scaled.thumbnail((700, 700), Image.LANCZOS)
    fg.alpha_composite(scaled, ((S - scaled.width) // 2, (S - scaled.height) // 2))
    write(os.path.join(ASSETS, 'android-icon-foreground.png'), fg)
    write(os.path.join(ASSETS, 'android-icon-background.png'), Image.new('RGB', (S, S), (16, 18, 20)))
    write(os.path.join(ASSETS, 'icon-monochrome.png'), Image.new('RGBA', (S, S), (0, 0, 0, 0)))

    write(os.path.join(ASSETS, 'splash-icon.png'), art.copy().resize((512, 512), Image.LANCZOS))
    write(os.path.join(ASSETS, 'favicon.png'), icon.convert('RGB').resize((48, 48), Image.LANCZOS))


if __name__ == '__main__':
    main()
