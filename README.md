# Noway Shot

Noway Shot is a local screen recorder for tutorials, demos and walkthroughs. Windows is the main platform. The Windows editor lets you choose a focus point, zoom on clicks, highlight the cursor, add timed captions, blur a selected area and export several projects in one batch.

**Windows 0.6.0 · Linux, Android and Apple 0.5.0 · Preview**

[Windows recording check](docs/phase-6/README.md) · [0.5.0 platform and upgrade guide](docs/phase-5/README.md) · [Editing guide](docs/phase-4/README.md) · [Capture and recovery](docs/phase-3/README.md) · [Source review](docs/phase-1/README.md) · [Notices](NOTICE.txt)

## Builds

| Platform | Package | Scope |
| --- | --- | --- |
| Windows x64 | [Installer and portable EXE](https://github.com/drabkb786/shot-record/actions/runs/49150052585/artifacts/16691457784) | Eight-second setup test, recorder, webcam, editor, recovery and batch export |
| Linux X11 | [Debian package](https://github.com/drabkb786/shot-record/actions/runs/49145423760/artifacts/16689551468) | Desktop, selected area, optional audio input and partial video recovery |
| Android 9+ | [Preview APK](https://github.com/drabkb786/shot-record/actions/runs/49144847782/artifacts/16689028581) | Screen capture, pause, resume and optional microphone |
| macOS 15+ | [Universal Mac app](https://github.com/drabkb786/shot-record/actions/runs/49143949062/artifacts/16688279404) | Main display and optional system audio |
| iOS and iPadOS 16+ | [Xcode project and unsigned app](https://github.com/drabkb786/shot-record/actions/runs/49143949062/artifacts/16689052473) | ReplayKit broadcast extension, video only. Apple provisioning required |

Sign in to GitHub to download an Actions artifact and extract the ZIP. Artifacts expire. Windows previews are unsigned. The Android APK uses a new temporary key. Back up videos before removing a previous preview. The Mac app is ad hoc signed. See the [build instructions](docs/phase-4/README.md#build-from-source) and [Windows hashes](docs/phase-6/SHA256SUMS.txt) or [0.5.0 hashes](docs/phase-5/SHA256SUMS.txt).

## Check your Windows recording

Select your screen, window or area and turn on the inputs you want. Open **Test setup** and select **Start 8-second test**. Speak, play a sound and move on camera if those inputs are enabled. The test stops automatically. The app checks the actual MP4, individual audio sources and webcam updates. Use **Play test** to review it and **Delete test** to remove it. Clips stay under **Setup tests** in the recording folder until deleted.

## What changed in 0.5.0

Windows stops when the selected window closes or is minimized. The editor skips unnecessary frame conversions, avoids duplicate batch jobs and protects existing video and project names. Linux can recover unfinished recordings. Android can capture your voice when you opt in. Apple builds check saved video samples and support local playback.

## First Windows recording

1. Use Windows 10 version 1903 or later or Windows 11 x64 with .NET Framework 4.8 and Media Foundation. On N editions, the Media Feature Pack may be needed.
2. Choose **NowayShot-Setup-x64.exe** for a per-user install or run **NowayShot.exe** directly. These are unsigned preview builds.
3. Pick a screen, window or rectangular area. Check the frame with **Live preview** and select a frame rate. Microphone and PC audio start off. PC audio includes sound from other applications.
4. Enable **Webcam** to record the camera in one corner. Enable **Track cursor for auto zoom** to save pointer positions and left clicks in the local project. Both start off.
5. Use **Ctrl+Shift+F9** to start or stop and **Ctrl+Shift+F10** to pause or resume. The on-screen buttons work without shortcuts. Minimize the recorder to keep its controls out of a full-screen take.
6. After the file has been checked, select **Play** or **Edit**. In the editor, set the start and end, add effects, save the project and choose **Export MP4** to create a separate video. **Folder** opens the destination, which defaults to Videos → Noway Shot.

The preview records H.264 MP4 at 15, 30 or 60 fps, subject to the PC's capabilities. The app checks free space and verifies the first frames before naming a recording complete. Use **Open project** to resume editing and **Recover** to try to salvage an interrupted recording. Recovery needs intact metadata and at least one complete video fragment.

## Five phases and follow-up

| Phase | Work | Completion check | Status |
| --- | --- | --- | --- |
| 1 · Fetch and review | Inspect five repositories, pin their versions, identify useful features and check license boundaries. | Every source tree and license matches the inventory. Findings and test limits are documented. | Complete |
| 2 · Import selected code | Integrate the Windows recorder, session controls, tests and required notices. | A clean Windows build records and decodes an MP4 and opens saved files in the system player. | Complete |
| 3 · Build the app | Extend the recorder with a preview, audio device selection, project storage, area recording and recovery. | A Windows user can record, pause, resume, stop, reopen, trim and export an MP4. | Complete for Windows x64 preview |
| 4 · Add features and platforms | Add editable zoom, cursor effects, webcam layouts, captions, blur and batch export. Extend to Linux and macOS, then native mobile capture. | Verify capture and playback on each supported target with its own permission flow. | Preview builds available. Physical device checks remain. |
| 5 · Review and release | Review every module, fix defects and missing behavior, test performance, packaging, upgrades and licensing. | Publish only builds that pass the device and recovery checks, with test results and known limits. | Automated review and fixes complete for the preview. Hardware tests and signing remain before release. |

The [Windows 0.6.0 follow-up](docs/phase-6/README.md) adds on-device setup checks and an optional signing process for maintainers. The public preview remains unsigned.

## Reproduce Phase 1

Use Git and Python 3.9 or later from the repository root. On Windows, `py -3` can replace `python3`.

```sh
python3 tools/sources.py
python3 tools/sources.py --verify-only
```

The first command retrieves the pinned revisions in `.research/`. The second verifies them offline. Use `--directory PATH` to choose a different location. The tool leaves existing worktrees intact and reports a mismatch if a revision or tracked file has changed. It does not install dependencies, launch upstream apps or copy their source into the product.

## Project conventions

Use **Noway Shot** for product branding. Keep explanations in documentation and tests. Omit explanatory comments in project code. Preserve required copyright, license and attribution notices for any reused material.
