# Repaints the registration K.O.G as Q.B.L on the seaplane's livery texture, keeping the dots
# usage: reletter.py Meshpart1Mtl_baseColor.png livery.png livery_right.png
import sys, numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage
src, out, out_right = sys.argv[1], sys.argv[2], sys.argv[3]
im = Image.open(src).convert('RGB')
a = np.asarray(im).astype(int)
red = (a[..., 0] - a[..., 1] > 45) & (a[..., 0] > 80)
FONT = '/System/Library/Fonts/Supplemental/Times New Roman Bold.ttf'

def letters(box):
    x0, y0, x1, y1 = box
    lab, n = ndimage.label(red[y0:y1, x0:x1])
    comps = []
    for sl in ndimage.find_objects(lab):
        ys, xs = sl
        h, w = ys.stop - ys.start, xs.stop - xs.start
        comps.append((xs.start + x0, ys.start + y0, xs.stop + x0, ys.stop + y0, h, w))
    big = sorted([c for c in comps if c[4] > 15], key=lambda c: c[0])
    return big

def colour(boxes):
    px = np.concatenate([a[b[1]:b[3], b[0]:b[2]][red[b[1]:b[3], b[0]:b[2]]] for b in boxes])
    # the darkest half is the solid ink, away from the anti-aliased edges
    lum = px.sum(1)
    return tuple(int(v) for v in np.median(px[lum <= np.median(lum)], 0))

def erase(img, b, pad=3):
    a = np.asarray(img).astype(int)
    x0, y0, x1, y1 = b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad
    arr = a
    ring = np.concatenate([arr[y0 - 2:y0, x0:x1].reshape(-1, 3), arr[y1:y1 + 2, x0:x1].reshape(-1, 3), arr[y0:y1, x0 - 2:x0].reshape(-1, 3), arr[y0:y1, x1:x1 + 2].reshape(-1, 3)])
    ring = ring[(ring[:, 0] - ring[:, 1]) < 30]
    ImageDraw.Draw(img).rectangle((x0, y0, x1 - 1, y1 - 1), fill=tuple(int(v) for v in np.median(ring, 0)))

def glyph(ch, cap, ink):
    # size the font so the cap height matches the old letters
    f = ImageFont.truetype(FONT, 100)
    hb = f.getbbox('H'); size = round(100 * cap / (hb[3] - hb[1]))
    f = ImageFont.truetype(FONT, size)
    bb = f.getbbox(ch)
    g = Image.new('RGBA', (bb[2] - bb[0] + 4, bb[3] - bb[1] + 4), (0, 0, 0, 0))
    ImageDraw.Draw(g).text((2 - bb[0], 2 - bb[1]), ch, font=f, fill=ink + (255,))
    return g, size

def replace(im, box, new, mirror):
    big = letters(box)
    assert len(big) == 3, big
    ink = colour(big)
    cap = max(c[4] for c in big if True)
    base = max(c[3] for c in big)
    for b in big: erase(im, b)
    order = list(new[::-1]) if mirror else list(new)
    for b, ch in zip(big, order):
        g, _ = glyph(ch, cap, ink)
        # Q's tail hangs below the baseline; every other letter sits on it
        hb = glyph('H', cap, ink)[0]
        if mirror: g = g.transpose(Image.FLIP_LEFT_RIGHT)
        cx = (b[0] + b[2]) // 2
        top = base - hb.height + 2 if ch != 'Q' else base - hb.height + 2
        im.paste(g, (cx - g.width // 2, top), g)
    print(box, 'letters', [(c[0], c[1], c[2], c[3]) for c in big], 'ink', ink, 'cap', cap)

original = im.copy()
replace(im, (0, 225, 180, 310), 'QBL', False)   # fuselage, read from the left side
replace(im, (300, 560, 660, 680), 'QBL', True)  # wing, mirrored in the atlas
im.save(out)
# The right side of the fuselage shows the same texels from behind, so it reads backwards: bake_glb.py gives it its own copy with the letters mirrored
right = original.copy()
replace(right, (0, 225, 180, 310), 'QBL', True)
right.save(out_right)
