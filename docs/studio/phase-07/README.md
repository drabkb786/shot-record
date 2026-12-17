# Color grading in Studio 2.0 Alpha 7

[Windows x64 installer](https://github.com/drabkb786/shot-record/actions/runs/50116882686/artifacts/17145963501) · [Tests and checksums](TESTS.md) · [Roadmap](../../../ROADMAP.md)

Sign in to GitHub, extract the Actions archive and run `NowayShot-Studio-2.0.0-alpha.7-Setup-x64.exe`. The installer is unsigned and upgrades the current user's installation. GitHub Actions downloads expire. Save a separate copy of older projects. Projects containing grades require Alpha 7 or later.

## Try a six-second project

Download [Color-lab.zip](Color-lab.zip), extract the entire folder and open `Color-lab/project.nshot`. Keep the Media folder alongside it. The [sample export](Color-lab.mp4) is a silent 30 fps MP4. The illustration includes color bars and a grayscale ramp to make small changes easier to spot.

![Six frames from the project in reading order, from a reference image to a monochrome grade](Comparisons.png)

| Time | What to inspect |
| --- | --- |
| 0–1 s | Reference shot. Select it and pin a frame. |
| 1–2 s | The same scene with a cool cast. Try **Match shot** here. |
| 2–3 s | Saved match. Compare the neutral ramp against the first shot. |
| 3–4 s | A high-contrast look from the embedded Harbor-light LUT. |
| 4–5 s | Warm highlights, a soft vignette and fine grain. |
| 5–6 s | A monochrome print with darker corners. |

The Looks folder includes three editable `.nlook` files and one `.cube` LUT. The project also contains its own copy of the LUT.

## Grade a clip

1. Select one unlocked video, image, picture-in-picture clip or adjustment layer. Open **Color grading** in the inspector or Effects. Choose an adjustment layer to grade a section of the combined picture.
2. Scrub to a representative frame. Use **Before**, **After** or **Split**. Drag the divider across the picture to inspect a boundary. In Split, the scopes describe the full graded frame.
3. Open **Light**. Use **Pick gray** on a neutral midtone or try **Auto correct**. Set temperature and tint, then adjust exposure, contrast, highlights, shadows, whites, blacks, saturation and vibrance. Type into the number fields for precise values.
4. Use **Look mix** to blend the entire correction with the original. **Apply** records a single undoable change. **Cancel** or Escape discards the draft. Reopen a graded item and choose **Remove grade** to clear it.

The monitor shows the selected image at the grading stage. A keyed overlay is measured after background removal and before its motion transform. Check the main timeline for the final composition. Vignette and grain are available on individual clips and picture-in-picture layers.

## Match two shots

Open the reference clip, find a well-lit frame and choose **Pin frame**. Leave the panel, open the second clip and choose **Match shot**. Compare against **Reference**, then inspect nearby frames. Pinning keeps the displayed grade in memory for the current project. Applying a match stores the correction with the destination clip.

Matching aligns the average and spread of each RGB channel in the two selected frames. It works best when both images have similar subjects and framing. Auto correct uses the 1st and 99th luminance percentiles and a bounded color balance. Match shot, Pick gray and Auto correct replace the same initial balance. The manual controls remain editable.

![Windows grading workspace with a comparison wipe and four wheels](Grading.png)

## Shape the look

- **Wheels** — Drag Lift for shadows, Gamma for midtones, Gain for highlights and Offset for the full picture. The Y slider controls brightness in that range.
- **Curves** — Edit Master or one RGB channel. Click to add a point and drag it. Select an interior point and choose **Delete point** to remove it. Each curve supports 18 points including its endpoints.
- **HSL** — Adjust hue, saturation and lightness in eight overlapping color ranges. **Skin** targets a narrower range of warm colors. Wood, sand and similarly colored clothing can also change.
- **Looks** — Choose one of ten presets to replace the draft. Import a LUT to add it after your other color controls. Adjust **LUT mix** to change only the strength of the imported table.

![Blue channel curve and the effect of a control point on the graded frame](Curves.png)

## Read the scopes

![Histogram, RGB parade and vectorscope on a graded test frame](Scopes.png)

| Scope | How to read it |
| --- | --- |
| Histogram | Black is on the left, white on the right. The three channels and luminance use logarithmic counts to keep small peaks visible. |
| RGB parade | Red, green and blue appear side by side. Each trace preserves horizontal position. Higher pixels are brighter. |
| Vectorscope | The center represents neutral colors. Distance from the center represents chroma. The diagonal is a visual guide for warm hues. |

The readout shows the mean of each channel from 0 to 255. Black and White report the percentage of pixels with at least one channel at 0 or 255. Pixels below half opacity are excluded. Use **Before** and **After** to see the change in those readings.

The [small-screen capture](GradeLaptop.png) shows the same controls at a 1024 × 640 window size.

## Reuse and export

**Save .nlook** stores the controls, match, embedded LUT, vignette and grain. **Export .cube** bakes only the color transformation into a 33-point 3D LUT. Loading an exported cube on top of the same active grade applies the transform twice. Start with a reset draft and choose a new filename when saving.

Studio accepts one RGB 3D table per `.cube` file, 2–65 points per axis, up to 20 MiB. Tables above 33 points are resampled. Embedded LUTs share a 20 MiB project budget. Use an adjustment layer for a common look across many cuts.

This version grades 8-bit SDR display values. HDR mastering, camera-specific log conversion and calibrated broadcast scopes are outside its scope. The live monitor can use proxies. Export uses originals and can need extra temporary disk space for animated overlays, vignette and grain. Check a short marked range before a long export.
