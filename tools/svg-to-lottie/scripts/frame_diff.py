#!/usr/bin/env python3
"""Compare two rendered PNGs: how many pixels differ, where, and a diff image.

Use it to prove a rest frame matches the source SVG, that a layer swap is seamless
(frame before vs at the swap), or that a loop closes (first vs last frame).

usage: frame_diff.py a.png b.png [--threshold 24] [--out diff.png]
"""
import argparse
from PIL import Image, ImageChops

ap = argparse.ArgumentParser()
ap.add_argument("a"); ap.add_argument("b")
ap.add_argument("--threshold", type=int, default=24)
ap.add_argument("--out", default=None)
x = ap.parse_args()


def flat(p):
    im = Image.open(p).convert("RGBA")
    bg = Image.new("RGBA", im.size, "white"); bg.alpha_composite(im)
    return bg.convert("RGB")


A, B = flat(x.a), flat(x.b)
if A.size != B.size:
    B = B.resize(A.size)
d = ImageChops.difference(A, B).convert("L").point(lambda v: 255 if v > x.threshold else 0)
n = sum(1 for v in d.get_flattened_data() if v) if hasattr(d, "get_flattened_data") else sum(1 for v in d.getdata() if v)
total = A.size[0] * A.size[1]
print(f"differing px: {n} ({100 * n / total:.2f}%)  bbox: {d.getbbox()}")
if x.out:
    vis = Image.blend(A, Image.new("RGB", A.size, "white"), 0.6)
    vis.paste((255, 0, 0), mask=d)
    vis.save(x.out); print("wrote", x.out)
