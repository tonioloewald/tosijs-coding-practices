# Rigging and motion techniques

Patterns that came out of real builds. Each says when to reach for it and why it works.
`lottie_lib` function names are in brackets.

## Contents
1. Character space and rest-pose fidelity
2. Transplanting an animator's keyframes
3. Pivots, parenting and hierarchy
4. Limbs: rigid arms with a sliding shoulder [ik_arm]
5. Swapping representations (folded wing <-> arm, world prop <-> held prop)
6. Holding and moving props (the held-prop pattern)
7. Hiding things: tuck by scale, not by rotation
8. Squash without thin strokes: shape morphs [squash_path]
9. Faces: blinks, head turns, parallax [blink_keys]
10. Secondary motion: squash events, floats, draw-on [squash_keys, bob_keys, trim]
11. Loop structure and timeline planning
12. Checking work

---

## 1. Character space and rest-pose fidelity
Draw every part of a character in one shared coordinate space ("owl space"), with the
origin wherever the character's root sits at rest. Each layer gets **anchor = its pivot**
and **position = the same pivot** at rest, and its shapes are drawn in character-space
coordinates. Then the untransformed rig *is* the SVG, and any frame where all transforms are
at rest reproduces the logo exactly. That matters: logos get compared to their animations,
and a 1px drift in the hold pose reads as "off-model". Prove it with `frame_diff.py` (rest
frame vs `svg.png` from `render_lottie.py --svg`): under ~0.5% differing pixels is
anti-aliasing only.

Map SVG coordinates into character space with one affine function per source file
(e.g. `q = 2*svg - origin` for a 24-unit favicon in a 48 comp). Tangents use the linear
part only (`map_path(path, f, tf)`).

## 2. Transplanting an animator's keyframes
A professional animator's curves are the most valuable thing in a reference Lottie: the
overshoots, the stagger, the custom eases. Copy them rather than re-inventing:
`keys_from(old_prop, tf=time_map, vf=value_map, sel=time_filter)`.

- Run `inspect_lottie.py` first to see the hierarchy and which layer carries what.
- Exported AE files often nest a big precomp scaled down (e.g. 480 px precomp at 10% into
  a 48 px comp, with a null at 906% inside). Fold those scales into your value maps
  (multiply positions by 0.1, set the null's scale so 1 character unit = 1 comp px) and
  build a flat 48 comp; flatter files are easier to edit and to reason about.
- Map *deltas from rest*, not absolute values, when your part's rest position differs:
  `vf = lambda v: [new_rest_x + (v[0]-old_rest_x), ...]`.
- Time-shift whole segments (fly-in stays at 0, take-off moves to wherever your story needs
  it) with a piecewise `tmap`.
- Re-map rotations when the limb shape changes (a different wing whose natural angle
  differs by 32 deg needs `+32` on every flight key).

## 3. Pivots, parenting and hierarchy
- Typical character tree: `root null (path through the comp, overall scale)` ->
  `bob null (bounce, wobble)` -> `body (anchor bottom-centre: squash grows upward)` ->
  `head` -> `face`; limbs parented to body; legs parented to the bob null so a body crouch
  moves the body *onto* the legs.
- Parenting is fixed for the life of the layer. If something must change parent mid-shot
  (a prop picked up), use two copies and swap (section 5).
- Layer order is fixed too: first layer = top. Plan z-order around the whole story, and use
  copies when an object needs to be in front at one moment and behind at another.

## 4. Limbs: rigid arms with a sliding shoulder [ik_arm]
Stylised characters' limbs are usually one rigid shape (no elbow). To put a hand on a
target, rotate about the shoulder and let the shoulder *slide* (within the area hidden
behind the body/head) so the reach always matches:
`pose = ik_arm(pivot, hand_centre, target)` -> `dict(rot, piv, sc)`; key the arm layer's
`r`, `p` (= piv) and `s` from a list of `(t, pose, ease)`. Mirror targets for the other side.
Check the slid pivot stays behind the head/body or the arm's root will show.

Hands that sit at the sides of a held object (goggles, a box) read as gripping even when the
arm layer is behind the head, as long as the object is drawn in front of the hand.

## 5. Swapping representations
When a part's shape changes between modes (folded wing at rest, arm-wing when active; a prop
in the world vs in a hand), keep two layers and hand over between them:
- Hand over on a frame where the two coincide exactly, using **hold** keyframes on
  opacity: outgoing `(t_swap, 0, HOLD)`, incoming `(t_swap, 100, HOLD)` on the *same* frame.
  An extra key at `t_swap + 0.001` leaves both visible on `t_swap` (a visible double-frame).
- Or hand over while both are hidden / moving fast (tuck one into the shoulder while the
  other unfolds from it, 4-8 frames).
- Verify with `frame_diff.py` on the frames either side of the swap.

## 6. Holding and moving props (the held-prop pattern)
To let a character pick something up, move it, and put it back *exactly* where it was:
1. World copy: in comp space, static (or floating with `bob_keys` windows that return to
   base before the grab and resume after the release).
2. Held copy: same shapes, **parented to the hand/arm layer**, `anchor = grip point` in the
   prop's own coordinates, `position = hand centre` in the arm's local space, opacity 0
   except `[GRAB, RELEASE)`.
3. Solve the arm pose at grab so the hand lands on `world_centre + grip` (ik_arm).
4. Counter-rotate the held copy: at every arm rotation key in the window, held rotation =
   `-arm_rot + tilt` with the same times and eases, so the prop stays upright (plus a
   deliberate few degrees of tilt for life). Same keys + same eases cancel exactly.
5. Return the arm to the grab pose before RELEASE; the prop is then back on its spot by
   construction, with tilt 0.
Avoid body squash during the hold: it scales the arm and therefore the prop.

## 7. Hiding things: tuck by scale, not by rotation
Rotating a part "behind" the body swings it through visible space on the way (it peeks out
below the body for a frame or two). Scaling it to 0 about its attachment point (anchor at
the shoulder/tip) makes it vanish into the joint cleanly. For arms: stow pose = small scale
(~20%) with the pivot moved up behind the head.

## 8. Squash without thin strokes: shape morphs [squash_path]
Non-uniform layer scale also scales stroke width non-uniformly (a 50% vertical squash gives
half-thickness horizontal outlines). For anything outlined, animate the **path** instead:
`anim([(t0, path, e), (t1, squash_path(path, 0.5), e)])` — same vertex count, so it morphs,
and strokes stay even. (Uniform scale for squash/stretch on bodies is fine visually at
+-5%.)

## 9. Faces: blinks, head turns, parallax [blink_keys]
- Blink = per-frame shape keys: open -> half -> closed (hold ~5 frames) -> half -> open,
  linear eases. Closed eye as a short horizontal dash reads at 48 px.
- Head turn = snap ease (`SNAP`), face shifts ~2 units, head shifts ~0.9 of that: the face
  moving further than the head reads as a 3D turn. Things on the front of the face (goggles,
  glasses, a visor) can move ~1.15x the face for a touch more depth; much more looks like
  they're sliding off.
- Pair blinks with head snaps and a tiny body squash (102/98) — the animator's habit, and it
  makes idle sections feel alive.
- Look at what the character is looking at: shift the face toward the object, including
  vertically.

## 10. Secondary motion
- Squash events [squash_keys]: landing 105/95 over 7 frames, small reactions 102/98 over 8.
- Floats [bob_keys]: +-0.6 px, 60-frame period, eased — for hovering UI panels, props.
- Draw-on / erase: trim paths. Appear = end 0->100; erase = start 0->100 ("follow-through")
  or end 100->0 (retract). Stagger edges by a frame each; fade fills in after outlines.
- Things arriving from off-frame need to be visible long enough to read: a prop dropping from
  above should be on screen ~6+ frames before it lands (decelerating in reads as "floating
  down", accelerating as "dropping"); a toss should stay visible ~5 frames before exiting.
- Anticipation before big moves: crouch before take-off, a small dip before pushing
  something up.

## 11. Loop structure and timeline planning
- A loop that starts and ends empty (fly in ... fly out, then ~1 s of nothing) loops
  seamlessly with no matching required. Otherwise make first and last frames identical.
- Write the timeline as a beat table (frame ranges) in the build script as named constants
  (`GRAB, RELEASE, CUBE_IN ...`) so retiming is editing numbers.
- Add Lottie markers at each beat (`comp(..., markers=[(t, "name"), ...])`): players can
  play segments by marker name.

## 12. Checking work
Render, look, fix — every iteration:
1. Contact sheet every ~10 frames (`render_lottie.py --step 10` + `contact_sheet.py`).
2. Zoom key moments at 256-320 px: contacts, grabs, swaps, extremes.
3. Short-step strips (every 2-4 frames) through fast beats.
4. `frame_diff.py`: rest frame vs SVG; frames either side of every swap; first vs last.
5. Edges: nothing important clipped at the comp border at extremes (props pushed up, arms
   raised, flight paths).
6. Then the full preview video (`preview.py`) for the person.
