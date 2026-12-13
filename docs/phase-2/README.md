# Noway Shot for Windows · 0.2.0

These are the original Phase 2 notes. See the [current recording and editing guide](../phase-3/README.md) for area capture, device selection and recovery.

[Roadmap](../../README.md) · [Upstream versions](../phase-1/sources.lock.json) · [Notices](../../NOTICE.txt) · [Windows builds](https://github.com/drabkb786/shot-record/actions/workflows/windows.yml)

## First recording

1. Start NowayShot.exe. Select **Full screen** and choose a monitor, or select **Window** and choose an open window. Restore minimized windows before refreshing.
2. Choose 15, 30 or 60 fps. Start with 30. Enable the microphone for narration or PC audio for system playback. Both start off. PC audio includes sounds from other apps even when recording a single window.
3. Check the folder. Press **Start recording** or Ctrl+Shift+F9. Wait for the recording indicator, then minimize Noway Shot if you want the controls out of the way. Keep the target window open.
4. Use Ctrl+Shift+F10 to pause or resume. Stop with Ctrl+Shift+F9 or the on-screen button. If a shortcut is taken, the app reports it under the button.
5. Wait for **Saved**, then select **Play** to use the Windows default player. **Folder** opens the current destination. Files default to Videos → Noway Shot.

For a single window, the recorder checks the selected window and process. If the selected window is unavailable, refresh the list. For a full monitor it checks the selected display bounds. The app keeps the Windows capture border setting at its normal system default.

## Storage and audio

The recorder writes a uniquely named partial MP4. When the engine confirms finalization, a second process decodes up to the first three frames with Windows Media Foundation before the file gets its final name. An unfinished file may survive an interruption. Copy it to a safe place before experimenting with repair. The current app has no automated repair tool.

Below 2 GiB free, the app warns before recording. Below 200 MiB, it blocks the start or requests a stop during the periodic disk check. A sudden disk failure can still damage a take. Mic and PC sound use the Windows default devices and are mixed when both are enabled. The cursor toggle requires support from the selected Windows capture backend.

Noway Shot keeps the selected folder and a hash-checked copy of its embedded capture engine under the user's local application data directory. Recordings stay in the destination you choose. The Windows client has no telemetry, account sign-in or network uploader.

## Source provenance

| Imported component | Local destination | Changes |
| --- | --- | --- |
| [OpenScreen Windows helper](https://github.com/getopenscreen/openscreen/tree/211cfab73c777d37fb39f1400e1170b10bd1cb71/electron/native/wgc-capture) | [engine/windows](../../engine/windows) | Selected C++ sources and four tests. Retained the native process interface with a separate Unicode output path, selected-source checks and a new video decoder check. Excluded the separate cursor sampler, updater and publishing configuration. |
| [Capturia disk-space policy](https://github.com/MinhOmega/Capturia/blob/8204e3e3cbe302eb8ece972ed1a01027aa99dc6f/src/lib/recordingDiskSpace.ts) | [Storage in Recorder.cs](../../app/Windows/Recorder.cs) | C# adaptation of the disk thresholds and unknown-space behavior. Applied before and during recording. |

The WPF interface, process management, source picker, hotkeys, checks and packaging belong to this project. The imported C++ engine retains the original options for webcam processing, but the app does not enable or expose webcam recording in this build. The current AGPL Recordly source and Screen Beaver voiceover package are excluded. Retain the credits for earlier MIT helper contributions in the bundled notices.

## Build locally

Use a Windows x64 machine with Visual Studio 2022 C++ desktop tools, a Windows 11 SDK, CMake, a recent .NET SDK with the .NET Framework 4.8 targeting pack and Inno Setup 6. Run in PowerShell from the repository root.

```powershell
cmake -S engine/windows -B build/native -A x64
cmake --build build/native --config Release --parallel 4
ctest --test-dir build/native -C Release --output-on-failure
./tools/windows/Package.ps1
./tests/Windows/bin/Release/net48/NowayShot.Tests.exe
```

The package directory is build/package. The current integration test opens an animated window, captures it and also tests a small area of the primary desktop. Use an interactive, clean test desktop with no private content. The test writes a generated window clip to build/Sample.mp4. The optional UI test uses that file and saves screenshots to the package folder.

```powershell
./tests/Windows/bin/Release/net48/NowayShot.Tests.exe build/Sample.mp4
```

## Windows verification · 13 December 2026

[Run 49103091318](https://github.com/drabkb786/shot-record/actions/runs/49103091318) passed on a Windows Server 2022 runner from [commit 692e7e2](https://github.com/drabkb786/shot-record/commit/692e7e2b8ae421f5213c4c6f237b486e2597e7b3).

| Check | Result |
| --- | --- |
| Native tests | Camera format selection, black-frame detection, frame timing and preview conversion passed. |
| App launch | The packaged Windows executable opened a window titled Noway Shot. |
| Per-user setup | Silent install produced the same app binary as the portable build. Uninstall removed it. |
| Paused take at 30 fps | The test recorded its own moving window, paused, resumed and stopped. All 79 video frames decoded at 656 × 400, spanning 2,667 ms. |
| Second take at 15 fps | Stop worked as the first command. All 22 video frames decoded at 656 × 400, spanning 1,401 ms. |
| Distribution | The downloaded archive matched GitHub's SHA-256 digest. Both executables matched the enclosed checksums. |

The recording checks used a test window with audio disabled. Physical microphone and system playback, full-monitor capture, the user's default media player, 60 fps performance and real Windows 10/11 PCs still need device testing. The tests cover decoding and timestamps. They do not rate image quality or prove audio synchronization.
