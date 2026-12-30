# Timber Empire · Guild interface

The game loads the four entries in [manifest.json](manifest.json) through [guild.css](../../css/guild.css) after the base and cloud styles. Surface sizes are source pixels. For SVG they describe a nominal viewport, with paths rasterized by the browser. Kurale and Alegreya Sans remain local. Russian labels, costs, counters and disabled reasons remain live text.

## Artwork

- Only the decorative foliage divider uses SVG. The guild crest, game, account and worker icons are original raster illustrations. No external art or dependency is fetched by the interface.
- Open the [contact sheet](icons/atlas.html) to compare all 78 keys at 64 px and 22 px. [Consumers](icons/consumers.json) distinguishes the 56 game and 23 cloud keys, including three shared names, the worker marker and the crest. The warning alias uses the same file. The [icon manifest](icons/manifest.json) maps all 77 PNGs to exact source rectangles, lengths and SHA-256 hashes.
- The five original ImageGen RGBA sheets are 1254×1254 each. The [brief](icons/brief.json) records the target and subject of each slot. Three unused subjects stay in the masters. Run `node art/guild/icons/export.cjs` offline from the repository root with Sharp available to regenerate isolated palette PNGs, the manifest and relative URLs in `js/icons_data.js`. The two-pixel transparent margin is part of each 72 or 96 px tile. The crest is 224 px. Review the sheets and the real interface after a change. Update the HTML script version and CSS or favicon reference if affected. Do not ship the source sheets to the browser.
- The original [material generator](materials.cjs) evaluates periodic grain and paper fibers at 2048×512 and 2048×2048. Run it offline with Node and Sharp, with TE_MASTERS pointing at a separate existing directory for optional full-size PNG exports. The game uses half-size WebP textures. Changing encoder versions can change hashes.
- [Valley](valley.png) is an original ImageGen illustration made for Timber Empire. The native generation is 1870×841. No enlargement or borrowed game artwork. Art brief in English follows.

> Wide painterly medieval forest valley for a timber strategy game. A wooden watermill at left, a teal mountain stream winding through a quiet center, cut logs on the right, warm sunlight through pines, layered hazy forested hills. Natural wood, moss, rocks and reflections, clear daylight, balanced detail. Keep the center clear for real UI. No text or interface in the image.

The runtime landscape uses Sharp WebP quality 88, effort 6, at original dimensions. The transparent approved Gordey portrait is the unchanged 352×352 v5 rendition under the stable torvald key. Its reference hash appears here too. Retain the PNG registry and original internal quest identifiers.

## Rendering and release boundaries

Use the existing buttons, panels, headings and icons. Timber supports the tools, warm paper holds content, green signals action, brass marks a goal and wax red marks danger. A keyboard ring must remain visible on both surfaces. Keep scroll areas operable at small sizes. Successful non-road construction briefly settles with three dust puffs and six chips. A storage improvement glints five times in sequence. These renderer-only cues use the near ground edges, are clipped to the open map, and run below buildings and workers. Their lifetimes are 660 and 920 ms with four concurrent events at most. Never persist an effect or emit one for a failed purchase. Respect reduced motion.

The same interface can run on the b8c8652 client with its pre-existing save transport or on the e2f588a client with its separate session migration. Never switch the underlying cloud protocol by copying a script from the other release. Publishing this theme alone does not provision the v5 database, enable its session panel or change era progression. The full client requires an independently verified Supabase rollout. Revert the interface commit as a unit on its corresponding branch to roll back styles, versioned links, portrait and effect hooks together.

Run the following in the repository root. The browser tests use local synthetic accounts only.

```sh
python3 tools/check_assets.py --baseline
python3 tools/check_guild_art.py
CHROMIUM_PATH=/usr/bin/chromium node tools/check_guild_ui.js
CHROMIUM_PATH=/usr/bin/chromium node tools/check_guild_fx.js
```
