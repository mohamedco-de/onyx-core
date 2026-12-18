"""Turn the supplied JPEG logo into transparent PNGs for the dashboard."""
from PIL import Image, ImageFilter
import numpy as np
from collections import deque
import sys

SRC = sys.argv[1] if len(sys.argv) > 1 else '/downloads/226387-5511cc5b-b55cbaff.jpg'
OUT = 'src/web/public/img'

im = Image.open(SRC).convert('RGB')
a = np.asarray(im).astype(np.float32)
lum = a.max(axis=2)

# Outside black -> transparent, enclosed black (the lens) stays.
dark = lum <= 20
h, w = dark.shape
outside = np.zeros_like(dark, dtype=bool)
q = deque()
for x in range(w):
    for y in (0, h - 1):
        if dark[y, x]:
            outside[y, x] = True
            q.append((y, x))
for y in range(h):
    for x in (0, w - 1):
        if dark[y, x]:
            outside[y, x] = True
            q.append((y, x))
while q:
    y, x = q.popleft()
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        ny, nx = y + dy, x + dx
        if 0 <= ny < h and 0 <= nx < w and dark[ny, nx] and not outside[ny, nx]:
            outside[ny, nx] = True
            q.append((ny, nx))

alpha = np.where(outside, 0, 255).astype(np.uint8)
alpha_img = Image.fromarray(alpha, 'L').filter(ImageFilter.GaussianBlur(0.6))
rgba = im.convert('RGBA')
rgba.putalpha(alpha_img)

bbox = alpha_img.point(lambda v: 255 if v > 8 else 0).getbbox()
pad = 6
left, top = max(0, bbox[0] - pad), max(0, bbox[1] - pad)
right, bottom = min(w, bbox[2] + pad), min(h, bbox[3] + pad)
mark = rgba.crop((left, top, right, bottom))

def upscale(img, width):
    ratio = width / img.width
    size = (width, round(img.height * ratio))
    return img.resize(size, Image.LANCZOS).filter(ImageFilter.UnsharpMask(radius=1.1, percent=60, threshold=2))

big = upscale(mark, 1024)
big.save(f'{OUT}/mark-1024.png')

for size in (68, 96, 136):
    upscale(mark, size).save(f'{OUT}/mark-{size}.png')

# Favicon and touch icon.
ico_src = upscale(mark, 256)
ico_src.resize((64, 64), Image.LANCZOS).save(f'{OUT}/favicon-64.png')
ico_src.resize((32, 32), Image.LANCZOS).save(f'{OUT}/favicon-32.png')
ico_src.save(f'{OUT}/favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)])

touch = Image.new('RGBA', (180, 180), (5, 8, 15, 255))
tmark = ico_src.resize((132, round(132 * ico_src.height / ico_src.width)), Image.LANCZOS)
touch.alpha_composite(tmark, ((180 - tmark.width) // 2, (180 - tmark.height) // 2))
touch.convert('RGB').save(f'{OUT}/apple-touch-icon.png')

print('mark', mark.size, '->', big.size)
print('transparent share %.1f%%' % (100 * (alpha_img.point(lambda v: 1 if v == 0 else 0).getextrema()[1] and np.mean(np.asarray(alpha_img) == 0))))
