---
name: svg-to-lottie
description: Animate a static SVG (logo, icon, mascot, character, scene) into a Lottie / Bodymovin JSON animation by rigging it in a Python build script, reusing timing from existing Lottie files, and rendering frames to check the result before delivering. Use this whenever someone wants to animate an SVG or logo, make or extend a Lottie or bodymovin file, match the style of an animation they already have, or animate the tosijs owl (tosijs, tosijs-3d, Virta and other tosi products), even if they never say "Lottie".
---

# SVG to Lottie

Turn a static SVG into a hand-crafted-feeling Lottie animation. The approach: rebuild the
SVG as a rig of layers in a **Python build script** (never hand-edited JSON — you will iterate
many times), borrow motion from any reference Lottie the person already has, and **render
frames and look at them** at every step. The JSON is only trustworthy once you've seen it play.

Everything is in the skill folder, `{{skill-dir}}`:
- `lottie_lib.py` — helpers for building Lottie from Python (properties, shapes,
  layers, SVG import, keyframe transplant, IK arm, blinks, squashes, floats).
- `inspect_lottie.py` — summarise a Lottie's rig and timing.
- `render_lottie.py` — render frames (and the source SVG) with headless Chrome + lottie-web.
- `contact_sheet.py`, `frame_diff.py` — review and verify renders.
- `preview.py` — full-length MP4 (and GIF) preview.
- `{{skill-dir}}/techniques.md` — rigging and motion patterns (read before building).
- `{{skill-dir}}/lottie-format.md` — format facts and SVG-conversion gotchas.
- `{{skill-dir}}/tosi-owl.md` — the tosijs owl family: geometry, the animator's timing, house style.
- `{{skill-dir}}/build_owl_vr.py` — complete worked build (20 s, arms, props, swaps); its inputs and
  output (`tosi-*.svg`, `tosi-*.json`) are in the same folder.

Setup (once per machine), in a virtual environment rather than the system Python:
```bash
python3 -m venv ~/.cache/svg-to-lottie/venv
~/.cache/svg-to-lottie/venv/bin/pip install svgelements pillow playwright
```
Then run every script with `~/.cache/svg-to-lottie/venv/bin/python3` (written `python3` below).
Rendering uses an installed Google Chrome, or Playwright's Chromium
(`…/venv/bin/python3 -m playwright install chromium`). You also need node/npm (lottie-web is
fetched once) and ffmpeg for previews.

## 1. Gather and look

You need: the SVG; any existing Lottie in the same family (its timing and easing are the
most valuable input you can get); and a brief — what happens, how long, loop or not,
background (default transparent), size. Ask only for what's missing, and ask before
building when the story is genuinely open, because a 20-second animation is expensive to
redo.

If the SVG contains the **tosijs owl**, read `{{skill-dir}}/tosi-owl.md` now: it has the rig,
the animator's beats and Tonio's preferences, and `{{skill-dir}}/tosi-platform-day.svg` is the arm-wing source.

Then look before planning:
```bash
S={{skill-dir}}
python3 $S/render_lottie.py ref.json ref_frames --step 8 --size 128 --svg logo.svg
python3 $S/contact_sheet.py ref_frames ref_sheet.png
python3 $S/inspect_lottie.py ref.json          # hierarchy, key times, eases
```
Read the contact sheet and the SVG render (Read tool shows images). Tell the person, briefly,
what the reference does (beats, timing, easing habits) and anything in the SVG that will
matter: how it's grouped, parts that overlap or overflow, what would need to be redrawn to
move (an animator usually rebuilds a character as a rig rather than animating the drawing
as-is).

## 2. Plan the beats

Write the story as a frame table (30 fps unless the reference says otherwise) and settle the
rig: which parts are layers, where each pivot is, what's parented to what, and the z-order
for the *whole* story (layer order can't change mid-animation; things that must swap depth
or change parent need two copies). For anything non-trivial — new props, limbs that grab
things, a scene that appears — skim `{{skill-dir}}/techniques.md`; most problems have a known
pattern there (held props, swaps, tuck-by-scale, shape-morph squash, parallax head turns).

## 3. Build

Write one build script, structured like `{{skill-dir}}/build_owl_vr.py`:
```python
import sys; sys.path.insert(0, "{{skill-dir}}")
import lottie_lib; from lottie_lib import *
lottie_lib.DEFAULT_OP = OP
shapes = load_svg("logo.svg", f=lambda x, y: (2*x - OX, 2*y - OY))   # into character space
```
- Rebuild the rest pose from the SVG in one character space (anchor = position = pivot at
  rest), so any frame at rest reproduces the logo exactly.
- Transplant the reference's keyframes (`keys_from` with time/value maps) instead of
  re-inventing flight cycles, landings and blinks.
- Keep beat times as named constants so retiming is editing numbers; add markers per beat.
- Print a few sanity numbers (reach, clearances, clip margins) as you go.

## 4. Render and check — every iteration

```bash
python3 $S/render_lottie.py out.json v1 --step 10 --size 128 && python3 $S/contact_sheet.py v1 v1.png
python3 $S/render_lottie.py out.json z --frames 84,222,246 --size 256   # zoom key moments
python3 $S/render_lottie.py out.json rest --frames 140 --size 240 --svg logo.svg
python3 $S/frame_diff.py rest/f0140.png rest/svg.png                     # rest == logo?
```
Look for: the rest frame matching the logo (<~0.5% differing px is anti-aliasing), swaps
that double up or pop (diff the frames either side), parts peeking out where they should be
hidden, clipping at the comp edge, things that appear or vanish too fast to read, strokes
that thin under scale, and the loop seam (first vs last frame). Fix in the script, rebuild,
re-render. Expect several rounds; that's normal and is what makes the result good.

## 5. Deliver

```bash
python3 $S/preview.py out.json preview.mp4 --size 240
```
Send the Lottie JSON and the preview video. Name files plainly (`product-owl-anim.json`).
On our sites a Lottie plays through tosijs-ui's `bodymovin-player` element
(<https://ui.tosijs.net/bodymovin-player/>); check it there once if it's going on a page.
In a sentence or two say what happens beat by beat, what you reused, and any compromise worth
a decision (e.g. where a prop comes from). Offer the build script if they'll want to tweak.

When feedback comes ("the feet go too high", "happy medium"), find the property responsible
(`inspect_lottie.py` on your own output helps), change the number, re-render just the
affected frames to confirm, then rebuild the preview. Small aesthetic corrections are often
"somewhere between the old and new value" — offer the midpoint.

## Gotchas that cost time before
- Two copies swapped with hold keys must flip on the **same** frame (`(t,0,HOLD)` /
  `(t,100,HOLD)`), or both show for a frame.
- Hiding a part by rotating it behind the body makes it peek out mid-rotation; scale it into
  its joint instead.
- Non-uniform layer scale thins strokes; squash outlined parts with a path morph.
- A prop falling into frame with an ease-in is only visible for the last couple of frames;
  give arrivals and exits ~5+ visible frames.
- Animator files often have a big precomp scaled 10% and nulls scaled 906%: fold the scales
  into your mapping and build flat.
- The animator's take-off crouch never springs back; decide how tucked the feet should be in
  flight (tosi: halfway).
