#!/usr/bin/env python3
"""Summarise a Lottie file so its rig and timing can be understood (and reused) without
reading raw JSON: comps, layer tree with parents, and every animated property with its key
times, value range and easing style.

usage: inspect_lottie.py anim.json [--keys]    (--keys prints every keyframe value)
"""
import argparse, json

ap = argparse.ArgumentParser()
ap.add_argument("anim"); ap.add_argument("--keys", action="store_true")
a = ap.parse_args()
d = json.load(open(a.anim))
TY = {0: "precomp", 1: "solid", 2: "image", 3: "null", 4: "shape", 5: "text"}
PROPS = {"o": "opacity", "r": "rotation", "p": "position", "a": "anchor", "s": "scale"}


def ease_name(k):
    if k.get("h"):
        return "hold"
    if "o" not in k:
        return "-"
    f = lambda v: round(v[0] if isinstance(v, list) else v, 3)
    ox, oy, ix, iy = f(k["o"]["x"]), f(k["o"]["y"]), f(k["i"]["x"]), f(k["i"]["y"])
    if abs(ox - oy) < .02 and abs(ix - iy) < .02:
        return "linear"
    if (ox, oy, ix, iy) == (0.333, 0, 0.667, 1):
        return "easy-ease"
    return f"({ox},{oy},{ix},{iy})"


def fmt(v):
    if isinstance(v, list):
        return "[" + ",".join(f"{x:.3g}" if isinstance(x, (int, float)) else "path" for x in v) + "]"
    return f"{v:.3g}" if isinstance(v, (int, float)) else str(v)


def show_prop(name, p, indent):
    if not isinstance(p, dict):
        return
    if "s" in p and p.get("s") is True:            # separated position
        for ax in ("x", "y", "z"):
            if ax in p:
                show_prop(f"{name}.{ax}", p[ax], indent)
        return
    if p.get("a") != 1:
        return
    ks = p["k"]
    times = [k["t"] for k in ks]
    vals = [k.get("s") for k in ks if "s" in k]
    eases = sorted({ease_name(k) for k in ks[:-1]})
    is_path = vals and isinstance(vals[0], list) and vals[0] and isinstance(vals[0][0], dict)
    rng = "shape morph" if is_path else f"{fmt(vals[0])} .. {fmt(vals[-1])}" if vals else ""
    print(f"{indent}{name}: {len(ks)} keys t={times[0]}..{times[-1]}  {rng}  ease: {', '.join(eases)}")
    if a.keys:
        print(f"{indent}   times: {times}")
        if not is_path:
            print(f"{indent}   values: {[fmt(v) for v in vals]}")


def walk_shapes(items, indent):
    for it in items:
        ty = it.get("ty")
        if ty == "gr":
            walk_shapes(it.get("it", []), indent)
        elif ty == "sh":
            show_prop(f"path '{it.get('nm', '')}'", it.get("ks"), indent)
        elif ty in ("fl", "st"):
            show_prop(f"{'fill' if ty == 'fl' else 'stroke'} opacity", it.get("o"), indent)
            if ty == "st":
                show_prop("stroke width", it.get("w"), indent)
        elif ty == "tm":
            show_prop("trim start", it.get("s"), indent); show_prop("trim end", it.get("e"), indent)
        elif ty == "tr":
            for k, n in (("p", "grp pos"), ("r", "grp rot"), ("s", "grp scale"), ("o", "grp opacity")):
                show_prop(n, it.get(k), indent)


def show_layers(layers, indent=""):
    by = {L.get("ind"): L for L in layers}
    for L in layers:
        par = by.get(L.get("parent"))
        extra = f" parent={L['parent']}({par['nm'] if par else '?'})" if "parent" in L else ""
        ref = f" ref={L['refId']}" if L.get("refId") else ""
        matte = (" matte-source" if L.get("td") else "") + (f" tt={L['tt']}" if L.get("tt") else "")
        print(f"{indent}[{L.get('ind')}] {L.get('nm')}  {TY.get(L.get('ty'), L.get('ty'))}{extra}{ref}{matte}"
              f"  ip..op={L.get('ip')}..{L.get('op')}")
        k = L.get("ks", {})
        st = {n: k[c]["k"] for c, n in PROPS.items() if c in k and isinstance(k[c], dict) and k[c].get("a") == 0}
        if st:
            print(f"{indent}   static: " + "  ".join(f"{n}={fmt(v)}" for n, v in st.items()))
        for c, n in PROPS.items():
            show_prop(n, k.get(c), indent + "   ")
        if L.get("ty") == 4:
            walk_shapes(L.get("shapes", []), indent + "   ")
        if L.get("masksProperties"):
            print(f"{indent}   masks: {len(L['masksProperties'])}")


print(f"{d.get('nm')}  {d['w']}x{d['h']}  {d['fr']}fps  frames {d.get('ip')}..{d['op']}"
      f"  ({(d['op'] - d.get('ip', 0)) / d['fr']:.2f}s)  lottie v{d.get('v')}")
if d.get("markers"):
    print("markers:", [(m.get("tm"), m.get("cm")) for m in d["markers"]])
print("\n== root layers")
show_layers(d["layers"])
for asset in d.get("assets", []):
    if "layers" in asset:
        print(f"\n== precomp {asset['id']} '{asset.get('nm', '')}'")
        show_layers(asset["layers"], "  ")
