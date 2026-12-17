# Phase 04 · Advanced screen recording

[Roadmap](../../../ROADMAP.md) · [Measurements and known limits](TESTS.md) · [Media library](../phase-03/README.md) · [Project safety](../phase-02/README.md)

**[Download Studio 2.0 Alpha 4 for Windows x64](https://github.com/drabkb786/shot-record/actions/runs/50011572095/artifacts/17095378194)**

Sign in to GitHub and extract the Actions ZIP before it expires. Close Studio and run `NowayShot-Studio-2.0.0-alpha.4-Setup-x64.exe`. The unsigned test installer upgrades the per-user installation. Back up existing projects. The public 1.0 beta cannot read Studio 2.0 project saves.

## Record a tutorial or game

![Windows recorder, source controls and recording options](NowayShot.png)

1. Open **Record screen** in Studio. Choose **Screen**, **Window**, **Game** or **Area**. For an area, select its display, then draw the rectangle. Game mode requires a visible windowed or borderless game and selects 60 fps with a 30-second replay buffer. A game using exclusive fullscreen or protected output may show no picture. The recorder uses Windows window capture and does not inject into games.
2. Select 15, 30, 60 or 120 fps. The recorder uses the source dimensions, subject to H.264 and encoder limits. A 4K screen can target 4K at 60 fps. At 120 fps large sources can be scaled down. The installed editor supports timeline output up to 60 fps. Keep the original MP4 when the higher capture cadence matters.
3. Select microphone, PC audio or webcam only when wanted. **Test setup** records eight seconds from the primary source. Check frame cadence, sound and camera activity before a long take. Test the second source in a short normal recording as well.
4. Open **Recording options** to configure an extra display or window, replay, a timer, profiles and live overlays. The second source has its own MP4. If either source disappears the recorder ends the session. Check the selected sources and keep their windows visible and stable.
5. Press **Start recording**. **Pause** suspends the active timer. Stop and let verification finish. A recording started from Studio returns to the timeline. A standalone recorder keeps the files in the selected folder.

## Profiles and timing

![Recording options in the Windows build](RecordingOptions.png)

Use Tutorial, Gameplay, Low resource or Presentation as a starting point. Save a custom `.nprofile` anywhere. A profile stores frame rate, replay length, stop and split settings, floating controls, audio separation and camera background mode. It excludes device activation, source choices, schedules and pointer or keyboard permissions. Loading a profile leaves the current session’s permissions alone.

- **Schedule start** takes a local date and 24-hour time. Apply settings and press **Arm schedule**. Keep the recorder open, the computer awake and the source available. A scheduled session starts at the chosen time without an extra countdown. Cancel before the start to disarm it. A missed start of more than three seconds is skipped.
- **Stop after** counts active recording time, up to 24 hours. The timer checks every 200 ms, so short takes may run slightly long. Set `0:00:00` for a manual stop.
- **Split every** creates numbered video parts from the verified main take after stopping. Zero disables splitting. Windows re-encodes the parts. A final remainder of 250 ms or less stays in the preceding part. Cancel splitting to keep the master and completed parts. The camera, second video and audio files remain continuous.
- **Storage** warns below 2 GiB, refuses a new recording below 200 MiB and rechecks free space approximately once per second while recording. Automatic parts require at least 2 GiB free before each part. Leave room for temporary files. If free space cannot be queried, these limits cannot protect the take. **Recover** can restore complete fragments from an interrupted `.partial.mp4`.

## Live controls

Drag the clock to move the floating strip. Windows is asked to exclude the strip from capture. Move it outside the source if it remains visible. Global shortcuts can conflict with other programs.

| Shortcut | Action |
| --- | --- |
| Ctrl + Shift + F8 | Save a replay when buffering is enabled |
| Ctrl + Shift + F9 | Start or stop a take, or cancel a countdown |
| Ctrl + Shift + F10 | Pause or resume |
| Ctrl + Shift + F11 | Mute or restore an enabled microphone |
| Ctrl + Shift + F12 | Mute or restore enabled PC sound |

The optional memory buffer retains up to 5, 15 or 30 seconds during an active recording. Replay files use the primary screen with its live effects and mixed sound when available. They fit 640 × 360 in landscape or 360 × 640 in portrait at up to 12 fps. One replay can be written at a time. The full recording continues independently. Separate camera or second-source files are excluded. Only an explicitly saved replay remains after the session.

Enable **Show clicks** to burn click rings into the main recording. Use **Ink** to trace a left-button drag, **Clear** to remove the strokes from subsequent frames, **Spot** to dim the area around the pointer and **2×** to magnify it. Mouse actions still reach the captured application. **Track cursor for auto zoom** separately saves pointer samples for later editing.

The optional shortcut display shows only Ctrl, Shift, Alt and the four arrow keys. It does not collect printable keys or save a typing log. Window overlays require that window to be in front and the pointer inside it. Keep private information off screen. Disable overlays when handling private input.

## Track files

The main MP4 carries the screen and audio mix. With separate audio enabled, each active input also produces a 16-bit stereo WAV. Mute keeps its time slot silent. A separate webcam creates another MP4. Corner mode supports green-screen removal or replacement with an indigo background. A real green backdrop and even lighting give the best result. Separate camera video keeps the original pixels.

Studio reads a `.take.json` report beside the screen video when returning from the recorder. It uses measured offsets to position camera, secondary video and sound. When every expected audio track loads, Studio mutes the main clip’s mix. If an audio track cannot be loaded, the original mix stays audible. Keep all files together and save the Studio project. For a move, use a [portable project](../phase-02/README.md).

## Scrolling screenshots

Select **Area** and draw a rectangle around just the scrolling content. Keep toolbars and fixed headers outside it. Click **Scroll shot → Capture area**, scroll down manually with at least 20% overlap and capture again. Wait for movement to settle. Ambiguous or unchanged images are rejected. **Save PNG** writes the combined screenshot to the recording folder. Each capture uses the visible pixels inside the rectangle. The combined image is limited to 30,000 pixels in height and 40 megapixels.
