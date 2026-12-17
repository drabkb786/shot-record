# Phase 05 verification

[Guide](README.md) · [Revision](https://github.com/drabkb786/shot-record/commit/ddb3d40d4b9a1842c5590976ecac83ced6982b50) · [Windows checks](https://github.com/drabkb786/shot-record/actions/runs/50102218030/job/154476551381) · [Second Windows runner](https://github.com/drabkb786/shot-record/actions/runs/50102218030/job/154480923445)

## Two cameras and a separate microphone

The [timeline test](../../../tests/studio/timeline.cjs) generates two four-second 30 fps video sources and a separate 48 kHz WAV. A change from red to green and the start of an 880 Hz tone share a cue at 2.5 seconds. The edit switches to camera two at 2.25 seconds. It removes the section from 1 to 2 seconds across all tracks, saves and reopens the project and exports 0.8 to 2.2 seconds of the edited program.

| Measurement | Expected | Observed |
| --- | --- | --- |
| Program after the cut | 3 s | 3 s |
| Source time of the right audio piece | 2 s at timeline 1 s | 2 s at timeline 1 s |
| MP4 output | 1.4 s with audio | 42 frames at 30 fps with audio |
| Decoded camera sequence | Blue, red, green | Blue, red, green |
| First green frame in the export | 0.700 s | 0.700 s |
| Decoded audio onset | Within one frame of green | 0.7001042 s |

The test decodes every video frame to one averaged RGB pixel and decodes mono audio at 48 kHz. Onset is the first sample with absolute amplitude above 1500 on a signed 16-bit scale. The test permits one video frame of error. The extra precision of the sample time describes this synthetic fixture.

The [installed editor test](../../../tests/studio/ui.cjs) uses the same source files. It checks rejection with A1 locked, unlocks the lane, repeats the ripple edit, undoes and redoes it, creates a compound, opens and dissolves it, saves, reopens and checks the marked MP4. The screenshot adds a temporary title for identifying the active camera. The test undoes the title before saving.

## Other checks

- The sound matcher found a 370 ms delay in both directions on a pattern of three bursts with different lengths and reduced volume. Silence returned an error. The installed editor also applied the offset and undid it.
- Tests decode pixels and audio for track visibility, mute and timed desaturation. They cover a marked GIF, source offsets after J/L edits, split and join in reverse, a silent hold, reverse audio, the stabilization filter, a six-step speed change, nesting, duplication, removal and saving after undoing new properties.
- The Windows job checks the per-user upgrade from Beta 1, retention of an existing file, launch, recording to Studio, export and uninstallation. A second Windows job opens and resaves a portable project and verifies four source hashes.
- Earlier runs exposed a timeout while waiting for a recorded take. The [Windows harness](../../../tests/studio/Run.ps1) now waits for the recorder to enter its recording state and records for five seconds before requesting stop. The editor still has to receive a fourth clip.

## Additional local checks

On Linux with Node 24 and FFmpeg 7.1.6, the media, project, transfer, library, recorder manifest and timeline suites passed. Three one-off checks extended the short Windows fixture.

- A 30-second pair of 25 fps and 30 fps sources used a separate 48 kHz cue at 26 seconds. Ten cuts of 8 through 17 frames at 30 fps left 11 master clips and 22 layers. The two-second export centered on the updated marker contained 60 frames. The first green frame was at 1.000 s and the first audible sample was at 1.0004375 s.
- A fixed 920 × 540 test chart was cropped to 854 × 480 with horizontal and vertical oscillations of 6 and 4 pixels. Control and stabilized renders each contained 90 frames. In the central 760 × 400 pixels, mean absolute frame-to-frame grayscale difference fell from 6.11 to 4.32 on a 0–255 scale. This measures residual change on a synthetic static scene.
- A seeded run made 24 cuts on each of 120 virtual 150-second timelines. After each JSON round trip, all 33,847 surviving video and sound pairs across those checks had matching starts, lengths and source offsets within one microsecond.

## Scope and limits

These are controlled editing tests. Physical device latency, long-term clock drift, high-refresh gaming, 4K capture and multi-monitor recording remain in the [Phase 04 hardware checklist](../phase-04/TESTS.md). The Windows stabilization test checks output timing and color. Handheld footage still needs a visual review for warping or edge artifacts. Ramps use discrete editable speeds. Reverse audio and stabilization require a rendered preview.

## Windows x64 test package

[Download the Actions ZIP](https://github.com/drabkb786/shot-record/actions/runs/50102218030/artifacts/17139129065). GitHub sign-in is required and the download expires. The installer is unsigned. This build leaves the public Beta 1 release unchanged.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| NowayShot-Studio-Windows-x64.zip | 177,960,505 | `4730dd160acaf52d795db1a62eec6bb667a4bde6fcb6cf4377d38c7be050ce23` |
| NowayShot-Studio-2.0.0-alpha.5-Setup-x64.exe | 157,262,485 | `26e26ab1ba4c552a4f552b7376252990e69263576e3f55879b61aa54ca944043` |

The archive digest was checked against the Actions artifact. The extracted installer and bundled media source were checked against the included checksum list.
