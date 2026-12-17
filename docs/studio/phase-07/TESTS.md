# Phase 07 verification

[Guide](README.md) · [Tested revision](https://github.com/drabkb786/shot-record/commit/fe1dedeb5683127fd688fbfb13f4dfec02aa94ac) · [Windows checks](https://github.com/drabkb786/shot-record/actions/runs/50116882686/job/154528365335) · [Second Windows runner](https://github.com/drabkb786/shot-record/actions/runs/50116882686/job/154532446429)

## Shot matching

The [color tests](../../../tests/studio/grade.cjs) generate a harbor illustration with a color chart and 16 neutral steps. A second image applies a fixed change to each channel. Both are encoded as 854 × 480, 30 fps video with audio for the editor tests.

On the uncompressed images, the mean absolute RGB error against the reference fell from **16.925 to 0.258** on a 0–255 scale after matching. This is a controlled test of a known color cast on the same composition. Unrelated scenes, mixed lighting and clipped footage can produce different results.

## Preview, scopes and export

The [Windows installed editor test](../../../tests/studio/ui.cjs) pins the first frame selection, matches the second shot, edits Lift and Gain, adds a blue curve point, adjusts the Skin range and imports an identity LUT. It saves a look to disk, resets, reloads it and compares the settings. It then applies the grade, undoes and redoes it, saves the project, reopens it and checks the settings a second time.

At 1.4 seconds, the test compares the timeline canvas to a decoded MP4 on a grid starting at (5, 5) with a ten-pixel step. That gives 4,080 sample locations and 12,240 channel comparisons. The scope means use every pixel.

| Measurement | Red | Green | Blue |
| --- | ---: | ---: | ---: |
| Installed editor scope | 104.78 | 104.68 | 140.38 |
| Decoded export | 104.82 | 102.40 | 139.42 |
| Standalone renderer | 105.27 | 105.29 | 142.43 |
| Standalone MP4 | 104.02 | 103.62 | 140.89 |

The Windows editor's average absolute channel error was **3.153** against a threshold of 8. The independent renderer used a different grade with a master-quality export. Its full-image average error was **1.862** against a threshold of 7. Both checks require each scope mean to differ by less than six levels. These are frame checks at 8-bit SDR precision.

## Monitor recovery

An [earlier Windows run](https://github.com/drabkb786/shot-record/actions/runs/50113975995) timed out with an empty grading monitor. The editor now retries after 450 ms and can ask the bundled decoder for the selected still frame. Stale requests are ignored when scrubbing or closing the panel. The original pixels are kept separate when reopening an existing grade. A local simulated stall exercised that fallback, and the Windows media test separately checks frame extraction.

The [first passing Windows editor run](https://github.com/drabkb786/shot-record/actions/runs/50115381331) revealed a layout issue in its screenshots. The scope graphs overlapped their numeric readout. The final checks measure graph boundaries and the width of the readout at 1330 × 780 and 1024 × 640.

## Coverage and limits

- The unit checks count every opaque pixel in each histogram, RGB parade channel and vectorscope. They cover white balance, auto correction, neutral preservation, the skin range, all ten presets, curve ordering, opacity, animated grain and malformed look data.
- The renderer tests cover a 60-frame MP4 with audio, a timed monochrome adjustment, graded picture-in-picture with motion, a vignette, grain, a GIF and a 3D LUT export and reimport.
- The Windows job tests the upgrade from Beta 1, installed editing, recording and removal. The second runner checks the existing portable project fixture with four source files.
- Seven local suites passed under Node 24 and FFmpeg 7.1.6 on Linux. Additional checks covered split and join, removal of the last grade back to project version 2 or 4, a dissolve, a 24 fps proof, an 18-frame marked export and cancellation without a partial output.
- Three extra two-second projects fully decoded at 1920 × 1080, 720 × 1280 and 480 × 480. Each had 60 frames and audio. A 65-point identity LUT reproduced all 256 gray levels within one level after resampling. The project refused excess embedded LUT data.
- A local compatibility check reopened the [Phase 06 project](../phase-06/Motion-lab.zip) and compared all 120 frames of its old and new renders at 96 × 54. They matched. Adding a grade to a keyed overlay and saving used project version 5. Removing the last grade and saving again restored version 4.
- [Color-lab.zip](Color-lab.zip) was extracted to a fresh folder. Both media hashes matched the manifest. All three looks and the cube were read back. Reopening and rendering on a fresh Linux profile yielded 180 decoded frames identical to [Color-lab.mp4](Color-lab.mp4) on that machine.

No calibrated display, camera-specific HDR input or physical multi-device recording setup was used. [Phase 04 hardware checks](../phase-04/README.md) remain open.

## Alpha 7 Windows x64

[Installer archive](https://github.com/drabkb786/shot-record/actions/runs/50116882686/artifacts/17145963501) · Sign in to GitHub before downloading. The unsigned installer is a test build. The Actions download expires. The public Beta 1 release remains unchanged.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| Actions ZIP | 178,003,732 | `82568304a5393d31a371b18a90b40c4a7978b3f9e0b0c036829c58a54e5dfd16` |
| NowayShot-Studio-2.0.0-alpha.7-Setup-x64.exe | 157,295,348 | `0c97cfe191d9b23ec6de1a54878faeb3e46346e8f7d69b732732bd7c81e2cffa` |

The local archive matched the GitHub artifact digest. Each file in the bundled checksum list passed verification. The installer also matched the hash printed by the build job.
