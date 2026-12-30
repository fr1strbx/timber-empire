# Timber Empire · world art

[Atlas](atlas.html) · [Baseline measurements](BENCHMARK.md) · [Decisions for 37 keys](registry.csv) · [Current landmarks](../manifest.json) · [Art prompts](prompts.json)

Open the atlas from a checkout in a browser. All panels share the same scale. The first examples are a road, oak, log carrier, 2×2 house, 2×3 lodging, 3×3 mill and 2×4 station. The road and tree provide the 1×1 comparison. The game has no 1×1 occupied house.

## Projection contract

Keep the existing 48×48 simulation, seed, hit cells and orthographic view. For map coordinates `x,y` and height `z` in tile units, the asset camera projects to

```text
u = 64(x − y)
v = 32(x + y) − 32√6 z
screen = viewport/2 + zoom × ((u,v) − camera)
ground x = u/128 + v/64
ground y = v/64 − u/128
```

The inverse follows removal of camera translation and zoom. Horizontal construction lines must have slopes ±0.5 (±26.565°), verticals stay vertical. The Blender camera looks from positive map x and y toward the origin at azimuth 45°, elevation 30°. Blender uses (x,−y,z). The common height module in the model recipes is 0.86 tile (67.4 world pixels), with extra height for entry lintels. Use a worker at the doorstep for scale. The existing walk frames pivot on (84,166) at 0.5×. The canvas tracks CSS pixels. The grass cache additionally uses DPR.

For a w×h site the logical corners are (0,0), (w,0), (w,h) and (0,h). The last x and y cell boundaries are exclusive. B is the projection of (w,h,0). Project all vertices, add at least 15 world pixels of filtering space around the bounding box and use a square camera frame. For a frame starting at (left,top) with width S, set

```text
ax = (64(w − h) − left)/S
ay = (32(w + h) − top)/S
scale = S / (64(w + h))
```

The renderer uses the PNG aspect ratio and aligns B identically for the final art, contact shadow, ghost, picking and occlusion. A setback can put B just outside a transparent frame. The plot covers its logical cells even if the walls occupy less. Eaves can project over a rear neighbour. `groundContacts` record the ground envelope and selected supports, including stair and prop limits. `entry` and `step.at` refer to a point in master pixels and grid units respectively. In the registry, B values for trees are root anchors and their scale column gives world width. All clip and cache positions use world units.

## Materials and layers

- Warm upper-left sunlight, cool sky fill. Match the existing saturated timber end grain, dressed stone, amber glazing, charcoal slate and weathered masonry. Courses, stairs, ties, posts, handrails and roof planes are geometry. The loading horse and cart are a hand-painted camera-facing accessory anchored to the wheel and hoof contacts.
- Ground shadows have a dense contact core, short lower-right falloff and soft cutoff inside the lot. Uncovered workbenches and outlying props have individual ground supports. Only fully visible dirt and paved roads directly facing an authored stair get a short surface link. The existing tiles provide the material. The link creates no road, connection, placement right or path. The water wheel and workshop stocks use projected attachments.
- Draw the ground links, shadows, warnings and selection before upright objects. Preserve diagonal traversal with footprint ordering on shared axes. Worker depth uses continuous feet against the footprint, then foreground alpha. A click on a visible pose over a wall uses the same ordering and a one-pixel alpha probe. A tainted file canvas falls back to wall selection.
- The 16 rebuilt active drawings had measured beam deviations above 8 world pixels on at least one axis. Smaller residuals remain on the retained paintings. Keep the level-one timber store and change its shadow. Classic flags, fallback substitutions and locked phases retain their pictures. [Source measurements](baseline-axes.csv) include the measured line endpoints. The new guide slopes are derived from the camera. Individual pixel edges can differ due to bevels, brushwork and antialiasing.

## Fog boundary

Logical 0, 1 and 2 remain authoritative for masking, picking, rewards, hints and view limits. For the decorative bank only, label contiguous open regions, bridge inlets of up to eight cells between sides of the same region, then flood from the map border. A second pass accounts for the hint band. This keeps enclosed pockets free of dense clouds without joining separate settlements. The hidden floor remains opaque, with a landmark-free meadow and the same independent public water plate. This can look like unoccupied grass even where construction is still unavailable. Hints inside the envelope retain a 4% wash. The outer bank uses the previous volumetric artwork, slow world-space motion and 2.2-second retreat.

Rebuild only for a changed state. A pocket reward with identical atmospheric geometry can reuse the stationary sky. Fade the hint wash on the newly opened cells. Where a closing inlet strands old exterior clouds, retire only their decorative colour on the sealed background. The real state-0 scene stays excluded. The world-space mask is applied after drift. The river, bridge, terrain and worker animation textures are unchanged.

## Source and rebuild

The [reference revision](https://github.com/fr1strbx/timber-empire/tree/b8c865247e822e7a1170613d40dd33b70704b2a3) supplies the Timber identity and retained sprites. The four new 1254×1254 PNGs in this folder were generated for this project with ImageGen using the owner's existing art. The first three provide original painted materials. The fourth is the transparent cart. The 2048×2048 masters in [masters](../masters) are native Blender renders. No Supercell textures, designs, characters, fonts or extracted game assets are used. The reference frames were inspected for scale and construction measurements only. No third-party art licence is needed for those measurements. No new licence is assigned to the repository.

Authoring only, from the repository root with Blender 4.3, Node and sharp available. A clean CPU render may differ by a few samples on other platforms. For one model run

```sh
export TE_ART_OUT="$(mktemp -d)"
blender -b --factory-startup -t 3 -P art/cohesion/build.py -- 2048 house_workers_v2
node art/cohesion/export.cjs house_workers_v2
```

Both commands accept a list of rebuilt keys. The special `storage_lvl1` export updates just its shadow. Each new runtime edge is rounded up to the next even pixel at 1.6× world size. Check card crops with the game's `TE.game.sel.thumb(key)` in a local served test page and refresh the corresponding files and hashes under `assets/ui`. Rebuild the measurement table if the model or registration changes. No authoring dependency, master or atlas is loaded by the game.

## Validation

Use a checkout with history for the original-asset check and a separate clean reference directory for the optional depth comparison. Browser tests use Playwright, Chromium, intercepted authentication and in-memory state. They never use a real player.

```sh
python3 tools/check_assets.py --baseline
node tools/check_isometry.js
export CHROMIUM_PATH=/usr/bin/chromium
node tools/check_depth.js ../baseline
node tools/check_environment.js
node tools/check_perimeter.js
```

For recovery, retain the reference revision. Revert the entire candidate commit together, including art, URLs, thumbnails and worker script versions.
