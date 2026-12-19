"""Build the 1200x630 link-preview cover used by the Open Graph tags.

Everything comes from files already in the repo: the supplied transparent logo
mark, the wordmark lifted out of the banner card (luminance to alpha, so it
keeps Anton's exact letterforms on a transparent background), and a real
dashboard screenshot.

The address line is deliberately NOT baked in: the server draws the host it is
being served on at request time. So this script also writes the blank base
image, a glyph sheet for that line, and the metrics the server needs.

Run: python3 scripts/og-cover.py <dashboard-screenshot> [out.png]
"""
from PIL import Image, ImageDraw, ImageFilter, ImageFont
import json
import sys

OUT = sys.argv[2] if len(sys.argv) > 2 else 'src/web/public/img/og-cover.png'
BASE = 'src/web/public/img/og-banner-base.png'
GLYPHS = 'src/web/public/img/og-glyphs.png'
METRICS = 'src/web/public/img/og-banner.json'
SHOT = sys.argv[1] if len(sys.argv) > 1 else '/downloads/onyx-lang3/overview-ar.png'
BANNER = 'src/web/public/img/card-banner.png'
MARK = 'src/web/public/img/mark-512.png'
ARABIC = '/usr/share/fonts/truetype/noto/NotoKufiArabic-ExtraBold.ttf'
LATIN = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'

W, H = 1200, 630
canvas = Image.new('RGB', (W, H), '#05070e')
draw = ImageDraw.Draw(canvas)

top, bottom = (5, 7, 14), (9, 18, 34)
for y in range(H):
    k = y / (H - 1)
    draw.line([(0, y), (W, y)], fill=tuple(int(top[i] + (bottom[i] - top[i]) * k) for i in range(3)))

glow = Image.new('L', (W, H), 0)
ImageDraw.Draw(glow).ellipse((520, 20, 1340, 640), fill=95)
glow = glow.filter(ImageFilter.GaussianBlur(120))
canvas.paste(Image.new('RGB', (W, H), (22, 58, 118)), (0, 0), glow)


def lift(box, tint=(255, 255, 255)):
    """Banner crop -> RGBA text on transparent, using brightness as alpha."""
    src = Image.open(BANNER).convert('L').crop(box)
    alpha = src.point(lambda v: 0 if v < 95 else min(255, int((v - 95) * 255 / 120)))
    out = Image.new('RGBA', src.size, tint + (0,))
    out.putalpha(alpha)
    return out


# wordmark and tagline out of the banner card (Anton stays untouched)
word = lift((318, 100, 752, 172))
word = word.resize((292, int(word.height * 292 / word.width)), Image.LANCZOS)
tag = lift((320, 180, 800, 220), (199, 214, 239))
tag = tag.resize((264, int(tag.height * 264 / tag.width)), Image.LANCZOS)

mark = Image.open(MARK).convert('RGBA')
mark_h = 116
mark = mark.resize((int(mark.width * mark_h / mark.height), mark_h), Image.LANCZOS)

# the real dashboard, rounded, framed, with a shadow
shot = Image.open(SHOT).convert('RGB')
shot_h = 430
shot = shot.resize((int(shot.width * shot_h / shot.height), shot_h), Image.LANCZOS)
radius = 14
mask = Image.new('L', shot.size, 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, shot.width - 1, shot.height - 1), radius, fill=255)
shot_x = W - shot.width - 44
shot_y = (H - shot_h) // 2

shadow = Image.new('L', (W, H), 0)
ImageDraw.Draw(shadow).rounded_rectangle(
    (shot_x + 4, shot_y + 12, shot_x + shot.width + 4, shot_y + shot.height + 12), radius, fill=115
)
shadow = shadow.filter(ImageFilter.GaussianBlur(24))
canvas.paste(Image.new('RGB', (W, H), (0, 0, 0)), (0, 0), shadow)
canvas.paste(shot, (shot_x, shot_y), mask)
ImageDraw.Draw(canvas).rounded_rectangle(
    (shot_x, shot_y, shot_x + shot.width - 1, shot_y + shot.height - 1), radius, outline=(52, 84, 140), width=2
)

# left column
left_x = 58
ar_font = ImageFont.truetype(ARABIC, 27)
ar_text = 'حماية سيرفرات ديسكورد'
dom_font = ImageFont.truetype(LATIN, 20)
gap = 26
block_h = mark.height + gap + word.height + 16 + tag.height + 32 + 48 + 30
y = (H - block_h) // 2

canvas.paste(mark, (left_x, y), mark)
y += mark.height + gap
canvas.paste(word, (left_x, y), word)
y += word.height + 16
canvas.paste(tag, (left_x, y), tag)
y += tag.height + 32
draw.text((left_x + 2, y), ar_text, font=ar_font, fill=(147, 180, 232), direction='rtl', language='ar')
y += 48
# where the address line goes; the server draws the host there, we only save where
dom_x, dom_y = left_x + 2, y
dom_color = (100, 116, 139)

canvas.save(OUT, 'PNG', optimize=True)
canvas.save(BASE, 'PNG', optimize=True)

# glyph sheet: every character a host can contain, rendered once at the same
# size and colour-free, so the server can compose any address without a font.
CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789.-:_ABCDEFGHIJKLMNOPQRSTUVWXYZ'
ascent, descent = dom_font.getmetrics()
cell_h = ascent + descent + 2
glyphs = {}
x = 0
for ch in CHARS:
    x0, y0, x1, y1 = dom_font.getbbox(ch)
    w, h = max(1, x1 - x0), max(1, y1 - y0)
    glyphs[ch] = {'x': x, 'w': w, 'h': h, 'ox': x0, 'oy': y0, 'adv': dom_font.getlength(ch)}
    x += w + 1
sheet = Image.new('RGBA', (x, cell_h), (0, 0, 0, 0))
sdraw = ImageDraw.Draw(sheet)
for ch, g in glyphs.items():
    # draw at the glyph's own bounding box so the mask is tight
    sdraw.text((g['x'] - g['ox'], -g['oy']), ch, font=dom_font, fill=(255, 255, 255, 255))
sheet.save(GLYPHS, 'PNG', optimize=True)

with open(METRICS, 'w', encoding='utf-8') as fh:
    json.dump({
        'font': 'DejaVuSans.ttf',
        'size': 20,
        'x': dom_x,
        'y': dom_y,
        'color': list(dom_color),
        'maxWidth': 430,
        'sheetHeight': cell_h,
        'glyphs': glyphs,
    }, fh, ensure_ascii=False, sort_keys=True, indent=1)

print(OUT, canvas.size)
print(BASE, 'base without the address line')
print(GLYPHS, sheet.size, 'glyph sheet')
print(METRICS, len(glyphs), 'glyphs')
