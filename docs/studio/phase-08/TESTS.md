# Phase 08 verification

[Effect engine, panel and timeline](https://github.com/drabkb786/shot-record/commit/bd0b677836b7c7454faf6f8c264b8c46e799a277) · [Tested revision](https://github.com/drabkb786/shot-record/commit/b10ad5de7a96c17b46f7bc0e735c55de8a1f0add) · [Windows build and installed tests](https://github.com/drabkb786/shot-record/actions/runs/50230881149/job/154920336474) · [Second Windows runner](https://github.com/drabkb786/shot-record/actions/runs/50230881149/job/154922754935)

## Catalog and timing

- [The catalog test](../../../tests/studio/fx.cjs) uses two generated day and night scenes. It checks 260 effect presets across 52 styles and 108 transition presets across 18 families. All 368 had distinct hashes across the three sampled times on this input. That measures these settings on these scenes. Variations share rendering code.
- Each preset round-tripped through JSON. The suite checked opaque pixels, zero intensity and disabled steps, exact transition endpoints, invalid IDs, invalid colors, out-of-range values and the six-step limit. It compared 1,279 pairs of settings for tint, scale, speed, BPM and direction. Each pair changed the output pixels.
- The test encoded one 160 × 90 frame per preset to H.264, decoded all 368 and compared RGB bytes to the original frames. Windows mean absolute error was **3.388** on a 0–255 scale. The largest per-frame mean was **15.007**. Full timeline exports were checked on selected combinations.
- A 1.8-second MP4 used two 1.2-second shots with a 0.6-second Cube overlap at 854 × 480 and 30 fps. At frames 6, 18, 21, 24, 27, 30, 33, 36 and 45 the Windows mean absolute RGB errors were `[1.735,1.809,2.441,2.163,2.604,2.166,2.42,0.863,0.842]`. Every frame was below the limit of 7.
- The 25 fps range check decoded a 21-frame edit and a nine-frame export from 0.28 to 0.64 s. After scaling both to 192 × 108, Windows per-frame errors were `[0.847,0.869,0.838,0.565,0.677,0.468,0.577,0.63,0.64]`. The test reads the full decoded stream because a file can advertise nine frames while displaying only eight.
- A 0.19-second first shot used a cut. A 0.32-second first shot and 0.34-second second shot used a 0.16-second overlap. Tests rendered a short GIF and a 24 fps proof with motion, grading and an overlaid video.

## Source audio crossfade

The test decoded the MP4 to 48 kHz mono PCM and measured each tone over 100 ms. The values are relative amplitudes in the decoded signal.

| Time | 440 Hz outgoing | 880 Hz incoming |
| ---: | ---: | ---: |
| 0.30 s | 2851 | 0 |
| 0.75 s | 2161 | 721 |
| 0.90 s | 1440 | 1428 |
| 1.05 s | 729 | 2182 |
| 1.50 s | 0 | 2892 |

The outgoing tone dominates before the midpoint, both remain audible in the middle and the incoming tone dominates afterwards.

## Installed workflow

The [Windows UI test](../../../tests/studio/ui.cjs) imported both clips, searched and starred a preset, stacked two effects, adjusted intensity, moved and disabled a step, played a loop, saved and reloaded both kinds of `.nfx` files, applied the edit and exercised undo and redo. It saved the project, reopened it and exported 54 frames with audio.

At the midpoint of Cube, 12,240 sampled RGB values gave a mean absolute difference of **2.227** between the panel and the reopened timeline. The timeline and decoded H.264 frame differed by **4.054** on the same scale. The screenshots in the [guide](README.md) come from the installed window.

The installer upgraded Beta 1, preserved a user file, launched the recorder and editor, exported and decoded a recording, and uninstalled. A second Windows runner verified the existing portable project fixture. Physical microphone, system audio, camera and multi-display checks remain open in [Phase 04](../phase-04/README.md).

## Additional local checks

All eight Studio suites passed under Linux with Node 24.24.0 and FFmpeg 7.1.6. The catalog mean was 3.389 and the maximum was 15.010. The nine timeline errors ranged from 0.841 to 2.604.

| Format | Check | Decoded frames |
| --- | --- | ---: |
| 480 × 854 at 24 fps | Retimed moving source, still image with animated rain and fractional reveal | 48 |
| 480 × 480 at 60 fps | Six effects, frozen video and spin | 39 |
| 854 × 480 at 30 fps | Reverse, two excerpts of one source, page turn and whip pan | 51 |
| 854 × 480 at 30 fps | 19 shots with all 52 styles spread across stacks and all 18 transition families | 120 |
| 1920 × 1080 at 25 fps | Moving input with timed Data blocks, Scan lines and a Liquid transition | 21 |
| 1920 × 1080 at 25 fps | Same timeline from 0.28 to 0.64 s | 9 |

The 19-shot sequence placed 0.2-second overlaps between 0.4-second shots. Each of the 18 midpoints was compared to a direct render of both effect stacks and their transition. Mean absolute RGB differences ranged from 0.917 to 6.335.

The marked Full HD clip initially reported nine frames but decoded only eight. Explicit constant frame rate output for marked MP4 exports restored the final frame. The nine frame comparisons against the full edit at 192 × 108 gave mean absolute RGB differences of 0.418–0.667. Cancelling the render left no output file.

The [Phase 06](../phase-06/Motion-lab.zip) and [Phase 07](../phase-07/Color-lab.zip) samples reopened with their media. Adding an effect saved a version 6 document. Removing it restored versions 4 and 5 respectively.

The [FX sample](FX-lab.zip) reopened from a fresh extraction and profile with both assets and 11 matching custom presets. The two full-quality Studio renders had identical checksums for all 156 decoded video frames. [FX-lab.mp4](FX-lab.mp4) is a smaller, silent H.264 copy for viewing.

These tests cover short edits. Long 4K timelines, real-time playback on low-power PCs and all possible combinations of effects remain unbenchmarked.

## Windows x64 Alpha 8

[Installer archive](https://github.com/drabkb786/shot-record/actions/runs/50230881149/artifacts/17198425557) · Sign in to GitHub to download the Actions ZIP. This unsigned test build expires with the artifact. The public Beta 1 release is unchanged.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| Actions ZIP | 178,025,301 | `6c99cd273a32654719fa1f61824a28360a893ed978ba4d19aa759f44273e4660` |
| NowayShot-Studio-2.0.0-alpha.8-Setup-x64.exe | 157,312,983 | `f9ca48ef65f383c13c1448422d2d3a2bd5d742b96fe9d1ba78bdff2c2e05bdd8` |

The downloaded ZIP matched the Actions digest. Each bundled file passed its checksum. The installer hash also matched the Windows job log.
