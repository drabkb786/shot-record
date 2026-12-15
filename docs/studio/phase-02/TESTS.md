# Phase 02 verification

[Project guide](README.md) · [Windows run](https://github.com/drabkb786/shot-record/actions/runs/49479792670) · [Tested revision](https://github.com/drabkb786/shot-record/commit/f278435618be54f42531c08ef6bc00cc158aadc3) · [Historical beta control](https://github.com/drabkb786/shot-record/actions/runs/49479258846)

**Passed on 15 December 2026.** The [Windows setup and editor job](https://github.com/drabkb786/shot-record/actions/runs/49479792670/job/152320204750) and [independent transfer job](https://github.com/drabkb786/shot-record/actions/runs/49479792670/job/152322059892) both succeeded. The downloaded ZIP matched SHA-256 `dfc4d4e4d953ce32179934dc97e3110ca062014978f2498665eb07df894fc9d9`. The setup file is 157,199,499 bytes. The installer, media source archive and both previews matched their shipped checksums.

## What changed from the beta

The [Phase 01 experiment](../phase-01/TESTS.md) could save a project with 501 bin items and then fail to read it. The product tests now open the old manifest as a copy, save to a new path, reopen, compare the timeline and ordered media IDs, and hash the original files. The installed desktop test exercises the same path through Electron.

## Measured round trips

The [project test](../../../tests/studio/projects.cjs) makes separate local copies of the same 360 × 360 PNG. It places one still on the timeline and adds an overlay, a title and a marker. The other bin items remain available. One pass per row, rounded to milliseconds. The test shares the media probe for identical contents and extensions. Timing includes file reads and hashing. The reopen column also includes reading the new manifest for assertions and resetting the old session.

| Environment | Files | Open beta copy | Save | Reopen | Process RSS |
| --- | ---: | ---: | ---: | ---: | ---: |
| Windows Server 2022 | 1 | 64 ms | 47 ms | 69 ms | 41 MiB |
| Windows Server 2022 | 500 | 235 ms | 61 ms | 225 ms | 49 MiB |
| Windows Server 2022 | 501 | 204 ms | 57 ms | 212 ms | 59 MiB |
| Linux · Node 24.24.0 | 1 | 150 ms | 4 ms | 145 ms | 48 MiB |
| Linux · Node 24.24.0 | 500 | 213 ms | 23 ms | 220 ms | 66 MiB |
| Linux · Node 24.24.0 | 501 | 223 ms | 20 ms | 219 ms | 70 MiB |

RSS is resident memory in the test process after each round trip. These figures do not estimate full editor memory or predict the speed of opening hundreds of different long videos. The 10,000-file check runs the manifest decoder only.

## Acceptance checks

| Exercise | Evidence |
| --- | --- |
| Interrupted replacement | Child writers exited during a partial temporary write, immediately before rename and after rename. The first two preserved the previous named file and exposed a validated recovery candidate. The last reopened the new file without a duplicate pending prompt. |
| Storage failure | Injected disk-full, corrupt staged data and denied rename errors. The original SHA-256 stayed identical. Each failed replacement retained a pending revision. A save to a new path succeeded. |
| Competing edits | Denied a second writer and allowed opening a copy. Detected a changed file and a replaced lock. A dead process’s lock could be reclaimed after explicit consent. |
| History | Isolated two unsaved projects. A damaged newest draft left the previous valid generation available. Kept four drafts and twenty named saves, opened an older version, saved it separately and checked the latest original. |
| Byte budget | Additional Linux stress check with eleven snapshots carrying 13 MiB each in an extension field. The nine newest remained after pruning, using 122,687,173 bytes. |
| Compatibility | Checked the old 6,000,000-byte boundary and both sides of the 32 MiB limit. Preserved unknown document, project, media, clip and layer fields. Rejected duplicate IDs, corrupted checksums and future schemas. Tested a beta shared autosave and a newer temporary save alongside a malformed fragment. |
| Portable sources | Copied two same-name pictures with different contents, a WAV and an MP4. Verified distinct relative paths, an independent project ID, unchanged originals and a new profile. Missing and substituted sources remained offline. Rejected an outside reference, with a separate symbolic-link check on Linux. |
| Installed editor | Tested undo and redo, autosaving a title before leaving the text box, saved versions, rollback as a copy, mismatched and correct media relinking, 501 real PNG paths, and an edit delivered while save was pending. |
| Transfer | A second Windows runner downloaded the first runner’s generated folder without its original media directory. It opened the edit, checked all four SHA-256 digests, two clips, two layers and two markers, saved a local copy, then reopened it. |
| Windows regression | Installed the checksum-pinned 1.0.0 beta, upgraded, checked project retention, ran the editor, decoded its MP4, recorded a take, checked classic projects, and tested removal. The native recorder’s own file version remains 1.0.0.0. |

The [first Windows run](https://github.com/drabkb786/shot-record/actions/runs/49479258858) failed a combined path and online-status assertion. The follow-up checks the canonical Windows folder, verifies online status individually and hashes each actual copy.

## Reproduce

Use [Noway Shot Windows](../../../.github/workflows/windows.yml) for the installed application and cross-machine checks. The [installed UI test](../../../tests/studio/ui.cjs) automates file selection and runs against the installed application with a disposable profile. The [historical research workflow](../../../.github/workflows/studio-research.yml) stays pinned to the beta experiments.

For local project tests, use a current Node 22 or 24 runtime with FFmpeg and FFprobe on PATH. Run these commands in Bash from the repository root with a new temporary folder.

```sh
work=$(mktemp -d)
export STUDIO_SAMPLE="$work/samples"
export PORTABLE_OUT="$work/package"
node tests/studio/render.test.js
node tests/studio/projects.cjs
node tests/studio/projects.cjs receive "$PORTABLE_OUT/project.nshot"
```

## Scope and limits

The Windows jobs use hosted Windows Server 2022 machines. The Linux pass exercises project storage and rendering modules. Neither test covers a physical power cut, disk controller failure, simultaneous network filesystem writes, a real full drive, or performance on a specific Windows laptop. Existing mobile and macOS builds have separate code paths. The next phase covers bulk relinking, proxies and library operations.
