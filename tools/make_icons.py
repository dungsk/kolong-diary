"""Rebuild the app icons from sprites/main.webp (Korong on the sky color, inside the maskable safe zone).
usage (from the repo root): py -I tools/make_icons.py"""
import pathlib
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
main = Image.open(ROOT / 'sprites' / 'main.webp').convert('RGBA')
for size in (180, 192, 512):
    bg = Image.new('RGBA', (size, size), (230, 242, 251, 255))
    m = main.copy(); m.thumbnail((int(size * .72), int(size * .72)), Image.LANCZOS)
    bg.alpha_composite(m, ((size - m.width) // 2, (size - m.height) // 2 + size // 40))
    bg.convert('RGB').save(ROOT / f'icon-{size}.png', optimize=True)
print('icons written')
