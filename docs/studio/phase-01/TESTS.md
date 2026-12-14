# Phase 01 experiments

[Decisions](README.md) · [Upstream review](SOURCES.md) · [Windows run](https://github.com/drabkb786/shot-record/actions/runs/49371606734) · [Test revision](https://github.com/drabkb786/shot-record/commit/493c5aba1ef7d5d565c95e8d70376a9cfbdffdad)

## What ran

| Environment | Project, render and DSP | Frame comparison | Save interruptions |
| --- | --- | --- | --- |
| Windows Server 2022 runner, Node 22.23.5, shipped FFmpeg b591b1f | [Measurements](windows-observed.json) | [Frames](windows-cadence.json) | [Saves](windows-recovery.json) |
| Linux, Node 24.24.0, system FFmpeg 7.1.6 | [Measurements](linux-observed.json) | [Frames](linux-cadence.json) | [Saves](linux-recovery.json) |

The [Windows job](../../../.github/workflows/studio-research.yml) verifies the SHA-256 of the [released media archive](https://github.com/drabkb786/shot-record/releases/download/v1.0.0-beta.1/Studio-media-x64.zip) and checks both executable paths. The downloaded results ZIP matched `9ec0f98307a925fce90f637164237cf326fa103b4c79930fbd28e8d35d6b0ff3`. The JSON files above keep the results after Actions artifacts expire.

The application sources under `studio`, `app`, `engine` and the packaging scripts match the [tested Beta 1 build](https://github.com/drabkb786/shot-record/actions/runs/49299240154). That earlier job exercised the installed application. The new research job exercises program modules and command-line binaries on synthetic inputs. Passing means the probes ran and their controls held. The observations include reproducible product failures.

## 1. Can Studio reopen what it saves?

[Project probe](../../../tests/research/baseline.cjs) · [Writer and reader](https://github.com/drabkb786/shot-record/blob/c7d1881a73cf13bb260c408bfb9534a9242bb688/studio/main.js#L61-L102)

The harness loads the real serializer, project reader, model and temporary-file writer. It replaces Electron window services and image metadata inspection with deterministic stand-ins. It writes 501 distinct local PNG paths, imports in batches of 200, 200, 100 and 1, and opens each saved file in a fresh context. One image is placed on the timeline and all images are retained in the bin.

| Case | Windows and Linux result | Meaning |
| --- | --- | --- |
| 500 references | Saved and reopened with 500 | Control passes |
| 501 references | Saved 501, reopen returned `Invalid Studio file.` | Writer and reader disagree. A valid prior save can be replaced by a file this reader rejects. |
| One asset referenced by clip and overlay | Both point to the same remapped ID on reopen | Shared identity survived one load |
| Mixed Urdu and English | SRT text round trip preserved the string | Glyph shaping, display and speech recognition require separate tests |
| Source bytes | Sample source checksum unchanged | The tested edit left the original intact |
| 2× clip starting at source second 1 | Splitting at timeline 0.6 s cut the source at 2.2 s | Positive speed control |
| Five-second still shortened to one second | Layer starts remained 1 and 2 s, marker stayed at 2 s, SRT was empty | Timeline-pinned items can fall outside export. Users need an explicit linked or pinned choice. |

**Immediate precaution for Beta 1 users** — Keep the bin at or below 500 media references and keep a separate prior save. If a project already exceeds that limit, retain the original project and all referenced media. The proposed migration should recover it without destructive edits.

## 2. What survives an interrupted save?

[Fault harness](../../../tests/research/recovery.cjs) · [Existing write path](https://github.com/drabkb786/shot-record/blob/c7d1881a73cf13bb260c408bfb9534a9242bb688/studio/main.js#L71-L82)

Each trial starts with a readable old revision under its own temporary directory. A child process runs the actual writer. The test injects a partial write, a rename error or a process exit at a precise point. The parent reopens the named document and any remaining temporary file using the real reader.

| Event | Named project opens | Temporary file |
| --- | --- | --- |
| Normal save | New | None |
| Simulated disk full after partial write | Old | None |
| Simulated permission denial on rename | Old | None |
| Exit after partial write | Old | Unreadable fragment |
| Exit after full write before rename | Old | Readable new revision |
| Exit immediately after rename | New | None |

Both hosts produced identical recovery records. An unknown top-level project version was rejected. A future field added to a version 1 project disappeared on load. Migration must explicitly preserve extensions or open unsupported data read-only. These are process-level observations. No power failure, device removal, full physical disk or network filesystem was tested.

## 3. How large can the current render command become?

The test calls [the real graph builder](https://github.com/drabkb786/shot-record/blob/c7d1881a73cf13bb260c408bfb9534a9242bb688/studio/render.js#L185-L197) repeatedly with one still and equal-length ASCII paths. It measures the first refusal before spawning FFmpeg. These values are specific to this graph and the app’s 28,000-character check. Windows quoting, longer Unicode paths or caption inputs can change the result. See [CreateProcessW](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-createprocessw).

| Characters in source path | Last accepted clip count | Next boundary |
| ---: | ---: | --- |
| 48 | 200 | Project model limit |
| 120 | 147 | Argument guard at 148 |
| 220 | 96 | Argument guard at 97 |

A separate filter script already carries the graph. Input filenames are still repeated on the command line. Deduplicate compatible inputs and partition large jobs at safe edit boundaries. Account for transition handles and audio tails, and validate timestamps across joins.

## 4. Why short cuts can produce uneven motion

[Comparison script](../../../tests/research/cadence.cjs) · [Current renderer](https://github.com/drabkb786/shot-record/blob/c7d1881a73cf13bb260c408bfb9534a9242bb688/studio/render.js#L106-L149)

Twelve alternating black and white clips of 215 ms give 2.58 seconds of output and eleven visible cuts. The test decodes each output frame to one gray pixel to locate every cut, reads presentation timestamps with ffprobe and separately decodes audio. At 30 fps each cut interval spans 6.45 frames. Treating each clip as an independent duration can repeat the same rounding error.

The experimental graph rounds cumulative frame boundaries and subtracts consecutive boundaries to determine each clip’s frame count. It also concatenates audio and video independently. Both changes were tested together, so this experiment does not isolate their individual contributions.

| Requested fps | Rounded total | Current frames | Experimental frames | Largest Windows gap in frame intervals, current → experimental |
| ---: | ---: | ---: | ---: | ---: |
| 24 | 62 | 60 | 62 | 2 → 1 |
| 30 | 77 | 72 | 77 | 2 → 1 |
| 60 | 155 | 155 | 155 | 1 → 1 |

All 11 experimental cuts landed at the chosen boundaries at all three rates on each host. At 60 fps, both variants had the correct total, yet the sixth cut was at frame 78 in the current output and 77 in the experiment. Audio stream duration was 2.58 seconds in every case. The Windows and Linux builds differed on the size of gaps in the current output. The prototype only handles this synthetic cut-only graph. Test transitions, variable-rate footage, fractional frame rates, seeks, fades and sample alignment before production use.

## 5. Can the shipped tools handle keying and EQ?

[Media probe](../../../tests/research/baseline.cjs) · [Filter reference](https://ffmpeg.org/ffmpeg-filters.html)

- **Chroma key.** One 80 × 80 green frame with a red square produced an alpha of 0 on background pixel (8, 8) and 255 on subject pixel (40, 40). This proves two interior pixels. Hair, translucent edges, lighting, spill removal, motion and live preview remain untested.
- **Equalization.** Each test uses a one-second 48 kHz sine and discards the first 100 ms. The result is the RMS level change against an unfiltered control. Only the 1 kHz band requests +6 dB. The other bands are flat.

| Windows path | 100 Hz | 1 kHz | 8 kHz |
| --- | ---: | ---: | ---: |
| One band, Q 2 | +0.015 dB | +5.999 dB | +0.021 dB |
| 10 bands, Q 1.4 | +0.031 dB | +5.992 dB | +0.039 dB |
| 31 bands, Q 4.32 | −0.002 dB | +5.973 dB | −0.007 dB |

The next audio tests should cover simultaneous boosts, clipping, gain compensation, silence, impulse delay and output after AAC encoding. No listening panel or real-time audio benchmark was run.

## 6. What actually exports?

The existing render tests passed portrait H.264/AAC, GIF, cancellation before encode, existing-file protection, masks, title pixels, music with muted video, transitions and speech filters. Additional half-second synthetic renders decoded at 1280 × 720/60, 1920 × 1080/30 and 3840 × 2160/30. The input was a 640 × 360 generated test pattern. This checks output size and decoding only. It cannot establish native 4K acquisition, sustained speed, gaming performance or real camera, microphone and GPU behavior.

Among the tested Windows names, FFmpeg advertised chromakey, despill, LUT3D, curves, scopes, EQ, sidechain compression, noise reduction, loudness and motion interpolation. The tested ASS, drawtext, stabilization and Rubber Band filters were absent. Studio still supports its canvas-rendered titles and SRT workflow. The tested H.264 NVENC, AMF and QSV encoders were absent from this FFmpeg binary. Windows capture uses a separate Media Foundation path. The full lists in the JSON are intersections with the named tests.

## Reproduce the review

Use Git, Python 3.9+ and Node.js 22+ from the repository root. Run the test revision above for the measured app behavior. Run the source verifier from the completed Phase 01 revision. Use the pinned Windows tools for Windows comparisons. For Linux use local FFmpeg and ffprobe with the required filters and x264. Output paths must be new.

```sh
python3 tools/research/studio_sources.py --fetch
python3 tools/research/studio_sources.py
node tests/research/recovery.cjs
node tests/research/baseline.cjs
node tests/research/cadence.cjs
node tests/studio/render.test.js
```

The first command downloads missing bare Git snapshots. Allow several GB of temporary storage. The second checks locally available Git objects and never executes upstream application code. It checks the five original pins, exact commits and trees, Git object integrity, tracked entry counts, gitlinks, SHA-256 notice hashes and source line bounds. It reads Git blobs directly. Submodule contents, Git LFS payloads, dependency trees and weights are outside that verification. A fresh libebur128 fetch and offline verification succeeded. Deliberately incorrect commit, tree, notice digest, line range, file count and gitlink values were all rejected in separate in-memory checks.
