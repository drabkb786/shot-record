# Noway Shot Studio

Record a screen, window or selected area, then cut a tutorial, add narration and export it on the same Windows PC. Studio works locally. One setup installs the timeline editor, native recorder, classic editor and media tools.

**[Download the complete Windows x64 setup](https://github.com/drabkb786/shot-record/releases/download/v1.0.0-beta.1/NowayShot-Studio-1.0.0-beta.1-Setup-x64.exe)** · [Release files and checksums](https://github.com/drabkb786/shot-record/releases/tag/v1.0.0-beta.1) · [Studio guide](docs/studio/README.md)

**[Studio 2.0 roadmap · 15 phases](ROADMAP.md)** tracks the next Windows-first release. Recording, editing, effects, audio and rendering come before the full interface redesign in Phase 13.

**[Studio 2.0 Alpha 8 · Windows test installer](https://github.com/drabkb786/shot-record/actions/runs/50230881149/artifacts/17198425557)** · [Effects and transitions](docs/studio/phase-08/README.md) · [Tests and checksums](docs/studio/phase-08/TESTS.md) · [Color grading](docs/studio/phase-07/README.md) · [Motion and keying](docs/studio/phase-06/README.md) · [Multitrack editing](docs/studio/phase-05/README.md) · [Advanced recorder](docs/studio/phase-04/README.md) · [Media library](docs/studio/phase-03/README.md) · [Projects and recovery](docs/studio/phase-02/README.md)

Select a video or picture and open **Effects & transitions**. Stack up to six effects, preview an overlap and save presets for another project. Browse [52 effect styles](docs/studio/phase-08/Styles.webp) and [18 transition families](docs/studio/phase-08/Transitions.webp) or try the editable [FX-lab.zip](docs/studio/phase-08/FX-lab.zip) and [video preview](docs/studio/phase-08/FX-lab.mp4).

Open **Color grading** to match two shots, balance skin tones, edit RGB curves and compare the image on three scopes. Try [Color-lab.zip](docs/studio/phase-07/Color-lab.zip) with its three editable looks and 3D LUT, or watch [Color-lab.mp4](docs/studio/phase-07/Color-lab.mp4).

Select a clip and open **Motion & keying**. Replace a green or blue background, track a selected face or object, animate feathered masks, shape the timing with Bézier handles and fit a video onto a screen with four corner pins. Try the editable [Motion-lab.zip](docs/studio/phase-06/Motion-lab.zip) or watch [Motion-lab.mp4](docs/studio/phase-06/Motion-lab.mp4).

Cut between cameras, align a microphone to the main video by sound, and remove a section across tracks. Use **Edit tools** for compound clips, detachable audio, reverse, speed changes, stabilization and freeze frames. Mark a section with `[` and `]` to export just that part.

Record two displays or windows together, keep microphone and PC audio on separate tracks, save a replay without stopping and mark up a tutorial while recording. Run **Test setup** on your own hardware before choosing a high frame rate.

This unsigned test build upgrades the per-user installation. Sign in to GitHub, extract the Actions ZIP and run `NowayShot-Studio-2.0.0-alpha.8-Setup-x64.exe`. Actions downloads expire. The public beta still has a [500-file reopening limit](docs/studio/phase-01/TESTS.md). For a larger project, keep the original media, open the beta project in Alpha 8 and save a separate copy. Multitrack edits require Alpha 5 or later. Motion settings require Alpha 6 or later. Color grading requires Alpha 7 or later. The new effect stacks and transitions require Alpha 8 or later.

**Windows 1.0.0 Beta 1** is an unsigned preview for 64-bit Windows 10 version 1903 or later and Windows 11. The recorder uses .NET Framework 4.8 and Media Foundation. N editions may need the Media Feature Pack. Windows may show an unknown publisher warning. Keep a backup of important projects.

![Studio timeline with an imported clip, title and music](https://github.com/drabkb786/shot-record/releases/download/v1.0.0-beta.1/Studio-Editor.png)

## Make a video

1. Open **Noway Shot Studio**. Select **Record screen** or drag local videos, images and music into Media.
2. In the recorder choose a source. Microphone, system sound, webcam and click tracking are optional. **Separate track** keeps your webcam video movable. Start or stop with **Ctrl+Shift+F9**. Pause or resume with **Ctrl+Shift+F10**.
3. Stop to bring the recording into Studio. Press **S** to split at the playhead, drag clip edges to trim, drag clips to reorder and select a later clip for **Transition in**. Use **Space** to play or pause.
4. Use **Text** for titles or SRT subtitles, **Audio** for music and voiceover and **Effects** for zoom, blur or a solid cover. Drag the selected layer in the preview to move it.
5. **Save** keeps a reversible edit in a `.nshot` project. Keep all original media files. **Render preview** checks the mix and effects. **Export** makes a separate MP4 or animated GIF.

## Builds

| Platform | Package | Scope |
| --- | --- | --- |
| Windows x64 | [Full Studio installer](https://github.com/drabkb786/shot-record/releases/tag/v1.0.0-beta.1) | Recorder, multitrack timeline, transitions, audio processing, subtitles, MP4 and GIF |
| Linux X11 | [Debian package](https://github.com/drabkb786/shot-record/actions/runs/49145423760/artifacts/16689551468) | Desktop, selected area, optional audio input and partial video recovery |
| Android 9+ | [Preview APK](https://github.com/drabkb786/shot-record/actions/runs/49144847782/artifacts/16689028581) | Screen capture, pause, resume and optional microphone |
| macOS 15+ | [Universal Mac app](https://github.com/drabkb786/shot-record/actions/runs/49143949062/artifacts/16688279404) | Main display and optional system audio |
| iOS and iPadOS 16+ | [Xcode project and unsigned app](https://github.com/drabkb786/shot-record/actions/runs/49143949062/artifacts/16689052473) | ReplayKit broadcast extension, video only. Apple provisioning required |

The other platforms remain at preview 0.5.0. Their Actions links require GitHub sign-in and expire. The Android APK uses a temporary signing key. Back up recordings before removing an older build. The Mac preview is ad hoc signed.

## Check your Windows recording

Select your screen, window or area and turn on the inputs you want. Open **Test setup** and select **Start 8-second test**. Speak, play a sound and move on camera if those inputs are enabled. The test stops automatically. The app checks the actual MP4, individual audio sources and webcam updates. Use **Play test** to review it and **Delete test** to remove it. Clips stay under **Setup tests** in the recording folder until deleted.

## Existing projects

Open **Media → Recorder & classic editor** to edit `.nowayshot` projects, recover interrupted takes and run batch exports. To reuse a recording in Studio, import its MP4. To keep edits from the classic editor, export them there first.

[Windows build and limitations](docs/studio/README.md) · [Previous Windows recorder](docs/phase-6/README.md) · [Other platforms](docs/phase-5/README.md) · [Capture and recovery](docs/phase-3/README.md) · [Source review](docs/phase-1/README.md) · [Notices](NOTICE.txt)

## Earlier recorder milestones

| Phase | Work | Completion check | Status |
| --- | --- | --- | --- |
| 1 · Fetch and review | Inspect five repositories, pin their versions, identify useful features and check license boundaries. | Every source tree and license matches the inventory. Findings and test limits are documented. | Complete |
| 2 · Import selected code | Integrate the Windows recorder, session controls, tests and required notices. | A clean Windows build records and decodes an MP4 and opens saved files in the system player. | Complete |
| 3 · Build the app | Extend the recorder with a preview, audio device selection, project storage, area recording and recovery. | A Windows user can record, pause, resume, stop, reopen, trim and export an MP4. | Complete for Windows x64 preview |
| 4 · Add features and platforms | Add editable zoom, cursor effects, webcam layouts, captions, blur and batch export. Extend to Linux and macOS, then native mobile capture. | Verify capture and playback on each supported target with its own permission flow. | Preview builds available. Physical device checks remain. |
| 5 · Review and release | Review every module, fix defects and missing behavior, test performance, packaging, upgrades and licensing. | Publish only builds that pass the device and recovery checks, with test results and known limits. | Automated review and fixes complete for the preview. Hardware tests and signing remain before release. |

The [Windows 0.6.0 follow-up](docs/phase-6/README.md) adds on-device setup checks and an optional signing process for maintainers. The public preview remains unsigned.

## Reproduce the original recorder source review

Use Git and Python 3.9 or later from the repository root. On Windows, `py -3` can replace `python3`.

```sh
python3 tools/sources.py
python3 tools/sources.py --verify-only
```

The first command retrieves the pinned revisions in `.research/`. The second verifies them offline. Use `--directory PATH` to choose a different location. The tool leaves existing worktrees intact and reports a mismatch if a revision or tracked file has changed. It does not install dependencies, launch upstream apps or copy their source into the product.

## Project conventions

Use **Noway Shot** for product branding. Keep explanations in documentation and tests. Omit explanatory comments in project code. Preserve required copyright, license and attribution notices for any reused material.
