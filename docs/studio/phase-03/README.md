# Phase 03 · Media engine and library

[Roadmap](../../../ROADMAP.md) · [Test results](TESTS.md) · [Projects and recovery](../phase-02/README.md)

**Studio 2.0.0 Alpha 3 for Windows x64** · [Download the test bundle](https://github.com/drabkb786/shot-record/actions/runs/50004727160/artifacts/17093171175)

Sign in to GitHub, extract the Actions ZIP and run `NowayShot-Studio-2.0.0-alpha.3-Setup-x64.exe`. The unsigned installer upgrades the per-user Studio installation. Close the editor and recorder first and back up important projects. The test bundle expires. The public 1.0 beta cannot open projects saved by Studio 2.0.

## Build a media library

![Installed Windows editor with the media library and proxy preview](Library.png)

1. Open **Media → Import** for a selection of up to 200 files. In an empty timeline, the first visual selection creates clips. The **folder** button imports a directory tree into project folders and leaves the timeline as it is.
2. Type a filename, folder, collection, codec or resolution into search. Try `interview 1920x1080`. All search words must match. Choose a filter or sort by name, file size or duration. The default view follows import order with offline items first. The panel displays 60 cards per page.
3. Click the star to mark a favorite. **Recent imports** lists the last 30 additions to this project. **Duplicates** shows all items that share a SHA-256 fingerprint across different paths. No file is removed automatically.
4. Click a file’s name or **•••** for details. Assign a project folder, tick several collections, or type a new group name. Click **Apply**. A file belongs to at most one project folder and can belong to several collections. The source stays on disk at its original location.
5. To organize a batch, first filter the results, then open **Library**. Choose **Folder** or **Collection**, enter a new or existing name and click **Add files**. This includes all matching pages. To rename or delete a group, select it in the filter before opening **Library**. Deleting a group keeps its contents in the bin.
6. **Ctrl+S** saves the organization with the project. Autosaves, versions, templates and portable packages also carry the library. Cache files and preferences stay on the current computer.

## Edit with proxies

![Media library dialog with folder tools, batch collections and proxy settings](MediaTools.png)

A proxy is a smaller video used during live playback. The playhead, trim points and final render use source times. Select **Proxy** beside Preview to switch to **Original** and compare, then switch back. The number shows how many bin items have a ready proxy. A clip with no ready proxy uses its original.

- Automatic proxy creation is enabled initially for videos with a long edge over 1,280 pixels or a codec outside H.264, VP8, VP9 and AV1. Change this in **Library**. The preference applies to future imports and project opens. Turning it on also checks the current bin.
- Choose **Build proxy** in a video’s details, or filter the bin and select **Library → Build for … videos**. The queue runs up to two jobs, including at most one video encode. **Library** shows active jobs, progress, retry and cancellation controls.
- The preview uses H.264 and optional AAC. The picture fits 640 × 360 in landscape or 360 × 640 in portrait, with even dimensions and a short keyframe interval. Original audio, video and pictures stay separate from the cache.
- **Render preview**, MP4 and GIF export check SHA-256 for the media used by the timeline. If the original is unavailable or changed, reconnect it before exporting. A cached proxy cannot be selected as the project’s original by the render path.
- Thumbnails and waveform peaks are generated after initial probing. Waveforms use 1,024 peak buckets and streamed mono audio. A source fingerprint and stream settings identify cache entries. A damaged entry is rebuilt on the next open. **Clear cache** removes generated files and starts rebuilding thumbnails and waveforms. Use **Build proxy** to request new video copies.

## Reconnect a moved folder

Open the project, choose **Relink offline** or **Library → Relink folder**, then select the new parent folder. Studio searches its subdirectories, shortlists by size and verifies file contents. Changed names can match. A different file with the expected name stays offline. Several identical references can point to the same verified copy while retaining their own IDs and labels.

Check the number reconnected and save the project. Use **Locate** individually for a beta source with no fingerprint. Import and relinking skip symbolic links, dot-prefixed entries and unfinished `.partial.mp4` recordings. A scan with more than 10,000 directories or 50,000 media candidates for relinking needs a smaller root. A project holds at most 10,000 entries within the existing 32 MiB manifest limit.

## Convert a copy or import an image sequence

| Starting material | Output |
| --- | --- |
| Video | H.264 MP4, including AAC if present |
| A video with audio or an audio file | WAV at 48 kHz, 16-bit PCM or AAC in M4A |
| An image or the first frame of a video | PNG or JPG |
| A numbered still sequence | H.264 MP4 at the selected 1–60 fps |

![Source details with metadata, format options and collections](Source.png)

For conversion, open the source details, choose a format, select **Convert copy** and give the output a new name. The new file appears in the bin. The timeline and original stay unchanged.

For a time-lapse or rendered frames, choose **Library → Image sequence**. Set the frame rate, select 2–10,000 images in one folder and name a new MP4. Use a single prefix and extension with consecutive frame numbers, such as `shot009.png` through `shot120.png`. Use consistent dimensions. Studio orders the frames numerically, rejects gaps and checks the resulting count and duration. The sequence must last at least 40 ms. The new video is a flattened copy. Keep the stills for later changes or transparency.

## Operating limits

Initial import still reads source bytes for verification and probes their streams. Large source folders can take time on slow disks. Preview jobs use CPU encoding. The cache under `MediaCache-v1` in Studio’s user-data directory uses a 2 GiB cleanup target for inactive entries. Active media may exceed that target. Completed cache entries are reusable. An interrupted encode restarts from its beginning.

The Windows build uses the existing bundled media tools and their supported codecs. A file extension alone does not guarantee decoding. The full interface redesign remains scheduled for Phase 13.
