# Effects and transitions in Studio 2.0 Alpha 8

[Windows x64 installer](https://github.com/drabkb786/shot-record/actions/runs/50230881149/artifacts/17198425557) · [Sample video](FX-lab.mp4) · [Editable project](FX-lab.zip) · [Test results and checksums](TESTS.md) · [Roadmap](../../../ROADMAP.md)

Select a video or picture on the timeline and open **Effects & transitions**. The left column shows animated preset cards, the center shows your project and the right column adjusts the selected effect. Choose **Apply** to save the edit or **Cancel** to leave the clip unchanged.

![Installed Studio showing two effects on the same shot](Effects.png)

## Try the sample

Download [FX-lab.zip](FX-lab.zip), extract the entire archive and open `FX-lab/project.nshot`. Keep the Media folder beside the project. Play the 5.2-second sequence, then select the second shot. Disable **Edge light** and compare the result. Switch to **Transitions**, choose **Cube** and change its direction. The [small MP4 preview](FX-lab.mp4) is silent. The source clips contain test tones and both are muted on the timeline.

| Shot begins | Effect stack | Incoming transition |
| ---: | --- | --- |
| 0.0 s | Sun leak + Dolly pulse | First shot |
| 0.8 s | Edge light + Embers | Cube |
| 1.6 s | Instant print + Dust reel | Page turn |
| 2.4 s | Fog + Rain | Ripple |
| 3.2 s | Photo wall + Prism flare | Film burn |
| 4.0 s | Halation + Laser grid | Pixel |

The Presets folder contains six effect stacks and five transitions. Select a clip and use **Load preset** to try any of them in another project.

## Build an effect stack

1. Choose a clip on V1 or a picture-in-picture layer. Search by name, filter by category or use a star to add a favorite. The star beside the search box filters the list to your favorites on this PC.
2. Pick a preset. Selecting a different preset replaces the highlighted step. Use **Add effect** to append a step. A clip holds up to six. Steps run left to right. Use the arrows to move the selected step.
3. Adjust intensity. Depending on the style, change speed, scale, tint or direction. Set **Start** in seconds relative to the clip. A duration of zero keeps the step active until the clip ends. For a fade at both ends, give it a duration. For example, start at 1 s, run for 2 s and set fade to 0.25 s.
4. Use **Play loop** or drag the preview slider. **Original** compares your draft with the project as it was when you opened the panel. **Disable** bypasses just the selected step. **Reset** restores its preset values.
5. Choose **Save preset** to write the full stack to a new `.nfx` file. Choose **Apply** to update the project. Undo and redo treat the entire panel edit as one change.

[View all 52 styles](Styles.webp). Each has five variations for a total of **260 presets** in 13 categories. The Music category uses the BPM that you enter, multiplied by speed. At 120 BPM and 1× speed the beat repeats every half second. Automatic beat detection belongs to Phase 09.

## Blend two shots

Select the **incoming** shot on V1. Open **Browse transitions** in the inspector or switch to the **Transitions** tab. Hover over a card to animate its example, then click it to preview your own two clips. **Use cut** removes the overlap.

![Installed Cube transition with both incoming and outgoing shots](Transition.png)

- Set the requested length between 0.15 and 3 seconds. The strip below the preview shows the actual overlap, limited to half the shorter shot. Two 1.2-second clips with a 0.6-second overlap make a 1.8-second edit.
- If either shot is shorter than 0.24 seconds, the timeline uses a cut. Lengthen the shot before applying a transition.
- Intensity blends the selected transition with a dissolve. At zero, the shots still overlap. Use **Timing curve** to shift how quickly the middle of the transition moves.
- Source audio crossfades during the same interval. Independent music and narration layers keep their timeline positions.
- Save a transition as its own `.nfx` file. Loading a transition preserves the shot's effect stack. Loading a stack preserves the transition.

[View all 18 transition families](Transitions.webp). Each has six variations for a total of **108 presets**. The previous simple transitions are still available in the inspector.

## Install, save and export

Sign in to GitHub, extract the [test archive](https://github.com/drabkb786/shot-record/actions/runs/50230881149/artifacts/17198425557) and run `NowayShot-Studio-2.0.0-alpha.8-Setup-x64.exe`. This unsigned, per-user installer upgrades the existing installation. Actions downloads expire. The public Beta 1 installer remains available separately.

Save a copy before editing an older project. Studio embeds the current settings in the project, so moving a saved project does not require separate `.nfx` files. Projects with these effects or transitions use document version 6 and require Alpha 8 or later.

If a paused frame is slow to load, the editor can fetch it directly through FFmpeg. The viewer uses a reduced preview resolution for larger projects. Use **Render preview** to check timing on a slower machine. Effects process pixels on the CPU and use temporary frames during export. Long clips, multiple stacked effects and high resolutions can take substantial time and disk space. Test a short marked range before starting a large export.
