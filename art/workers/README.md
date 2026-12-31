# Timber Empire · Woodsmen and nursery workers

The source is one original jointed model built in [model.py](model.py) for this project in Blender 4.3.2. The russet hood, beard, worn belt, rolled linen sleeves, boots, broad axe and shoulder load are based on the [approved character set](https://github.com/fr1strbx/timber-empire/tree/a73363e249ad7f9f54a506e680e2920a425dc078/assets/characters). All surfaces and geometry are original. There are no external character models, downloaded textures or generated frames from another game.

## Registration and movement

[manifest.json](manifest.json) gives each key its source page and zero-based column and row, runtime path, hash, silhouette bounds, projected crown and relevant prop. Five 2048×2048 RGBA masters contain 16 native 512×512 Cycles views apiece. Each square projects 192×192 units with the foot origin at (96,166). The exported frame uses the central 448×512 source pixels and a fine umber silhouette stroke before reduction to 168×192. The additional 16 pixels at the bottom of the runtime file allow the closest boot to swing forward. The origin remains **(84,166)**, drawn at 0.5 into world coordinates. Shadows stay in Canvas. The master sheets are authoring files and must stay out of the runtime image registry.

One joint coordinate system gives every limb a pose in anatomical right, forward and up units. Each chain has a guided elbow or knee joint. The sole rolls around a planted heel or toe. The camera is orthographic at 30° elevation. SW and NW face screen-left along map axes. The renderer mirrors the completed pose for SE and NE. As with the previous sprite pipeline, these reflections also reverse the highlights and apparent handedness. The optional front and back walk takes at 33° and 147° azimuth are preserved for the old directions flag. The model keeps the same tile coordinates, speed and gameplay timers.

| Family | Keys | Choice |
|---|---:|---|
| walk | 24 | Six phases in each of sw, nw, front and back. The axe travels across the shoulder |
| carry | 24 | Same views. The log stays on one shoulder while walking and waiting. The old extra belt axe from the stationary pose is omitted in both loaded states |
| idle, hold | 4 | Front and rear waiting poses, with either a grounded axe or a held log |
| chop | 10 | Front and back. The old keys 0, 1, 2 remain rest, raise and impact. Poses 3 and 4 are intermediate arcs |
| plant | 18 | Twelve walking frames for sw and nw. Front and back each have upright, partial and full bends. A wrapped root ball and individual leaves are carried between both hands |

Each stride covers 1.10 tiles for walking or carrying a seedling and 1.00 for a log. The brisk gait samples heel strike, mid-stance and toe-off on frames 0–2 for the right foot and 3–5 for the left. In a six-phase stride the planted foot's forward coordinate changes by the opposite of the distance travelled per frame. The manifest stores **footR** and **footL** in model coordinates, measured in runtime sprite units. The other landmarks are projections into the runtime crop. The two camera directions use the same geometry. A stepped sprite cycle samples contact at frame boundaries and cannot model motion between samples. On a turn or an off-axis shortcut, the game still chooses one of four facings.

At a shared tree the existing final route marker remains (0.92, 0.92) inside the cell. For contact, `workerScreen` offsets the two feet anchors relative to the tree's seeded trunk by +35 px and −13 px horizontally. The vertical offset is bounded by the diamond. The cutter faces NW, the planter NE. This keeps the rear axe strike and root ball on the tree even when both workers share a logical position. Drawing and picking use this same projected position. The offset blends out over the first return segment. It does not prevent people from crossing paths en route.

The 760 ms chopping cycle uses frames 0, 1, 3, 4, 2, 4, 3, 1. The angular sweep carries the steel bit around one continuous handle. The blade contact at 360 ms is near (12,146) in front and (12,74) behind. The forester bends during the last 720 ms of the planting task, lowering the wrapped root between the hands. The original overlay remains a fallback if a new pose fails to load. The existing visibility, selection and depth rules still apply. The 18 legacy woodcutter PNGs are unchanged.

## Regeneration and checks

From the repository root with Blender 4.3, Node and sharp available, run

```sh
export TE_WORK_OUT="$(mktemp -d)"
blender -t 2 -b --factory-startup --python-exit-code 1 -P art/workers/model.py -- "$TE_WORK_OUT" 512 14
node art/workers/export.cjs "$TE_WORK_OUT"
node art/workers/check.cjs
```

For preliminary work, add individual keys such as `worker2_walk_sw_0` to both the Blender and export commands. Subset exports go to the temporary proof directory. A sample count of 1 on the Blender command writes geometry landmarks only. Sampling in a different Blender or Cycles build may produce small colour differences. The check re-extracts every master cell, verifies the generated pixel data against the runtime PNG, checks transparent borders, unique images, support positions, stance, planting order and chip anchors. Within a walking loop it also bounds projected motion of the load, blade or root relative to the top of the hood. This catches isolated flipped or misregistered frames. Re-register URLs with the motion asset export after a full regeneration. Review both views at gameplay scale with moving workers, a near and far building, bridge railing and road before updating the approved frames.

For rollback keep the base revision above. Return the images, registry, hashes and matching renderer together so the earlier per-frame reflection rules cannot affect the new load sequence.
