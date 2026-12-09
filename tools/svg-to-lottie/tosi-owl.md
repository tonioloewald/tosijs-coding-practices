# The tosijs owl family

Tonio's products (tosijs, tosijs-3d, Virta, ...) share a mascot: a cute boxy owl. Each product
logo puts the owl in a product-specific scene. Read this whenever the SVG contains the owl.

## Assets (in the skill folder)
| file | what it is |
|---|---|
| `tosi-animator-reference.json` | Original 10 s animation by a hired animator (owl flies in, lands, blinks and looks around, takes off). The motion vocabulary to reuse. Already public: tosijs.net serves it as `tosi.json`. |
| `tosi-platform-day.svg` | Owl flying in a day sky (sun, cloud). Its **wings are drawn as arms with mitten hands** — use them whenever the owl needs to hold, catch, push or grab. |
| `tosi-3d-favicon.svg` | tosijs-3d logo: owl wearing pink VR goggles, standing inside a teal wireframe cube (24-unit viewBox). |
| `tosi-owl-vr.json` | Finished 20 s tosijs-3d animation built by `build_owl_vr.py`. |

## Owl geometry (owl space = 48-unit scale)
Favicon logos are 24-unit viewBoxes: owl space = 2 x favicon units. The platform-day SVG is
already 48-unit. In a 48 comp with the owl standing in its logo position, the owl-space
origin is comp (24, 24.2): `q = 2*svg - (24, 24.2)` for the favicon,
`q = svg - (24, 24.7)` for the platform-day arms (aligns their shoulders with the head bottom).

| part | spec |
|---|---|
| head | 30 x 23 rounded rect (corner ~4), white, black stroke 2 |
| face | vertical centre line 12 long; eyes = 2-unit vertical strokes at x +-4 |
| body | 16 x 10 rect, #e4e4e4, directly under the head |
| legs | chevrons 4 wide x 2 tall at x +-6, apex 2 below the body |
| folded wings | half-teardrops, #9e9e9e, peeking 6 out from the body sides (standing pose) |
| arms (platform-day wings) | mitten shape: rounded hand lobe at the outer end; pivot ~(+-7.5, -2.7) q, hand centre ~(+-19, -3.7) q, reach ~11.5 |
| strokes | black, width 2 (owl space), round caps and joins |

The animator's rig is the same owl at 0.906 scale with the same proportions, so its keyframes
transfer 1:1 in owl units.

## The animator's motion vocabulary (`tosi-animator-reference.json`)
Structure: 480 px precomp at 10% -> `Main_con` null (flight path, scale 17%->100% so the owl
grows in from the distance) -> `Wiggle_Y` null (906%, bob + wobble) -> Body (anchor
bottom-centre) -> Head -> Face; legs on Wiggle_Y; wings on Body.

| frames | beat |
|---|---|
| 0-30 | fly in from top right, growing; flaps every 6 frames (wing 28<->62 deg), body bobs in sync, tilt wobble -8/+6 |
| 30-59 | land: big flap (38->47), legs flex wider (34-47), squash 105/95 at 47, wings fold by 59 |
| 59-195 | idle: blinks (2 frames to close, ~5 hold, 2 to open) paired with head snaps (face 2 units, head 1.8, SNAP ease) and 102/98 body squashes |
| 195-254 | take off: crouch (body +2.56 down, squash 105/95) -> stretch 93.7/105.4 -> flaps -> exits top |
| 254-300 | empty, so it loops |

Eases: mostly easy-ease (0.333/0.667); head snaps `(0.127,0,0,1)`; landing overshoot.

## House style (Tonio's preferences so far)
- Transparent background, 48 x 48, 30 fps; deliver the Lottie JSON plus an MP4 preview.
- Loops start and end empty: fly in ... fly out, then ~1 s of nothing.
- Every standing frame must match the product logo exactly (rebuild the rest pose from the logo SVG).
- The logo's scene (e.g. the cube) stays still — no wobble or bounce; it may draw itself on and off.
- Use the platform-day arm-wings as hands for interactions; swap back to the folded favicon
  wings while standing.
- In flight the feet tuck **halfway** behind the body: after the take-off crouch, spring the
  body back to ~1.2 units below rest relative to the legs (the animator's full 2.56 tuck hid
  the feet; 0 lost the charm).
- Lengths so far: ~10 s (animator's) and ~20 s (tosijs-3d). Ask if unsure.
- Story beats should show the owl *doing* the product's thing (VR: goggles, floating panels it
  inspects and moves, then puts back exactly where it found them).

## Products
- **tosijs-3d** — done. Owl lands, puts on goggles, cube draws in, two translucent panels
  float in front; owl looks at both, pulls the lower-right one up to inspect it, returns it;
  reverses out. See the example script for every technique.
- **Virta** (virta.tosijs.net) — logo: the owl managing a Trello-style workflow board. Repo is
  private (tonioloewald/tosijs-virta); ask for the SVG. Natural beats: owl lands at the board,
  looks across the columns, picks up a card (held-prop pattern) and moves it to the next
  column, maybe straightens another, steps back satisfied, flies off. Cards moving to a *new*
  column end somewhere else, so the world copy needs a new rest position after release (or a
  third copy) — unlike the tosijs-3d panel which went back to its spot.
- Platform icon (day sky) — the arms source; the sun glow and cloud overflow the rounded sky
  in the SVG, so add a mask if animating that scene.
