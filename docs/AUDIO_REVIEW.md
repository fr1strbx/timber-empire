# Timber Empire audio review contract

This branch is based on the compatible Guild client at `982c6c0d7bdbee08f641e089fa110d597a24a605`. It contains no recording, media URL or downloader. Until the owner selects recordings, the running game is silent. Fixtures supply short in-memory test buffers. There is no cloud, gameplay, asset-registry or snapshot schema migration.

## Entry and lifetime

- `index.html` loads the audio scripts after the cloud script and before `js/main.js`. The post-login **Звук** button sits next to the existing resource bar. The compatible client has no central settings page. `js/audio-settings.js` owns the native modal, labels, input, mute and reset. `css/audio-settings.css` handles the Guild layout.
- `js/audio.js` owns a single lazy Web Audio context. A valid bank, an active game, a trusted gesture, window focus and visibility are all required. A rejected resume can retry on a later gesture. Old one-shots are discarded on blur, hide, mute or stop. Hidden/pagehide suspends immediately. Focus resume keeps loop positions. Stopping the game stops and disconnects the sources. When porting to the fenced-session client, use this stop path on session loss before showing its blocking panel.
- Browser preferences live at `te_audio_v1`. Defaults in percent are master 45, music 35, effects 55, ambience 50, unmuted. Master gain multiplies each bus. Zero and mute stay silent. Settings synchronize by storage event across pages at the same origin. Storage denial falls back to memory.
- Normal gain ramps use 40 ms, soft muting 25 ms, landscape 320 ms and loop entry 550 ms. A compressor moderates transients, with no absolute peak guarantee. Check the real decoded bank at maximum volume before release.
- An explicit settings change can resume sound. Hover, focus, toggling sound controls, passive harvest, every footstep and most messages are silent. No extra timer advances simulation.

## Event contract

`js/soundscape.js` samples visible terrain every 220 ms using the renderer projection and camera. Only state 2 contributes. Forest follows open land and trees. Water follows visible water cells, including under the bridge. Falloff is (1−u²)(1−v²) inside normalized view bounds. Panning spans ±0.65. With reduced motion the automatic axe layer and panning are disabled.

| Bank key | Private options | Trigger | Minimum interval |
| --- | --- | --- | --- |
| music | M1–M3 | One prearranged, sparse background track | Loop |
| forest | F1/F2 | Open area, plus tree cover | Loop |
| river | W1/W2 | On-screen exposed water | Loop |
| axe | A1/A2 | Visible chopping only, outside huts, 360 ms impact in a 760 ms cycle plus worker phase | 2.1–3.55 s scene-wide |
| build | B1/B2 | A placed building, alongside site dust. Roads excluded | 160 ms |
| upgrade | U1/U2 | Storage successfully expands | 320 ms |
| reward | R1/R2 | Successful manual sale | 300 ms |
| click | C1/C2 | Trusted ordinary button, only if no specific response | 80 ms |
| quest | Q1/Q2 | A recorded quest completion unless feedback occurred in preceding 220 ms | 400 ms |
| deny | D1/D2 | Error toast within 350 ms of interaction | 330 ms |

Physical impacts cycle bounded rate variation. Use only approved variations. Limit simultaneous one-shots to eight overall, two per key. Background time is never replayed as queued hits. Worker phase is held weakly outside the game state.

## After approval only

1. Confirm selected IDs, the rights ledger and the edited sources. Credit any attribution-required recording in the shipped credits with author, title, source, terms link and edits. Keep original recordings, private working material and all review files outside Git.
2. Author the approved musical direction as a 120–240 s arrangement with rests. The three short studies are not endless music loops. At 48 kHz the ambience masters use half-open sample ranges [0, 1344000) for F1/F2 and [0, 1152000) for W1/W2, with 3 seconds of equal-power overlap already baked in. Do not apply a second overlap. Validate seams after decoding, including sample-rate conversion.
3. Export approved mono one-shots and selected stereo ambience to measured 48 kHz gapless Opus where supported, plus compatible fallback renditions. Prefer frame-exact PCM WAV for short transients or if a fallback cannot preserve the seam. Use versioned relative URLs. Supply only one variant per loop, omit declined keys. Load after user interaction without blocking first map paint. Keep a bounded decoded bank. For long music prefer a streamed track routed to the same music bus or prearranged short sections with rests over retaining a full four-minute stereo PCM buffer. This loader and the full score are future integration work.
4. Call `TE.audio.install({music,forest,river,axe,build,upgrade,reward,click,quest,deny})` with approved AudioBuffers or arrays for variations. Each call replaces the bank. Preserve buffer identity when adding keys to avoid restarting loops. Pass null to unload. Validate actual devices, background interruptions, speaker/headphone mix, peak margin and memory before production.

## Reproduction

Set CHROMIUM_PATH to a local Chromium binary. Browser tests use Playwright with local files at the project subpath, synthetic auth, and no real accounts. Run from this checkout.

```sh
node tools/check_audio.js
node tools/check_audio_settings.js
node tools/check_soundscape.js
node tools/check_guild_fx.js
node tools/check_guild_ui.js
python3 -B tools/check_guild_art.py
python3 -B tools/check_assets.py --baseline
```

The last command needs the repository history. The scene benchmark executes 3,600 simulated frame calls with 20 simultaneous woodcutters. Its timing measures the scene helper alone. The browser audio test uses synthetic impulses. Synthetic page transition events do not establish actual mobile or back-forward cache behavior.
