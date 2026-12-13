# Noway Shot 0.5.0 preview

[Download the builds](../../README.md#builds) · [File hashes](SHA256SUMS.txt) · [Editor controls](../phase-4/README.md#edit-a-local-project) · [Build from source](../phase-4/README.md#build-from-source)

Windows x64 is the primary target. These previews are for testing. A stable release still needs hardware checks and production signing.

## Install or upgrade

| Platform | Steps |
| --- | --- |
| Windows 10 1903+ or 11 x64 | Close Noway Shot. Run **NowayShot-Setup-x64.exe** in the same account and directory, or extract the Windows ZIP and open **NowayShot.exe**. Keep the notices with the portable build. Keep the MP4 and its matching `.nowayshot` file together. The preview is unsigned. |
| Linux X11 | On a Debian-family X11 desktop use `sudo apt install ./NowayShot-Linux.deb`. The package depends on Python 3.9+, Tk, xdg-utils and FFmpeg with x11grab and libx264. Select the default sound input if a PulseAudio-compatible service is available. Wayland capture is unavailable. |
| Android 9+ | The signing certificate differs from the 0.4.0 preview. Copy **Movies → Noway Shot** to a safe location and verify that copy before removing an earlier preview to install the new APK. Keep the device orientation fixed. Android 9 requires storage access. |
| macOS 15+ | Extract the universal app and allow screen capture when prompted. Mac audio is optional. The app uses an ad hoc signature and macOS may block it. It has no Apple notarization. |
| iPhone or iPad with iOS or iPadOS 16+ | Use the Xcode project. Set a unique `NOWAY_ID`, choose a team for both mobile targets and enable the same registered `group.<NOWAY_ID>` App Group. Sign the app and extension and run on a device. The unsigned ZIP cannot be installed directly. |

Compare downloads with the [SHA-256 list](SHA256SUMS.txt). On Windows run `Get-FileHash .\NowayShot-Setup-x64.exe` in PowerShell. On Linux run `sha256sum NowayShot-Linux.deb`. On a Mac use `shasum -a 256 NowayShot-macOS.zip`. These hashes identify the files from the linked runs. A rebuild can produce different hashes.

## Recording, editing and recovery

- **Windows** ends the take if the selected window closes, becomes unavailable or is minimized. Restore the target and refresh the list before another take. The recorder attempts to finish the current file. If writing failed, keep its `.partial.mp4` and use **Recover**. The app copies complete fragments and preserves the source. A recording without usable metadata and a complete fragment may be lost.
- **Editor** preserves the original, rejects invalid effects and skips duplicate batch inputs. A matching project reserves its MP4 name. Reopen older projects beside their source MP4. If click tracking is on, the local project contains coordinates and timing. Check the entire exported result before sharing blurred material.
- **Linux** checks a decoded frame before reporting success. For an interrupted recording, select **Recover video** and choose the `.partial.mp4`. The app drops corrupt packets where possible and decodes the rebuilt video and any audio before saving a separate copy. This can take time. Damage near the end can shorten the result. Move any existing recovered copy before repeating recovery.
- **Android** leaves the microphone off until you enable it. Allow microphone access for narration and confirm screen sharing. Use Pause, Resume and Stop and save. The app checks duration and video metadata and checks for an audio stream when requested. If it reports that verification failed, inspect the saved video in the gallery. Microphone capture does not include internal app audio.
- **Apple** checks the disk before capture and looks for a video track, positive duration and a readable sample before moving an unfinished clip to its final name. Mac captures the main display. The mobile extension captures video only. Return to the app after ending the broadcast to play or share the result.

## Test results · 13 December 2026

| Target | Results from the linked build |
| --- | --- |
| [Windows Server 2022](https://github.com/drabkb786/shot-record/actions/runs/49144161234) | All four native tests passed. The app opened, recorded an animated window and a 352 × 240 area, paused, resumed and stopped on window closure. A killed recording yielded 155 decoded frames. A corrupt input was preserved. The per-user installer upgraded 0.4.0 to 0.5.0, matched the packaged executable and notices, and preserved a project marker through removal. |
| [Windows editor](https://github.com/drabkb786/shot-record/actions/runs/49144161234) | Tests covered legacy projects, cancellation before export, duplicate inputs, existing names, invalid paths, a caption in the editor, blur contrast, cursor pixels and an audible synthetic 440 Hz track. One 1.2 s selection exported in 168 ms on this runner. Effects processed 13 frames and 18 skipped color conversion. This single fixture does not predict performance at desktop resolutions. |
| [Ubuntu 24.04](https://github.com/drabkb786/shot-record/actions/runs/49145423760) | Upgraded the Debian package from 0.4.0, verified the installed script and compared a pre-existing MP4 checksum after upgrade and removal. Xvfb captured and decoded a 320 × 240 region. Recovery rejected empty input, protected an existing file and decoded synthetic H.264 and AAC from a killed encoder and three shortened copies. |
| [Android 13 emulator](https://github.com/drabkb786/shot-record/actions/runs/49144847782) | Granted capture permission, enabled the microphone, paused, resumed and saved a 720 × 1280 MP4. The H.264 video (14.16 s) and AAC track (14.19 s) decoded. Reinstalling the same APK retained the file. The emulator had no physical microphone. |
| [macOS 15](https://github.com/drabkb786/shot-record/actions/runs/49143949062) | Verified the ad hoc signature and launched the universal app. The shared Apple test wrote a 1.2 s synthetic clip, decoded all 36 frames and kept an unreadable input out of the finished collection. |
| [iOS](https://github.com/drabkb786/shot-record/actions/runs/49143949062) | Built an unsigned device app with its broadcast extension and launched the host in an iPhone simulator. The project contains matching App Group entitlements. A simulator cannot validate an actual broadcast. |

The linked Android package includes a screenshot of the recorder. A [repeat run](https://github.com/drabkb786/shot-record/actions/runs/49145423760) with identical compiled Android code also passed the recording test, but its emulator screenshot showed a stale launcher frame. Each build uses a different temporary signing key. Use the linked APK consistently.

To repeat the Linux interruption test with Python, Tk, FFmpeg and ffprobe installed, run `python3 tests/linux/recovery.py` from the repository root. It uses generated video and audio in a temporary directory.

Run `python3 tools/check_linux_video.py` to measure the Linux video path with two generated 10-second 1920 × 1080 clips and a 440 Hz tone. One test run using FFmpeg 7.1.6 produced the following results. These measurements exclude screen capture, microphone input and display overhead.

| Input | Encode | Initial check | Recover and validate | Decoded output |
| --- | --- | --- | --- | --- |
| 30 fps | 1.99 s | 0.26 s | 1.04 s | 300 frames and AAC |
| 60 fps | 2.73 s | 0.24 s | 1.41 s | 600 frames and AAC |

## Source and package review

The [pinned inventory](../phase-1/README.md) matched all five upstream revisions, trees and license hashes across 6,936 tracked files. The Windows app includes the [attribution notices](../../NOTICE.txt) for the OpenScreen capture code and Capturia disk-space policy. Checks covered the MIT text and copyright lines, the Windows artifact and the installed notice. The hashes above cover the exact preview downloads.

## Checks still required for a stable release

1. On Windows 10 and 11, test the webcam, microphone, PC audio, device disconnects, live click tracking, a mixed-DPI desktop and a long 60 fps recording. The Windows runner had no live audio endpoints.
2. On a physical X11 desktop, check the default audio source and storage pressure. On Android 9 and a current Android device, test microphone denial, live voice quality, notification controls and interrupted captures. Use a persistent signing identity to test future in-place upgrades.
3. On a Mac, test screen authorization, playback of a real screen recording with audio, and quit during recording. On signed iPhone and iPad builds, test the broadcast, App Group transfer, playback, sharing and interruptions.
4. Test the signed installers and their upgrade paths on clean machines before distributing a stable release. Keep backups of important recordings during preview testing.
