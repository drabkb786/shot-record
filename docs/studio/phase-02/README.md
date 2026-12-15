# Phase 02 · Project protection and compatibility

[Roadmap](../../../ROADMAP.md) · [Phase 01 failure cases](../phase-01/PROJECTS.md) · [Verification](TESTS.md)

**Windows x64 · Studio 2.0.0 Alpha 2**. The Windows setup upgrades the current per-user installation. Close the recorder and editor, keep your original media and back up important projects first. This build is unsigned. The [public Beta 1 installer](https://github.com/drabkb786/shot-record/releases/tag/v1.0.0-beta.1) cannot read the new project format.

[Download the Windows x64 test bundle](https://github.com/drabkb786/shot-record/actions/runs/49479792670/artifacts/16851342303) while the Actions artifact is available. Sign in to GitHub, extract the ZIP and check the setup file with `Get-FileHash .\NowayShot-Studio-2.0.0-alpha.2-Setup-x64.exe` in PowerShell. The expected SHA-256 is `1972fcd667f283750a6ffe13ada6935bbd6322edad9413c71acba0f8a8325f39`. Run the EXE to install. The separate media source archive is provided for developers.

## Rescue an older project

1. Keep the original `.nshot` file, its media and any adjacent `.tmp` file together.
2. Press **Ctrl+O** and choose the original. Studio opens a beta project as an independent edit. If Studio finds a complete, newer temporary save, choose **Recover copy** to inspect it. You can also choose **Interrupted project saves** in the file picker to inspect a complete temporary file directly.
3. Check the media count, timeline, captions and markers. Missing or changed media appears first in **Media**. Use **Locate** to select the original. A verified copy may have a different name. A beta project with no fingerprint asks you to confirm the match.
4. Press **Ctrl+S** and give the new project a different filename. The beta file remains available to the older editor.

Classic projects use `.nowayshot`. Choose **Media → Recorder & classic editor** and open the project with its original video. The classic editor still handles those effects. This upgrade does not translate the classic effect stack into Studio layers.

## Choose what to keep

![Projects in the installed editor with undo depth, autosave interval and two saved revisions](Projects.png)

| Goal | Control | Result |
| --- | --- | --- |
| Keep working on this edit | **Save** or **Ctrl+S** | A named project and a local snapshot of its edit decisions. Original media stays where it is. |
| Try an alternative edit | **Projects → Duplicate** or **Ctrl+Shift+S** | Save under a new filename. The editor switches to the copy, with a separate project ID and history. |
| Reuse a layout | **Projects → Save template** | Open the `.nstemplate` file with **Ctrl+O**. It creates an independent edit and links to the same local sources. |
| Recover a version | **Projects → Versions & recovery → Open copy** | Inspect a backup, draft or interrupted save. Save under a new name to keep the restored edit. The latest named project stays intact. |
| Work around an active lock | **Projects → Open copy** | Read a separate copy without taking ownership of the other editor’s file. |
| Move to another PC | **Projects → Pack project** | Choose a destination. Copy the entire new folder and open `project.nshot` there. Save a local copy and keep its `Media` folder. |

Each portable folder includes all bin items, including unplaced media, independent audio and narration. Files with the same display name have separate paths. Packing reads and verifies each copied file. Reopening resolves relative paths inside the package and checks file contents. Reconnect any missing originals before packing. Allow enough disk space for all media. Review the contents before sharing, including unused takes and any saved click positions. Thumbnails, waveform caches, editor history and the Windows installer are excluded.

## Undo, autosave and recovery

**Projects** remembers the undo depth and autosave interval for this Windows profile. Choose 20, 60, 120, 250 or 500 undo steps and a delay of 1, 5, 15, 30 or 60 seconds. Defaults are 60 steps and 1 second. Changes queued continuously have a maximum scheduling delay of five seconds or the chosen interval, whichever is longer. Jobs and disk writes can delay completion. Hover over the save indicator to see when the last recovery copy finished.

**Ctrl+Z** and **Ctrl+Y** navigate timeline edits in the current session. Opening a different document or removing an unused media item clears the undo stack. Use saved versions for longer-term history.

Studio checks for recoverable work at launch. **Later** keeps it available in **Projects**. Opening a recovery copy leaves the original candidate available. Use **×** to dismiss a draft or interrupted candidate after checking a successful save. Explicitly discarding an edit clears that session’s drafts. The legacy shared autosave is archived when dismissed.

Each project ID has a directory under the application’s Windows user data folder, in `Projects`. Retention keeps up to 20 verified save snapshots and 4 draft generations with a 128 MiB budget for each group. A large project may keep fewer versions. Pending writes and damaged copies are separate from those counts. Backups refer to original files. For protection against loss of the source drive, keep a portable folder on a different drive.

## Storage and conflict rules

- The [document codec](../../../studio/document.js) uses a checksummed JSON envelope, project UUID, revision UUID, parent revision, millisecond save time and stable media IDs. Known media records include SHA-256, byte size, modification time, geometry, rotation, duration and codec metadata when available. Clips, overlays and audio refer to IDs. Unrecognized extra fields are merged by ID on save. Unsupported schema versions, layer types or named filter presets are rejected.
- The [project store](../../../studio/projects.js) serializes writes through the [desktop bridge](../../../studio/main.js). It verifies a recovery snapshot and reads back a staged document before replacement. A tokenized sibling lock protects active writers. The file digest is checked again immediately before replacing a previous save. If the document changed externally, save a new copy. Reclaim a stale lock only after confirming the previous writer has stopped.
- New and recovered projects use one read/write limit of 32 MiB for the JSON document and 10,000 media entries. The document omits source media bytes. Imports still accept up to 200 files per selection. The timeline limits remain 200 clips, 800 layers, 999 markers and 24 hours.
- Readers validate the manifest before probing up to three sources at once. Identical files with the same extension share inspection results during open. Reopening and checking export sources can take time on large files. A missing item keeps its timeline position, and a missing source used by the edit blocks rendering. The next phase covers bulk relinking and background proxies.
- Snapshots protect against interrupted application writes on local storage. They cannot guarantee recovery after a damaged disk or sudden power loss. SHA-256 checks detect content changes and do not authenticate the person who supplied a project. Only open trusted projects.
