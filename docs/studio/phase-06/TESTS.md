# Phase 06 verification

[Guide](README.md) · [Tested revision](https://github.com/drabkb786/shot-record/commit/fb41b64043b363528f8be13ff96d275bbba61c8d) · [Windows checks](https://github.com/drabkb786/shot-record/actions/runs/50107589122/job/154495667046) · [Second Windows runner](https://github.com/drabkb786/shot-record/actions/runs/50107589122/job/154499253724)

## Does the export match the preview?

The [installed editor test](../../../tests/studio/ui.cjs) imports a one-second, 30 fps synthetic presenter clip and a still backdrop. It opens the inspector, applies a green key, inspects the matte, selects a moving target by dragging, runs face tracking and cancels that draft. The test checks that no motion settings remain on the clip.

In a second draft it keys the background and sets two poses with smooth interpolation. The final pose pans right 9% and up 4%, scales to 83%, rotates 12° and sets opacity to 86%. The test applies, undoes and redoes the edit, saves the project, reopens it, reads the live canvas and exports an MP4.

Each value below is the mean absolute difference per red, green or blue channel on a 0–255 scale. Smaller values mean closer agreement. Each frame must pass independently.

| Frame | Time | Pose | Installed preview vs MP4 | Renderer vs MP4 |
| --- | --- | --- | ---: | ---: |
| 0 | 0.0 s | Start key | 2.780 | 2.661 |
| 6 | 0.2 s | Interpolated | 2.766 | 2.630 |
| 12 | 0.4 s | Interpolated | 2.753 | 2.691 |
| 18 | 0.6 s | Interpolated | 2.695 | 2.657 |
| 24 | 0.8 s | End key | 2.718 | 2.642 |
| Pass threshold | | | Below 9 | Below 8 |

The installed test samples every tenth pixel horizontally and vertically from (5, 5) at 854 × 480, for 4,080 positions per frame. The independent [renderer test](../../../tests/studio/motion.cjs) uses all pixels at 480 × 270. It compares the rasterized foreground over the original background against a decoded, resized export with slightly different edge settings. These are two separate exports.

## Tracking and edges

The moving target starts at horizontal pixel 144 and travels 120 pixels per second. Both the face and object selections produced 15 points each in one second. Maximum horizontal error was **0.75 source pixels** for each mode, below the six-pixel tolerance. The installed test also checks that an oval mask and at least 14 keys appear in the draft.

The input includes a thin strand, pointed hair and deliberate spill. The tests check foreground, backdrop, edge detail and suppressed green in the decoded export. Separate unit checks cover green, blue, custom and neutral keys, shrinking the edge, feathering, inversion, curve interpolation, perspective and motion blur. The [matte](Matte.png) and [composite](Chroma.png) are captures from the installed app.

These measurements cover a repeatable moving illustration. Real hair, uneven lighting, occlusion, camera noise and fast changes of direction still need physical footage checks. The tracker follows a user-selected region and can drift.

## Other checks

- The renderer restored a version 4 project, preserved sample timing across split and join, produced a 30-frame MP4 with audio, a 24-frame proof and a 15-frame GIF, and rendered a Screen blend with a moving mask and perspective. Cancellation left no output file.
- Windows checks passed for the Beta 1 upgrade, project retention, recording, the installed timeline workflow and a marked export. A second Windows runner opened and resaved the existing portable test project and verified all four source hashes.
- Separately on Linux, [Motion-lab.zip](Motion-lab.zip) was extracted to a fresh folder. Both SHA-256 media hashes matched the project manifest. The project opened with a fresh profile and exported all 120 frames. The decoded video frames matched [Motion-lab.mp4](Motion-lab.mp4) frame for frame on that machine.
- The physical microphone, camera, system audio and multiple-display checks from [Phase 04](../phase-04/README.md) remain open. These results do not establish real-time performance for long or high-resolution motion projects.

## Windows x64 Alpha 6

[Download the Actions ZIP](https://github.com/drabkb786/shot-record/actions/runs/50107589122/artifacts/17142425197). The download requires GitHub sign-in and expires. The installer is unsigned. The public Beta 1 release remains available separately.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| Actions ZIP | 177,986,218 | `a85762787a3bec307e69271b870bc3ac354e7711424bba0478be829a7f1ebffb` |
| NowayShot-Studio-2.0.0-alpha.6-Setup-x64.exe | 157,281,119 | `ac358b70f5913e1efb788215993a2a10bf5fed68202e910fa0f470c896b963b0` |

The downloaded archive matched the digest recorded by GitHub. All four entries in `SHA256SUMS.txt` matched the extracted files. The installer hash also matched the Windows job log.
