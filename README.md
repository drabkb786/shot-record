# Noway Shot

A screen recorder and video editor for tutorials, product demos and walkthroughs. Windows PCs are the first target. Linux, macOS, Android, iPhone and iPad are planned.

**Phase 1 complete · 13 December 2026**  
Five source snapshots were fetched and verified. This repository contains the research, the roadmap and a tool to reproduce the source review. The application and installers are still to come.

[Feature review](docs/phase-1/README.md) · [Checks and limits](docs/phase-1/checks.md) · [Pinned source versions](docs/phase-1/sources.lock.json)

## First Windows recording

Select a screen, window or area. Choose the microphone and PC audio, check the preview, then record. Pause and resume without losing sync. Stop, play back the MP4 and open the editable project.

The first reliability goal is to keep a usable recording even if the app closes unexpectedly. The recorder should also check disk space, warn about missing audio and keep pixels outside a selected area out of saved media.

## Five phases

| Phase | Work | Completion check | Status |
| --- | --- | --- | --- |
| 1 · Fetch and review | Inspect five repositories, pin their versions, identify useful features and check license boundaries. | Every source tree and license matches the inventory. Findings and test limits are documented. | Complete |
| 2 · Import selected code | Start with the Windows recorder and session model. Bring over selected compatible modules, tests and required notices. | A clean Windows build records and plays a short clip with its own Noway Shot identity. | Planned |
| 3 · Build the app | Create the controls, preview, hotkeys, audio selection, project storage, area recording and recovery. | A Windows user can record, pause, resume, stop, reopen, trim and export an MP4. | Planned |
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
