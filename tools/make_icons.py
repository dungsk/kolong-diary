"""Rebuild the app icons from one Korong sprite on a flat color (inside the maskable safe zone).
usage (from the repo root): py -I tools/make_icons.py [sprite] [hex]    e.g. py -I tools/make_icons.py curious fdf1dc"""
import pathlib, sys
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
name = sys.argv[1] if len(sys.argv) > 1 else 'main'
hexc = sys.argv[2] if len(sys.argv) > 2 else 'e6f2fb'
bgc = tuple(int(hexc[i:i + 2], 16) for i in (0, 2, 4)) + (255,)
spr = Image.open(ROOT / 'sprites' / f'{name}.webp').convert('RGBA')
for size in (180, 192, 512):
    bg = Image.new('RGBA', (size, size), bgc)
    m = spr.copy(); m.thumbnail((int(size * .72), int(size * .72)), Image.LANCZOS)
    bg.alpha_composite(m, ((size - m.width) // 2, (size - m.height) // 2 + size // 40))
    bg.convert('RGB').save(ROOT / f'icon-{size}.png', optimize=True)
print('icons written:', name, hexc)
