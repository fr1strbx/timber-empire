"""Blender 4.3, CPU Cycles. Grid coordinates, map x right/down, y left/down, height upwards.
blender -b -t 4 -P build.py -- 2048 house_workers_v2 house_forester_lvl2 house_forester_v2 carpenter_lvl1
"""

import json
import math
import os
import random
import sys
from math import sqrt
from pathlib import Path

import bpy
from mathutils import Vector as V

folder = Path(__file__).resolve().parent
outdir = Path(os.environ["TE_ART_OUT"])
outdir.mkdir(parents=True, exist_ok=True)
res, *keys = sys.argv[sys.argv.index("--") + 1 :]
res = int(res)


def surf(path, gain):
    m = bpy.data.materials.new(path + str(gain))
    m.use_nodes = True
    n = m.node_tree.nodes
    n.clear()
    connect = m.node_tree.links.new
    if path.startswith("#"):
        t = n.new("ShaderNodeRGB")
        t.outputs[0].default_value = (*[pow(int(path[i : i + 2], 16) / 255, 2.2) for i in [1, 3, 5]], 1)
    else:
        t = n.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(str(folder / (path + ".png")), check_existing=True)
        t.interpolation = "Linear"
    mul = n.new("ShaderNodeVectorMath")
    mul.operation = "SCALE"
    connect(t.outputs[0], mul.inputs[0])
    mul.inputs["Scale"].default_value = gain
    d = n.new("ShaderNodeBsdfDiffuse")
    connect(mul.outputs[0], d.inputs[0])
    em = n.new("ShaderNodeEmission")
    connect(mul.outputs[0], em.inputs[0])
    mix = n.new("ShaderNodeMixShader")
    mix.inputs[0].default_value = 0.29
    connect(d.outputs[0], mix.inputs[1])
    connect(em.outputs[0], mix.inputs[2])
    out = n.new("ShaderNodeOutputMaterial")
    if path == "horse":
        clear = n.new("ShaderNodeBsdfTransparent")
        alpha = n.new("ShaderNodeMixShader")
        connect(t.outputs[1], alpha.inputs[0])
        connect(clear.outputs[0], alpha.inputs[1])
        connect(em.outputs[0], alpha.inputs[2])
        connect(alpha.outputs[0], out.inputs[0])
    else:
        connect(mix.outputs[0], out.inputs[0])
    return m


wood = (644, 801, 1242, 852)
warm = (642, 868, 1246, 922)
oak = (643, 940, 1244, 986)
dark = (636, 1007, 1242, 1069)
beam = (635, 1087, 1244, 1143)
bark = (639, 1160, 1242, 1241)
stone = (8, 635, 615, 830)
brick = (632, 633, 1244, 782)


def face(points, tex=wood, gain=1, wall=False, vertical=False):
    if isinstance(tex, str):
        path = tex
        tex = [(0, 0)] * len(points)
    elif tex[-1] in ("trade", "horse"):
        path = tex[-1]
        tex = tex[:-1]
    else:
        path = "walls" if wall else "surfaces"
    mat = (path, round(gain, 2))
    if mat not in mats:
        mats[mat] = surf(*mat)
    if len(tex) == 4 and not isinstance(tex[0], tuple):
        l, t, r, b = tex
        tex = [(l, t), (r, t), (r, b), (l, b)]
        if vertical:
            tex = [tex[i] for i in (3, 0, 1, 2)]
    polys.append(
        (list(range(len(vertices), len(vertices) + len(points))), list(tex), list(mats).index(mat))
    )
    vertices.extend([(u, -v, z) for u, v, z in points])


def box(a, b, c, d, lo, hi, tex=wood, gain=1, up=False, cap=None):
    # a <= x <= b, c <= y <= d
    face([(a, d, hi), (b, d, hi), (b, d, lo), (a, d, lo)], tex, gain, False, up)
    face([(b, c, hi), (a, c, hi), (a, c, lo), (b, c, lo)], tex, gain * 0.79, False, up)
    face([(b, d, hi), (b, c, hi), (b, c, lo), (b, d, lo)], tex, gain * 0.81, False, up)
    face([(a, c, hi), (a, d, hi), (a, d, lo), (a, c, lo)], tex, gain, False, up)
    face([(a, c, hi), (b, c, hi), (b, d, hi), (a, d, hi)], cap or tex, gain)
    face([(a, d, lo), (b, d, lo), (b, c, lo), (a, c, lo)], tex, gain * 0.4)


def bar(p, q, w, tex=wood, gain=1, facets=6):
    v = V(q) - V(p)
    n = v.normalized()
    u = n.orthogonal().normalized() * (w / 2)
    l = n.cross(u)
    offsets = [
        u * math.cos(i * math.tau / facets) + l * math.sin(i * math.tau / facets) for i in range(facets)
    ]
    for i, o in enumerate(offsets):
        a = offsets[i - 1]
        face([V(p) + o, V(q) + o, V(q) + a, V(p) + a], tex, gain)
    for end in (p, q):
        if facets >= 10 and not isinstance(tex, str):
            face(
                [V(end) + o for o in offsets],
                [
                    (86 + 22 * math.cos(i * math.tau / facets), 850 + 22 * math.sin(i * math.tau / facets))
                    for i in range(facets)
                ],
                gain,
                True,
            )
        elif isinstance(tex, str):
            face([V(end) + o for o in offsets], [(0, 0)] * facets, gain * 0.7)
        else:
            face(
                [V(end) + o for o in offsets],
                [
                    (738 + 50 * math.cos(i * math.tau / facets), 960 + 21 * math.sin(i * math.tau / facets))
                    for i in range(facets)
                ],
                gain,
            )


def front(a, b, y, h, z, tex, g=1):
    face([(a, y, z), (b, y, z), (b, y, h), (a, y, h)], tex, g, True)


def flank(x, c, d, h, z, tex, g=0.88):
    face([(x, d, z), (x, c, z), (x, c, h), (x, d, h)], tex, g, True)


def stairs(x, y, dx, dy, width, rise, steps, tex):
    for i in range(steps):
        u = x + dx * i / steps
        v = y + dy * i / steps
        w = width / 2
        z = rise * (steps - i) / steps
        bounds = (
            u - w if dy else u,
            u + w if dy else u + dx / steps,
            v - w if dx else v,
            v + w if dx else v + dy / steps,
        )
        box(*bounds, 0, z - 0.018, tex, 0.48)
        box(*bounds, z - 0.018, z, tex, 1.28)


def roof(a, b, c, d, e, peak, slate=False, flip=False, n=1):
    mid = (a + b) / 2
    mat = dark if slate else warm

    def P(x, y, h):
        return (y, x, h) if flip else (x, y, h)

    edges = [7, 86, 164, 241, 324, 403, 481, 558, 619] if slate else [7, 93, 176, 259, 345, 431, 519, 615]
    l, r = (631, 1248) if slate else (7, 621)
    if slate == "straw":
        edges = [631, 815, 1024, 1244]
        l, r = 632, 1247
    for x in [a, b]:

        def slope(t, y, z=0):
            return P(mid + (x - mid) * t, y, peak + (e - peak) * t + z)

        for i, (u, v) in enumerate(zip(edges, edges[1:])):
            top = i / (len(edges) - 1)
            bot = (i + 1) / (len(edges) - 1)
            for j in range(n):
                y0 = c + (d - c) * j / n
                y1 = y0 + (d - c) / n
                face(
                    [slope(top, y1), slope(top, y0), slope(bot, y0, 0.019), slope(bot, y1, 0.019)],
                    (l, u, r, v, "trade") if slate == "straw" else (l, u, r, v),
                    0.94,
                )
                face(
                    [slope(bot, y1, 0.019), slope(bot, y0, 0.019), slope(bot, y0), slope(bot, y1)],
                    bark,
                    0.6,
                )
        bar(P(x, c, e - 0.028), P(x, d, e - 0.028), 0.084, mat, 0.85)
        for y in [c, d]:
            bar(P(mid, y, peak - 0.014), P(x, y, e - 0.014), 0.112, mat)
            bar(P(mid, y, peak + 0.023), P(x, y, e + 0.025), 0.041, wood, 0.9)
    bar(P(mid, c - 0.048, peak + 0.018), P(mid, d + 0.049, peak + 0.018), 0.116, wood, 1.03, 8)


def chimney(x, y, z, size, grey=False):
    t = stone if grey else brick
    for i in range(3):
        s = size * 0.5
        box(x - s, x + s, y - s, y + s, z - 0.78 + i * 0.24, z - 0.54 + i * 0.24, t, 0.84)
    s = size * 0.62
    box(x - s, x + s, y - s, y + s, z - 0.06, z + 0.016, stone)
    box(x - s * 0.65, x + s * 0.65, y - s * 0.65, y + s * 0.65, z + 0.016, z + 0.018, "#271916")


def ivy(x, y, z, dx, dy, dz, count):
    for i in range(count):
        u = x + dx * i / count + random.uniform(-0.038, 0.04)
        v = y + dy * i / count + random.uniform(-0.015, 0.028)
        h = z + dz * i / count + random.uniform(-0.012, 0.018)
        for sign in [-1, 1]:
            f = random.uniform(0.045, 0.09)
            j = random.uniform(0.04, 0.086) * sign
            col = random.choice(["#587326", "#8e9f28", "#57702b", "#aac146", "#566b1b", "#959d34"])
            face(
                [
                    (u, v, h),
                    (u + j * 0.8, v + f * 0.1, h + 0.01),
                    (u + j * 1.5, v + f * 0.7, h - f),
                    (u + j * 0.2, v + f, h - f * 0.65),
                ],
                col,
            )


def raise_course(start, height):
    # Seat the upper timberwork as a unit on top of a taller lintel.
    vertices[start:] = [(x, y, z + height) for x, y, z in vertices[start:]]


def manager():
    a, b, c, d = 0.15, 1.84, 0.15, 1.73
    m = (a + b) / 2
    e = 1.79
    top = 2.54
    split = 1.28
    front(a, b, d, 0, split, (44, 309, 480, 637))
    front(a, b, d, split, e, (50, 229, 473, 309))
    front(0.934, 1.53, d + 0.012, 0.14, 1.243, (243, 351, 401, 599))
    # Keep plaster inside the narrowing gable.
    for x in (a + 0.265, b - 0.265):
        box(x - 0.033, x + 0.033, d, d + 0.023, split, e + 0.22, beam, 1, True)
    face([(a, d, e), (m, d, top), (b, d, e)], [(44, 234), (263, 30), (480, 234)], 1, True)
    flank(b, c, d, 0, split, (523, 401, 1221, 637))
    flank(b, c, d, split, e, (523, 181, 1221, 401))
    box(a + 0.02, b - 0.02, c, d - 0.02, 0, e, brick)
    box(a - 0.035, b + 0.035, d - 0.06, d + 0.021, split - 0.028, split + 0.031, beam)
    box(b - 0.07, b + 0.026, c - 0.02, d, split - 0.028, split + 0.031, dark)
    for x in [a + 0.05, b - 0.05]:
        for i in range(7):
            box(
                x - 0.061,
                x + 0.061,
                d - 0.102,
                d + 0.019,
                i * 0.177,
                (i + 1) * 0.177 - 0.004,
                (104, 650, 196, 732),
                0.9,
            )
        box(x - 0.05, x + 0.05, d - 0.092, d + 0.023, 1.21, 1.816, beam, 1, True)
    stairs(1.20, d, 0, 0.25, 0.61, 0.14, 3, (8, 649, 468, 729))
    balcony = len(vertices)
    # Side balcony, joist tails and ironwork.
    box(b, 1.986, 0.42, 1.46, 1, 1.055, warm)
    for i in range(12):
        y = 0.44 + i * 0.091
        bar((1.968, y, 1.05), (1.968, y, 1.28), 0.031 if i % 3 == 0 else 0.015, "#382515")
        if i % 3 == 0:
            bar((b, y, 0.83), (1.966, y, 1), 0.053, beam)
    bar((1.968, 0.421, 1.28), (1.968, 1.46, 1.28), 0.046, wood)
    for y in [0.421, 1.46]:
        bar((b, y, 1.28), (1.968, y, 1.28), 0.044, oak)
    raise_course(balcony, 0.24)
    attic = len(vertices)
    roof(0.02, 1.97, 0.017, 1.88, 1.55, 2.39, True)
    chimney(0.57, 1.02, 2.62, 0.26)
    # Slate dormer facing the side road.
    u, v = 0.63, 1.25
    flank(1.746, u, v, 1.785, 2.245, (583, 211, 746, 370))
    front(1.234, 1.746, v, 1.77, 2.245, (145, 171, 172, 274))
    face(
        [(1.746, v, 2.244), (1.746, 0.94, 2.51), (1.746, u, 2.244)],
        [(125, 251), (264, 68), (402, 251)],
        0.83,
        True,
    )
    roof(0.594, 1.286, 1.112, 1.804, 2.217, 2.54, True, True)
    ivy(1.01, 1.91, 2.46, 0.52, 0, -0.45, 10)
    ivy(1.87, 1.76, 1.66, 0, 0, -0.5, 9)
    raise_course(attic, 0.19)
    return (2, 2), (a, b, c, d), (1.2, 1.98), [(0.91, 1.98), (1.5, 1.98)]


def bunk():
    a, b, c, d = 0.14, 1.755, 0.135, 2.845
    m = (a + b) / 2
    e = 1.874
    front(a, b, d, 0, e, (53, 834, 406, 1223))
    face([(a, d, e), (m, d, 2.624), (b, d, e)], [(53, 835), (233, 668), (406, 835)], 1, True)
    flank(b, c, d, 0, 1.307, (442, 934, 1225, 1222))
    flank(b, c, d, 1.307, e, (442, 754, 1225, 934))
    box(a + 0.026, b - 0.021, c, d - 0.025, 0, e, bark)
    box(b - 0.027, b + 0.031, c - 0.02, d + 0.02, 1.274, 1.345, warm)
    for y in [c + 0.041, d - 0.046]:
        box(b - 0.049, b + 0.032, y - 0.046, y + 0.046, 0.134, 1.908, beam, 1, True)
    for x in [a + 0.075, b - 0.077]:
        for i in range(10):
            z = 0.205 + i * 0.172
            bar((x, d - 0.19, z), (x, d + 0.056, z), 0.159, oak, 0.87, 12)
    stairs(b, 1.454, 0.23, 0, 0.851, 0.157, 3, warm)
    for y in [1.015, 1.9]:
        box(b, b + 0.048, y - 0.033, y + 0.033, 0.16, 1.254, oak, 1, True)
    box(b, b + 0.063, 0.942, 1.975, 1.209, 1.27, dark)
    attic = len(vertices)
    roof(0.017, 1.878, 0.022, 2.963, 1.65, 2.475, n=2)
    chimney(0.8, 0.541, 2.732, 0.24, True)
    ivy(0.953, 1.112, 2.545, 0.29, 0.11, -0.262, 7)
    raise_course(attic, 0.18)
    return (2, 3), (a, b, c, d), (1.985, 1.454), [(1.985, 1.03), (1.985, 1.878)]


def cabin():
    a, b, c, d = 0.123, 1.616, 0.176, 1.713
    m = (a + b) / 2
    e = 1.345
    front(a, b, d, 0, e, (58, 864, 403, 1222))
    front(a + 0.226, b - 0.229, d + 0.012, 0, e, (1116, 947, 1211, 1222))
    for i in range(6):
        box(
            a + 0.15, b - 0.15, d, d + 0.024, 0.102 + 0.152 * i, 0.247 + 0.152 * i, [dark, oak][i % 2], 0.82
        )
    front(0.783, 1.431, d + 0.027, 0.13, 1.245, (251, 364, 393, 591))
    face([(a, d, e), (m, d, 2.108), (b, d, e)], [(44, 310), (263, 42), (477, 310)], 1, True)
    flank(b, c, d, 0, e, (484, 954, 669, 1220))
    box(a + 0.01, b - 0.02, c, d - 0.03, 0, e, bark)
    for x in [a + 0.069, b - 0.066]:
        for i in range(7):
            z = 0.2 + i * 0.165
            bar((x, d - 0.09, z), (x, d + 0.068, z), 0.156, oak, 0.93, 12)
    stairs(1.111, d + 0.021, 0, 0.24, 0.703, 0.135, 3, wood)
    box(0.761, 1.456, d, d + 0.077, 1.206, 1.277, oak)
    box(0.239, 0.67, d + 0.017, d + 0.068, 0.311, 0.863, beam)
    front(0.244, 0.666, d + 0.072, 0.32, 0.874, (161, 857, 298, 1004))
    attic = len(vertices)
    roof(0.004, 1.735, 0.032, 1.836, 1.127, 1.981)
    raise_course(attic, 0.165)
    for i in range(4):
        for j in range(3):
            y = 0.31 + i * 0.166
            z = 0.098 + j * 0.161
            bar((1.55, y, z), (1.921, y, z), 0.16, bark, 0.84, 10)
    for y in [0.197, 0.934]:
        box(1.87, 1.949, y - 0.038, y + 0.038, 0, 0.627, oak, 0.96, True)
    face(
        [(1.57, 0.98, 0.874), (1.57, 0.12, 0.874), (1.98, 0.12, 0.608), (1.98, 0.98, 0.608)],
        (15, 6, 422, 259),
        0.9,
    )
    bar((1.98, 0.119, 0.59), (1.98, 0.982, 0.59), 0.071, wood)
    attic = len(vertices)
    chimney(0.408, 1.08, 2.064, 0.248, True)
    ivy(0.877, 0.668, 2.065, 0.675, 0.122, -0.676, 18)
    ivy(1.666, 0.911, 1.267, 0, 0, -0.5, 8)
    raise_course(attic, 0.165)
    return (2, 2), (a, b, c, d), (1.111, 1.974), [(0.77, 1.974), (1.45, 1.974), (1.94, 0.95), (1.94, 0.18)]


def joiner():
    a, b, c, d = 0.19, 1.791, 0.206, 1.786
    if key == "carpenter_lvl1":
        joinerRoof(a, b, c, d)
    for x in (a, b):
        for y in (c, d):
            if key == "carpenter_lvl2":
                continue
            box(x - 0.09, x + 0.09, y - 0.09, y + 0.09, 0, 0.093, (120, 644, 262, 730))
            box(x - 0.065, x + 0.065, y - 0.065, y + 0.065, 0.09, 1.117, oak, 1, True)
            s = 1 if x == a else -1
            bar((x, y, 0.623), (x + s * 0.382, y, 1.037), 0.09, warm)
            bar((x, y, 0.623), (x, y + (0.38 if y == c else -0.38), 1.037), 0.09, warm)
    # Bench, pegs, shavings and trestles
    for x in (0.456, 1.17):
        for y in (1.256, 1.562):
            box(x - 0.042, x + 0.042, y - 0.045, y + 0.045, 0, 0.354, dark, 1, True)
    for y in (1.204, 1.36, 1.516):
        box(0.316, 1.324, y, y + 0.142, 0.32, 0.415, wood, 1.5)
    box(0.386, 1.234, 1.559, 1.615, 0.117, 0.178, oak)
    box(0.732, 1.157, 1.312, 1.421, 0.415, 0.467, beam)
    bar((0.606, 1.535, 0.433), (0.465, 1.361, 0.461), 0.043, wood)
    bar((0.516, 1.311, 0.464), (0.412, 1.407, 0.461), 0.081, "#534639")
    for x in [0.641, 1.27]:
        for y in [0.461, 0.921]:
            for s in [-1, 1]:
                bar((x + s * 0.153, y, 0), (x, y, 0.359), 0.069, oak)
        box(x - 0.062, x + 0.062, 0.355, 1.039, 0.318, 0.408, warm)
    for j in range(3):
        box(0.269, 1.668, 0.539, 0.741, 0.409 + j * 0.054, 0.456 + j * 0.054, [wood, oak, warm][j], 1.4)
    if key == "carpenter_lvl2":
        box(0.313, 1.331, 1.161, 1.184, 0.358, 1.008, oak, 1.32)
        for x in [0.334, 1.3]:
            box(x - 0.048, x + 0.048, 1.142, 1.24, 0.006, 1.154, dark, 0.92, True)
            for h in [0.48, 1.02]:
                box(x - 0.055, x + 0.055, 1.137, 1.246, h, h + 0.048, metal)
        for i in range(5):
            x = 0.491 + i * 0.162
            if i == 3:
                continue
            bar((x, 1.288, 0.986), (x, 1.288, 1.227), 0.035, dark)
            bar((x, 1.288, 1.195), (x, 1.288, 1.232), 0.068, copper)
        box(0.374, 1.285, 1.232, 1.313, 0.998, 1.048, metal)
        for z in [0.465, 0.681, 0.897]:
            box(0.311, 1.333, 1.184, 1.197, z, z + 0.014, bark, 0.48)
        for i in range(5):
            x = 0.421 + i * 0.2
            bar((x, 1.262, 0.524), (x, 1.262, 0.937), 0.067, beam, 0.54)
            bar((x - 0.071, 1.234, 0.899), (x + 0.07, 1.234, 0.899), 0.075, "#8b8e8f")
            box(x - 0.018, x + 0.018, 1.177, 1.238, 0.855, 0.902, metal)
        box(0.312, 1.345, 1.139, 1.215, 0.981, 1.054, wood)
        box(0.989, 1.182, 1.673, 1.728, 0.268, 0.434, metal)
        bar((0.835, 1.493, 0.448), (0.968, 1.293, 0.439), 0.065, warm)
        bar((0.841, 1.426, 0.491), (1.013, 1.461, 0.491), 0.067, "#827571")
        bar((1.087, 1.79, 0.269), (1.087, 1.79, 0.406), 0.027, "#938973")
        for y in [0.472, 1.021]:
            for x in [1.469, 1.638]:
                box(x, x + 0.063, y, y + 0.063, 0, 0.609, oak, 1, True)
        box(1.466, 1.714, 0.419, 1.115, 0.136, 0.195, wood)
        for i in range(3):
            box(
                1.422, 1.756, 0.45, 1.084, 0.605 + i * 0.082, 0.668 + i * 0.082, [wood, beam, warm][i], 1.22
            )
    if key == "carpenter_lvl2":
        return (2, 2), (0.278, 1.755, 0.423, 1.719), None, []
    return (2, 2), (0.1, 1.881, 0.116, 1.876), None, []


def joinerRoof(a, b, c, d):
    for y in [c, d]:
        box(0.075, 1.905, y - 0.058, y + 0.058, 1, 1.108, oak)
        bar((0.985, y, 1.05), (0.985, y, 1.65), 0.09, beam)
    for x in [a, b]:
        box(x - 0.058, x + 0.058, 0.08, 1.91, 0.995, 1.109, dark)
    roof(0.021, 1.952, 0.026, 1.971, 1.024, 1.638, "straw")


metal = (631, 481, 1245, 566, "trade")
copper = (632, 571, 1245, 622, "trade")
factory = (631, 5, 1248, 385, "trade")
glass = (2, 631, 622, 1250, "trade")
lantern = (632, 392, 1246, 473, "trade")


def hoist(x, y, h, z):
    bar((x - 0.15, y, h), (x + 0.15, y, h), 0.106, metal)
    bar((x, y + 0.04, h), (x, y + 0.04, z), 0.022, "#432b16")
    for i in range(5):
        u = math.pi * i / 5
        v = u + math.pi / 5
        bar(
            (x + 0.065 * math.cos(u), y + 0.04, z - 0.085 * math.sin(u)),
            (x + 0.065 * math.cos(v), y + 0.04, z - 0.085 * math.sin(v)),
            0.03,
            "#403325",
        )
    for j in range(8):
        bar((x - 0.033, y + 0.01, h - 0.045 * j), (x + 0.033, y + 0.01, h - 0.045 * j), 0.018, "#73563b")


def deck(a, b, c, d, height, stoneFloor=False):
    for i in range(11):
        x = a + i * (b - a) / 11
        box(
            x,
            x + (b - a) / 11 - 0.006,
            c,
            d,
            height - 0.082,
            height,
            stone if stoneFloor else [warm, wood, oak][i % 3],
            1.02,
            True,
        )
    box(a, b, d - 0.066, d + 0.008, height - 0.128, height - 0.075, beam)
    box(b - 0.06, b + 0.01, c, d, height - 0.128, height - 0.074, warm)


def trestle(xs, ys, e, level, stoneBase=0.153):
    for x in xs:
        for y in ys:
            box(x - 0.1, x + 0.1, y - 0.099, y + 0.099, 0, stoneBase, stone if level < 3 else brick)
            box(x - 0.084, x + 0.084, y - 0.082, y + 0.082, stoneBase - 0.034, stoneBase + 0.028, stone)
            box(
                x - 0.069,
                x + 0.069,
                y - 0.07,
                y + 0.07,
                stoneBase,
                e,
                oak if level < 4 else brick,
                1,
                level < 4,
            )
            if level >= 2:
                box(x - 0.078, x + 0.078, y - 0.077, y + 0.077, e - 0.19, e - 0.114, metal)
            if level < 4:
                bar((x, y, e - 0.435), (x + (0.311 if x == xs[0] else -0.311), y, e - 0.067), 0.077, oak)
                bar((x, y, e - 0.435), (x, y + (0.323 if y == ys[0] else -0.323), e - 0.067), 0.077, oak)
    for y in ys:
        box(xs[0] - 0.082, xs[-1] + 0.082, y - 0.059, y + 0.059, e - 0.074, e + 0.039, wood)
        mid = (xs[0] + xs[-1]) / 2
        for s in (-1, 0, 1):
            bar((mid, y, e), (mid + s * 0.436, y, e + (0.665 if s == 0 else 0.298)), 0.104, oak)
    for x in xs:
        box(x - 0.078, x + 0.078, ys[0] - 0.074, ys[-1] + 0.074, e - 0.114, e + 0.014, dark)


def planks(a, b, c, d, z, rows):
    for i in range(rows):
        for j in range(3):
            x = a + (b - a) * j / 3
            box(
                x,
                x + (b - a) / 3 - 0.008,
                c + random.uniform(-0.048, 0.033),
                d + random.uniform(-0.02, 0.02),
                z + i * 0.079,
                z + i * 0.079 + 0.061,
                [warm, dark, wood][(i + j) % 3],
                1.38,
                True,
            )


def crate(x, y, h, s):
    for i in range(4):
        a = x + i * s / 4
        box(a, a + s / 4 - 0.004, y, y + s, h, h + s, oak, 1, True)
    for a in [x + 0.02, x + s - 0.02]:
        box(a - 0.025, a + 0.025, y, y + s + 0.018, h, h + s, wood, 1.12, True)
    for z in [h + 0.018, h + s - 0.018]:
        box(x, x + s + 0.018, y + s - 0.024, y + s + 0.026, z - 0.021, z + 0.021, wood, 1.3)
    bar((x, y + s + 0.029, h), (x + s, y + s + 0.029, h + s), 0.047, warm, 1.34)


def storehouse():
    n = int(key[-1])
    deck(0.19, 1.81, 0.193, 1.733, 0.185)
    trestle([0.212, 1.788], [0.221, 0.99, 1.696], 1.287, n, 0.24)
    roof(0.057, 1.943, 0.067, 1.816, 1.19, 2.006, n >= 3)
    stairs(1, 1.743, 0, 0.233, 0.68, 0.182, 2, wood)
    for x in [0.212, 1.788]:
        for y in [0.221, 0.99, 1.696]:
            box(x - 0.079, x + 0.079, y - 0.079, y + 0.079, 0.259, 0.356, metal)
    if n == 2:
        for i in range(3):
            for j in range(3 - i):
                x = 0.447 + j * 0.208 + 0.104 * i
                z = 0.293 + 0.18 * i
                bar((x, 0.402, z), (x, 1.68, z), 0.203, bark, 1.22, 16)
        planks(1.033, 1.675, 0.35, 1.422, 0.187, 5)
        planks(1.083, 1.659, 0.39, 1.101, 0.582, 2)
    if n >= 3:
        hoist(1, 1.793, 1.199, 0.677)
        box(0.286, 1.73, 1.141, 1.57, 1.303, 1.368, oak)
        planks(0.62, 1.38, 1.18, 1.593, 1.369, 2)
    if n == 3:
        for x, y in [(1.381, 1.146), (1.284, 0.512), (0.795, 0.342)]:
            crate(x, y, 0.19, 0.314)
        for x in [0.5, 0.76]:
            bar((x, 0.87, 0.193), (x, 0.87, 0.702), 0.232, warm, 0.94, 12)
            for z in [0.263, 0.633]:
                bar((x, 0.87, z), (x, 0.87, z + 0.041), 0.244, metal, 1, 12)
    if n == 4:
        for z in [0.19, 0.649]:
            box(0.311, 1.721, 0.214, 1.468, z, z + 0.062, dark)
            planks(0.423, 1.669, 0.301, 1.391, z + 0.066, 4)
        for x in [0.279, 1.338]:
            box(x, x + 0.378, 1.66, 1.702, 0.19, 1.092, warm, 0.89, True)
            for z in [0.384, 0.973]:
                box(x, x + 0.378, 1.702, 1.731, z, z + 0.054, metal)
        bar((0.322, 1.811, 1.136), (1.678, 1.811, 1.136), 0.07, metal)
        flank(1.257, 0.211, 1.692, 1.823, 2.072, lantern)
        roof(0.725, 1.275, 0.139, 1.771, 2.048, 2.21, True)
    return (2, 2), (0.112, 1.888, 0.122, 1.795), (1, 1.976), [(0.67, 1.976), (1.33, 1.976)]


def apartment():
    a, b, c, d = 0.255, 1.745, 0.239, 1.615
    front(a, b, d, 0, 1.283, (2, 328, 622, 623, "trade"))
    front(a, b, d, 1.283, 2.37, (2, 3, 622, 328, "trade"))
    for i in range(3):
        flank(
            b,
            c + i * (d - c) / 3,
            c + (i + 1) * (d - c) / 3,
            0,
            2.37,
            ((10 if i != 1 else 410), 3, (204 if i != 1 else 608), 623, "trade"),
            0.79,
        )
    box(a + 0.03, b - 0.022, c, d - 0.02, 0, 2.366, brick)
    attic = len(vertices)
    face([(a, d, 2.032), (1, d, 2.51), (b, d, 2.032)], [(632, 783), (935, 633), (1241, 783)])
    for z in [0.871, 1.46]:
        box(a - 0.013, b + 0.013, d - 0.04, d + 0.019, z, z + 0.033, stone)
        box(b - 0.04, b + 0.019, c, d + 0.014, z, z + 0.033, stone)
    roof(0.152, 1.848, 0.119, 1.721, 1.976, 2.539, True)
    chimney(0.611, 1.082, 2.615, 0.24)
    for t in [-1, 1]:
        bar((0.611 + t * 0.065, 1.082, 2.632), (0.611 + t * 0.065, 1.082, 2.754), 0.089, copper, 1, 8)
    raise_course(attic, 0.337)
    stairs(1, d, 0, 1.8 - d, 0.428, 0.126, 2, stone)
    return (2, 2), (a, b, c, d), (1, 1.8), [(0.79, 1.8), (1.21, 1.8)]


def greenhouse():
    a, b, c, d = 0.148, 1.718, 0.108, 1.796
    box(a, b, c, d, 0, 0.266, brick)
    front(a, b, d, 0.258, 1, glass)
    flank(b, c, d, 0.258, 1, glass)
    mid = 0.933
    face([(a, d, 0.999), (mid, d, 1.563), (b, d, 0.999)], [(2, 817), (314, 630), (623, 817), "trade"])
    for x in [a, b]:
        face([(mid, d, 1.563), (mid, c, 1.563), (x, c, 1), (x, d, 1)], (2, 632, 622, 948, "trade"), 0.897)
        for i in range(6):
            y = c + i * (d - c) / 5
            bar((mid, y, 1.564), (x, y, 1.006), 0.034, "#534c3a")
            if i in [0, 5]:
                bar((x, y, 0.225), (x, y, 1.023), 0.052, "#544733")
        bar((x, c, 0.995), (x, d, 0.995), 0.057, metal)
    bar((mid, c - 0.04, 1.56), (mid, d + 0.045, 1.56), 0.065, copper)
    front(0.641, 1.225, d + 0.014, 0.12, 0.993, (745, 968, 947, 1179))
    stairs(mid, d + 0.015, 0, 0.174, 0.612, 0.155, 2, stone)
    for y in [c + 0.144, d - 0.138]:
        bar((b + 0.064, y, 0.337), (b + 0.064, y, 0.467), 0.075, "#d47d35")
    for z in [0.337, 0.467]:
        bar((b + 0.064, c + 0.144, z), (b + 0.064, d - 0.138, z), 0.075, "#d47d35")
    bar((1.22, 0.386, 1.228), (1.22, 0.386, 1.649), 0.094, copper)
    bar((1.22, 0.386, 1.633), (1.22, 0.386, 1.675), 0.167, metal)
    attachments["fx"] = [1.22, 0.386, 1.675]
    return (2, 2), (a, b, c, d), (mid, 1.985), [(0.63, 1.985), (1.236, 1.985)]


def market():
    box(0.131, 1.878, 0.143, 1.647, 0.103, 0.217, stone)
    box(0.14, 1.876, 0.149, 1.646, 0, 0.109, stone)
    trestle([0.221, 1.774], [0.211, 1.565], 1.499, 2, 0.312)
    roof(0.067, 1.928, 0.079, 1.758, 1.432, 2.194)
    stairs(0.984, 1.66, 0, 0.32, 0.807, 0.215, 3, stone)
    box(0.353, 1.635, 1.235, 1.546, 0.21, 0.564, stone)
    box(0.308, 1.691, 1.22, 1.599, 0.534, 0.603, oak)
    for i in range(3):
        x = 0.435 + 0.205 * i
        box(x, x + 0.17, 1.316, 1.49, 0.603, 0.789, (24, 648, 158, 727), 1.18)
    for i in range(10):
        x = 0.199 + i * 0.16
        mat = ["#c34921", "#ffe6ae"][i % 2]
        face(
            [(x, 1.608, 1.456), (x + 0.16, 1.608, 1.456), (x + 0.16, 1.829, 1.409), (x, 1.829, 1.409)], mat
        )
        face(
            [(x, 1.829, 1.409), (x + 0.16, 1.829, 1.409), (x + 0.16, 1.829, 1.359), (x, 1.829, 1.359)], mat
        )
        bar((x, 1.829, 1.359), (x + 0.16, 1.829, 1.359), 0.103, mat)
    hoist(1.819, 0.285, 1.22, 0.762)
    # Mounted weights stand close to the selling edge.
    for x in [1.158, 1.498]:
        for u in [x - 0.052, x + 0.052]:
            bar((1.32, 1.582, 0.866), (u, 1.582, 0.653), 0.014, "#54351a")
        drum((x, 1.582, 0.637), (x, 1.582, 0.682), 0.08, copper, "#ebad45")
    bar((1.32, 1.584, 0.544), (1.32, 1.584, 0.904), 0.032, "#9c682e")
    attachments["pile"] = [1.462, 0.533, 0.236]
    return (2, 2), (0.12, 1.875, 0.11, 1.665), (0.984, 1.98), [(0.59, 1.98), (1.38, 1.98)]


def drum(p, q, r, material, lid):
    n = (V(q) - V(p)).normalized()
    u = n.orthogonal().normalized() * r
    v = n.cross(u)
    ring = [u * math.cos(i * math.tau / 24) + v * math.sin(i * math.tau / 24) for i in range(24)]
    for i, t in enumerate(ring):
        s = ring[i - 1]
        l = 635 + (i % 6) * 99
        if isinstance(material, str):
            shade = material
        else:
            shade = (l, material[1], l + 99, material[3], "trade")
        face([V(q) + s, V(q) + t, V(p) + t, V(p) + s], shade, 0.96)
    for end in [p, q]:
        if isinstance(lid, str):
            face([V(end) + t for t in ring], lid, 1)
        else:
            face(
                [V(end) + t for t in ring],
                [
                    (879 + 73 * math.cos(i * math.tau / 24), lid[1] + 35 + 27 * math.sin(i * math.tau / 24))
                    for i in range(24)
                ]
                + ["trade"],
            )


def wheel(x, y, z, r, flip=False):
    # Plane parallel to the end wall of the mill. Paddles have real depth.
    def P(a, radius, offset):
        u = radius * math.cos(a)
        h = z + radius * math.sin(a)
        return (x + offset, y + u, h) if flip else (x + u, y + offset, h)

    mat = metal if flip else warm
    count = 16
    for i in range(count):
        a = i * math.tau / count
        b = (i + 1) * math.tau / count
        for off in [-0.11, 0.11]:
            bar(P(a, r, off), P(b, r, off), 0.091, mat, 1.17)
            if off > 0:
                bar(P(a, r, off + 0.031), P(b, r, off + 0.031), 0.042, copper if flip else dark, 1.05)
            if i % 2 == 0:
                bar(P(a, 0, off), P(a, r, off), 0.062, wood if not flip else copper, 1.24)
        if not flip:
            face(
                [
                    P(a, r + 0.076, -0.141),
                    P(a, r + 0.076, 0.141),
                    P(a, r - 0.046, 0.141),
                    P(a, r - 0.046, -0.141),
                ],
                warm,
            )
            bar(P(a, r + 0.076, -0.141), P(a, r + 0.076, 0.141), 0.044, wood, 1.68)
    bar(P(0, 0, -0.42), P(0, 0, 0.212), 0.175, mat, 1, 12)
    bar(P(0, 0, 0.211), P(0, 0, 0.239), 0.127, "#494238", 1, 12)


def watersaw():
    deck(0.345, 1.679, 0.152, 2.288, 0.234)
    trestle([0.389, 1.61], [0.234, 1.096, 2.171], 1.565, 2, 0.315)
    roof(0.225, 1.774, 0.08, 2.324, 1.48, 2.255, n=2)
    wheel(0.905, 2.533, 0.748, 0.622)
    for x in [0.884, 1.662]:
        box(x - 0.104, x + 0.104, 2.681, 2.89, 0.109, 0.32, stone)
        box(x - 0.103, x + 0.103, 2.681, 2.89, 0.015, 0.111, (33, 655, 168, 726), 0.478)
        box(x - 0.118, x + 0.118, 2.67, 2.907, 0, 0.024, "#345046")
        box(x - 0.076, x + 0.076, 2.697, 2.847, 0.319, 0.751, oak, 1, True)
        box(x - 0.086, x + 0.086, 2.691, 2.853, 0.641, 0.7, metal)
    bar((0.81, 2.797, 0.753), (1.779, 2.797, 0.753), 0.108, wood, 1.3)
    stairs(1.688, 1.52, 0.294, 0, 0.538, 0.229, 3, warm)
    for j in range(4):
        bar((0.455, 2.131, 0.43 + j * 0.198), (0.455, 0.271, 0.43 + j * 0.198), 0.191, bark, 1, 12)
    for y in [0.193, 0.679, 1.158, 1.898, 2.24]:
        box(1.612, 1.692, y - 0.038, y + 0.038, 0.206, 0.68, oak, 1, True)
    for c, d in [(0.164, 1.196), (1.851, 2.284)]:
        bar((1.653, c, 0.68), (1.653, d, 0.68), 0.075, wood)
    planks(0.561, 1.47, 0.292, 0.817, 0.23, 4)
    box(0.551, 1.385, 1.21, 1.551, 0.236, 0.572, dark)
    bar((1.058, 1.966, 0.733), (1.058, 0.891, 0.733), 0.322, bark, 0.9, 14)
    for x in [0.734, 1.362]:
        bar((x, 1.286, 0.54), (x, 1.286, 1.402), 0.079, beam)
    bar((0.728, 1.286, 1.222), (1.372, 1.286, 1.222), 0.109, metal)
    bar((1.142, 1.286, 1.222), (1.142, 1.286, 0.654), 0.058, "#838685")
    for y in [0.208, 1.094, 2.169]:
        box(1.529, 1.692, y - 0.081, y + 0.081, 0.323, 0.406, metal)
        box(1.53, 1.69, y - 0.084, y + 0.084, 1.046, 1.107, dark)
    attachments.update(fx=[0.91, 2.647, 0.038], pile=[1.4, 0.572, 0.542])
    return (
        (2, 3),
        (0.289, 1.715, 0.135, 2.283),
        (1.982, 1.52),
        [(1.982, 1.254), (1.982, 1.784), (0.78, 2.89), (1.767, 2.89)],
    )


def stack(x, y, z, size):
    a = x - size / 2
    b = x + size / 2
    c = y - size / 2
    d = y + size / 2
    scale = max(1, round(z / 0.273))
    for i in range(scale):
        h = i * z / scale
        box(a, b, c, d, h, h + z / scale, brick, 0.806)
    for h in [0.31, 0.86, z - 0.41, z - 0.141]:
        box(a - 0.015, b + 0.015, c - 0.015, d + 0.015, h, h + 0.056, metal)
    box(a - 0.036, b + 0.036, c - 0.036, d + 0.036, z - 0.084, z, stone)
    box(a + 0.038, b - 0.038, c + 0.038, d - 0.038, z, z + 0.01, "#322116")
    attachments["fx"] = [x, y, z]


def boilerhouse():
    a, b, c, d = 0.131, 1.497, 0.161, 1.735
    box(a, b, c, d, 0, 0.139, stone)
    for i in range(5):
        box(a, b, c, d, 0.139 + i * 0.24, 0.379 + i * 0.24, brick)
    front(0.286, 1.157, d + 0.008, 0.11, 1.124, (188, 328, 446, 588, "trade"))
    # Smoked iron door and firebox aperture
    box(0.502, 0.936, 1.74, 1.77, 0.141, 0.664, metal)
    front(0.545, 0.892, 1.78, 0.365, 0.52, (632, 391, 735, 468, "trade"))
    flank(b + 0.014, c, 1.035, 0.233, 1.268, (633, 5, 1040, 377, "trade"))
    face([(a, d, 1.339), (0.814, d, 1.925), (b, d, 1.339)], [(637, 765), (918, 633), (1241, 765)])
    front(0.563, 1.031, d + 0.023, 1.183, 1.481, (646, 203, 839, 367, "trade"))
    for x in [0.22, 1.215]:
        box(x - 0.046, x + 0.046, d - 0.043, d + 0.043, 0.13, 1.372, beam, 1, True)
    roof(0.025, 1.602, 0.063, 1.833, 1.262, 1.981, True)
    stack(1.642, 0.465, 2.682, 0.348)
    drum((1.613, 1.698, 0.58), (1.613, 0.791, 0.58), 0.311, metal, metal)
    for y in [1.641, 1.197, 0.832]:
        bar((1.613, y - 0.027, 0.58), (1.613, y + 0.027, 0.58), 0.649, "#9b5b36", 1, 16)
    bar((1.62, 0.483, 0.991), (1.62, 1.198, 0.991), 0.112, copper)
    bar((1.62, 1.198, 0.991), (1.62, 1.198, 0.783), 0.109, copper)
    box(1.318, 1.912, 0.684, 1.748, 0, 0.292, brick)
    for i in range(6):
        box(1.204 + i * 0.122, 1.314 + i * 0.122, 1.684, 1.872, 0.037, 0.419, dark, 1, True)
    for j in [0.109, 0.345]:
        box(1.198, 1.948, 1.866, 1.897, j, j + 0.047, metal)
    for i in range(13):
        x = random.uniform(1.268, 1.865)
        y = random.uniform(1.715, 1.83)
        z = random.uniform(0.41, 0.513)
        bar((x, y, z), (x + 0.038, y + 0.09, z + 0.031), 0.143, "#332e33", 1, 5)
    stairs(0.718, d + 0.016, 0, 0.222, 0.617, 0.164, 2, stone)
    return (2, 2), (a, 1.913, c, d), (0.718, 1.973), [(0.41, 1.973), (1.022, 1.973)]


def factoryhall():
    paper = key == "pulp_mill"
    a, b, c, d = 0.483, 2.241, 0.325, 2.527
    deck(a, b, c, d, 0.228, True)
    box(a, b, c, d, 0, 0.128, stone)
    for i in range(5):
        box(a, b, c, 1.478, 0.23 + i * 0.32, 0.551 + i * 0.32, brick)
    flank(b + 0.004, c, 1.491, 0.235, 1.796, factory)
    for y in [0.336, 1.488, 2.465]:
        for i in range(6):
            box(b - 0.069, b + 0.066, y - 0.072, y + 0.072, i * 0.298, (i + 1) * 0.298, brick, 0.81)
        box(b - 0.09, b + 0.091, y - 0.092, y + 0.092, 0, 0.308, stone)
        box(b - 0.08, b + 0.073, y - 0.081, y + 0.081, 1.545, 1.648, metal)
    for x in [a + 0.067, b - 0.058]:
        box(x - 0.08, x + 0.08, d - 0.139, d, 0.18, 1.685, oak, 1, True)
        box(x - 0.126, x + 0.126, d - 0.184, d + 0.061, 0, 0.381, stone)
        bar((x, d, 1.113), (x + (0.435 if x < 1 else -0.435), d, 1.682), 0.129, oak)
    box(a - 0.054, b + 0.054, d - 0.143, d + 0.023, 1.622, 1.768, wood)
    roof(0.392, 2.334, 0.197, 2.665, 1.694, 2.476, True, n=2)
    flank(1.769, 0.321, 2.556, 2.149, 2.503, lantern)
    front(0.907, 1.772, 2.561, 2.177, 2.518, (631, 389, 993, 477, "trade"))
    roof(0.837, 1.867, 0.265, 2.604, 2.473, 2.864, True, n=2)
    if not paper:
        stack(2.292, 0.541, 3.612, 0.401)
        wheel(2.173, 1.954, 0.918, 0.478, True)
        # Far wall, drive shaft, brake lever and band stay behind the log.
        for i in range(7):
            box(0.511, 0.592, 1.429, 2.49, 0.258 + i * 0.187, 0.443 + i * 0.187, [beam, bark][i % 2])
        bar((0.602, 1.56, 1.351), (2.145, 1.56, 1.351), 0.107, metal)
        bar((1.612, 1.542, 0.637), (1.699, 1.629, 1.351), 0.072, copper)
        for j in range(4):
            y = 1.848 + j * 0.178
            bar((0.687, y, 0.329), (1.627, y, 0.329), 0.138, "#72503b")
        box(2.202, 2.469, 1.845, 2.061, 0, 0.812, stone)
        bar((0.592, d, 1.699), (1.342, d, 2.389), 0.112, wood)
        bar((1.342, d, 2.389), (2.163, d, 1.699), 0.112, wood)
        bar((1.342, d, 1.678), (1.342, d, 2.413), 0.1, beam)
        for x in [0.8, 1.46]:
            box(x - 0.104, x + 0.104, 1.462, 2.652, 0.201, 0.521, metal)
            for y in [1.652, 2.367]:
                bar((x - 0.125, y, 0.444), (x + 0.132, y, 0.444), 0.111, "#aa8062")
        bar((1.149, 1.376, 0.733), (1.149, 2.702, 0.733), 0.417, bark, 1.22, 14)
        bar((1.351, 1.853, 0.722), (1.351, 1.853, 1.592), 0.094, "#988d7f")
        stairs(1.319, 2.558, 0, 0.416, 1.053, 0.218, 3, warm)
        attachments["pile"] = [1.834, 2.301, 0.25]
    else:
        face(
            [(a - 0.034, d, 1.721), (1.363, d, 2.497), (b + 0.055, d, 1.721)],
            [(636, 775), (934, 639), (1244, 775)],
        )
        for x in [a + 0.071, b - 0.052]:
            for i in range(6):
                box(x - 0.076, x + 0.076, 2.475, 2.569, i * 0.298, (i + 1) * 0.298, brick, 0.821)
        flank(b + 0.012, 1.487, 2.464, 0.238, 1.667, (634, 7, 1047, 381, "trade"))
        front(a, b, d + 0.031, 0.957, 1.739, factory)
        for x in [0.858, 1.412]:
            drum((x, 1.738, 0.493), (x, 2.585, 0.493), 0.268, "#dbc694", "#f3ddbb")
            bar((x, 2.557, 0.493), (x, 2.601, 0.493), 0.148, "#705035", 1, 12)
        drum((1.143, 1.631, 0.929), (1.143, 2.512, 0.929), 0.24, "#eee0b8", "#fff1c9")
        bar((1.143, 2.481, 0.929), (1.143, 2.541, 0.929), 0.13, "#66462a", 1, 14)
        front(1.687, 2.221, 2.575, 0.128, 0.956, (252, 364, 399, 593))
        stairs(1.953, 2.58, 0, 0.276, 0.559, 0.144, 2, stone)
        box(2.142, 2.951, 0.541, 1.328, 0, 0.273, brick)
        drum((2.578, 0.933, 0.281), (2.578, 0.933, 2.24), 0.358, copper, copper)
        for z in [0.383, 1.214, 2.179]:
            bar((2.578, 0.933, z), (2.578, 0.933, z + 0.064), 0.737, metal, 1, 24)
        for i in range(8):
            z = 2.233 + i * 0.044
            bar((2.578, 0.933, z), (2.578, 0.933, z + 0.044), 0.717 - 0.071 * i, "#bd7040", 1, 24)
        bar((2.578, 0.933, 2.538), (2.578, 0.933, 2.943), 0.126, copper)
        attachments["fx"] = [2.578, 0.933, 2.94]
        crate(2.341, 1.681, 0.016, 0.447)
    u, v = (1.953, 2.856) if paper else (1.319, 2.974)
    return (
        (3, 3),
        (0.414, 2.302, c, 2.588),
        (u, v),
        [(u - 0.266, v), (u + 0.266, v)]
        + ([(2.951, 0.541), (2.951, 1.328)] if paper else [(2.493, 0.335), (2.469, 2.061)]),
    )


def freight():
    deck(0.179, 1.907, 0.102, 1.563, 0.284)
    for x in [0.236, 1.313, 1.836]:
        for y in [0.184, 0.789, 1.494]:
            box(x - 0.069, x + 0.069, y - 0.069, y + 0.069, 0, 0.347, beam, 1, True)
            box(x - 0.075, x + 0.075, y - 0.075, y + 0.075, 0.231, 0.289, metal)
    a, b, c, d = 0.214, 1.323, 0.137, 1.317
    front(a, b, d, 0.277, 1.378, (444, 939, 993, 1223))
    flank(b, c, d, 0.279, 1.375, (489, 937, 733, 1222))
    box(a + 0.035, b - 0.017, c, d - 0.023, 0.279, 1.364, dark)
    face([(a, d, 1.378), (0.77, d, 1.977), (b, d, 1.378)], [(52, 842), (234, 673), (408, 842)], 1, True)
    for x in [a + 0.041, b - 0.043]:
        box(x - 0.051, x + 0.051, d - 0.08, d + 0.021, 0.282, 1.369, oak, 1, True)
    roof(0.083, 1.457, 0.031, 1.454, 1.332, 2.057)
    chimney(0.414, 0.648, 2.164, 0.199, True)
    stairs(1.418, 1.573, 0, 0.398, 0.645, 0.27, 4, wood)
    for x in [1.113, 1.724]:
        bar((x, 1.54, 0.285), (x, 1.944, 0.049), 0.058, dark)
    for y in [0.366, 0.852]:
        crate(1.422, y, 0.282, 0.298)
    box(1.698, 1.799, 0.472, 0.588, 0.285, 1.431, oak, 1, True)
    bar((1.747, 0.576, 1.353), (1.747, 0.063, 1.353), 0.108, wood)
    bar((1.747, 0.536, 0.952), (1.747, 0.122, 1.329), 0.078, warm)
    hoist(1.752, 0.079, 1.32, 0.758)
    ivy(0.765, 0.72, 2.134, 0.513, 0, -0.514, 10)
    attachments["pile"] = [1.543, 1.412, 0.301]

    # Hand-painted harness and horse cart. The tyre and hoof contacts below
    # define the plane in front of the loading dock. No runtime sprite swap.
    def harness(u, v):
        sx = -104.32 + (u - 310) * 0.079
        sy = 69.44 + (v - 850) * 0.079
        x = 2.05 + sx / 64
        return (x, 2.05, (32 * (x + 2.05) - sy) / (0.86 * 32 * sqrt(6)))

    face(
        [harness(u, v) for u, v in [(156, 232), (1098, 232), (1098, 1021), (156, 1021)]],
        (156, 232, 1098, 1021, "horse"),
    )
    return (
        (2, 2),
        (0.167, 1.907, 0.103, 1.565),
        (1.418, 1.971),
        [(1.098, 1.971), (1.738, 1.971), (0.27, 1.9), (0.828, 1.68)],
    )


for key in keys:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 6 if res > 1024 else 3
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 2
    scene.cycles.diffuse_bounces = 1
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = res
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    scene.world = bpy.data.worlds.new("daylight")
    scene.world.color = (0.48, 0.53, 0.61)
    bpy.ops.object.light_add(type="SUN", location=(-3, -5, 7))
    sun = bpy.context.object
    sun.rotation_euler = (-sun.location).to_track_quat("-Z", "Y").to_euler()
    sun.data.energy = 3.15
    sun.data.angle = 0.28
    sun.data.color = (1, 0.92, 0.79)
    random.seed(781)
    vertices = []
    polys = []
    mats = {}
    attachments = {}
    (w, h), (a, b, c, d), door, extras = {
        "house_forester_lvl2": manager,
        "house_workers_v2": bunk,
        "house_forester_v2": cabin,
        "carpenter_lvl1": joiner,
        "carpenter_lvl2": joiner,
        "tenement": apartment,
        "storage_lvl2": storehouse,
        "storage_lvl3": storehouse,
        "storage_lvl4": storehouse,
        "steam_nursery": greenhouse,
        "stone_market": market,
        "steam_mill": factoryhall,
        "pulp_mill": factoryhall,
        "water_mill": watersaw,
        "boiler": boilerhouse,
        "loading_lvl3": freight,
    }[key]()
    # One storey unit fits a carrier and a lintel. All modules share this
    # architectural measurement, before projection, including service vents.
    storey = 0.86
    vertices = [(x, y, z * storey) for x, y, z in vertices]
    for point in attachments.values():
        point[2] *= storey
    mesh = bpy.data.meshes.new(key)
    mesh.from_pydata(vertices, [], [f[0] for f in polys])
    mesh.update()
    for mat in mats.values():
        mesh.materials.append(mat)
    layer = mesh.uv_layers.new(name="Painter")
    for f, (_, uv, material) in zip(mesh.polygons, polys):
        f.material_index = material
        for i, (x, y) in zip(f.loop_indices, uv):
            layer.data[i].uv = (x / 1254, 1 - y / 1254)
    obj = bpy.data.objects.new(key, mesh)
    scene.collection.objects.link(obj)
    X = [64 * (x + y) for x, y, z in vertices]
    Y = [32 * (x - y) - 32 * sqrt(6) * z for x, y, z in vertices]
    midX = (min(X) + max(X)) / 2
    midY = (min(Y) + max(Y)) / 2
    span = math.ceil(max(max(X) - min(X), max(Y) - min(Y)) + 30)
    left = midX - span / 2
    top = midY - span / 2
    side = V((1, 1, 0)).normalized()
    eye = V((1, -1, sqrt(2 / 3))).normalized()
    up = eye.cross(side)
    bpy.ops.object.camera_add(location=eye * 10 + (midX * side - midY * up) / (64 * sqrt(2)))
    camera = bpy.context.object
    camera.rotation_euler = (-eye).to_track_quat("-Z", "Y").to_euler()
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = span / (64 * sqrt(2))
    scene.camera = camera

    def pos(x, y):
        return [round((64 * (x - y) - left) / span, 8), round((32 * (x + y) - top) / span, 8)]

    ax, ay = pos(w, h)
    meta = dict(
        registration=dict(plan=[w, h], ax=ax, ay=ay, scale=round(span / (64 * (w + h)), 8)),
        plan=[[a, c], [b, c], [b, d], [a, d]] + extras,
        entry=door,
        frame=[left, top, span],
        attachments=attachments,
        resolution=res,
        faces=len(polys),
    )
    (outdir / (key + ".json")).write_text(json.dumps(meta, indent=2) + "\n")
    scene.render.filepath = str(outdir / (key + ".png"))
    bpy.ops.render.render(write_still=True)
