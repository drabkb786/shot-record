# Edit a two-camera recording in Studio Alpha 5

[Windows x64 test installer](https://github.com/drabkb786/shot-record/actions/runs/50102218030/artifacts/17139129065) · [Test results and checksums](TESTS.md) · [Record a take](../phase-04/README.md) · [Roadmap](../../../ROADMAP.md)

Sign in to GitHub and extract the ZIP. Run **NowayShot-Studio-2.0.0-alpha.5-Setup-x64.exe**. This unsigned development build updates the per-user installation. Keep a copy of older projects. Studio uses project version 3 when a timeline needs the new editing features. Earlier versions cannot open those projects.

![Studio with an active camera angle, a separate audio track and a marked section](Timeline.png)

## Cut the same section out of every track

1. Add your master video to **V1**. V1 sets the program duration. Drag a second video onto **V2** and audio onto **A1**. A take returned by the recorder can already have these tracks and measured offsets. If importing multiple videos into an empty project, Studio initially places them in sequence. Remove the extra V1 clip, then drag its media card to V2.
2. Align the sources before cutting. For a camera with matching sound, put the playhead over a normal-speed V1 clip. Select the camera and choose **Edit tools → Auto-sync to V1 audio**. Repeat for the audio track. Listen for echo and mute redundant sound.
3. To align by hand, find a cue such as a clap on V1. Keep the other track selected and click the ruler at that cue. In **Sync to playhead**, type the time of the same cue in the other file in seconds. Choose **Align source**. Both sync methods restore the available length of that layer. Media before timeline zero is trimmed.
4. Select the camera layer and choose **Full frame**. Use **Cut away** to reveal V1 from the playhead. On the dimmed piece, choose **Show angle** to return. Choose **Inset** for picture-in-picture. Use one continuous audio source so switching pictures does not change microphones.
5. Put the playhead at the start of the unwanted section and press `[`. Move to the end and press `]`. The mint strip shows the selected range. Choose **Edit tools → Ripple delete**. Studio removes that interval, updates the source offsets of the surviving pieces and moves later markers. A lock that blocks any part of the operation cancels the entire cut.
6. Use **Ctrl+Z** and **Ctrl+Y** to compare the edit. Save, reopen and set a fresh range. Choose **Export → Marked** for an MP4 with sound or a silent GIF. Choose **Full timeline** to keep everything. Render preview covers the full edit.

The test footage changes color at a known instant. The [verification report](TESTS.md) compares that frame with the first audible sample of a separate tone.

## Track controls

| Control | What it changes |
| --- | --- |
| V1 | The primary picture track. Clips close up automatically after a removal. Drag a clip to reorder it. |
| V2–V9 and A1–A9 | Independent picture and sound tracks. Use **Edit tools** to add a lane, then drag onto it or use **Move to**. Higher video track numbers appear in front. |
| T and FX | Titles, subtitles, local effects and adjustment layers. Drag an adjustment across a cut to grade both sides. |
| Padlock | Protects the track against edits, including changes caused by cuts on other tracks. |
| Eye and speaker | Hide picture and mute sound independently in preview and export. The player speaker affects monitoring only. |
| Snap | Attraction to clip edges, markers, range ends and the playhead while dragging. Hold Alt to bypass. |
| Ripple | Shifts other tracks when a V1 edit removes or inserts time. Off keeps independent layers at their original times. Marked ripple deletion always cuts across tracks. |

## Edit a selection

![Edit tools with a marked range and retiming controls](CutTools.png)

- **Split and trim.** Select a layer or a V1 clip. Use S to split and I or O to trim at the playhead. Drag either edge for a finer cut. Arrows step one frame. M adds or removes a marker. **Join next** reconnects adjacent pieces with matching attributes and continuous source time.
- **Group and nest.** Shift-click items. Ctrl+G groups them. **Compound** folds adjacent V1 clips into one block. Combine that block with a neighbor to nest sequences. **Open** exposes the children in place on the parent timeline. **Exit** closes one level. **Dissolve** removes the container and keeps the edits. Children share the project clock and export directly from the originals.
- **Move and reuse.** Drag a selection, duplicate with Ctrl+D, or delete it. **Copy attributes** and **Paste attributes** transfer compatible appearance and sound settings while retaining the destination media, timing, text and track.
- **J/L cuts.** Choose **Detach audio** on a forward 1× video. The original clip is muted. With Ripple off, trim the picture and sound separately. Extend incoming audio before its picture for a J cut. Let outgoing audio continue after its picture for an L cut. Source handles must be available.
- **Motion.** Choose a speed between 0.25× and 4×. A speed ramp creates 2–24 independently editable steps and clears fades on the new pieces. **Insert hold** adds a silent still at the playhead for 0.1–60 seconds. **Reverse** also reverses the attached sound. **Stabilize** applies a motion correction filter with mirrored edges. Check both effects with **Render preview**.

## Working limits

- Automatic matching compares the first minute of each original file, checking offsets within 20 seconds in 10 ms steps. It needs at least a second of overlapping sound. Silence, repeated beats or weak matches can require manual alignment. One offset cannot correct clock drift over a long recording.
- V1 determines the output span. Extend V1 with another clip, still or hold to include later sound or overlays. Compound sequences are inline V1 edits. Their children share one canvas and frame rate.
- Leave room near transitions for a cut. Split points need 0.1 seconds on each side and at least 40 ms of source media. Some cuts require shortening a transition first. Timelines support 200 primary clips, 800 layers and 999 markers.
- Reverse buffers decoded frames. Studio limits the estimated total to 768 MiB. Shorten the reversed portions for large sources. The live monitor seeks backwards without reversed audio. Stabilization, audio processing and final color are best checked in a rendered preview.
- The marked export trims the assembled picture and sound. Long timelines still need all original files and processing before the output range.
