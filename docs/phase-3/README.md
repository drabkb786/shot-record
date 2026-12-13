# Noway Shot 0.3.0 for Windows

[Roadmap](../../README.md) · [Build the app](../phase-2/README.md#build-locally) · [Source history](../phase-1/README.md) · [Notices](../../NOTICE.txt)

## Record a tutorial

1. Select **Screen** for one monitor, **Window** for a visible application, or **Area** for a rectangle inside one display. The refresh button reloads screens, windows and audio devices.
2. For **Area**, choose a display and click **Select area**. Drag over the desired pixels and release. Esc or a right click cancels the picker. The crop is rounded inward to even pixel dimensions for H.264. Each side must span at least 16 pixels. Refreshing or changing the target clears the selection.
3. Use **Live preview** to check the frame before recording. It shows a scaled, silent view. Changing the source or cursor setting ends the preview. Starting a recording also ends the preview. The capture engine crops the video before encoding it.
4. Select 15, 30 or 60 fps. Enable **Microphone** for narration and **PC audio** for playback. Choose the device in each list or keep the Windows default. Both switches start off. When both are on, the recorder mixes the two sources. PC audio can include other apps, even in Window mode.
5. Choose **Change** to set a folder. Use **Ctrl+Shift+F9** to start or stop and **Ctrl+Shift+F10** to pause or resume. For desktop capture the controls can appear inside the recording. Minimize the app and use the shortcuts to keep them out of the frame. The buttons work if another application owns a shortcut.
6. Wait for **Saved**. **Play** opens the last take in the system player. **Edit** opens it in Noway Shot. **Folder** opens the chosen recording directory.

The default destination is Videos → Noway Shot. A free space check warns below 2 GiB and blocks a new recording below 200 MiB. The app requests a stop when free space falls below 200 MiB during a recording. Video and project files stay local.

## Edit without changing the original

**Open project** accepts a local MP4 or a matching `.nowayshot` file. Select a position on the timeline, then choose **Set start**. Move to the last point you want to keep and choose **Set end**. The purple bar shows the retained interval. Click either time beneath the bar to jump there. **Reset** restores the full duration. The editor tries the system player first. If it fails or takes more than two seconds to open, **Silent preview** displays video frames at a reduced rate without sound. This fallback only affects the editor preview. Use **Play** on the main screen to hear the original in your default player.

**Save project** stores the MP4 filename and trim points in milliseconds. Keep the project and MP4 together with the same base name when moving them. A project contains no video data. Reopening the MP4 also reads the matching project if present.

**Export MP4** renders the selected interval to a new file. Choose an unused filename. The editor checks the output before renaming the temporary file. Cancelling a render keeps the source and removes the temporary output. Video cuts may differ slightly from the selected time at a frame boundary.

## Recover an interrupted recording

Choose **Recover** to browse for a `.partial.mp4` file. The count on the button shows unfinished Noway Shot captures in the current folder that have no recovered copy. Recovery scans MP4 boxes, copies the complete portion to a temporary file, checks the first video frames and duration, then saves a separate `(recovered).mp4` file. If the video frames can be read but Windows cannot determine the duration, the recorder tries to rebuild the MP4 index by copying the compressed video and audio samples into a new container. It preserves the unfinished file.

A crash can leave the last fragment incomplete. Recovery requires usable MP4 metadata and complete media data. Very short interrupted takes and incomplete files from a system that fell back to unfragmented MP4 can be unrecoverable. Keep the original until you have watched the recovered copy.

## Build and verification

Use the [Windows build steps](../phase-2/README.md#build-locally) on an interactive Windows desktop. The Windows workflow also exercises the UI with a short generated clip. The capture tests record an animated test window and a 352 × 240 region of the primary desktop. Use a clean test desktop. The package includes the app, installer, notices, checksums and views of the test UI. It excludes the captured test videos.

### Windows test results · 13 December 2026

[Windows Server 2022 run 49113965134](https://github.com/drabkb786/shot-record/actions/runs/49113965134) · [Tested source 5ba442e](https://github.com/drabkb786/shot-record/commit/5ba442e670f6ee6a089c708496e32c3e3f987f1c) · [Windows package](https://github.com/drabkb786/shot-record/actions/runs/49113965134/artifacts/16675719736)

| Test | Result |
| --- | --- |
| Native checks and packaging | All four native tests passed. The app launched. The per-user installer reproduced the portable executable and the uninstaller removed the installed copy. |
| Source selection | Preview and capture both returned a 320 × 200 crop of an animated window. The desktop crop decoded at 352 × 240. Area mode disabled recording until an area was selected. |
| Pause and resume | The 30 fps take decoded to 76 frames. The reported duration of 2,601 ms excluded the pause. |
| Project and export | The editor saved and reopened 300 ms and 1,500 ms as the trim points. The exported 1,200 ms selection decoded to 37 frames. The Windows player opened the video. A separate test displayed and advanced the silent preview. |
| Interrupted session | The recovery check removed an incomplete tail while preserving the input. A separate test terminated the capture process after about 5.4 seconds. The recovered copy decoded to 155 frames spanning 5,134 ms. |
| Downloads | The ZIP matched the GitHub SHA-256 digest. Both executables matched the enclosed checksums. |

The runner reported zero active audio devices. Microphone and PC sound capture, audio sync, hardware-specific performance, 60 fps, the area picker across mixed-DPI displays and Windows 10/11 hardware still need device tests. These preview binaries are unsigned. Linux, macOS, Android and iOS builds are outside this phase.
