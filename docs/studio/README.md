# Noway Shot Studio 1.0.0 Beta 1

This guide describes the public beta. For Studio 2.0 Alpha 8, see [effects and transitions](phase-08/README.md), [color grading and shot matching](phase-07/README.md), [motion, masks and keying](phase-06/README.md), [multitrack editing](phase-05/README.md), [advanced screen recording](phase-04/README.md), [media management and proxy editing](phase-03/README.md) and [projects and recovery](phase-02/README.md).

## Install and start

Download **NowayShot-Studio-1.0.0-beta.1-Setup-x64.exe** from [GitHub Releases](https://github.com/drabkb786/shot-record/releases/tag/v1.0.0-beta.1). The source archive and media ZIP are for developers. You only need the installer.

Use 64-bit Windows 10 version 1903 or later or Windows 11 with .NET Framework 4.8 and Windows media components. Windows N, stripped-down editions and virtual desktops may lack capture or playback components. The installer is unsigned and Windows may warn about an unknown publisher. Check the SHA-256 digest against the release before installation.

The installer uses your Windows profile. It adds **Noway Shot Studio** and **Noway Shot Recorder** to Start. The optional desktop shortcut opens Studio. Close both programs before upgrading. Remove the app in Windows Settings under Apps. Keep a backup of your project files and the media they reference.

## Capture a take

Choose **Record screen**. Select a display, window or region and choose 15, 30 or 60 fps. For window recording keep the target visible and at a stable size. Start with the eight-second **Test setup** when using a new PC or device. Play the test back and check that every requested source was recorded. Audio, webcam and click tracking are opt-in. PC audio can include sounds from other programs. Record only content you have permission to capture.

When starting from Studio, a countdown and automatic minimization are on by default. Use **Ctrl+Shift+F9** to start or stop and **Ctrl+Shift+F10** to pause or resume. If another app owns a shortcut, use the recorder buttons. A finished take returns to the timeline. Originals stay in your chosen folder, normally **Videos → Noway Shot**.

- Choose **Webcam → Separate track** to keep a second MP4. Select its overlay in Studio to move, resize or trim it.
- Choose **Track cursor for auto zoom** before recording. Select the resulting screen clip and choose **Effects → Zoom on clicks**. Studio uses the local pointer file beside the MP4. Adjust the resulting regions when reframing or cropping.
- To try recovering an unfinished MP4, open **Media → Recorder & classic editor → Recover**. Recovery depends on intact video fragments.

## Edit

| Task | Control |
| --- | --- |
| Start a sequence | Import video or pictures. Studio adds the first visual import to an empty timeline. Later imports stay in Media until you press + or drag a file to the timeline. |
| Cut a mistake | Position the playhead at each end, press S each time, then select the middle clip and press Delete. Use I or O to trim the start or end. |
| Change the order | Drag a video block across a neighboring clip or select Earlier or Later. Drag the edges to change the selected part. |
| Join two shots | Select the second clip and choose Transition in. Dissolve, wipes, slide and circle overlap the clips and crossfade their audio. Short clips limit the overlap to half the shorter clip. |
| Adjust a shot | Choose speed, fades, Fit or Fill, rotation, mirror, zoom and focus. Adjust brightness, contrast, saturation or a color preset. |
| Add a second video or logo | Choose Overlay on an asset. Select its block and drag on the viewer. Adjust width, position and opacity in the inspector. |
| Add speech or music | Use Voiceover with headphones, or add a local file as audio. Adjust the source offset, length, gain and fade. Mute the original clip if you add its audio again. Voiceover saves M4A files under Videos → Noway Shot → Narration. |
| Clean up speech | Choose Reduce noise, Speech or Podcast under Cleanup. Render preview to listen to the processed result. |
| Add text | Choose Text to add a title, caption or UTF-8 SRT file. Drag to position. SRT export includes titles and captions with their times. |
| Conceal information | Use a fully opaque solid cover over sensitive text. Check its position and timing throughout the final export. Blur can leave details recognizable. |
| Review | Space plays and pauses. Left and right step one frame. M toggles a marker. Home and End move to the ends. Use Fit to see the full timeline. |
| Undo and save | Ctrl+Z undoes, Ctrl+Y redoes, Ctrl+S saves and Ctrl+Shift+S saves a copy. Ctrl+O opens a Studio project. |

Text, audio, overlays and effects keep their own timeline positions when video clips move. Recheck timing after trimming or adding transitions. Live preview approximates some effects and sound. Use **Render preview** for a rendered 360p check. If the browser engine cannot preview a codec directly, try this option. Format support depends on the codecs inside each file.

Studio projects store editing decisions and local paths. Keep the original recordings, narration and other assets together. If a file moves, locate it when prompted. An autosave can restore an interrupted session. Save a named copy before making extensive changes.

## Export

Select **Canvas** for landscape, portrait, square, 4:3, 4:5 or ultrawide framing. **Export MP4** uses H.264 video and stereo AAC with 24, 25, 30, 50 or 60 fps and resolutions from 480p to 2160p. At 16:9, 2160p produces 3840 × 2160. Encoding is CPU-based. Speed and memory use depend on your PC, project length and layer count. Prefer 720p or 1080p for a first test. GIF is silent at 15 fps, up to 480p. Use short clips for GIFs.

Choose a new output name. The exporter checks the resulting streams and decodes the first frame before keeping the file. Review your finished video before deleting any source media. Very large projects can reach Windows command length or memory limits. Export sections separately in that case.

## Build and verify

Use a Windows x64 development machine with Visual Studio C++ build tools and Windows SDK, CMake, a .NET SDK with .NET Framework 4.8 targeting pack, Inno Setup 6, 7-Zip, Node.js 22 or newer, PowerShell 7.4+, GitHub CLI and curl. Run from the repository root in a fresh checkout.

```powershell
cmake -S engine/windows -B build/native -A x64
cmake --build build/native --config Release --parallel 4
ctest --test-dir build/native -C Release --output-on-failure
./tools/windows/FetchMedia.ps1
./tools/windows/Package.ps1
```

FetchMedia verifies the pinned media archive. It needs GitHub CLI authentication for Actions downloads. Alternatively extract the matching release's Studio-media-x64.zip under `build/media`, or rebuild using the [media instructions](../../tools/media/README.md) and copy the contents of out there. Studio.ps1 checks the Electron runtime before assembly. The full installer is `build/package/NowayShot-Setup-x64.exe`. Distribute the matching media source and licenses alongside the installer.

The [Windows workflow](../../.github/workflows/windows.yml) tests recorder startup, installation over 0.6.0, Windows UI interactions on synthetic footage, export decoding, recorder handoff, uninstallation and retention of a pre-existing project. Automated checks do not cover physical cameras, microphones, actual speaker loopback, prolonged recording or every GPU. Check these locally before relying on a production recording.
