"""Export the moving portion of the approved model. See README.md for commands."""
import math
from pathlib import Path

# Use the actual mesh, UVs, camera, supports and sunlight from the approved recipe.
# Capture the wheel's vertex range separately, before the fixed axle is appended.
recipe = Path(__file__).resolve().parents[1] / 'cohesion/build.py'
definitions, sep, build = recipe.read_text().partition('for key in keys:')
build, render, _ = build.partition('    bpy.ops.render.render(write_still=True)')
assert sep and render
ns = dict(__file__=str(recipe))
exec(definitions, ns)
sweep = {}
make_wheel = ns['wheel']
make_bar = ns['bar']


def collect(x, y, z, r, flip=False):
    assert not flip and not sweep
    sweep.update(center=(x, -y, z), start=len(ns['vertices']))

    def bar(p, q, *args, **kwargs):
        if p[0] == x and p[2] == z and q[0] == x and q[2] == z and abs(q[1]-p[1]) > .6:
            sweep['end'] = len(ns['vertices'])
        make_bar(p, q, *args, **kwargs)

    ns['bar'] = bar
    make_wheel(x, y, z, r)
    ns['bar'] = make_bar


ns['wheel'] = collect
assert ns['keys'] == ['water_mill'] and ns['res'] == 1464
exec('for key in keys:' + build, ns)
scene, mesh = ns['scene'], ns['mesh']
assert ns['span'] == 305 and ns['storey'] == .86
side, x0, y0, width, height = 488, 16, 212, 200, 216
cx, cy, cz = sweep['center']
center = (64*(cx+cy)-ns['left'], 32*(cx-cy)-32*math.sqrt(6)*cz*.86-ns['top'])
blade = range(sweep['start'], sweep['end'])
print('Projected hub', [v*1.6 for v in center], 'rotating vertices', len(blade))
r = scene.render
r.use_border = r.use_crop_to_border = True
r.border_min_x, r.border_max_x = (x0+.1)/side, (x0+width+.1)/side
r.border_min_y, r.border_max_y = 1-(y0+height-.1)/side, 1-(y0-.1)/side
scene.cycles.samples = 5
# One pitch of the eight identical pairs of buckets. The bottom moves downstream (+x).
for i in range(32):
    angle = math.tau * i / (8 * 32)
    s, c = math.sin(angle), math.cos(angle)
    for j in blade:
        x, y, z = ns['vertices'][j]
        u, v = x-cx, z/.86-cz
        pos = (cx + c*u - s*v, y, (cz + s*u + c*v)*.86)
        mesh.vertices[j].co = pos
        X = (64*(pos[0]+y)-ns['left'])*1.6
        Y = (32*(pos[0]-y)-32*math.sqrt(6)*pos[2]-ns['top'])*1.6
        assert x0+3 < X < x0+width-3 and y0+3 < Y < y0+height-3, (X,Y)
    mesh.update()
    r.filepath = str(ns['outdir'] / f'pitch-{i:02}.png')
    ns['bpy'].ops.render.render(write_still=True)
