# Draws the Android launcher icons and launch screens from the game's own icons.
# Usage: python make-assets.py   (needs Pillow; run again only when the icon changes)
import glob, os
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(HERE, 'android', 'app', 'src', 'main', 'res')
INK = (29, 36, 51, 255)  # the icon's own background
full = Image.open(os.path.join(HERE, '..', 'icons', 'icon-512.png')).convert('RGBA')
mask = Image.open(os.path.join(HERE, '..', 'icons', 'maskable-512.png')).convert('RGBA')

for path in glob.glob(os.path.join(RES, 'mipmap-*', 'ic_launcher*.png')):
    size = Image.open(path).size[0]
    name = os.path.basename(path)
    if name == 'ic_launcher_foreground.png':
        # the launcher shows the middle two thirds; the maskable icon keeps its drawing in its middle 80%
        inner = round(size * 0.83)
        out = Image.new('RGBA', (size, size), INK)
        out.paste(mask.resize((inner, inner), Image.LANCZOS), ((size - inner) // 2, (size - inner) // 2))
    elif name == 'ic_launcher_round.png':
        out = mask.resize((size, size), Image.LANCZOS)
        hole = Image.new('L', (size * 4, size * 4), 0)
        ImageDraw.Draw(hole).ellipse((0, 0, size * 4 - 1, size * 4 - 1), fill=255)
        out.putalpha(hole.resize((size, size), Image.LANCZOS))
    else:
        out = full.resize((size, size), Image.LANCZOS)
    out.save(path)

for path in glob.glob(os.path.join(RES, 'drawable*', 'splash.png')):
    w, h = Image.open(path).size
    side = round(min(w, h) * 0.34)
    out = Image.new('RGBA', (w, h), INK)
    out.paste(mask.resize((side, side), Image.LANCZOS), ((w - side) // 2, (h - side) // 2))
    out.convert('RGB').save(path)
print('icons and launch screens written')
