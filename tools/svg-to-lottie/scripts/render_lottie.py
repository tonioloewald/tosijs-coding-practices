#!/usr/bin/env python3
"""Render frames of a Lottie JSON to PNGs with headless Chrome + lottie-web (the same player
most sites use), optionally rendering an SVG at the same size for comparison.

usage:
  render_lottie.py anim.json outdir [--frames 0,10,20 | --step 10 | (all frames)]
                   [--size 192] [--bg "#ffffff" | --bg transparent] [--svg source.svg]

Frames are written as outdir/f0000.png ...; the svg (if given) as outdir/svg.png.
Needs: python playwright, a Chrome/Chromium, node+npm (lottie-web is fetched once into
~/.cache/svg-to-lottie if not found).
"""
import argparse, base64, json, os, pathlib, platform, shutil, subprocess

CACHE = pathlib.Path.home() / ".cache" / "svg-to-lottie"


def find_lottie_web(explicit=None):
    cands = [explicit, os.environ.get("LOTTIE_WEB"),
             "node_modules/lottie-web/build/player/lottie.min.js",
             str(CACHE / "node_modules/lottie-web/build/player/lottie.min.js")]
    for c in cands:
        if c and pathlib.Path(c).exists():
            return pathlib.Path(c)
    CACHE.mkdir(parents=True, exist_ok=True)
    subprocess.run(["npm", "install", "--silent", "--prefix", str(CACHE), "lottie-web@5.12.2"], check=True)
    return CACHE / "node_modules/lottie-web/build/player/lottie.min.js"


def launch(p):
    # Chrome's sandbox stays on except where it can't run (Linux containers, often as root).
    args = ["--no-sandbox"] if platform.system() == "Linux" else []
    tries = [dict(), dict(channel="chrome")] + [dict(executable_path=e) for e in
             (shutil.which("google-chrome"), shutil.which("chromium"), shutil.which("chromium-browser")) if e]
    for t in tries:
        try:
            return p.chromium.launch(args=args, **t)
        except Exception:
            continue
    raise SystemExit("no usable Chrome/Chromium found (install Google Chrome, or: python -m playwright install chromium)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("anim"); ap.add_argument("outdir")
    ap.add_argument("--frames", default=""); ap.add_argument("--step", type=int, default=0)
    ap.add_argument("--size", type=int, default=192)
    ap.add_argument("--svg", default=None)
    ap.add_argument("--bg", default="#ffffff")
    ap.add_argument("--lottie", default=None)
    a = ap.parse_args()

    from playwright.sync_api import sync_playwright
    out = pathlib.Path(a.outdir); out.mkdir(parents=True, exist_ok=True)
    data = json.loads(pathlib.Path(a.anim).read_text())
    ip, op = int(data.get("ip", 0)), int(data["op"])
    if a.frames:
        frames = [float(f) for f in a.frames.split(",")]
    elif a.step:
        frames = list(range(ip, op, a.step))
    else:
        frames = list(range(ip, op))
    bg = "transparent" if a.bg == "transparent" else a.bg
    w, h = data["w"], data["h"]
    W = a.size; H = round(a.size * h / w)
    lib = find_lottie_web(a.lottie).read_text()
    html = f"""<html><body style="margin:0;background:{bg}">
<div id="anim" style="width:{W}px;height:{H}px"></div>
<script>{lib}</script>
<script>window.anim = lottie.loadAnimation({{container: document.getElementById('anim'),
 renderer:'svg', loop:false, autoplay:false, animationData: {json.dumps(data)}}});</script></body></html>"""
    with sync_playwright() as p:
        b = launch(p)
        pg = b.new_page(viewport={"width": W, "height": H})
        pg.set_content(html)
        pg.wait_for_function("window.anim && window.anim.isLoaded")
        shot = dict(clip={"x": 0, "y": 0, "width": W, "height": H}, omit_background=(bg == "transparent"))
        for f in frames:
            pg.evaluate(f"window.anim.goToAndStop({f}, true)")
            pg.screenshot(path=str(out / f"f{int(f):04d}.png"), **shot)
        if a.svg:
            # As an <img>, so a script inside the SVG can't run.
            svg = base64.b64encode(pathlib.Path(a.svg).read_bytes()).decode()
            pg.set_content(f'<html><body style="margin:0;background:{bg}">'
                           f'<img src="data:image/svg+xml;base64,{svg}" style="display:block;width:{W}px;height:{H}px"></body></html>')
            pg.wait_for_function("document.images[0].complete")
            pg.screenshot(path=str(out / "svg.png"), **shot)
        b.close()
    print(f"rendered {len(frames)} frames to {out}")


if __name__ == "__main__":
    main()
