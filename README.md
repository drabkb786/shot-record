# Noway Shot

Noway Shot records tutorials, product demos and walkthroughs on Windows PCs. Trim recordings, save projects and export MP4 clips locally. Linux, macOS, Android, iPhone and iPad are planned.

**Windows x64 preview · 0.3.0**

[Download the tested package](https://github.com/drabkb786/shot-record/actions/runs/49113965134/artifacts/16675719736) · [View the passing run](https://github.com/drabkb786/shot-record/actions/runs/49113965134)

Sign in to GitHub to download the Actions artifact, then extract the ZIP. Artifacts expire. The build instructions below reproduce it from source.

[Recording and editing guide](docs/phase-3/README.md) · [Windows build instructions](docs/phase-2/README.md#build-locally) · [Build history](https://github.com/drabkb786/shot-record/actions/workflows/windows.yml) · [Source review](docs/phase-1/README.md) · [Notices](NOTICE.txt)

## First recording

1. Use Windows 10 version 1903 or later or Windows 11 x64 with .NET Framework 4.8 and Media Foundation. On N editions, the Media Feature Pack may be needed.
2. Choose **NowayShot-Setup-x64.exe** for a per-user install or run **NowayShot.exe** directly. These are unsigned preview builds.
3. Choose a screen, window or rectangular area and check the frame with **Live preview**. Choose a frame rate and audio devices. The microphone and PC audio switches start off. PC audio includes sound from other applications.
4. Use **Ctrl+Shift+F9** to start or stop and **Ctrl+Shift+F10** to pause or resume. The on-screen buttons work without shortcuts. Minimize the recorder to keep its controls out of a full-screen take.
5. After the file has been checked, select **Play** or **Edit**. In the editor, set the start and end, save the project and choose **Export MP4** to create a separate video. **Folder** opens the destination, which defaults to Videos → Noway Shot.

The preview records H.264 MP4 at 15, 30 or 60 fps, subject to the PC's capabilities. The app checks free space and verifies the first frames before naming a recording complete. Use **Open project** to resume editing and **Recover** to try to salvage an interrupted recording. Recovery needs intact metadata and at least one complete video fragment.

## Five phases

| Phase | Work | Completion check | Status |
| --- | --- | --- | --- |
| 1 · Fetch and review | Inspect five repositories, pin their versions, identify useful features and check license boundaries. | Every source tree and license matches the inventory. Findings and test limits are documented. | Complete |
| 2 · Import selected code | Integrate the Windows recorder, session controls, tests and required notices. | A clean Windows build records and decodes an MP4 and opens saved files in the system player. | Complete |
| 3 · Build the app | Extend the recorder with a preview, audio device selection, project storage, area recording and recovery. | A Windows user can record, pause, resume, stop, reopen, trim and export an MP4. | Complete for Windows x64 preview |
| 4 · Add features and platforms | Add editable zoom, cursor effects, webcam layouts, captions, blur and batch export. Extend to Linux and macOS, then native mobile capture. | Verify capture and playback on each supported target with its own permission flow. | Planned |
| 5 · Review and release | Review every module, fix defects and missing behavior, test performance, packaging, upgrades and licensing. | Publish only builds that pass the device and recovery checks, with test results and known limits. | Planned |

## Reproduce Phase 1

Use Git and Python 3.9 or later from the repository root. On Windows, `py -3` can replace `python3`.

```sh
python3 tools/sources.py
python3 tools/sources.py --verify-only
```

The first command retrieves the pinned revisions in `.research/`. The second verifies them offline. Use `--directory PATH` to choose a different location. The tool leaves existing worktrees intact and reports a mismatch if a revision or tracked file has changed. It does not install dependencies, launch upstream apps or copy their source into the product.

## Project conventions

Use **Noway Shot** for product branding. Keep explanations in documentation and tests. Omit explanatory comments in project code. Preserve required copyright, license and attribution notices for any reused material.
