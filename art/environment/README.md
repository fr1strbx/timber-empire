# River, crossing and visibility artwork

This set extends the 217 named images at [6b44ded](https://github.com/fr1strbx/timber-empire/commit/6b44dedcadb774f814065ce2d3c3bc55a1549822). All old URLs and files remain intact. The nine additional PNGs total 2,161,505 bytes. The registry uses the first twelve hex digits of the file SHA-256 for each relative URL. Only the files under `assets/` are loaded by the game.

## Source plates

The eight PNGs in [masters](masters) are native ImageGen output. Together they occupy 14,346,157 bytes. No master was enlarged. [The manifest](manifest.json) records the exact files, bytes, SHA-256, image format, alpha range, registration and consumers. [Prompts](prompts.json) preserves the English art direction and reference order. The input for the bridge was the rendered [geometry guide](bridge-guide.svg). The fog reference was a baseline map-edge screenshot. The dimensions in the actual PNGs take precedence over any requested sizes in the prompts.

| Native artwork | Source pixels | Runtime key | Runtime pixels |
| --- | --- | --- | --- |
| water.png | 1774 × 887 | river_bed | 768 × 352 |
| bank_light.png | 2172 × 724 | bank_light | 720 × 204 |
| bank_dark.png | 2172 × 724 | bank_dark | 768 × 212 |
| ripples.png | 2172 × 724 | river_ripples | 768 × 296 |
| rocks.png | 2061 × 763 | river_stones | 448 × 184 |
| wakes.png | 2057 × 765 | river_wakes | 584 × 224 |
| clouds.png | 1536 × 1024 | cloud_banks | 800 × 536 |
| bridge.png | 1536 × 1024 | crossing_deck and crossing_rail | 952 × 578 each |

[Native material notes](native.json) describe the seven natural materials, original atlas bounds and measured edge differences. Wrap the four material strips by blending the ends across 16% of the target width with a smoothstep. Feather the banks vertically and flip the shaded bank vertically. Taper the fine ripple alpha by luminance and distance from the bank. Keep some of the translucent water around the light foam, with reduced opacity below luminance 142. Pack each atlas in row order, using transparent margins in four equal cells. The master clouds retain their full cell envelopes. Stones and foam use their content bounds. The bridge sources and contacts are documented separately in [bridge metadata](bridge-metadata.json).

## Where the pixels go

- `js/environment.js` consumes the existing renderer and its sampled centre line. Grid projection is `(64(x−y),32(x+y))`. The centre line uses the original quarter-cell samples from 0 to 48. The two transverse limits are exactly ±1.9 cells at each sample, a 3.8-cell cross section with a projected vector of (−243.2, 121.6) world pixels. The tile classification still comes exclusively from `js/mapgen.js`.
- Bank contact lines correspond to source v ≈ 0.68. The two margins have different phases and widths. The static layer uses 96 source samples per grid cell, then projects eight-cell sections once at 1.375 pixels per world pixel. Neighbouring sections overlap by one source pixel on each side. The island ground scale stays at 0.5. Hidden reaches are skipped. The final water clip stays in world space.
- A slower reflection pass and finer ripples advect in the direction of increasing x at 0.245 and 0.79 cells per simulation second. Each short section follows its own tangent. Fractional source rectangles wrap along the material, with independent lateral oscillation. The outlet turns the material down the 46-unit wall at x = 48. A paused simulation clock holds the image.
- The seven RAPIDS positions retain the game label and bonus. Each cell selects a fixed boulder group and contact shadow. Two fading foam passes follow the downstream derivative at each contact. The wheel inherits the registered mill anchor. The two wet bridge piles receive wakes. The short third pile ends on the bank.
- [The deck plan](bridge-plan.svg) shows the existing 2 × 6.2 crossing centred at (34, 22.1957756782). Both lanes use the original seven BRIDGE cells at y = 19…25. Boarded thresholds connect the painted span to y = 19 and 26. The plate contains all rails and supports, with a soft shadow derived from its alpha. Workers use a separate near-rail cutout in their existing occlusion buffer. This avoids drawing a translucent rail twice. The old bridge has a measured fallback transform. Loss of both plates leaves a correctly projected emergency crossing.
- The optical boundary follows the directed exterior edges of the unions for fog states ≥1 and ≥2, including holes and disconnected regions. The visible wall extends below exposed island edges. The opaque cover always uses the current visibility. Its feather samples only a generic material from the visible side. State 1 carries translucent haze. Valuables still require state 2. Both the previous and current atmospheric bands are drawn inside the current complement clip during the 1.8 s transition. The drifting patterns have their own transforms. Visible silhouettes, workers, labels and build previews are painted above that protected ground composite. Camera limits still use the original distance calculation.
- Hard visibility has priority over softness. The exact polygon may still be discernible at high zoom. The current is an animated material, with no physical fluid simulation. The two bank strips recur at different periods on long reaches. No visible object placement, collision or save format depends on these images.

## Verification and recovery

Run `python3 tools/check_assets.py --baseline` in a full clone and `node tools/check_isometry.js`. The asset check verifies all existing inventory entries, source masters, atlas sizes, URL versions and bridge registration. Without the history use `python3 tools/check_assets.py`.

For the isolated browser test, use an environment with Node, Playwright and Chromium. Run `node tools/check_environment.js` or set `CHROMIUM_PATH=/usr/bin/chromium` if using a system Chromium. It intercepts the entire project path in memory with a mock account and checks the decoded registry, both lanes, fallback deck coverage, bonus, motion and the three opacity classes. It uses all interior pixel samples and excludes only samples whose pixel area touches a different visibility region or the physical map boundary. All 109 time samples of the quest transition use the current mask. Playwright is only needed by the test.

To compare the previous renderer independently, check out the base commit in a second worktree. Reverting this release as a unit restores its index, renderer, registry and assets. No player data conversion is involved.
