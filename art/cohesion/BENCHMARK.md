# Timber Empire · ground plane and visual scale

**Keep the projection.** Timber's grid matches the two principal ground directions in the official reference stills. The most visible errors in the baseline are inside individual paintings. Moving an anchor can seat a foundation, but it cannot bring two nonparallel beams into alignment.

## Reference measurements

Pixel coordinates start at the upper left, y down. Post spacing gives apparent scale. Cropping and resizing prevent inferring exact game zoom or collision footprints.

| Official source | Measured landmarks | Reading |
|---|---|---|
| [Supercell game page](https://supercell.com/en/games/hayday/) · [1470×734 gameplay frame](https://supercell.com/images/32e8c9bae8508f7e03d245e466a206ff/Hay_Day_iPhone_image_V3.png) | Porch (964,213.5) → (1096,280), return (1110,282) → (1204,235.5). Corner post x ≈ 1099.5 from y 175 to 251. | Slopes +0.504 and −0.495. Its visible long and short runs span roughly three and two nearby fence intervals. The step, path and figure overlap at ground level. |
| [Supercell Make farm design](https://make.supercell.com/en/create/hayday/farm-design/submission-guidelines) · [1600×1000 scenic example](https://make.supercell.com/img/guidelines-examples/farmdesign/fade-hd-1.webp) | Garden path (366,429) → (638,565.5), opposite run (1200,223.5) → (1508,70). Five white fence caps from (656,396) to (965,241). | Path slopes +0.502 and −0.498. Mean fence step (77.3,−38.8). The little pet shelter platform runs +0.510 and −0.492. Its top spans about one paving diamond in width. The ramp and supports read separately from the roof. |
| [Wider view](https://make.supercell.com/img/guidelines-examples/farmdesign/gi-hd-2.webp) · [closer view](https://make.supercell.com/img/guidelines-examples/farmdesign/gi-hd-1.webp), both 800×500 | Corresponding white caps (344,195) → (504,115), four intervals. Timber fence steps near (545,334) → (625,294) and (420,245) → (536,188), two intervals each. | A fence interval grows from about 40 to 58 px horizontally. The central pavilion grows from about 170 to 250 px tall. Posts, steps and approach stay legible while neighboring shrubs partially overlap the base. |
| [Supercell Make farm patch](https://make.supercell.com/en/create/hayday/farm-corner/submission-guidelines) · [960×600 example](https://make.supercell.com/img/guidelines-examples/farmcorner/faco-hd-1.webp) | Well foot near (477,409), flanked by trees at (233,344) and (735,345). Fence uprights around (275,383), (317,362), (358,342), (400,321). | A one-step fence rhythm outlines the approach. The central garden around the compact well spans about two paving widths, leaving grass clear inside the path. |
| [Supercell's Google Play gallery](https://play.google.com/store/apps/details?id=com.supercell.hayday&hl=en_US), frames 2, 4 and 5 at 526×296 | Barn plinth (184,110) → (251,77). Oven ledge (185,152) → (237,126.5). Dairy plinth (189,154) → (233,176.5). | −0.493, −0.490 and +0.511. These are supplementary measurements of gameplay insets in advertising composites. The anchors above come from the scenic examples. |

In the [phone scene](https://supercell.com/images/32e8c9bae8508f7e03d245e466a206ff/Hay_Day_iPhone_image_V3.png), one foreground tree is roughly 104 px high above its foot at (696,548). Median green in 9×9 grass samples on y 547 is 126 and 131 near x 686 and 709, recovering to 185 and 184 at x 648 and 739. A short, nearly centered shadow ties the trunk down. There is no strong long cast direction to infer. The front tree hides the road edge, and the rear fence remains visible up to the house. Match this contact logic with Timber's own upper-left daylight and locally soft lower-right cast shading.

## Timber baseline

[Baseline b8c8652](https://github.com/fr1strbx/timber-empire/tree/b8c865247e822e7a1170613d40dd33b70704b2a3) · [29 unique sprite measurements](baseline-axes.csv) · [projection diagram](axes.svg)

For each runtime PNG, two expected horizontal construction edges were selected by eye. I sampled brightness contrast one pixel to each side of candidate lines near those edges, or alpha at an exterior boundary. Endpoints vary in half-pixel increments within ±5–7 px of the initial marks. Allow roughly 1–2 px endpoint uncertainty, especially on short, textured surfaces. For each line the CSV records the signed change in vertical travel versus the projected axis, in world pixels.

`deviation = (abs(Δy) − abs(Δx)/2) × 64(w+h) × frame_scale / runtime_width`

Negative values mean the line is too flat. Art-plan coordinates come from the [baseline manifest](https://github.com/fr1strbx/timber-empire/blob/b8c865247e822e7a1170613d40dd33b70704b2a3/art/manifest.json) and [B anchor](https://github.com/fr1strbx/timber-empire/blob/b8c865247e822e7a1170613d40dd33b70704b2a3/js/render.js#L777-L790). All listed contacts project inside their art plans. Some are estimates or props, so their bounding ranges do not measure occupied area. The classic workers cottage uses its own 2×2 plan on a modern 2×3 lot.

| Baseline detail | Measured slope | What changes the read |
|---|---:|---|
| Workers' house long eave and midrail | −0.378 and −0.379 | Eave departs from the grid by 24.7 world px end to end. That is 14.8 px at default zoom and 39.5 px at max. Rebuild the long timber frame on the common plane. |
| Forester's front sill and foundation | +0.312 and +0.317 | Correct the construction lines while keeping the existing garden margin and entry. |
| First carpenter's beam and eave | +0.154 and −0.299 | Both axes disagree, so anchoring alone cannot resolve this view. |
| First store deck, first loading deck | +0.412 / −0.468 and +0.483 / −0.506 | The store's support envelope spans about 1.49×1.51 cells within 2×2. Keep breathing room. The loading deck already follows the axes closely. |
| Mill deck, short beam | −0.495 and +0.260 | Preserve the wheel contact. Address the short crossbeam independently if reauthoring. |
| Steam nursery, tenement | +0.163 / −0.275 and +0.219 / −0.463 | Check the secondary era from the same camera. A single whole-image transform will compromise verticals or depth. |

## Original Timber art brief

- **Blockout.** Use an orthographic camera looking from positive x and y, azimuth 45°, elevation 30° for equal ground units. [Timber projects](https://github.com/fr1strbx/timber-empire/blob/b8c865247e822e7a1170613d40dd33b70704b2a3/js/render.js#L20-L34) a ground point to (64(x−y),32(x+y)). Thus screen axes are ±26.565°. For a 3D guide, one vertical tile unit projects 32√6 ≈ 78.38 px straight up. This last value is an authoring convention, since the game draws 2D sprites.
- **Scale.** A post ends on the projected footing. A roof can extend above or beyond it. The 24 walking frames reach 68.5–75.5 world px above the [(84,166) foot](https://github.com/fr1strbx/timber-empire/blob/b8c865247e822e7a1170613d40dd33b70704b2a3/js/render.js#L1012) at 0.5 scale and alpha > 200. Aim for a clear residential doorway around 77–84 px high as a visual check. Preserve the [workers’ step](https://github.com/fr1strbx/timber-empire/blob/b8c865247e822e7a1170613d40dd33b70704b2a3/js/main.js#L392-L397) at (2,1.45). Forester and workers baseline painted entries project to (1.007,1.963) and (1.946,1.457).
- **Surface.** Keep weathered amber wood, warm planks, stone toes, restrained iron and slate. Use local occlusion under posts and the sill, with lighter falloff over grass. Keep apertures transparent. Match light from the upper left. Preserve grain scale on both faces and give raking gable edges their own pitch.
- **Registration.** Set B from measured ground supports. Preserve PNG aspect, transparent filter margins and the same rectangle for ghost, picking, shadow and workers. About two source pixels per world pixel covers current zoom up to 1.6×. The [canvas backing store](https://github.com/fr1strbx/timber-empire/blob/b8c865247e822e7a1170613d40dd33b70704b2a3/js/main.js#L22) tracks the CSS viewport in the baseline. Retest DPR separately.
- **Depth.** Keep the shared-axis footprint order, use continuous feet for worker depth and exclude shadows from occlusion. Inspect dense clusters for a front shadow darkening a nearer roof. Validate open rafters, trunk roots, rear and front paths, and a stationary scene while panning.

All linked reference art belongs to Supercell or its licensors. This analysis uses measured point pairs and original diagrams only. No third-party image, texture, model, interface element or license grant is included.
