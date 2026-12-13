# Noway Shot 0.4.0 preview

This page describes the earlier preview. See [0.5.0 changes and tests](../phase-5/README.md) for current platform support and upgrade steps.

[Downloads](../../README.md) · [Capture, trim and recovery](../phase-3/README.md) · [Notices](../../NOTICE.txt)

## Windows recording

Choose a screen, window or area. **Live preview** shows the screen source before recording. The microphone, PC audio, webcam and pointer tracking switches all start off. Use the separate audio lists for narration and system playback.

**Webcam** adds the first available camera directly to the recording. Select one of the four corners before pressing Start. The camera is part of the original image. It cannot be moved or removed later. A camera that cannot initialize blocks the start. Check Windows camera access or turn the switch off.

**Track cursor for auto zoom** samples the pointer position and left clicks within the selected region during the take. In window mode it samples only while the selected window is in front. The local project stores time and relative coordinates. Tracking is independent of **Show cursor**. A very short click can fall between samples. Moving or resizing an application during recording can affect alignment.

## Edit a local project

1. Open **Edit** after recording or **Open project** for an existing MP4 or matching `.nowayshot` file. Set the trim start and end using the timeline. Keep both files together. A project stores editing instructions and any captured pointer positions.
2. Enable **Auto zoom on clicks** to focus on each tracked click for up to two seconds. **Cursor highlight** adds a yellow halo and a click ring. Without recorded pointer data, manual zoom and other effects still work.
3. Move the slider to the desired start time. Choose 1, 2 or 5 seconds, or the rest of the recording. The duration applies to the next effect. Only the part inside the export range will be saved to the output.
4. For a manual zoom, select 125–300% and choose **Zoom**. Click the area to focus on in the original frame. For **Blur**, drag across the region to soften. Blur stays in one place in the source frame. It does not follow moving content. Inspect the entire exported clip before sharing. Blur does not guarantee removal of sensitive information.
5. Type text and choose **Add caption**. This adds a timed caption to the video. The last overlapping caption takes precedence. Select a row under **Timeline effects** to jump to it. Use **Remove selected** and add another cue to change its settings.
6. **Save project** stores edits next to the original. **Export MP4** produces a separate video. **Reset** resets the trim. The effects list has its own removal control.

The effects preview is silent and reduced in frame rate. The export renderer uses the source dimensions and video timestamps, with AAC audio when present. It accepts even dimensions up to 8192 pixels per side, subject to the installed Windows codecs and encoder limits. A very short selection can be shorter than a video or audio frame. Transcoding uses CPU time and free space. Captions and blur are baked into exported frames. Never share the original when you intend to share only the edited version.

**Batch export** accepts multiple projects or multiple MP4s. Each MP4 picks up its matching project. Choose a destination. Each output gets an unused file name. A failed item appears in the log, and processing continues. Cancelling keeps completed videos.

## Other platform previews

| Target | Recording and storage | Requirements and limitations |
| --- | --- | --- |
| Linux | Full desktop or selected region. Optional default audio input and mouse cursor. Saves in Videos → Noway Shot or a chosen folder. | Debian-family X11 desktop, Python 3.9+, Tk, FFmpeg with libx264 and x11grab. Wayland capture is unavailable. Audio requires PulseAudio or a compatible service. |
| Android | Confirm screen sharing with Android. Pause, resume or stop in the app or notification. Saves to Movies → Noway Shot. | Android 9 or later. Video only. Keep the same orientation. Android 9 uses storage permission. Notifications are optional on Android 13+. The preview signing key is generated per build. A later build can require uninstalling the previous preview. Back up recordings first. |
| macOS | Main screen with optional cursor and Mac audio. Saves in Movies → Noway Shot. | macOS 15+ on Intel or Apple Silicon. Authorize screen capture in System Settings. The app is ad hoc signed and has no Apple notarization. macOS may prevent opening it. |
| iPhone and iPad | Open the broadcast picker and choose Noway Shot. Stop using the system recording indicator. Return to the app and share the finished MP4. | iOS or iPadOS 16+. Video only. Requires a provisioned app and ReplayKit extension sharing an App Group. The unsigned build cannot be installed directly. |

The effects editor, project recovery and batch export are Windows features. None of these previews includes an upload server. Screen recordings may contain private material. Use a clean desktop when testing and obtain any permissions needed for the content.

## Build from source

- **Windows** follows the [CMake and .NET build steps](../phase-2/README.md#build-locally). The automated recording tests use a clean, interactive desktop. Keep the CMake output in `build/native` for the synthetic audio fixture.
- **Linux** uses `bash platforms/linux/package.sh` from the repository root. The Debian package goes into `build/exports`. Install with `sudo apt install ./build/exports/NowayShot-Linux.deb`.
- **Android** uses JDK 17, the Android 35 SDK, build tools 35.0.0, OpenSSL and zip. Set `ANDROID_HOME` to the SDK path and `RUNNER_TEMP` to an empty temporary directory. Run `bash platforms/android/build.sh`. Preview signing is temporary. Use a private, stable signing identity for releases.
- **Mac and iOS** use Xcode 16+ and XcodeGen. In `platforms/apple`, create the `generated` directory and run `xcodegen generate`. Open the generated project and select the NowayMac or NowayMobile scheme. The download also includes a generated Xcode project.
- **iOS signing** requires a unique `NOWAY_ID` bundle identifier, the same signing team for the app and extension, and a registered `group.<NOWAY_ID>` shared by both targets. Confirm App Groups in Signing & Capabilities before running on an iPhone or iPad. Screen recording needs a real device. The simulator can test the host interface only.

## Preview verification · 13 December 2026

[Windows CI](https://github.com/drabkb786/shot-record/actions/runs/49119985351) ran on Windows Server 2022. The runner started the app, installed and removed the per-user build, captured an animated window and a desktop crop, and decoded the resulting videos. The recorder restored an interrupted capture. The editor restored saved effects, displayed a caption and exported a trimmed MP4. The tests also passed a project through the batch exporter.

A generated video with a 440 Hz tone and stripes exposed the effects renderer to known input. The test measured the contrast reduction inside the blur rectangle and the presence of yellow cursor pixels. The exported selection retained 57,344 decoded stereo PCM frames, 51,416 above the test signal threshold. This verifies the synthetic audio path through the exporter. The runner had zero physical audio endpoints. Live microphone and PC audio, webcam capture, input tracking during real use, 60 fps performance and mixed-DPI monitors still require hardware checks.

[Apple CI](https://github.com/drabkb786/shot-record/actions/runs/49119687853) built a universal Mac executable, verified its ad hoc signature and launched the app. Screen capture and Mac audio remain untested on hardware. The iOS build includes an arm64 app and a ReplayKit upload extension. The iPhone 16 Pro simulator launched the host app and displayed the missing App Group message expected without provisioning. The generated Xcode project contains matching App Group entitlements. It needs a signing team and a registered group to test recording.

[Android and Linux CI](https://github.com/drabkb786/shot-record/actions/runs/49120260743) installed the APK in an Android 13 emulator and confirmed the screen capture prompt, pause, resume and stop actions. The resulting 720 × 1280 H.264 file decoded successfully and lasted 14.23 seconds. The Linux check installed the Debian package, recorded a 320 × 240 area of an Xvfb desktop, decoded the whole MP4 and checked its dimensions. Physical phones, notification controls, Linux audio and live desktop sessions remain unverified.
