# Noway Shot · Phase 1 verification

[Feature review](README.md) · [Source versions](sources.lock.json) · [Fetch tool](../../tools/sources.py)

**13 December 2026 · Linux x64 · Debian 13**

## Source integrity

All five source checkouts passed strict Git object checks. A second fetch into an empty directory reproduced the same commit IDs, tree IDs, file counts and license hashes. The offline check also passed. A deliberate mismatch in the commit, tree, license hash or file count was rejected, as was a missing snapshot in offline mode.

| What the tool checks | Result |
| --- | --- |
| Five pinned commits, five root trees, clean worktrees | Passed |
| Six license files compared against SHA-256 hashes of the committed bytes | Passed |
| Total Git file entries across checkouts | 6,936 |
| Same relative path in both OpenScreen and Capturia | 1,307 |
| Same relative path and identical file bytes | 527 |
| Same relative path with different contents | 780 |

The inventory includes code, documentation, tests and assets. The count is a snapshot inventory, not a claim that every line received manual review. The review focused on capture, timing, recovery, the editor, export and packaging. No full upstream application or installer was run.

## Focused checks

The fetch tool only verifies source integrity. These additional checks ran separately on the pinned sources.

| Check | Inputs | Observed result |
| --- | --- | --- |
| OpenScreen · [frame clock](https://github.com/getopenscreen/openscreen/blob/211cfab73c777d37fb39f1400e1170b10bd1cb71/electron/native/wgc-capture/src/frame_slot_clock_test.cpp) | Virtual recording clock with stalls, dropped frames, different webcam rates and one simulated hour at 60 fps | All upstream assertions passed. |
| OpenScreen · [frame visibility](https://github.com/getopenscreen/openscreen/blob/211cfab73c777d37fb39f1400e1170b10bd1cb71/electron/native/wgc-capture/src/frame_visibility_test.cpp) | Black, grey, white and incomplete NV12 and BGRA frame buffers | All upstream assertions passed. |
| OpenScreen · [webcam preview](https://github.com/getopenscreen/openscreen/blob/211cfab73c777d37fb39f1400e1170b10bd1cb71/electron/native/wgc-capture/src/webcam_preview_bitmap_test.cpp) | Colour conversion, invalid dimensions and a reduced preview | Zero failures. |
| Capturia · [disk space](https://github.com/MinhOmega/Capturia/blob/8204e3e3cbe302eb8ece972ed1a01027aa99dc6f/src/lib/recordingDiskSpace.ts) | 0, 199, 200, 2,047 and 2,048 MiB free, plus a failed query | Blocked below 200 MiB, warned below 2 GiB and allowed the remaining cases. These are upstream thresholds. |
| Capturia · [batch queue](https://github.com/MinhOmega/Capturia/blob/8204e3e3cbe302eb8ece972ed1a01027aa99dc6f/src/lib/exporter/batchExport.ts) | Three simulated exports, then cancellation or failure on the second one | Preserved the first result, reported the second and skipped the third. The success case completed all three. |
| Screen Beaver · [framing](https://github.com/ScreenBeaver/ScreenBeaver/blob/5a572db6740bd979520ffc908cdd87cc70053f6d/src/lib/studio/motion.ts#L448-L465) | Landscape, vertical, no zoom, strong zoom and an empty cursor track | Landscape and unzoomed frames stayed unchanged. Portrait zoom increased with a cap at 3.6. No zoom events appeared for an empty track. |
| Recordly · [audio selection](https://github.com/webadderallorg/Recordly/blob/a33e6577540665ae994259602fec8b7be3ded308/src/components/video-editor/timeline/sourceAudioTracks.ts) | No audio, mixed only, microphone only, system only, both separate tracks and a Windows filename containing multiple dots | Expected tracks and microphone filenames were returned. |

C++ checks used GCC 14.2 with C++20 and the standard `cstddef` header supplied at compilation. TypeScript checks used Node 24.24 with synthetic inputs. Screen Beaver's extensionless local import was resolved to its TypeScript file during the check. No upstream files were changed.

## Interrupted recording experiment

Glide uses a [fragmented video writer](https://github.com/madesh-ops/glide-recorder/blob/225b6d88c7940f1cf78a32cf366c487dc660442c/crates/studio-engine/src/session.rs#L198-L217) and a [recovery routine](https://github.com/madesh-ops/glide-recorder/blob/225b6d88c7940f1cf78a32cf366c487dc660442c/crates/studio-engine/src/recovery.rs#L102-L142). An independent FFmpeg 7.1.6 experiment checked the underlying file format.

1. Generate six seconds of synthetic H.264 video at 640 × 360, 30 fps, with one fragment per second.
2. Keep the bytes up to the start of the fifth fragment. This leaves four complete fragments and removes the tail.
3. Remux the partial video without re-encoding, decode it and compare its frames with the corresponding prefix of the original.

**Result**  
FFprobe reported exactly 4.000 seconds and 120 frames. The first 120 decoded frames of the original and the recovered video produced the same SHA-256 digest.

```text
6e8088b13369e33d25294c08d86514f059c01b41885e6ddecb5fbff6d67bc661
```

This checks a clean fragment boundary. A partial final fragment, audio repair, actual power loss, and Glide's Rust recovery code still require separate tests.

## Windows checks for later phases

- Record a known clock and audio cue for 30 minutes, including pause and resume. Compare the cue at the beginning and end.
- Check a window, a full monitor and an area at 100%, 125% and 150% display scaling. Verify raw, recovered and exported media.
- Test no webcam, denied mic permission, unplugged audio, a closed target window and a second monitor.
- Compare CPU and GPU use, dropped frames, final file size and audio drift at 720p30 and 1080p30. Check 60 fps and 4K separately on capable hardware.
- Interrupt recording during a fragment, simulate a full disk and cancel export. Preserve usable files and label incomplete results clearly.
- Check a fresh installation, portable launch, update, uninstall and launch without internet access.

No Noway Shot build, physical screen capture, hardware benchmark or mobile-device test was performed during Phase 1.
