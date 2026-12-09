#!/usr/bin/env python3
"""Render every frame and encode a preview video (and optionally a GIF) for the person to watch.

usage: preview.py anim.json out.mp4 [--size 240] [--bg "#ffffff"] [--gif out.gif]
"""
import argparse, json, pathlib, subprocess, sys, tempfile

ap = argparse.ArgumentParser()
ap.add_argument("anim"); ap.add_argument("out")
ap.add_argument("--size", type=int, default=240); ap.add_argument("--bg", default="#ffffff")
ap.add_argument("--gif", default=None)
a = ap.parse_args()
here = pathlib.Path(__file__).parent
fr = json.load(open(a.anim))["fr"]
with tempfile.TemporaryDirectory() as td:
    subprocess.run([sys.executable, str(here / "render_lottie.py"), a.anim, td, "--size", str(a.size), "--bg", a.bg], check=True)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(fr), "-i", f"{td}/f%04d.png",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
                    "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-movflags", "+faststart", a.out], check=True)
    if a.gif:
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(fr), "-i", f"{td}/f%04d.png",
                        "-vf", "split[a][b];[a]palettegen=reserve_transparent=0[p];[b][p]paletteuse", a.gif], check=True)
print("wrote", a.out, a.gif or "")
