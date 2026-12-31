# Timber Empire sound

Compatible Guild base `982c6c0d7bdbee08f641e089fa110d597a24a605`. Checkpoint `33c32de591dae59cdbba074e9458b28228e913b7` contains the controls and silent routing. This integration adds the approved recordings, rotation and distance mix. No database, cloud protocol, snapshot or simulation changes.

## Approved bank

The runtime uses the exact 12 approved gallery MP3 renditions (48 kHz, LAME VBR q2, 3,332,265 bytes). The [credits](../assets/audio/CREDITS.txt) are also reachable in **Звук**. Keep the attribution for Jesús Lastra, source, modifications and CC BY 3.0 notice with the game. No gallery archives, originals or alternate takes belong in the build. The recording IDs and SHA-256 query versions are in [audio-files.js](../js/audio-files.js). Verify complete file hashes with `cd assets/audio && sha256sum -c SHA256SUMS`.

| Key | Selection | Trigger |
| --- | --- | --- |
| music | M1 36 s, M2 31 s, M3 34 s | Independent shuffle, only one music source |
| forest | F1 28 s | Open land with a stronger component near visible trees |
| river | W1 24 s | Continuous open part of the river, not the whole viewport |
| axe | A1 | Visible chopping at the 360 ms contact of a 760 ms cycle, including worker offset |
| build | B1 | Successful placement with dust, excluding roads |
| upgrade | U1 | Successful storage expansion |
| reward | R1 | Deliberate successful sale at a ready loading point or rail station |
| click | C1 | Trusted ordinary button without other specific feedback |
| quest | Q1 | Recorded quest completion unless another feedback occurred within 220 ms |
| deny | D1 | Actionable error toast within 350 ms of user input |

**Entrance.** Once the game is playable and the audio clock is running, hold the complete mix at zero for 3 s. Schedule the first shuffled track at that boundary. A separate 1.2 s smoothstep envelope opens all buses together, independent of slider updates. Suspension pauses the clock. Late music gets its own short fade if the main entrance has begun. Test with [the Chromium output probe](../tools/check_audio_entrance.js).

**Order.** Draw uniformly without replacement. At refill exclude the previous last track from the first draw. Use browser randomness independent of the game. Natural end requests a fresh independent 3–6 s music gap anchored to the Web Audio sample clock. The next track is decoded from cached compressed data during this gap. No looping or crossfade of music. A suspended audio context freezes the clock. Decoder failure excludes a track for the session. A lone playable track plays once. Severe event-loop or decoder stalls can lengthen a gap, never shorten it or overlap two tracks. Only F1 and W1 use full-buffer loops, with the 3 s seam already in each file.

**Spatial contract.** The ear is the inverse-projected camera centre, in grid units. The renderer maps (x,y) to ((x−y)·64,(x+y)·32). Projection also controls the screen-edge fade and subtle panning. Gameplay zoom is 0.3–1.6. Only fully open cells are eligible. In [soundscape.js](../js/soundscape.js), intersect the renderer’s quarter-cell river segments and actual half-width with open cell rows. Cache polygons by fog version. Compute the nearest audible point on the strip in ground space, taking the largest weighted gain rather than summing tiles. One water voice, 7-cell reach, squared smoothstep with zoom from 0.48 to 1.60, peak gain 0.38 before buses. A quiet open-area bed and a 9-cell tree field share F1. Forest scans keep their 90 ms interval and 180 ms ramps.

**River continuity.** Keep a single full-length W1 loop running through silence. Neither the spatial cutoff nor fog recomputation owns the playhead. Sample camera motion up to 30 times per second, refresh a stationary view with the landscape scan, and keep the unrounded river gain. Use only `setTargetAtTime` on the water gain, including start and resume. The 100 ms time constant covers about 63% of the remaining distance per 100 ms, 95% by 300 ms. This exponential tail can take over 700 ms to settle to digital zero. Do not repeatedly interrupt water ramps with `cancelAndHoldAtTime`. A Chromium trace from the previous client showed a one-sample drop from 0.270 to zero while the requested target was still 0.228 and W1 kept playing. Keep the separate master, ambience, mute and tab lifecycle controls in force.

Building centres and worker ground contacts use an 8-cell reach. Impacts follow their original world contact through camera movement with 65 ms gain and pan ramps. No new impulse comes from moving the camera. Nearest eligible chop wins with a scene-wide 2.1–3.55 s cooldown. Up to eight one-shots overall, two per kind. Reduced motion disables the automatic axe layer and panning. No added footsteps, saw, planting, passive income or hover sounds. Global UI feedback and music stay independent of the camera.

## Settings and lifecycle

- The post-login **Звук** button sits by the resource strip. [audio-settings.js](../js/audio-settings.js) owns the native keyboard/touch dialog. Browser-local `te_audio_v1` settings sync across tabs on this origin. Master 45%, music 35%, effects 55%, ambience 50%, unmuted. Master multiplies the bus gains. Storage failures fall back to memory.
- [audio.js](../js/audio.js) gates loading on an active foreground game and a trusted gesture. Zero and mute are respected. Relative static downloads start outside map boot. They use no account credentials. After enabling a bus, recordings are requested once. Only the playing theme needs a decoded music buffer. Effects and both beds stay ready. The first sound can be delayed on a slow connection. Reload after network failure.
- Gain changes normally use 40 ms. On blur or mute fade the master and suspend. On hidden/pagehide suspend immediately. Drop one-shots rather than replaying elapsed work. Logout stops sources, invalidates pending playback and clears the sequence. A later backend/session integration must explicitly use this same stop path on session loss.
- Before altering audio, compare levels on the project subpath at overview, normal and close zoom and on both sides of the river. Avoid gating production or changing any map, economy, save or visual timing.

## Reproduction

Set CHROMIUM_PATH to a local Chromium binary. Browser checks run through Playwright with intercepted project files and mock account data. The last test waits for three full songs and a fourth start at normal speed. An optional AUDIO_CAPTURE path outside the repository records the game canvas and Web Audio graph as WebM.

```sh
node tools/check_audio.js
node tools/check_audio_settings.js
node tools/check_soundscape.js
node tools/check_river_audio.js
node tools/check_guild_fx.js
node tools/check_guild_ui.js
python3 -B tools/check_guild_art.py
python3 -B tools/check_assets.py --baseline
node tools/check_audio_rotation.js
```

The baseline test needs Git history. The deterministic scene benchmark measures only sound calculations. The seeded test runs 1,000 three-track bags. Simulated visibility and back-forward cache events do not replace device testing.

The river test starts a fresh synthetic settlement and measures both sides of the river gain in a native AudioWorklet. For each 128-frame render block it checks source energy and the largest change in the wet/dry ratio between adjacent nonzero samples. The 26-second path covers both directions, fast reversals, a deliberate 260 ms main-thread stall, zoom 0.3–1.6, a map-edge reveal and the W1 loop boundary. An optional checkout argument runs the same probe against a previous version. Set `RIVER_TRACE` to a new path outside the checkout to retain timing and gain measurements. This measures the browser graph before the ambience bus. It does not measure physical device output.
