#!/usr/bin/env python3
"""Worked example: the tosi owl lands, catches and puts on VR goggles, a cube and two floating
panels appear, it pulls one panel over to look at it and puts it back, then everything
reverses and it flies off.  20 s loop, 48x48 @30fps, transparent.

What it demonstrates (see references/techniques.md):
  * rest pose rebuilt from the logo SVG so standing frames match the logo exactly
  * flight / landing / take-off keyframes transplanted from an animator's Lottie
  * arm-wings from a second SVG driven by ik_arm() with a sliding shoulder
  * folded wing <-> arm swaps (tuck by scaling into the shoulder)
  * goggles squashed by shape morph (not layer scale) when pushed up
  * a "held prop": a second copy of the panel parented to the arm, anchored at the grip,
    counter-rotated, swapped in with hold keyframes on the same frame
  * cube draw-on / erase with trim paths, panel float with bob_keys()

usage: python3 build_owl_vr.py [ASSETS_DIR] [OUT_JSON]
"""
import json, math, sys, copy, os
import xml.etree.ElementTree as ET
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "scripts"))
import lottie_lib
from lottie_lib import *

ASSETS = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "..", "assets")
OUT = sys.argv[2] if len(sys.argv) > 2 else "tosi-owl-vr.json"
OLD_JSON = os.path.join(ASSETS, "tosi-animator-reference.json")
FAV_SVG = os.path.join(ASSETS, "tosi-3d-favicon.svg")
OLD_SVG = os.path.join(ASSETS, "tosi-platform-day.svg")
OP = 600
lottie_lib.DEFAULT_OP = OP
OX, OY = 24.0, 24.2            # owl-space origin in comp at rest
TO = 500 - 195                 # takeoff time offset (old 195 -> new 500)

def svg_paths(fn):
    root = ET.parse(fn).getroot()
    out = []
    for p in root.iter('{http://www.w3.org/2000/svg}path'):
        st = dict(kv.split(':') for kv in p.get('style').strip(';').split(';'))
        out.append((p.get('id'), p.get('d'), st))
    return out

FAV = {i: (d, st) for i, d, st in svg_paths(FAV_SVG)}
fq = lambda x, y: (2 * x - OX, 2 * y - OY)          # favicon -> owl space
fc = lambda x, y: (2 * x, 2 * y)                    # favicon -> comp space
oq = lambda x, y: (x - 24, y - 24.7)                # platform-day svg -> owl space

def favpath(pid, f=fq):
    return lottie_path(FAV[pid][0], f)

# ---------------------------------------------------------------- old lottie
OLD = json.load(open(OLD_JSON))
OL = {l['nm']: l for l in OLD['assets'][0]['layers']}

def tmap(t):
    return t if t <= 59 else t + TO

def old_keys(prop_, tf=tmap, vf=lambda v: v, sel=lambda t: True):
    return keys_from(prop_, tf, vf, sel)

# ---------------------------------------------------------------- owl geometry
head = favpath('Path-7')
hx0, hy0, hx1, hy1 = bbox(head); HC = ((hx0 + hx1) / 2, (hy0 + hy1) / 2)
body = favpath('Path-11')
bx0, by0, bx1, by1 = bbox(body); BB = ((bx0 + bx1) / 2, by1)          # body anchor: bottom centre
center_line = favpath('Path-8')
gog = favpath('Path_142')
gx0, gy0, gx1, gy1 = bbox(gog); GC = ((gx0 + gx1) / 2, (gy0 + gy1) / 2)
SQ = 0.5
gog_up = map_path(gog, lambda x, y: (x, GC[1] + (y - GC[1]) * SQ), lambda x, y: (x, y * SQ))
EYE_TOP = fq(0, 7.25478)[1]
LIFT = (EYE_TOP - 2.6) - (GC[1] + (gy1 - GC[1]) * SQ)    # pushed-up goggles clear the eyes
print("goggles pushed-up top in comp y:", OY + GC[1] + (gy0 - GC[1]) * SQ + LIFT - 1)

def eye_shapes(x, ytop, ybot):
    def P(a, b):
        return {"i": [[0, 0], [0, 0]], "o": [[0, 0], [0, 0]], "v": [list(a), list(b)], "c": False}
    return (P((x, ytop), (x, ybot)), P((x + 0.016, ybot - 0.992), (x, ybot)),
            P((x + 0.698, ybot + 0.003), (x - 0.549, ybot)))

EYES = [eye_shapes(*fq(10.0048, 7.25478), fq(0, 8.25478)[1]),
        eye_shapes(*fq(14.0048, 7.25478), fq(0, 8.25478)[1])]

def folded_wing(pid):
    p = favpath(pid)
    T, L, B = p["v"]; oT, oL, oB = p["o"]; iT, iL, iB = p["i"]
    m = lambda q: [2 * T[0] - q[0], q[1]]
    mt = lambda q: [-q[0], q[1]]
    return {"v": [T, L, B, m(L)], "o": [oT, oL, mt(iB), mt(iL)],
            "i": [mt(oT), iL, iB, mt(oL)], "c": True}, tuple(T)

WING = {'L': folded_wing('Path-6'), 'R': folded_wing('Path_Copy-2')}
def _wsc(extra):
    U, D = [100, 100, 100], [0, 0, 100]
    k = [(0, D, HOLD), (50, D, EASE), (57, U, EASE), (74, U, EASE), (78, D, HOLD), (102, D, EASE), (108, U, EASE)]
    k += extra
    k += [(392, U, EASE), (396, D, HOLD), (452, D, EASE), (458, U, EASE), (500, U, EASE), (504, D, HOLD)]
    return k
WSC = {'L': _wsc([]), 'R': _wsc([(210, [100, 100, 100], EASE), (214, [0, 0, 100], HOLD),
                                 (304, [0, 0, 100], EASE), (312, [100, 100, 100], EASE)])}

# arms from the platform-day svg
OLDP = svg_paths(OLD_SVG)
ARM = {}
for pid, d, st in OLDP:
    if st.get('fill') == '#9e9e9e' and d.startswith('M7.48'):
        ARM['L'] = lottie_path(d, oq)
    if st.get('fill') == '#9e9e9e' and d.startswith('M40.5'):
        ARM['R'] = lottie_path(d, oq)
PIV = {'L': oq(16.5, 22), 'R': oq(31.5, 22)}
HAND = {'L': oq(5, 21), 'R': oq(43, 21)}
REACH = math.dist(PIV['L'], HAND['L'])
NAT = {s: math.degrees(math.atan2(HAND[s][1] - PIV[s][1], HAND[s][0] - PIV[s][0])) for s in 'LR'}
STOW = {'L': dict(rot=70, piv=(-6.0, -7.0), sc=18), 'R': dict(rot=-70, piv=(6.0, -7.0), sc=18)}

def ik(side, target, extra_rot=0):
    """full-length arm whose hand centre lands on target (owl space); shoulder slides"""
    p0 = PIV[side]
    vx, vy = target[0] - p0[0], target[1] - p0[1]
    d = math.hypot(vx, vy); ux, uy = vx / d, vy / d
    piv = (target[0] - REACH * ux, target[1] - REACH * uy)
    rot = norm(math.degrees(math.atan2(uy, ux)) - NAT[side]) + extra_rot
    return dict(rot=rot, piv=piv, sc=100)

def q_of_comp(x, y):
    return (x - OX, y - OY)

def mirror_pose_target(t):
    return (-t[0], t[1])

# ---------------------------------------------------------------- timeline
BLINKS_SHORT = [8]
BLINKS = [47, 64, 128, 180, 258, 300, 350, 418, 470]
SQUASH_SMALL = [84, 174, 196, 320, 344, 404, 444]
SQUASH_BIG = [98]
G_ON, G_OFF = 70, 456                       # goggles visible window
CUBE_IN, CUBE_OUT = 112, 410
PANEL_IN, PANEL_OUT = 146, 370
GRAB, RELEASE = 222, 300

# panel geometry (comp space)
PW, PH = 12, 9
PA = (39.0, 33.0)          # panel A (handled) centre
PB = (10.0, 12.0)          # panel B centre
GRIP = (3.0, 0.0)          # grip point in panel-local coords
PA2 = (40.0, 21.0)         # where the owl drags panel A

# face look offsets (relative to head)
LOOK = [(70, (0, 0), SNAP), (76, (0, -1.5), EASE), (86, (0, -1.5), EASE), (92, (0, 0), EASE),
        (166, (0, 0), SNAP), (174, (-2, -1), EASE), (188, (-2, -1), SNAP), (196, (1.33, 1.0), EASE),
        (224, (1.33, 1.0), EASE), (240, (1.33, -0.3), EASE), (284, (1.33, -0.3), EASE),
        (296, (1.33, 1.0), EASE), (312, (1.33, 1.0), SNAP), (320, (0, 0), EASE),
        (336, (0, 0), SNAP), (344, (-2, -1), EASE), (356, (-2, -1), SNAP), (364, (0, 0), EASE)]

layers = []
IND = {}
def add(L):
    L["ind"] = len(layers) + 1; IND[L["nm"]] = L["ind"]; layers.append(L); return L["ind"]

# nulls first get fixed indices so children can reference them
NULL_MAIN, NULL_WIG = 100, 101

# ---------------------------------------------------------------- Main_con / Wiggle_Y
mc = OL['Main_con']['ks']
mp = old_keys(mc['p'], vf=lambda v: [v[0] * 0.1, v[1] * 0.1, 0])
ms = old_keys(mc['s'])
wy = OL['Wiggle_Y']['ks']
wr = old_keys(wy['r'])
wpy = old_keys(wy['p']['y'], vf=lambda v: [v[0] * 0.1])
main_null = layer("Main_con", ty=3, k=ks(p=anim(mp), s=anim(ms), o=0))
main_null["ind"] = NULL_MAIN
wig_null = layer("Wiggle_Y", ty=3, parent=NULL_MAIN,
                 k={"o": static(0), "r": anim(wr), "a": static([0, 0, 0]), "s": static([100, 100, 100]),
                    "p": {"s": True, "x": static(0), "y": anim(wpy)}})
wig_null["ind"] = NULL_WIG

# ---------------------------------------------------------------- Body
bpos = old_keys(OL['Body']['ks']['p'], vf=lambda v: [BB[0], BB[1] + (v[1] - 15), 0])
# animator's crouch left the body sitting on the legs for the whole flight out;
# spring it back up as the owl leaves the ground so the feet dangle normally
bpos = [(t, v, OUTQ if t == 512 else e) for t, v, e in bpos] + [(519, [BB[0], BB[1] + 1.2, 0], EASE)]   # half-tucked feet in flight
bscale = old_keys(OL['Body']['ks']['s'], sel=lambda t: t <= 59 or t >= 195)
def squash(t, big):
    if big:
        return [(t, [100, 100, 100], (0.333, 0, 0, 1)), (t + 2, [105, 95, 100], EASE), (t + 7, [100, 100, 100], EASE)]
    return [(t, [100, 100, 100], (0.333, 0, 0, 1)), (t + 3, [102, 98, 100], EASE), (t + 8, [100, 100, 100], EASE)]
for t in SQUASH_SMALL:
    assert not (GRAB - 8 <= t <= RELEASE), t
    bscale += squash(t, False)
for t in SQUASH_BIG:
    bscale += squash(t, True)

# ---------------------------------------------------------------- Head / Face / Goggles
def look_keys(scale_x, scale_y, base):
    return [(t, [base[0] + d[0] * scale_x, base[1] + d[1] * scale_y, 0], e) for t, d, e in LOOK]

head_keys = look_keys(0.9, 0.5, HC)
face_keys = look_keys(1.0, 1.0, HC)

def blink_keys(eye):
    o, h, c = eye
    keys = [(0, o, LIN)]
    for t in BLINKS_SHORT:
        keys += [(t, o, LIN), (t + 1, h, LIN), (t + 2, c, LIN), (t + 5, c, LIN), (t + 6, h, LIN), (t + 7, o, LIN)]
    for t in BLINKS:
        keys += [(t, o, LIN), (t + 1, h, LIN), (t + 2, c, LIN), (t + 7, c, LIN), (t + 8, h, LIN), (t + 9, o, LIN)]
    return anim(keys)

face_shapes = [group("Eye_L", shp(blink_keys(EYES[0])), stroke('#000000', 2)),
               group("Eye_R", shp(blink_keys(EYES[1])), stroke('#000000', 2)),
               group("Centre", shp(center_line), stroke('#000000', 2))]
head_shapes = [group("Head", shp(head), stroke('#000000', 2), fill('#ffffff'))]

gpos = [(G_ON, [GC[0], GC[1] + LIFT - 24, 0], (0.2, 0.45, 0.55, 1)), (84, [GC[0], GC[1] + LIFT, 0], OUTQ),
        (87, [GC[0], GC[1] + LIFT + 1.5, 0], EASE), (90, [GC[0], GC[1] + LIFT, 0], EASE),
        (97, [GC[0], GC[1] + 1.2, 0], EASE), (101, [GC[0], GC[1], 0], EASE)]
gpos += [(t, [GC[0] + d[0] * 1.15, GC[1] + d[1] * 1.15, 0], e) for t, d, e in LOOK if 150 < t < 380]
gpos += [(400, [GC[0], GC[1], 0], EASE), (403, [GC[0], GC[1] + 0.8, 0], EASE),
         (410, [GC[0], GC[1] + LIFT, 0], EASE), (440, [GC[0], GC[1] + LIFT, 0], FAST),
         (445, [GC[0] + 0.5, GC[1] + LIFT - 9, 0], LIN), (455, [GC[0] + 2, GC[1] + LIFT - 50, 0], EASE)]
gshape = anim([(G_ON, gog_up, EASE), (90, gog_up, EASE), (97, gog, EASE), (403, gog, EASE), (410, gog_up, EASE)])
goggles = layer("Goggles", [group("Goggles", shp(gshape), stroke('#000000', 2, cap=1, join=1),
                                  fill('#ff7bac', 75, rule=2))],
                k=ks(p=anim(gpos), a=(GC[0], GC[1], 0),
                     r=anim([(0, 0, EASE), (440, 0, FAST), (445, -10, LIN), (455, -40, EASE)]),
                     o=anim([(0, 0, HOLD), (G_ON, 100, HOLD), (G_OFF, 0, HOLD)])))

# ---------------------------------------------------------------- folded wings
def wing_layer(side):
    """Folded favicon wing; shown while standing, tucked (scaled into the shoulder) when the arm is out."""
    path, tip = WING[side]
    return layer("Wing_" + side, [group("Wing", shp(path), stroke('#000000', 2), fill('#9e9e9e'))],
                 k=ks(p=(tip[0], tip[1], 0), a=(tip[0], tip[1], 0), s=anim(WSC[side])))

# ---------------------------------------------------------------- arms
def arm_layer(side):
    sgn = 1 if side == 'L' else -1
    T = lambda tgt: tgt if side == 'L' else mirror_pose_target(tgt)
    stow = STOW[side]
    rest = dict(rot=0, piv=PIV[side], sc=100)
    poses = []   # (t, pose, ease)
    # flight in: animator's wing rotation, remapped so 'old 62' ~ arm level
    for t, v, e in old_keys(OL['Wing_L']['ks']['r'], sel=lambda t: t <= 47):
        poses.append((t, dict(rest, rot=sgn * (v[0] - 58)), e))
    poses.append((59, stow, EASE))
    # goggles on
    up_t, on_t = (-17.5, LIFT + GC[1]), (-18, GC[1])
    poses += [(74, stow, EASE), (82, ik(side, T(up_t)), EASE), (84, ik(side, T(up_t)), EASE),
              (87, ik(side, T((up_t[0], up_t[1] + 1.5))), EASE), (90, ik(side, T(up_t)), EASE),
              (98, ik(side, T(on_t)), EASE), (100, ik(side, T(on_t)), EASE), (108, stow, EASE)]
    if side == 'R':
        g1 = q_of_comp(PA[0] + GRIP[0], PA[1] + GRIP[1])
        g2 = q_of_comp(PA2[0] + GRIP[0], PA2[1] + GRIP[1])
        poses += [(210, stow, EASE), (GRAB, ik('R', g1), EASE), (224, ik('R', g1), EASE),
                  (242, ik('R', g2), EASE), (250, ik('R', g2), EASE),
                  (258, ik('R', (g2[0] - 1.5, g2[1] + 0.8)), EASE), (266, ik('R', (g2[0] + 1.0, g2[1] - 0.5)), EASE),
                  (274, ik('R', g2), EASE), (280, ik('R', g2), EASE),
                  (296, ik('R', g1), EASE), (RELEASE, ik('R', g1), EASE), (312, stow, EASE)]
    # goggles off + toss
    poses += [(392, stow, EASE), (400, ik(side, T(on_t)), EASE), (403, ik(side, T((on_t[0], on_t[1] + 0.8))), EASE),
              (410, ik(side, T(up_t)), EASE), (440, ik(side, T(up_t)), FAST),
              (446, ik(side, T(up_t), extra_rot=sgn * 35), EASE), (456, stow, EASE)]
    # takeoff: animator's wing flaps again
    poses.append((500, stow, (0.23, 0, 0.069, 1)))
    for t, v, e in old_keys(OL['Wing_L']['ks']['r'], sel=lambda t: t >= 207):
        poses.append((t, dict(rest, rot=sgn * (v[0] - 58)), e))
    poses.sort(key=lambda p: p[0])
    vis = [(0, 100, HOLD), (59, 0, HOLD), (74, 100, HOLD), (108, 0, HOLD)]
    if side == 'R':
        vis += [(210, 100, HOLD), (312, 0, HOLD)]
    vis += [(392, 100, HOLD), (456, 0, HOLD), (500, 100, HOLD)]
    k = ks(p=anim([(t, [p['piv'][0], p['piv'][1], 0], e) for t, p, e in poses]),
           a=(PIV[side][0], PIV[side][1], 0),
           r=anim([(t, p['rot'], e) for t, p, e in poses]),
           s=anim([(t, [p['sc'], p['sc'], 100], e) for t, p, e in poses]),
           o=anim(vis))
    L = layer("Arm_" + side, [group("Arm", shp(ARM[side]), stroke('#000000', 2), fill('#9e9e9e'))], k=k)
    return L, poses

# ---------------------------------------------------------------- legs
def leg_layer(side):
    old = OL['Leg_' + side]
    pid = 'Path_Copy-4' if side == 'L' else 'Path-10'
    apex = favpath(pid)["v"][1]
    c = (apex[0], apex[1] + 1)
    pk = old_keys(old['ks']['p'], vf=lambda v: [c[0], c[1] + (v[1] - 17.942), 0])
    shape_ks = old['shapes'][0]['it'][0]['ks']
    return layer("Leg_" + side, [group("Leg", shp(copy.deepcopy(shape_ks)), stroke('#000000', 2))],
                 k=ks(p=anim(pk)))

# ---------------------------------------------------------------- cube
CT = '#00a79e'
def cube_layers():
    def fade(peak, t_in, t_out):
        return anim([(0, 0, EASE), (t_in, 0, EASE), (t_in + 12, peak, EASE),
                     (t_out, peak, EASE), (t_out + 8, 0, EASE)])
    panels = [('Path', 70, 0), ('Path-1', 30, 2), ('Path_Copy', 40, 3), ('Path_Copy-1', 20, 4), ('Path_Copy_1', 10, 5)]
    back_items = []
    # back wall outline
    back_items.append(group("BackWall", shp(favpath('Cube', fc)),
                            trim(anim([(0, 0, EASE), (CUBE_OUT + 14, 0, EASE), (CUBE_OUT + 26, 100, EASE)]),
                                 anim([(0, 0, EASE), (CUBE_IN, 0, OUTQ), (CUBE_IN + 10, 100, EASE)])),
                            stroke(CT, 1)))
    for n, pid in enumerate(['Path-2', 'Path-3', 'Path-4', 'Path-5']):
        p = favpath(pid, fc)
        a, b = p["v"]
        if a[0] in (2.0, 46.0) or a[1] in (2.0, 46.0) or abs(a[0] - 2) < .1 or abs(a[0] - 46) < .1:
            p["v"] = [b, a]           # draw inner -> outer
        t0 = CUBE_IN + 6 + n
        back_items.append(group("Edge" + str(n), shp(p),
                                trim(0, anim([(0, 0, EASE), (t0, 0, OUTQ), (t0 + 6, 100, EASE),
                                              (CUBE_OUT + 6 + n, 100, EASE), (CUBE_OUT + 12 + n, 0, EASE)])),
                                stroke(CT, 1)))
    for pid, peak, stagger in panels:
        back_items.append(group("Side_" + pid, shp(favpath(pid, fc)), {"ty": "fl", "c": static(col(CT)),
                                "o": fade(peak, CUBE_IN + 10 + stagger, CUBE_OUT + stagger), "r": 1, "nm": "Fill"}))
    front = group("Front", shp(favpath('Path-12', fc)),
                  trim(anim([(0, 0, EASE), (CUBE_OUT + 4, 0, EASE), (CUBE_OUT + 16, 100, EASE)]),
                       anim([(0, 0, EASE), (CUBE_IN + 6, 0, OUTQ), (CUBE_IN + 18, 100, EASE)])),
                  stroke(CT, 1))
    return layer("Cube_Front", [front]), layer("Cube_Back", back_items)

# ---------------------------------------------------------------- panels
def panel_shapes(kind):
    w, h = PW, PH
    items = []
    if kind == 'A':
        lines = [((-4, -0.5), (3.5, -0.5)), ((-4, 1.5), (1.5, 1.5)), ((-4, 3.0), (2.5, 3.0))]
        for n, (a, b) in enumerate(lines):
            items.append(group("Line%d" % n, shp({"i": [[0, 0], [0, 0]], "o": [[0, 0], [0, 0]], "v": [list(a), list(b)], "c": False}),
                               stroke('#00857d', 0.8, 90)))
        items.append(group("Dot", {"ty": "el", "p": static([3.6, -3.0]), "s": static([1.4, 1.4]), "nm": "Dot"},
                           fill('#ff7bac', 90)))
    else:
        for n, (x, hh) in enumerate([(-3, 2.0), (-1, 3.5), (1, 2.5), (3, 4.5)]):
            items.append(group("Bar%d" % n, shp({"i": [[0, 0], [0, 0]], "o": [[0, 0], [0, 0]], "v": [[x, 3.2], [x, 3.2 - hh]], "c": False}),
                               stroke('#00857d', 1.0, 90, cap=1)))
    items.append(group("Header", shp({"i": [[0, 0], [0, 0]], "o": [[0, 0], [0, 0]], "v": [[-w / 2 + 1.2, -h / 2 + 1.6], [w / 2 - 1.2, -h / 2 + 1.6]], "c": False}),
                       stroke('#00857d', 0.6, 75)))
    items.append(group("Frame", {"ty": "rc", "p": static([0, 0]), "s": static([w, h]), "r": static(1.5), "nm": "Rect", "d": 1},
                       stroke('#00857d', 0.75, 95), fill('#f2fffe', 58)))
    return items

def bob(base, t0, t1, amp=0.6, period=60, phase=0):
    keys, t, s = [], t0, 1 if phase == 0 else -1
    keys.append((t0, [base[0], base[1], 0], EASE))
    t = t0 + period / 4
    while t < t1 - period / 4:
        keys.append((t, [base[0], base[1] + s * amp, 0], EASE)); s = -s; t += period / 2
    keys.append((t1, [base[0], base[1], 0], EASE))
    return keys

def panel_world(name, kind, base, t_in, t_out, hide=None, bob_windows=None):
    pk = [(0, [base[0], base[1], 0], EASE)]
    for a, b in (bob_windows or [(t_in + 12, t_out)]):
        pk += bob(base, a, b, phase=0 if kind == 'A' else 1)
    sc = anim([(0, [70, 70, 100], EASE), (t_in, [70, 70, 100], OUTQ), (t_in + 12, [100, 100, 100], EASE),
               (t_out, [100, 100, 100], EASE), (t_out + 10, [80, 80, 100], EASE)])
    op = [(0, 0, EASE), (t_in, 0, EASE)]
    if hide:
        op += [(t_in + 10, 100, HOLD), (hide[0], 0, HOLD), (hide[1], 100, EASE)]
    else:
        op += [(t_in + 10, 100, EASE)]
    op += [(t_out, 100, EASE), (t_out + 10, 0, EASE)]
    return layer(name, panel_shapes(kind), k=ks(p=anim(pk), s=sc, o=anim(op)))

# ---------------------------------------------------------------- assemble
cube_front, cube_back = cube_layers()
armL, posesL = arm_layer('L')
armR, posesR = arm_layer('R')

add(cube_front)
add(panel_world("Panel_B", 'B', PB, PANEL_IN, PANEL_OUT + 4))
held_idx = add(layer("Panel_A_held", panel_shapes('A')))
add(panel_world("Panel_A", 'A', PA, PANEL_IN + 4, PANEL_OUT, hide=(GRAB, RELEASE),
                bob_windows=[(PANEL_IN + 16, 196), (320, PANEL_OUT)]))
add(goggles)
add(layer("Face", face_shapes, k=ks(p=anim(face_keys), a=(HC[0], HC[1], 0))))
add(layer("Head", head_shapes, k=ks(p=anim(head_keys), a=(HC[0], HC[1], 0))))
add(layer("Body", [group("Body", shp(body), stroke('#000000', 2), fill('#e4e4e4', rule=2))],
          k=ks(p=anim(bpos), a=(BB[0], BB[1], 0), s=anim(bscale))))
add(leg_layer('L')); add(leg_layer('R'))
add(armL); add(armR)
add(wing_layer('L')); add(wing_layer('R'))
add(cube_back)
layers.append(main_null); layers.append(wig_null)

# parenting
for nm in ("Face", "Goggles"):
    layers[IND[nm] - 1]["parent"] = IND["Head"]
layers[IND["Head"] - 1]["parent"] = IND["Body"]
for nm in ("Body", "Leg_L", "Leg_R"):
    layers[IND[nm] - 1]["parent"] = NULL_WIG
for nm in ("Arm_L", "Arm_R", "Wing_L", "Wing_R"):
    layers[IND[nm] - 1]["parent"] = IND["Body"]

# held panel: parented to the right arm, anchored at the grip point, sitting on the hand,
# counter-rotating the arm so it stays upright (plus a little deliberate tilt)
tilt = {GRAB: 0, 242: -6, 250: -4, 258: 4, 266: -3, 274: 0, 280: 0, 296: 0, RELEASE: 0}
win = [(t, p, e) for t, p, e in posesR if GRAB <= t <= RELEASE]
held = layers[held_idx - 1]
held["parent"] = IND["Arm_R"]
held["ks"] = ks(p=(HAND['R'][0], HAND['R'][1], 0), a=(GRIP[0], GRIP[1], 0),
                r=anim([(0, -win[0][1]['rot'], EASE)] + [(t, -p['rot'] + tilt.get(t, 0), e) for t, p, e in win]),
                o=anim([(0, 0, HOLD), (GRAB, 100, HOLD), (RELEASE, 0, HOLD)]))

out = {"v": "5.9.6", "fr": 30, "ip": 0, "op": OP, "w": 48, "h": 48, "nm": "tosi_owl_vr", "ddd": 0,
       "assets": [], "layers": layers, "markers": [
           {"tm": 0, "cm": "fly in", "dr": 0}, {"tm": 72, "cm": "goggles on", "dr": 0},
           {"tm": CUBE_IN, "cm": "cube in", "dr": 0}, {"tm": PANEL_IN, "cm": "panels in", "dr": 0},
           {"tm": GRAB, "cm": "grab panel", "dr": 0}, {"tm": RELEASE, "cm": "release panel", "dr": 0},
           {"tm": 392, "cm": "goggles off", "dr": 0}, {"tm": CUBE_OUT, "cm": "cube out", "dr": 0},
           {"tm": 500, "cm": "take off", "dr": 0}]}
json.dump(out, open(OUT, "w"), separators=(",", ":"))
print("wrote", OUT, "layers:", len(layers), "reach:", round(REACH, 2), "LIFT:", round(LIFT, 2))
