"""Small toolkit for generating Lottie (bodymovin) JSON from Python.

Import from a build script:
    import sys; sys.path.insert(0, "<skill>/scripts"); from lottie_lib import *

Contents
  easing presets ........ EASE SNAP OUTQ INQ LIN FAST HOLD
  properties ............ anim() static() prop() ks()
  shapes ................ group() shp() fill() stroke() trim() rect() ellipse() line_path() tr()
  layers / comp ......... layer() null_layer() comp() write()
  svg import ............ load_svg() (any SVG via svgelements)  parse_d()/lottie_path() (M/C/Z only, no deps)
  path utils ............ bbox() map_path() mirror_closed_half() squash_path()
  reference transplant .. ease_of() keys_from()
  motion helpers ........ squash_keys() blink_keys() bob_keys() ik_arm() norm()

Conventions
  * Times are frames.  A key's ease applies to the segment that STARTS at that key.
  * Rotation is degrees, positive = clockwise on screen (y points down).
  * Layer order: first layer in the list is drawn on top.
"""
import copy, json, math, re

# ---------------------------------------------------------------- easing  (ox, oy, ix, iy)
EASE = (0.333, 0, 0.667, 1)          # After Effects "easy ease"
SNAP = (0.127, 0, 0, 1)              # quick move, long settle (head snaps)
OUTQ = (0.25, 0.46, 0.45, 0.94)      # ease-out quad (decelerate)
INQ = (0.55, 0.085, 0.68, 0.53)      # ease-in quad (accelerate, falling)
LIN = (0.167, 0.167, 0.833, 0.833)   # linear-ish (per-frame shape swaps, blinks)
FAST = (0.2, 0, 0.3, 1)              # snappy start
HOLD = 'hold'                        # step: value holds until next key

DEFAULT_OP = 300                     # set lottie_lib.DEFAULT_OP = <your op> before building layers


def _v(v):
    return list(v) if isinstance(v, (list, tuple)) else [v]


def anim(keys):
    """keys: [(t, value, ease)] -> animated property.  value may be a number, a list, or a
    Lottie path dict (for shape morphs; all shapes must have the same vertex count)."""
    keys = sorted(keys, key=lambda k: k[0])
    for a, b in zip(keys, keys[1:]):
        if not b[0] > a[0]:
            raise ValueError(f"key times must be strictly increasing: {a[0]} then {b[0]}")
    out = []
    for n, (t, v, e) in enumerate(keys):
        k = {"t": round(t, 3), "s": _v(v)}
        if n < len(keys) - 1:
            if e == HOLD:
                k["h"] = 1
            else:
                k["o"] = {"x": [e[0]], "y": [e[1]]}
                k["i"] = {"x": [e[2]], "y": [e[3]]}
        out.append(k)
    return {"a": 1, "k": out}


def static(v):
    return {"a": 0, "k": v}


def prop(v):
    return v if isinstance(v, dict) else static(list(v) if isinstance(v, tuple) else v)


def ks(p=(0, 0, 0), a=(0, 0, 0), s=(100, 100, 100), r=0, o=100):
    """Layer transform.  Each arg is a static value or an anim()."""
    return {"o": prop(o), "r": prop(r), "p": prop(p), "a": prop(a), "s": prop(s)}


# ---------------------------------------------------------------- shapes
def tr(p=(0, 0), a=(0, 0), s=(100, 100), r=0, o=100):
    return {"ty": "tr", "p": prop(p), "a": prop(a), "s": prop(s), "r": prop(r), "o": prop(o),
            "sk": static(0), "sa": static(0), "nm": "Transform"}


def col(h, a=1):
    h = h.lstrip('#')
    if len(h) == 3:
        h = ''.join(c * 2 for c in h)
    return [round(int(h[i:i + 2], 16) / 255, 4) for i in (0, 2, 4)] + [a]


def fill(c, o=100, rule=1):
    """rule 1 = nonzero, 2 = evenodd.  o may be anim() for fades."""
    return {"ty": "fl", "c": static(col(c)), "o": prop(o), "r": rule, "nm": "Fill"}


def stroke(c, w, o=100, cap=2, join=2, miter=10):
    """cap/join: 1 butt/miter, 2 round, 3 square/bevel."""
    return {"ty": "st", "c": static(col(c)), "o": prop(o), "w": prop(w), "lc": cap, "lj": join,
            "ml": miter, "nm": "Stroke"}


def trim(s=0, e=100, o=0):
    """Trim paths (draw-on / erase).  Put it after the paths it trims inside the group."""
    return {"ty": "tm", "s": prop(s), "e": prop(e), "o": prop(o), "m": 1, "nm": "Trim"}


def group(nm, *items, transform=None):
    return {"ty": "gr", "nm": nm, "it": list(items) + [transform or tr()]}


def shp(path, nm="Path"):
    """path: a Lottie path dict, or an anim() of path dicts (shape morph)."""
    return {"ty": "sh", "ks": path if ("a" in path and "k" in path) else static(path), "nm": nm}


def rect(w, h, r=0, p=(0, 0)):
    return {"ty": "rc", "p": prop(p), "s": prop((w, h)), "r": prop(r), "d": 1, "nm": "Rect"}


def ellipse(w, h, p=(0, 0)):
    return {"ty": "el", "p": prop(p), "s": prop((w, h)), "d": 1, "nm": "Ellipse"}


def line_path(*pts, closed=False):
    z = [[0, 0] for _ in pts]
    return {"i": z, "o": copy.deepcopy(z), "v": [list(p) for p in pts], "c": closed}


# ---------------------------------------------------------------- layers / comp
def layer(nm, shapes=None, parent=None, k=None, ty=4, op=None, **extra):
    """ty 4 = shape layer, 3 = null.  Set "ind" yourself or let comp() number them."""
    L = {"ddd": 0, "ty": ty, "nm": nm, "sr": 1, "ks": k or ks(), "ao": 0,
         "ip": 0, "op": op or DEFAULT_OP, "st": 0, "bm": 0}
    if ty == 4:
        L["shapes"] = shapes or []
    if parent is not None:
        L["parent"] = parent
    L.update(extra)
    return L


def null_layer(nm, k=None, parent=None, op=None):
    k = k or ks()
    k["o"] = static(0)
    return layer(nm, ty=3, k=k, parent=parent, op=op)


def comp(layers, w=48, h=48, fr=30, op=None, nm="anim", markers=None):
    """Number any layers lacking 'ind' (top first) and wrap in a root object."""
    used = {L["ind"] for L in layers if "ind" in L}
    n = 1
    for L in layers:
        if "ind" not in L:
            while n in used:
                n += 1
            L["ind"] = n
            used.add(n)
    return {"v": "5.9.6", "fr": fr, "ip": 0, "op": op or DEFAULT_OP, "w": w, "h": h, "nm": nm,
            "ddd": 0, "assets": [], "layers": layers,
            "markers": [{"tm": t, "cm": c, "dr": 0} for t, c in (markers or [])]}


def write(path, data):
    with open(path, "w") as f:
        json.dump(data, f, separators=(",", ":"))


# ---------------------------------------------------------------- SVG import
NUM = r'-?\d*\.?\d+(?:[eE][-+]?\d+)?'


def parse_d(d):
    """Minimal parser for absolute M/C/Z paths (what Amadine exports)."""
    toks = re.findall(r'[MCZz]|' + NUM, d)
    start, segs, closed, i = None, [], False, 0
    while i < len(toks):
        t = toks[i]
        if t == 'M':
            start = (float(toks[i + 1]), float(toks[i + 2])); i += 3
        elif t == 'C':
            c = [float(x) for x in toks[i + 1:i + 7]]
            segs.append(((c[0], c[1]), (c[2], c[3]), (c[4], c[5]))); i += 7
        elif t in 'Zz':
            closed = True; i += 1
        else:
            raise ValueError(f"parse_d only handles absolute M/C/Z; use load_svg() for '{t}'")
    return start, segs, closed


def _to_lottie(start, segs, closed, f):
    v, I, O = [list(f(*start))], [[0, 0]], []
    for c1, c2, p in segs:
        prev = v[-1]
        c1, c2, p = f(*c1), f(*c2), f(*p)
        O.append([c1[0] - prev[0], c1[1] - prev[1]])
        v.append(list(p)); I.append([c2[0] - p[0], c2[1] - p[1]])
    O.append([0, 0])
    if closed and len(v) > 1 and abs(v[-1][0] - v[0][0]) < 1e-3 and abs(v[-1][1] - v[0][1]) < 1e-3:
        I[0] = I[-1]; v, I, O = v[:-1], I[:-1], O[:-1]
    r = lambda L: [[round(a, 4), round(b, 4)] for a, b in L]
    return {"i": r(I), "o": r(O), "v": r(v), "c": closed}


def lottie_path(d, f=lambda x, y: (x, y)):
    """SVG d (absolute M/C/Z) -> Lottie path dict, mapping points through f (an affine map)."""
    return _to_lottie(*parse_d(d), f)


def load_svg(fn, f=lambda x, y: (x, y)):
    """Parse any SVG (paths, rects, circles, polygons, arcs, nested transforms) into a list of
    dicts in document order, coordinates in viewBox units mapped through f:
      {index, id, ancestors:[group ids], paths:[lottie path,...], fill, fill_opacity, fill_rule,
       fill_ref (url(#..) if gradient), stroke, stroke_opacity, stroke_width, cap, join, opacity}
    Requires: svgelements (see the setup in SKILL.md)
    """
    import io
    import xml.etree.ElementTree as ET
    import svgelements as se
    text = open(fn, encoding="utf-8").read()
    # drop width/height on the root so 1 user unit == 1 viewBox unit
    for _ in range(2):
        text = re.sub(r'(<svg\b[^>]*?)\s(width|height)="[^"]*"', r'\1', text, count=1)
    shape_tags = {'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'}
    meta = []

    def walk(el, anc):
        tag = el.tag.split('}')[-1]
        if tag in ('defs', 'clipPath', 'mask', 'symbol', 'linearGradient', 'radialGradient', 'pattern'):
            return
        if tag in shape_tags:
            st = dict(kv.split(':', 1) for kv in (el.get('style') or '').strip(';').split(';') if ':' in kv)
            for a in ('fill', 'stroke', 'fill-rule', 'stroke-linecap', 'stroke-linejoin'):
                if el.get(a):
                    st.setdefault(a, el.get(a))
            meta.append((el.get('id'), list(anc), st))
        for c in el:
            walk(c, anc + ([el.get('id')] if tag == 'g' and el.get('id') else []))

    walk(ET.fromstring(text), [])
    svg = se.SVG.parse(io.StringIO(text))
    shapes = [e for e in svg.elements() if isinstance(e, se.Shape)]
    out = []
    caps = {'butt': 1, 'round': 2, 'square': 3}
    joins = {'miter': 1, 'round': 2, 'bevel': 3}
    for n, e in enumerate(shapes):
        pid, anc, st = meta[n] if n < len(meta) else (e.id, [], {})
        p = se.Path(e); p.reify()
        paths, start, segs, closed = [], None, [], False

        def flush():
            if start is not None and (segs or closed):
                paths.append(_to_lottie(start, segs, closed, f))
        for s in p.segments():
            if isinstance(s, se.Move):
                flush(); start, segs, closed = (s.end.x, s.end.y), [], False
            elif isinstance(s, se.Close):
                if segs and (abs(segs[-1][2][0] - start[0]) > 1e-6 or abs(segs[-1][2][1] - start[1]) > 1e-6):
                    segs.append((segs[-1][2], start, start))
                closed = True
            elif isinstance(s, se.Line):
                a, b = (s.start.x, s.start.y), (s.end.x, s.end.y)
                segs.append((a, b, b))
            elif isinstance(s, se.CubicBezier):
                segs.append(((s.control1.x, s.control1.y), (s.control2.x, s.control2.y), (s.end.x, s.end.y)))
            elif isinstance(s, se.QuadraticBezier):
                p0, c, p1 = s.start, s.control, s.end
                segs.append(((p0.x + 2 / 3 * (c.x - p0.x), p0.y + 2 / 3 * (c.y - p0.y)),
                             (p1.x + 2 / 3 * (c.x - p1.x), p1.y + 2 / 3 * (c.y - p1.y)), (p1.x, p1.y)))
            elif isinstance(s, se.Arc):
                for cb in s.as_cubic_curves():
                    segs.append(((cb.control1.x, cb.control1.y), (cb.control2.x, cb.control2.y), (cb.end.x, cb.end.y)))
        flush()
        hexa = lambda c: None if (c is None or c.value is None) else '#%02x%02x%02x' % (c.red, c.green, c.blue)
        fref = st.get('fill', '')
        out.append({
            "index": n, "id": pid, "ancestors": anc, "paths": paths,
            "fill": hexa(e.fill) if not fref.startswith('url') else None,
            "fill_opacity": (e.fill.alpha / 255) if (e.fill is not None and e.fill.value is not None) else 1,
            "fill_rule": 2 if st.get('fill-rule') == 'evenodd' else 1,
            "fill_ref": fref if fref.startswith('url') else None,
            "stroke": hexa(e.stroke),
            "stroke_opacity": (e.stroke.alpha / 255) if (e.stroke is not None and e.stroke.value is not None) else 1,
            "stroke_width": float(e.stroke_width or 0) if e.stroke is not None and e.stroke.value is not None else 0,
            "cap": caps.get(st.get('stroke-linecap', 'butt'), 1),
            "join": joins.get(st.get('stroke-linejoin', 'miter'), 1),
            "opacity": float(st.get('opacity', 1)),
        })
    return out


def svg_shape_items(s, width_scale=1.0):
    """Turn one load_svg() entry into Lottie group items (paths + stroke + fill)."""
    items = [shp(p) for p in s["paths"]]
    if s["stroke"]:
        items.append(stroke(s["stroke"], s["stroke_width"] * width_scale, s["stroke_opacity"] * 100, s["cap"], s["join"]))
    if s["fill"]:
        items.append(fill(s["fill"], s["fill_opacity"] * 100, s["fill_rule"]))
    return items


# ---------------------------------------------------------------- path utils
def bbox(path):
    xs = [p[0] for p in path["v"]]; ys = [p[1] for p in path["v"]]
    return min(xs), min(ys), max(xs), max(ys)


def map_path(path, f, tf=None):
    """Apply point map f to vertices and tf to tangents (defaults to f, fine for pure scales)."""
    tf = tf or f
    q = copy.deepcopy(path)
    q["v"] = [list(f(*p)) for p in path["v"]]
    q["i"] = [list(tf(*p)) for p in path["i"]]
    q["o"] = [list(tf(*p)) for p in path["o"]]
    return q


def squash_path(path, sy, cy=None, sx=1.0, cx=None):
    """Scale a path's geometry about (cx, cy).  Use this (as a shape morph) instead of
    non-uniform layer scale, which would make strokes thinner in one direction."""
    x0, y0, x1, y1 = bbox(path)
    cx = (x0 + x1) / 2 if cx is None else cx
    cy = (y0 + y1) / 2 if cy is None else cy
    return map_path(path, lambda x, y: (cx + (x - cx) * sx, cy + (y - cy) * sy), lambda x, y: (x * sx, y * sy))


def mirror_closed_half(path):
    """Given an open 3-vertex half-shape [tip, side, bottom] (e.g. a half-wing peeking out from
    behind a body), return the closed full shape mirrored about the tip's x."""
    T, L, B = path["v"]; oT, oL, oB = path["o"]; iT, iL, iB = path["i"]
    m = lambda q: [2 * T[0] - q[0], q[1]]
    mt = lambda q: [-q[0], q[1]]
    return {"v": [T, L, B, m(L)], "o": [oT, oL, mt(iB), mt(iL)], "i": [mt(oT), iL, iB, mt(oL)], "c": True}


# ---------------------------------------------------------------- reference transplant
def ease_of(k):
    """Ease tuple from an existing Lottie keyframe (first dimension if per-dimension)."""
    if 'o' not in k or 'i' not in k:
        return EASE
    f = lambda a: a[0] if isinstance(a, list) else a
    return (f(k['o']['x']), f(k['o']['y']), f(k['i']['x']), f(k['i']['y']))


def keys_from(prop_, tf=lambda t: t, vf=lambda v: v, sel=lambda t: True):
    """Copy keyframes from an existing Lottie property into anim()-style tuples, remapping
    time (tf) and value (vf).  Hold keys come through as HOLD."""
    out = []
    for k in prop_['k']:
        if sel(k['t']):
            out.append((tf(k['t']), vf(k['s']), HOLD if k.get('h') else ease_of(k)))
    return out


# ---------------------------------------------------------------- motion helpers
def norm(a):
    while a > 180:
        a -= 360
    while a <= -180:
        a += 360
    return a


def squash_keys(t, amount=0.05, settle=8, peak=None):
    """Body squash event on a bottom-anchored layer: 100 -> (100+a, 100-a) -> 100."""
    peak = peak or (2 if amount >= 0.04 else 3)
    a = amount * 100
    return [(t, [100, 100, 100], (0.333, 0, 0, 1)), (t + peak, [100 + a, 100 - a, 100], EASE),
            (t + settle, [100, 100, 100], EASE)]


def blink_keys(open_, half, closed, times, hold=5, start_open=True):
    """Per-frame shape keys for blinks: open, half, closed (hold frames), half, open."""
    keys = [(0, open_, LIN)] if start_open else []
    for t in times:
        keys += [(t, open_, LIN), (t + 1, half, LIN), (t + 2, closed, LIN),
                 (t + 2 + hold, closed, LIN), (t + 3 + hold, half, LIN), (t + 4 + hold, open_, LIN)]
    keys.sort(key=lambda k: k[0])
    dedup = []
    for k in keys:
        if dedup and dedup[-1][0] == k[0]:
            dedup[-1] = k
        else:
            dedup.append(k)
    return anim(dedup)


def bob_keys(base, t0, t1, amp=0.6, period=60, axis=1, phase=1):
    """Gentle float between t0 and t1 that starts and ends exactly at base (so a prop can be
    grabbed or swapped seamlessly outside the window)."""
    keys = [(t0, list(base), EASE)]
    t, s = t0 + period / 4, phase
    while t < t1 - period / 4:
        v = list(base); v[axis] += s * amp
        keys.append((t, v, EASE)); s = -s; t += period / 2
    keys.append((t1, list(base), EASE))
    return keys


def ik_arm(pivot, hand, target, extra_rot=0):
    """Rigid limb (no elbow) whose shoulder may slide: returns dict(rot, piv, sc) such that a
    layer with anchor=pivot, position=piv, rotation=rot puts `hand` on `target`.
    All points in the parent's space.  Keep slid pivots hidden behind the body/head."""
    reach = math.dist(pivot, hand)
    nat = math.degrees(math.atan2(hand[1] - pivot[1], hand[0] - pivot[0]))
    vx, vy = target[0] - pivot[0], target[1] - pivot[1]
    d = math.hypot(vx, vy) or 1e-9
    ux, uy = vx / d, vy / d
    piv = (target[0] - reach * ux, target[1] - reach * uy)
    return dict(rot=norm(math.degrees(math.atan2(uy, ux)) - nat) + extra_rot, piv=piv, sc=100)
