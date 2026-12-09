#!/usr/bin/env python3
"""Tile rendered frames into one labelled image so a whole animation can be reviewed at once.

usage: contact_sheet.py framedir out.png [--cols 10] [--thumb 128]
"""
import argparse, pathlib
from PIL import Image, ImageDraw

ap = argparse.ArgumentParser()
ap.add_argument("framedir"); ap.add_argument("out")
ap.add_argument("--cols", type=int, default=10); ap.add_argument("--thumb", type=int, default=0)
a = ap.parse_args()

files = sorted(pathlib.Path(a.framedir).glob("f*.png"))
if not files:
    raise SystemExit("no f*.png frames found")
ims = []
for f in files:
    im = Image.open(f).convert("RGBA")
    if a.thumb:
        im = im.resize((a.thumb, round(a.thumb * im.height / im.width)))
    bg = Image.new("RGBA", im.size, "white"); bg.alpha_composite(im)
    ims.append(bg.convert("RGB"))
w, h = ims[0].size; lab = 16
rows = (len(ims) + a.cols - 1) // a.cols
sheet = Image.new("RGB", (a.cols * w, rows * (h + lab)), "white")
dr = ImageDraw.Draw(sheet)
for i, (f, im) in enumerate(zip(files, ims)):
    x, y = (i % a.cols) * w, (i // a.cols) * (h + lab)
    sheet.paste(im, (x, y + lab))
    dr.text((x + 3, y + 2), f.stem[1:].lstrip("0") or "0", fill="black")
    dr.rectangle([x, y + lab, x + w - 1, y + lab + h - 1], outline="#cccccc")
sheet.save(a.out)
print(a.out, sheet.size)
