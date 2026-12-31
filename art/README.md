# Timber Empire · Building and forest registration

[Current orthographic standard](cohesion/README.md) · [Interactive atlas](cohesion/atlas.html) · [Per-key changes](cohesion/registry.csv)

[Ground reference](geometry.svg) · [Per-sprite manifest](manifest.json) · [Runtime hashes](../assets/inventory.tsv) · [Card hashes](../assets/ui/thumbs.json)

The reference revision is [c6c4ceb](https://github.com/fr1strbx/timber-empire/tree/c6c4ceb9cf9b3eefe0ba71e09659670bdc41e1e0). The runtime still loads relative PNG URLs from `assets_data.js` with the first 12 characters of each SHA-256 as a version. No master or guide is loaded by the game.

## What the files describe

- `masters/` contains the original transparent paintings and 16 orthographic 2048² renders. The renders use three painted 1254² texture sheets and one transparent drawn cart. All runtime reductions preserve the frame aspect ratio. Source dimensions and orientations are recorded per key.
- `manifest.json` identifies the consumer, availability, level, previous art, source and runtime dimensions, SHA-256, alpha range, ground contacts, visible size, source rectangle inside the map frame, shadow, card and anchor. The four base names for level-one workshops point to the same artwork as their level keys. Their separate file names preserve old URLs. `aliasOf` identifies their master entry.
- `priorKey` is the baseline image used on the map, including the lower-level fallback for upgraded structures. `priorVisible` and `visibleWorld` measure alpha ≥ 8 in world pixels at nominal scale. Prior images may include baked smoke, outlying props or an incorrectly sized substitute. Width and height differences are deliberate where the new silhouette or a contact limit requires them. Compare the old and new visible dimensions below.
- `groundContacts` and `entry` are measured or estimated landmarks in native source pixels. Some rear supports are hidden behind walls. `sourceRectInRuntime` gives left, top, width and height of that source in the runtime PNG. `registration.ax` and `ay` are fractions of the runtime frame. An anchor beyond the bottom of the frame is valid when the building is set back from the lot tip.
- `fx` marks an outlet or waterwheel. `pile` marks the bottom center of the stock overlay, and `baked` suppresses an equivalent stock overlay already present in a drawing. The new contact shadows follow projected supports. Retained shadows derive from lower sprite alpha. Both use the same rectangle as the building, before all upright objects. The former yard remains available through `?yard=old`.

### Timber store, level 1

The revised `storage_lvl1` master replaces the tall hoist shed from [005600b](https://github.com/fr1strbx/timber-empire/commit/005600b5456dba132af1e5b6a469b1ccb38f8ea1). The three visible masonry toes are at (198, 980), (643, 1150) and (1047, 977). The fourth support is behind the stack. The contact bounds in the two projected coordinates y + x/2 and y − x/2 give a plan centre of (622.5, 946.5). The front tile corner sits 64 world pixels below that centre. The 1254×1254 master occupies a 460×460 square inside the runtime frame. Both image keys, the contact shadow, the ghost, picking and both thumbnail paths use this registration. Stock and posts are part of the drawing.

## Ground and camera

The 48×48 map retains seed 1337. One step along x adds (64, 32) and one step along y adds (−64, 32) world pixels. For a lot starting at (x, y), the four corners are the projections of (x, y), (x+w, y), (x+w, y+h) and (x, y+h). The center of the screen is the camera origin. The inverse first undoes camera translation and zoom, then uses x = u/128 + v/64 and y = v/64 − u/128. Half-open tile selection compensates for floating point noise at integral boundaries. Build mode centers the full lot at the pointer.

| Plan | Projected span | Front B relative to center | Projected guide |
| --- | --- | --- | --- |
| 2×2 | 256×128 | (0, 64) | [2×2](guides/2x2.svg) |
| 2×3 | 320×160 | (−32, 80) | [2×3](guides/2x3.svg) |
| 3×3 | 384×192 | (0, 96) | [3×3](guides/3x3.svg) |
| 2×4 | 384×192 | (−64, 96) | [2×4](guides/2x4.svg) |

The production guides show the reference plane in a 2048×2048 frame. Orange marks B. Gold marks a suggested opening and the arrow indicates light from the upper left. The gold cue is not used for routing. A [single cell](guides/1x1.svg) gives trees the same light and ground orientation.

For a building, frame width = 64(w+h) × scale. Height follows the PNG aspect ratio. Anchor B lies at (ax × width, ay × height) from the frame origin. At a ground contact (X,Y) relative to B, both −64w ≤ Y + X/2 ≤ 0 and −64h ≤ Y − X/2 ≤ 0 must hold. Roofs and upper storeys may project over the rear boundary. These are constraints on support points. Painted beams and roof lines can deviate from exact grid angles. No independent stretching of the axes was applied.

The workers' house on a 2×3 lot has its threshold near (2, 1.45), spawn at (2.05, 1.45) and interior at (1.6, 1.45). Tenement spawn is (1, 1.8). Other entrances still use existing approach directions from orthogonally adjacent road or rail cells. No worker logic, route, water placement or terrain data is stored in the artwork. A saved 2×2 home uses the left door of the classic house. On a modern 2×3 lot with a classic flag or a failed v2 request, the same cottage uses its right door. Its 2×2 frame begins at 0.704 of the extra cell along y (alignY). The entry and sideEntry coordinates mark the two steps. This inset is purely visual. The long rail platform and short ticket office facade have painted slopes of about −0.56 and +0.41. The 2×4 parcel itself has slopes of exactly ±0.5.

The same frame is used to draw buildings, tint their previews, occlude workers and sample the frontmost visible pixel for selection. Where canvas pixel access is denied, selection falls back to the logical cell. Whole lots determine drawing order along shared axes. Ground contacts, selection and placement are independent of elevated painted details.

For the forest, the trunk or root is fixed at the original jittered tile center. Width is nominal and is scaled by the existing per-tile variant or growth factor. The original tip-to-root distance sets the nominal height. Crown shadows retain the original species widths, 98 for oak and 72 for spruce. Rare trees use the oak drawing. The stump and planted sapling keep the original timers, sway and growth phases.

## Artwork index

### Settlement and workshops

| Runtime key | Previous art | Lot | Master px | Runtime px | Visible world, prior → new | Card |
| --- | --- | --- | --- | --- | --- | --- |
| [house_forester_v2](../assets/buildings/house_forester_v2.png) | house_forester_v2 | 2×2 | [2048×2048](masters/house_forester_v2.png) | 438×438 | 245×257 → 243×233 | [card](../assets/ui/thumbs/house_forester_v2.png) |
| [house_workers_v2](../assets/buildings/house_workers_v2.png) | house_workers_v2 | 2×3 | [2048×2048](masters/house_workers_v2.png) | 554×554 | 339×323 → 316×312 | [card](../assets/ui/thumbs/house_workers_v2.png) |
| [water_mill](../assets/buildings/water_mill.png) | water_mill | 2×3 | [2048×2048](masters/water_mill.png) | 488×488 | 333×351 → 272×275 | [card](../assets/ui/thumbs/water_mill.png) |
| [stone_market](../assets/buildings/stone_market.png) | stone_market | 2×2 | [2048×2048](masters/stone_market.png) | 424×424 | 293×298 → 235×234 | [card](../assets/ui/thumbs/stone_market.png) |
| [storage_lvl1](../assets/buildings/storage_lvl1.png) | storage_lvl1 | 2×2 | [1254×1254](masters/storage_lvl1.png) | 488×488 | 295×290 → 214×194 | [card](../assets/ui/thumbs/storage_lvl1.png) |
| [storage_lvl2](../assets/buildings/storage_lvl2.png) | storage_lvl2 | 2×2 | [2048×2048](masters/storage_lvl2.png) | 434×434 | 284×284 → 241×226 | [card](../assets/ui/thumbs/storage_lvl2.png) |
| [storage_lvl3](../assets/buildings/storage_lvl3.png) | storage_lvl3 | 2×2 | [2048×2048](masters/storage_lvl3.png) | 434×434 | 283×287 → 241×226 | [card](../assets/ui/thumbs/storage_lvl3.png) |
| [carpenter_lvl1](../assets/buildings/carpenter_lvl1.png) | carpenter_lvl1 | 2×2 | [2048×2048](masters/carpenter_lvl1.png) | 458×458 | 257×175 → 256×206 | [card](../assets/ui/thumbs/carpenter_lvl1.png) |
| [carpenter_lvl2](../assets/buildings/carpenter_lvl2.png) | carpenter_lvl2 | 2×2 | [2048×2048](masters/carpenter_lvl2.png) | 320×320 | 257×151 → 170×122 | [card](../assets/ui/thumbs/carpenter_lvl2.png) |
| [carpenter_lvl3](../assets/buildings/carpenter_lvl3.png) | carpenter_lvl3 | 2×2 | [1254×1254](masters/carpenter_lvl3.png) | 369×369 | 257×153 → 181×163 | [card](../assets/ui/thumbs/carpenter_lvl3.png) |
| [loading_lvl1](../assets/buildings/loading_lvl1.png) | loading_lvl1 | 2×2 | [1254×1254](masters/loading_lvl1.png) | 414×414 | 273×225 → 158×219 | [card](../assets/ui/thumbs/loading_lvl1.png) |
| [loading_lvl2](../assets/buildings/loading_lvl2.png) | loading_lvl2 | 2×2 | [1254×1254](masters/loading_lvl2.png) | 411×411 | 273×226 → 199×163 | [card](../assets/ui/thumbs/loading_lvl2.png) |
| [loading_lvl3](../assets/buildings/loading_lvl3.png) | loading_lvl3 | 2×2 | [2048×2048](masters/loading_lvl3.png) | 432×432 | 273×265 → 235×240 | [card](../assets/ui/thumbs/loading_lvl3.png) |
| [nursery_lvl1](../assets/buildings/nursery_lvl1.png) | nursery_lvl1 | 2×2 | [1774×887](masters/nursery_lvl1.png) | 635×332 | 262×186 → 240×172 | [card](../assets/ui/thumbs/nursery_lvl1.png) |
| [nursery_lvl2](../assets/buildings/nursery_lvl2.png) | nursery_lvl2 | 2×2 | [1254×1254](masters/nursery_lvl2.png) | 443×443 | 262×188 → 224×185 | [card](../assets/ui/thumbs/nursery_lvl2.png) |
| [nursery_lvl3](../assets/buildings/nursery_lvl3.png) | nursery_lvl3 | 2×2 | [1254×1254](masters/nursery_lvl3.png) | 432×432 | 255×183 → 215×183 | [card](../assets/ui/thumbs/nursery_lvl3.png) |

### Industry and upgrades

| Runtime key | Previous art | Lot | Master px | Runtime px | Visible world, prior → new | Card |
| --- | --- | --- | --- | --- | --- | --- |
| [house_forester_lvl2](../assets/buildings/house_forester_lvl2.png) | house_forester_v2 | 2×2 | [2048×2048](masters/house_forester_lvl2.png) | 474×474 | 245×257 → 252×266 | [card](../assets/ui/thumbs/house_forester_lvl2.png) |
| [storage_lvl4](../assets/buildings/storage_lvl4.png) | storage_lvl3 | 2×2 | [2048×2048](masters/storage_lvl4.png) | 434×434 | 283×287 → 241×237 | [card](../assets/ui/thumbs/storage_lvl4.png) |
| [tenement](../assets/buildings/tenement.png) | house_workers | 2×2 | [2048×2048](masters/tenement.png) | 486×486 | 273×216 → 219×273 | [card](../assets/ui/thumbs/tenement.png) |
| [boiler](../assets/buildings/boiler.png) | stone_market | 2×2 | [2048×2048](masters/boiler.png) | 442×442 | 293×298 → 222×246 | [card](../assets/ui/thumbs/boiler.png) |
| [steam_mill](../assets/buildings/steam_mill.png) | water_mill | 3×3 | [2048×2048](masters/steam_mill.png) | 568×568 | 400×421 → 292×325 | [card](../assets/ui/thumbs/steam_mill.png) |
| [steam_nursery](../assets/buildings/steam_nursery.png) | nursery_lvl1 | 2×2 | [2048×2048](masters/steam_nursery.png) | 390×390 | 262×186 → 213×188 | [card](../assets/ui/thumbs/steam_nursery.png) |
| [pulp_mill](../assets/buildings/pulp_mill.png) | carpenter_lvl1 | 3×3 | [2048×2048](masters/pulp_mill.png) | 546×546 | 385×263 → 305×312 | [card](../assets/ui/thumbs/pulp_mill.png) |
| [rail_station](../assets/buildings/rail_station.png) | loading_lvl1 | 2×4 | [1254×1254](masters/rail_station.png) | 641×641 | 409×337 → 334×299 | [card](../assets/ui/thumbs/rail_station.png) |

### Classic and reserved

| Runtime key | Previous art | Lot | Master px | Runtime px | Visible world, prior → new | Card |
| --- | --- | --- | --- | --- | --- | --- |
| [house_forester](../assets/buildings/house_forester.png) | house_forester | 2×2 | [1254×1254](masters/house_forester.png) | 510×510 | 297×274 → 243×219 | [card](../assets/ui/thumbs/house_forester.png) |
| [house_workers](../assets/buildings/house_workers.png) | house_workers | 2×3 | [1254×1254](masters/house_workers.png) | 394×394 | 273×216 → 186×167 | [card](../assets/ui/thumbs/house_workers.png) |
| [stone_market_lvl2](../assets/buildings/stone_market_lvl2.png) | stone_market | 2×2 | [1254×1254](masters/stone_market_lvl2.png) | 447×447 | 293×298 → 222×211 | [card](../assets/ui/thumbs/stone_market_lvl2.png) |
| [repair_depot](../assets/buildings/repair_depot.png) | carpenter_lvl1 | 2×2 | [1254×1254](masters/repair_depot.png) | 387×387 | 257×175 → 199×186 | [card](../assets/ui/thumbs/repair_depot.png) |
| [water_tower](../assets/buildings/water_tower.png) | storage_lvl1 | 2×2 | [1254×1254](masters/water_tower.png) | 548×548 | 295×290 → 217×285 | [card](../assets/ui/thumbs/water_tower.png) |

### Forest and regrowth

| Runtime key | Previous art | Lot | Master px | Runtime px | Visible world, prior → new | Card |
| --- | --- | --- | --- | --- | --- | --- |
| [tree_oak](../assets/terrain/forest/tree_oak.png) | tree_oak | 1×1 | [1212×1297](masters/tree_oak.png) | 235×251 | 98×105 → 101×105 | — |
| [tree_spruce](../assets/terrain/forest/tree_spruce.png) | tree_spruce | 1×1 | [992×1586](masters/tree_spruce.png) | 165×264 | 72×114 → 62×111 | — |
| [stump](../assets/terrain/forest/stump.png) | stump | 1×1 | [1419×1109](masters/stump.png) | 126×98 | 44×34 → 49×34 | — |
| [sapling](../assets/terrain/forest/sapling.png) | sapling | 1×1 | [1008×1560](masters/sapling.png) | 138×214 | 52×81 → 45×81 | — |

## Availability and recovery

- `house_forester` and `house_workers` are the classic alternatives. The game selects the v2 illustrations by default, with `?hut=old` and `?workers=old` retaining their established meanings. The manager's house uses the existing HQ upgrade. The original storage progression can display the level-three drawing at storage level two in era two.
- The industrial exchange is reserved for phase 3. The repair depot and water tower are reserved for phase 4. Those drawings do not unlock the features. Existing industrial substitutions remain available if a new industrial PNG cannot load. The renderer falls back to the nearest lower level for a missing upgrade.
- `storage`, `loading`, `nursery` and `carpenter` reuse their first level artwork. Six unreachable earlier assignments remain under `assets/legacy/superseded/`. Unmodified character frames, road and rail masks, bridge, grass, river, UI graphics, SVG icons and fonts retain their hashes.
- Restore the entire feature together. The previous runtime, registry, code, crops and shadows are available in the reference commit. Revert the feature commits in reverse order to undo the work without rewriting history.

## Verification

From the repository root run `python3 tools/check_assets.py` and `node tools/check_isometry.js`. With both historical revisions available, `python3 tools/check_assets.py --baseline` also validates the original 201 data URIs against the approved extraction inventory and rejects unrelated asset changes. The Node test exercises geometry and image fallback logic using actual PNG header dimensions. The browser check is separate and uses a local, isolated Chromium session with mock authentication and in-memory fixture saves. No dependencies are added to the game.
