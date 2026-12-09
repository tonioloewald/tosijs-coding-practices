# Lottie format notes (lottie-web 5.x)

The facts that matter when generating Lottie JSON by hand. Generate it from a script with
`lottie_lib`, never by editing JSON directly — you will iterate many times.

## Root
`{"v":"5.9.6","fr":30,"ip":0,"op":600,"w":48,"h":48,"layers":[...],"assets":[...],"markers":[...]}`
`op` is exclusive (600 frames = 0..599). Transparent background is the default (no solid layer).

## Layers
- `ty`: 0 precomp, 1 solid, 3 null, 4 shape. `ind` unique int; `parent` = parent's `ind`.
- Order: **first in the array is drawn on top.** Fixed for the whole animation.
- `ks` transform: `a` anchor, `p` position (in parent space), `s` scale %, `r` rotation deg
  (positive = clockwise on screen), `o` opacity 0-100.
- Child transforms compose with the parent's full transform (incl. scale and rotation), so a
  parent squash also squashes children. Parent opacity does NOT affect children.
- Separated position: `"p":{"s":true,"x":{...},"y":{...}}`.
- Track mattes exist (`td`:1 on the matte layer directly above, `tt` on the target: 1 alpha,
  2 alpha-inverted) and masks (`masksProperties`); both work in lottie-web but cost
  performance and complicate editing — prefer layer order + swaps.

## Keyframes
`{"t":frame, "s":[value], "o":{"x":[..],"y":[..]}, "i":{"x":[..],"y":[..]}}`
- `o`/`i` on key k are the bezier handles of the segment k -> k+1. The last key needs no handles.
- `"h":1` = hold (step) until the next key.
- Values are always arrays (`[45]` for rotation). Scale is `[sx, sy, 100]`.
- Shape keys: `"s":[{"i":[...],"o":[...],"v":[...],"c":bool}]`; morphing needs identical
  vertex counts.
- Position keys may carry spatial tangents `to`/`ti` (curved motion paths). Omitting them =
  straight lines between keys.

## Shapes (inside shape layers)
- Group: `{"ty":"gr","it":[ ...items..., {"ty":"tr", ...} ]}` — the transform goes **last**.
- Items: `sh` path, `rc` rect, `el` ellipse, `fl` fill (`r`: 1 nonzero, 2 evenodd), `st`
  stroke (`lc` 1 butt/2 round/3 square, `lj` 1 miter/2 round/3 bevel, `w` width), `tm` trim
  paths (`s`,`e` percentages, `o` offset deg), `gf`/`gs` gradient fill/stroke.
- Styles apply to the paths listed before them in the same group; earlier items in a group
  draw on top of later ones.
- Path: `v` vertices, `i` in-tangents and `o` out-tangents **relative to their vertex**, `c` closed.
  SVG cubic `P0 C c1 c2 P1` -> `o[P0] = c1-P0`, `i[P1] = c2-P1`.
- Stroke width is scaled by the layer's transform, including non-uniform scale.

## SVG -> Lottie gotchas
- Amadine/Illustrator exports often repeat ids ("Path", "Path Copy"): select shapes by
  document order, colour or first coordinates, not just id.
- Closed SVG paths that end on their start point: drop the duplicate vertex and move its
  in-tangent to vertex 0 (`lottie_path`/`load_svg` do this).
- `width="24pt"` on the root makes parsers scale by 4/3; `load_svg` strips width/height so
  coordinates stay in viewBox units.
- Nothing is clipped to a shape unless you add a mask/matte: an SVG whose decoration
  overflows a rounded-rect background will overflow in Lottie too (check whether the source
  relies on a container's clipping).
- Gradients: SVG `url(#id)` fills come through `load_svg` as `fill_ref`; build a `gf` item by
  hand (type 1 linear / 2 radial, start/end points, colour stops `[pos,r,g,b,...]` plus
  opacity stops) or replace with a flat colour.
- Opacity on a group in SVG is per-group; in Lottie use a group transform `o` or layer `o`.

## Players
- lottie-web (`renderer:'svg'`) is the reference renderer; `render_lottie.py` uses it.
- dotLottie (`.lottie`) is a zip of the JSON + manifest; convert with LottieFiles tools if the
  person asks for it.
- Markers: `[{"tm":frame,"cm":"name","dr":0}]` — `anim.playSegments` / `goToAndPlay("name")`.
