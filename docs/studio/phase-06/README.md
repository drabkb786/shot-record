# Motion, masks and compositing

[Windows x64 Alpha 6 installer](https://github.com/drabkb786/shot-record/actions/runs/50107589122/artifacts/17142425197) · [Windows test results and checksums](TESTS.md) · [Roadmap](../../../ROADMAP.md)

Sign in to GitHub, extract the installer ZIP and run `NowayShot-Studio-2.0.0-alpha.6-Setup-x64.exe`. This unsigned test build upgrades the current user's installation. GitHub Actions downloads expire. Keep a separate copy of older projects. Motion settings use project version 4 and require Alpha 6 or later.

## Try the four-second project

Download [Motion-lab.zip](Motion-lab.zip), extract the entire folder and open `Motion-lab/project.nshot`. Keep the Media folder beside the project. The [rendered example](Motion-lab.mp4) shows the result at 30 fps. The foreground is an original synthetic test clip with fine edges and colored strips beside the face.

| Time | What to try |
| --- | --- |
| 0–1 s | Select the upper copy on V3. Scrub the linear mask across the frame to reveal the keyed copy on V2. |
| 1–2 s | Select the presenter on V2. Change the curve and see how the zoom and rotation accelerate. |
| 2–3 s | Open the ellipse mask. Step through the keys created by tracking the moving face. |
| 3–4 s | Open **Pins**. Drag a corner and see how the presenter changes perspective as the frame straightens. |

## Animate a shot

Select one visible, unlocked clip, picture-in-picture layer, title, caption or solid cover. Open **Motion & keying** in the inspector or Effects.

1. Start at the first frame. Use **Transform** to set position, scale, rotation, tilt, depth and opacity. Drag the picture to pan.
2. Move the time slider forward. Change a value to create a key at this time. **Add key** holds the current pose at a chosen point before a later change.
3. Select the first key of the interval. Choose **Smooth**, **Accelerate** or **Decelerate**, or drag the two Bézier handles to shape a custom curve. **Hold** makes an instant change at the next key.
4. Scrub, play or step one frame at a time. The diamonds jump to individual keys. Adjust **Motion blur** for movement between poses.
5. Choose **Apply** to make one undoable edit. **Cancel** discards the draft. Reopen the editor and use **Remove motion** to clear the effect.

![Transform and easing controls halfway between two saved poses](Motion.png)

## Replace a green or blue background

Put the new background on V1 and add the presenter as picture-in-picture above it. Select the upper clip, then open **Motion & keying → Key**.

- Choose **Green screen** or **Blue screen**. For another color, use **Pick from source** and click a clean patch of the backdrop.
- Increase **Tolerance** until the backdrop disappears. Use **Softness** to ease the boundary. Switch between **Source** and **Composite** to check skin, clothing and fine details.
- Use **Spill removal** for reflected backdrop color. Inspect several frames before increasing **Choke** or **Smooth**. Excessive cleanup can erase hair or thin objects.

![Keyed presenter over a new background in the installed Windows app](Chroma.png)

**Matte** shows opaque areas in white, transparent areas in black and partial coverage in gray. Inspect the gaps between fine edges. Lower tolerance or choke if details vanish.

![Matte view showing the retained fine edges and test strips](Matte.png)

## Mask a subject or replace a screen

Under **Mask**, choose Ellipse, Rectangle, Diamond or Linear. Switch to **Source** and drag out the bounds. Change the center, size, angle or feather at another time to animate the mask. Use **Invert mask** to keep the outside.

For a screen replacement, add the insert as a picture-in-picture layer above the original shot. Open **Pins** and drag the four corners onto the screen. Keep the corners in order and the outline convex. If the screen moves, adjust the corners again on later frames. The point tracker does not automatically solve all four corners.

For overlays, try **Screen** to blend a bright element against a dark background, **Multiply** to darken or **Difference** to check alignment. Normal, Overlay, Darken and Lighten are also available.

## Follow a moving subject

Open **Track** on a forward-playing video. Pick **Face** for an oval target or **Object** for a rectangle. Drag around a recognizable area with texture and include its outline. **Follow mask** moves a cutout. **Keep centered** pans the picture, so zoom in if the edges become visible.

![A manually selected tracking target on a synthetic source](Tracking.png)

Use **Track forward** for up to 30 seconds at a time. Review the keys before applying. If the subject turns, disappears or crosses a similar object, correct the selection and continue from a reliable frame. Tracking matches the selected image patch locally. You choose the subject yourself. Reverse playback, holds and stabilized clips are excluded from tracking.

## Performance

The monitor is limited to 540p for motion preview. Export uses the target dimensions and temporary lossless frames. High-resolution shots with long animations can need substantial free space and CPU time. Try a marked range first. Motion blur samples five poses and applies to animated movement. It does not reconstruct movement within the source video. A single item can contain up to 2,400 keys, with a project limit of 12,000.
