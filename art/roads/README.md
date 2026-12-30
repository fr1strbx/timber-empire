# Timber Empire · Dirt and stone roads

[32 masks and corner atlas](atlas.html) · [Painted source](material.png) · [Art brief](prompt.txt) · [Runtime metadata](../era1-runtime.json) · [World projection](../cohesion/README.md)

The source is an original 1774 × 887 RGB ImageGen painting commissioned for this project. It contains two top-down materials. The left square is packed earth. The right square supplies individual worn granite blocks. The [exporter](export.cjs) records their measured joint coordinates. The master has its native dimensions even though the prompt requested 2048. No third-party textures or game art were imported. No new licence is assigned.

## Registration and compositing

Each logical cell retains its mask in `js/render.js`. Bits 1, 2, 4 and 8 connect to −y, +x, +y and −x respectively, including a bridge neighbour. A road has a nominal core width of 0.60 cell with light irregular wear and a feathered shoulder. The transparent margins reveal the game's grass. There is no baked turf diamond.

- `road_dirt_00…15` and `road_stone_00…15` share a 264 × 136 RGBA frame. The projected 128 × 64 world cell occupies 256 × 128 pixels with a 4-pixel registration margin. The tile centre is (132, 68). The local projection is (128(x−y), 64(x+y)) in texture pixels from this centre. The exporter integrates nine samples per pixel. Steps continue to sample straight tiles 05 and 10 in `drawLanding`.
- Both materials repeat in cell space. The earth patch uses smooth overlap across the source edges. Individual pavers follow continuous registered courses. Adjacent tiles share a material phase on both axes. The renderer traverses increasing x+y. The earlier arm bleeds into the next by up to 0.125 cell, only where connected. The incoming arm feathers over it. For a shoulder of target alpha T and incoming coverage F×T, the previous alpha is (T−F×T)/(1−F×T). This avoids a darker band at every seam. The fully opaque core uses extra filtering room at low zoom.
- A shared vertex of four roads would otherwise contain a small grass diamond. The lower cell draws `road_corners` once, anchored on its top vertex. The 768 × 384 atlas contains sixteen 192 × 96 frames in row order. Bits 1, 2, 4 and 8 select stone in the upper, right, left and lower cells. Require four fully open dirt or stone tiles. Incomplete blocks, hints, hidden cells, bridge and rail receive no such overlay. If this optional asset fails, ordinary roads still render.
- The 32 previous PNGs occupied 3,785,990 bytes. The 32 replacements and corner atlas occupy 1,598,503 bytes. The uncompressed RGBA estimate falls from 7,838,976 to 5,775,360 bytes. Only runtime PNGs are loaded. Tile state, costs, graph edges and pathfinding do not depend on the artwork.

## Rebuild and verify

Run from the project root with Node and sharp for authoring, Playwright and Chromium for the browser checks. `TE_ART_OUT` can point to a scratch directory for a non-destructive export. After changing the art, refresh inventory, manifest, relative URL hashes and script versions together.

```sh
node art/roads/export.cjs
CHROMIUM_PATH=/usr/bin/chromium node tools/check_roads.js
python3 tools/check_assets.py
node tools/check_isometry.js
```

The [road test](../../tools/check_roads.js) intercepts the project path locally. It checks sprite selection, four-cell combinations and exclusions, and reads the central 0.46-cell-wide strip up to 0.042 cell either side of each join. Test 512 mask and material pairings at zoom 0.3, 0.37, 0.6, 1, 1.25 and 1.6, plus 2× for a texel-aligned colour comparison. The latter is a diagnostic scale outside normal play. Inspect the outer shoulder on grass separately. Review straight runs, turns, consecutive junctions, changes of surface, double-width routes, stairs and bridge approaches using the same seed, viewport and camera for both revisions.

For rollback see [0ac9bd9](https://github.com/fr1strbx/timber-empire/tree/0ac9bd948fc9e8c86fc417923a2142bbca204ce7). Keep the matching renderer, registration, runtime images, manifests and cache versions together. No save migration is needed for road art.
