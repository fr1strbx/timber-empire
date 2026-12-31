# Working water sawmill

The approved [v4 model](../cohesion/build.py) already has a wooden wheel, two
front supports, eight spokes, sixteen paddles and a shaft at
(0.905, 2.533, 0.748 × 0.86) in map units. Its projected centre in the
488 px runtime drawing is (114.917, 318.796). The iron flywheel on the separate
legacy steam-powered building is not driven by the river.

The Blender authoring script reuses that mesh, its material maps and its camera.
Only the 2,944 vertices of the rotor turn, before the common vertical scale.
The bucket at the bottom moves downstream. Render one 45° interval in 32 poses,
including the static objects behind and in front, through a 600×648 pixel window
in a native 1464×1464 film. Export one indexed RGBA PNG, 8 columns by 4 rows.
Each 200×216 cell replaces the rectangle at (16,212), including holes. Never
draw a second wheel over the original. The building, thumbnail, foundation
shadow, foam anchor and construction ghost keep their existing v4 files.

The running signal is the existing production indicator, including staffing,
road, reserve and capacity checks. The period is 9.6 simulation seconds with
a 260 ms time constant at start and 185 ms at stop. Keep the phase on idle.
The renderer caches at most one 488×488 surface per active mill object for
rendering, depth and picking. The phase is visual only. A newly restored object
starts from the original pose. A failed atlas falls back to the original PNG.

From the repository root with Blender 4.3, Node and sharp installed:

```sh
export TE_ART_OUT="$(mktemp -d)"
blender -b --factory-startup -t 2 --python-exit-code 1 -P art/mill/render.py -- 1464 water_mill
node art/mill/export.cjs
```

Refresh the movement inventory, asset registry and HTML version after export.
