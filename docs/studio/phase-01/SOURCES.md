# Source review and adoption decisions

[Phase report](README.md) · [Machine-readable pins and notice hashes](sources.lock.json) · [Verification instructions](TESTS.md)

Each entry links to the exact upstream revision and selected lines. A tracked entry counts a path to a Git blob. Shared code, generated files, binary assets and tests are included in the counts. Submodule pointers are listed separately in the lock. The review covers the linked paths and relevant notices. It does not imply a line-by-line review of the entire repositories or clearance for distribution.

## How to use the decisions

The current application already contains an attributed OpenScreen derivative and separately executed FFmpeg tools. Other projects below are design references or evaluation candidates. This review imports no additional upstream implementation, media, fonts, models or runtime binaries.

For future reuse, record upstream path and revision, changes, file-specific terms, dependency inventory and the notices and source to be delivered. Check the actual build and its components. See the [local notices](../../../NOTICE.txt), [FFmpeg licensing guidance](https://ffmpeg.org/legal.html), [Apache 2.0 conditions](https://www.apache.org/licenses/LICENSE-2.0) and the exact license files below.

| Area | Sources |
| --- | --- |
| Recording and capture | [OpenScreen](#openscreen) · [Capturia](#capturia) · [Glide](#glide) · [Screen Beaver](#beaver) · [Recordly](#recordly) · [OBS Studio](#obs) · [ShareX](#sharex) |
| Projects, proxies and editing | [Kdenlive](#kdenlive) · [Shotcut](#shotcut) · [OpenTimelineIO](#otio) · [MLT](#mlt) · [libopenshot](#openshot) |
| Rendering, effects and text | [FFmpeg](#ffmpeg) · [OpenColorIO](#ocio) · [frei0r](#frei0r) · [OpenCV](#opencv) · [libass](#ass) |
| Audio processing | [Audacity](#audacity) · [RNNoise](#rnnoise) · [libebur128](#ebur) · [Signalsmith Stretch](#stretch) |
| AI and hardware | [whisper.cpp](#whisper) · [Robust Video Matting](#matting) · [ONNX Runtime](#ort) · [Intel VPL](#vpl) |

## Recording and capture

<a id="openscreen"></a>

### 01 · OpenScreen

**Keep the existing capture fork.** Windows uses a free-threaded D3D frame pool. The editor builds smoothed cursor runs and caches a path for time-based sampling. Studio already embeds a Windows derivative. Replacing it wholesale would put area capture and recovery changes at risk.

**Studio decision.** Diff native updates independently. Evaluate one smoothed cursor path at presentation time in both preview and export. Seek backward across a sample gap and require the same coordinates with no artificial line through the gap.

**Terms reviewed.** MIT. Keep both original MIT credits, prior helper contributors and the existing local NOTICE. Audit extra components against the upstream notices before any import.

[getopenscreen/openscreen @ 211cfab73c77](https://github.com/getopenscreen/openscreen/tree/211cfab73c777d37fb39f1400e1170b10bd1cb71) · 2,358 tracked entries · [wgc_session.cpp L241–286](https://github.com/getopenscreen/openscreen/blob/211cfab73c777d37fb39f1400e1170b10bd1cb71/electron/native/wgc-capture/src/wgc_session.cpp#L241-L286) · [cursorPathSmoothing.ts L180–234](https://github.com/getopenscreen/openscreen/blob/211cfab73c777d37fb39f1400e1170b10bd1cb71/src/lib/cursor/cursorPathSmoothing.ts#L180-L234)

[LICENSE](https://github.com/getopenscreen/openscreen/blob/211cfab73c777d37fb39f1400e1170b10bd1cb71/LICENSE) · [THIRD-PARTY-NOTICES.md](https://github.com/getopenscreen/openscreen/blob/211cfab73c777d37fb39f1400e1170b10bd1cb71/THIRD-PARTY-NOTICES.md)

<a id="capturia"></a>

### 02 · Capturia

**Adapt the marker and queue design.** A recorded timestamp is resolved through the source asset, each matching clip and removed spans. The batch exporter reports completed, failed and skipped destinations separately. Studio currently stores markers as absolute seconds.

**Studio decision.** Offer source-linked and timeline-pinned markers. Duplicate a take, trim its first instance and retime its second. Check that surviving markers still point to the recorded click. Cancel output two of three and retain only the finished first file.

**Terms reviewed.** MIT plus inherited credits. Preserve Capturia and inherited OpenScreen MIT notices on any reuse. Check third-party entries separately. Shared lineage means the two applications are correlated evidence.

[MinhOmega/Capturia @ 8204e3e3cbe3](https://github.com/MinhOmega/Capturia/tree/8204e3e3cbe302eb8ece972ed1a01027aa99dc6f) · 1,493 tracked entries · [recordingMarkers.ts L91–127](https://github.com/MinhOmega/Capturia/blob/8204e3e3cbe302eb8ece972ed1a01027aa99dc6f/src/lib/ai-edition/timeline/recordingMarkers.ts#L91-L127) · [batchExport.ts L42–69](https://github.com/MinhOmega/Capturia/blob/8204e3e3cbe302eb8ece972ed1a01027aa99dc6f/src/lib/exporter/batchExport.ts#L42-L69)

[LICENSE](https://github.com/MinhOmega/Capturia/blob/8204e3e3cbe302eb8ece972ed1a01027aa99dc6f/LICENSE) · [THIRD-PARTY-NOTICES.md](https://github.com/MinhOmega/Capturia/blob/8204e3e3cbe302eb8ece972ed1a01027aa99dc6f/THIRD-PARTY-NOTICES.md)

<a id="glide"></a>

### 03 · Glide

**Adapt recovery and encoder qualification.** Recovery remuxes an interrupted fragment and probes the result even when the demuxer reports a trailing error. The encoder checker feeds synthetic frames to each candidate. This distinguishes an advertised encoder from one that can actually start.

**Studio decision.** Keep the original fragments immutable. Recover into a new path, decode first and last usable frames, inspect every requested audio stem and check duration. Probe the selected resolution as well as a small test, then retry on CPU on failure.

**Terms reviewed.** MIT or Apache-2.0. Document the chosen license for each imported file. For MIT retain copyright and permission. For Apache carry the license, applicable notices and change notices. Review the separate component list.

[madesh-ops/glide-recorder @ 225b6d88c794](https://github.com/madesh-ops/glide-recorder/tree/225b6d88c7940f1cf78a32cf366c487dc660442c) · 98 tracked entries · [recovery.rs L103–152](https://github.com/madesh-ops/glide-recorder/blob/225b6d88c7940f1cf78a32cf366c487dc660442c/crates/studio-engine/src/recovery.rs#L103-L152) · [media.rs L123–162](https://github.com/madesh-ops/glide-recorder/blob/225b6d88c7940f1cf78a32cf366c487dc660442c/crates/studio-core/src/media.rs#L123-L162)

[LICENSE-MIT](https://github.com/madesh-ops/glide-recorder/blob/225b6d88c7940f1cf78a32cf366c487dc660442c/LICENSE-MIT) · [LICENSE-APACHE](https://github.com/madesh-ops/glide-recorder/blob/225b6d88c7940f1cf78a32cf366c487dc660442c/LICENSE-APACHE) · [THIRD_PARTY_NOTICES.md](https://github.com/madesh-ops/glide-recorder/blob/225b6d88c7940f1cf78a32cf366c487dc660442c/THIRD_PARTY_NOTICES.md)

<a id="beaver"></a>

### 04 · Screen Beaver

**Adapt portrait framing and restrict shortcuts.** The shortcut classifier filters modifiers and ordinary typing but also permits a broad set of modified keys. The portrait transform compares source and stage aspect and limits zoom amplification.

**Studio decision.** Use explicit opt-in display of approved shortcut names only. Test with password fields, Urdu input and AltGr. Reframe a click near each edge into 9:16 without pushing the target off screen. Keep any manual position editable.

**Terms reviewed.** MIT. Retain MIT credit and permission for reused portions. The speech dependency flagged in the earlier review stays outside this selection. Check every added package independently.

[ScreenBeaver/ScreenBeaver @ 5a572db6740b](https://github.com/ScreenBeaver/ScreenBeaver/tree/5a572db6740bd979520ffc908cdd87cc70053f6d) · 301 tracked entries · [keystrokes.ts L14–38](https://github.com/ScreenBeaver/ScreenBeaver/blob/5a572db6740bd979520ffc908cdd87cc70053f6d/src/lib/studio/keystrokes.ts#L14-L38) · [motion.ts L448–465](https://github.com/ScreenBeaver/ScreenBeaver/blob/5a572db6740bd979520ffc908cdd87cc70053f6d/src/lib/studio/motion.ts#L448-L465)

[LICENSE](https://github.com/ScreenBeaver/ScreenBeaver/blob/5a572db6740bd979520ffc908cdd87cc70053f6d/LICENSE)

<a id="recordly"></a>

### 05 · Recordly

**Study behavior only.** Clip time mapping locates the owning clip by stable ID and maps the offset after reordering. Source redaction converts annotation geometry through the crop rectangle. Both are relevant when one source appears twice.

**Studio decision.** Specify independent tests for moving linked audio and covering sensitive pixels through crop, mirror and rotation. Test both copies of one clip. Implement the coordinate contract in Studio code.

**Terms reviewed.** AGPL-3.0. Respect AGPL, separate dependency notices and the trademark policy. Do not import its current application code or branding. Earlier credited helper contributions have a separate history.

[webadderallorg/Recordly @ a33e65775406](https://github.com/webadderallorg/Recordly/tree/a33e6577540665ae994259602fec8b7be3ded308) · 2,686 tracked entries · [clipSequence.ts L59–92](https://github.com/webadderallorg/Recordly/blob/a33e6577540665ae994259602fec8b7be3ded308/src/components/video-editor/clipSequence.ts#L59-L92) · [sourceRedaction.ts L21–40](https://github.com/webadderallorg/Recordly/blob/a33e6577540665ae994259602fec8b7be3ded308/src/lib/exporter/sourceRedaction.ts#L21-L40)

[LICENSE.md](https://github.com/webadderallorg/Recordly/blob/a33e6577540665ae994259602fec8b7be3ded308/LICENSE.md) · [THIRD_PARTY_NOTICES.md](https://github.com/webadderallorg/Recordly/blob/a33e6577540665ae994259602fec8b7be3ded308/THIRD_PARTY_NOTICES.md) · [TRADEMARKS.md](https://github.com/webadderallorg/Recordly/blob/a33e6577540665ae994259602fec8b7be3ded308/TRADEMARKS.md)

<a id="obs"></a>

### 06 · OBS Studio

**Study replay and keying behavior.** The replay muxer discards buffered packets up to a video keyframe and checks time and size limits. The chroma shader separates mask softness from spill suppression. That separation matters for green light reflected on skin or fabric.

**Studio decision.** Keep encoded packets in a bounded replay queue. Use the next decodable keyframe as a start, align audio and explicitly handle an oversized keyframe interval. Test saving during pause. Expose independent similarity, edge softness and spill controls.

**Terms reviewed.** GPL-2.0-or-later for muxer. Use as a behavioral reference. Muxer headers allow GPL v2 or later. Review the shader separately before any redistribution. Copying the application or shader is outside this selection.

[obsproject/obs-studio @ 107ddab658fb](https://github.com/obsproject/obs-studio/tree/107ddab658fb2728d852af9bf5882b6b9ce397c8) · 5,264 tracked entries · [obs-ffmpeg-mux.c L985–1056](https://github.com/obsproject/obs-studio/blob/107ddab658fb2728d852af9bf5882b6b9ce397c8/plugins/obs-ffmpeg/obs-ffmpeg-mux.c#L985-L1056) · [chroma_key_filter_v2.effect L68–98](https://github.com/obsproject/obs-studio/blob/107ddab658fb2728d852af9bf5882b6b9ce397c8/plugins/obs-filters/data/chroma_key_filter_v2.effect#L68-L98)

[COPYING](https://github.com/obsproject/obs-studio/blob/107ddab658fb2728d852af9bf5882b6b9ce397c8/COPYING) · [AUTHORS](https://github.com/obsproject/obs-studio/blob/107ddab658fb2728d852af9bf5882b6b9ce397c8/AUTHORS)

<a id="sharex"></a>

### 07 · ShareX

**Study scrolling capture only.** The stitcher excludes side strips, compares rows and keeps prior match information. A repeated row pattern or sticky footer can produce a superficially valid overlap.

**Studio decision.** Build a separate image workflow with a confidence check, a preview of every seam, duplicate-frame stop and memory cap. Test repeated table rows, fixed headers and an animated ad. Let the user correct or reject weak joins.

**Terms reviewed.** GPL-3.0 distribution. The repository ships GPLv3 and the reviewed manager header also mentions v2 or later. Keep the feature specification independent and use no bundled tools or assets.

[ShareX/ShareX @ 9a806cad31da](https://github.com/ShareX/ShareX/tree/9a806cad31da045b8d474f406a2ddc20280a86df) · 3,115 tracked entries · [ScrollingCaptureManager.cs L282–348](https://github.com/ShareX/ShareX/blob/9a806cad31da045b8d474f406a2ddc20280a86df/ShareX.ScreenCaptureLib/ScrollingCaptureManager.cs#L282-L348) · [ScrollingCaptureManager.cs L349–388](https://github.com/ShareX/ShareX/blob/9a806cad31da045b8d474f406a2ddc20280a86df/ShareX.ScreenCaptureLib/ScrollingCaptureManager.cs#L349-L388)

[LICENSE.txt](https://github.com/ShareX/ShareX/blob/9a806cad31da045b8d474f406a2ddc20280a86df/LICENSE.txt)

## Projects, proxies and editing

<a id="kdenlive"></a>

### 08 · Kdenlive

**Adopt recovery and relinking behavior.** The project manager looks for stale per-project autosaves and compares their age with the saved file. Document checking matches candidate files by hash. Archive collection tracks proxies separately.

**Studio decision.** Assign a project ID before the first save. Show recovery candidates with revision and date. Relink by verified identity and ask on ambiguity. Package originals by default. Test two different clips named take.mp4 and two interrupted untitled projects.

**Terms reviewed.** GPL-3.0-only or KDE accepted terms for reviewed files. Preserve each file’s SPDX choice if reconsidered. The reviewed KDE manager and checker specify GPL-3.0-only or a KDE-accepted license. Use this as design evidence only.

[KDE/kdenlive @ 006af0da0e63](https://github.com/KDE/kdenlive/tree/006af0da0e63618fe4de316fc2943d71745318c4) · 1,876 tracked entries · [projectmanager.cpp L772–817](https://github.com/KDE/kdenlive/blob/006af0da0e63618fe4de316fc2943d71745318c4/src/project/projectmanager.cpp#L772-L817) · [documentchecker.cpp L1384–1422](https://github.com/KDE/kdenlive/blob/006af0da0e63618fe4de316fc2943d71745318c4/src/doc/documentchecker.cpp#L1384-L1422) · [archivewidget.cpp L225–257](https://github.com/KDE/kdenlive/blob/006af0da0e63618fe4de316fc2943d71745318c4/src/project/dialogs/archivewidget.cpp#L225-L257)

[COPYING](https://github.com/KDE/kdenlive/blob/006af0da0e63618fe4de316fc2943d71745318c4/COPYING) · [AUTHORS](https://github.com/KDE/kdenlive/blob/006af0da0e63618fe4de316fc2943d71745318c4/AUTHORS)

<a id="shotcut"></a>

### 09 · Shotcut

**Adapt proxy identity and lifecycle.** The proxy manager keeps the original resource path, stages a pending proxy by hash and records the replacement relationship. The autosave helper derives a managed name from the file path.

**Studio decision.** Use durable asset IDs plus a content fingerprint, stream, rotation and proxy recipe version. Publish a proxy only after validation. Invalidate on an in-place replacement. Export from the master and warn when unavailable.

**Terms reviewed.** GPL-3.0-or-later for reviewed files. Treat the reviewed GPL-3.0-or-later implementation as reference material. Build cache handling independently. Do not adopt a path hash as proof of content identity.

[mltframework/shotcut @ 80b837b9abb1](https://github.com/mltframework/shotcut/tree/80b837b9abb1014cf6e3285a729970c535636280) · 3,331 tracked entries · [proxymanager.cpp L89–118](https://github.com/mltframework/shotcut/blob/80b837b9abb1014cf6e3285a729970c535636280/src/proxymanager.cpp#L89-L118) · [proxymanager.cpp L421–467](https://github.com/mltframework/shotcut/blob/80b837b9abb1014cf6e3285a729970c535636280/src/proxymanager.cpp#L421-L467) · [autosavefile.cpp L31–77](https://github.com/mltframework/shotcut/blob/80b837b9abb1014cf6e3285a729970c535636280/src/autosavefile.cpp#L31-L77)

[COPYING](https://github.com/mltframework/shotcut/blob/80b837b9abb1014cf6e3285a729970c535636280/COPYING)

<a id="otio"></a>

### 10 · OpenTimelineIO

**Adapt time semantics, defer interchange.** TimeRange includes its start and excludes its end. Track offsets account for overlapping children and a transition’s in-offset. These distinctions address a cut belonging to two clips and an overlap being counted twice.

**Studio decision.** Use integer positions with explicit rates, source ranges, sequence ranges and transition handles. Preserve native effect details in the project. Test a boundary exactly on a frame, a 30000/1001 sequence and insufficient handles before adding an OTIO adapter.

**Terms reviewed.** Apache-2.0. For code reuse retain Apache-2.0, applicable NOTICE and attribution, and mark modified files. No dependency is required to implement the time convention.

[AcademySoftwareFoundation/OpenTimelineIO @ 11fdd911576a](https://github.com/AcademySoftwareFoundation/OpenTimelineIO/tree/11fdd911576acefed6389cd72db0a6a8ca99f9a9) · 407 tracked entries · [timeRange.h L168–183](https://github.com/AcademySoftwareFoundation/OpenTimelineIO/blob/11fdd911576acefed6389cd72db0a6a8ca99f9a9/src/opentime/timeRange.h#L168-L183) · [track.cpp L65–92](https://github.com/AcademySoftwareFoundation/OpenTimelineIO/blob/11fdd911576acefed6389cd72db0a6a8ca99f9a9/src/opentimelineio/track.cpp#L65-L92)

[LICENSE.txt](https://github.com/AcademySoftwareFoundation/OpenTimelineIO/blob/11fdd911576acefed6389cd72db0a6a8ca99f9a9/LICENSE.txt) · [NOTICE.txt](https://github.com/AcademySoftwareFoundation/OpenTimelineIO/blob/11fdd911576acefed6389cd72db0a6a8ca99f9a9/NOTICE.txt)

<a id="mlt"></a>

### 11 · MLT

**Keep as a comparison engine.** Multitrack length follows the longest track. Frame retrieval evaluates track positions and visibility. Playlist splitting handles media boundaries. Studio’s current primary sequence alone determines duration.

**Studio decision.** Retain the current renderer for incremental work. Define explicit track order, gap, mute, solo, lock and end policies. Test a music tail past video and a muted but visible clip. Consider an MLT experiment only if the shared render plan becomes too expensive.

**Terms reviewed.** LGPL-2.1-or-later core, modules vary. The framework files specify LGPL-2.1-or-later. Optional modules can have different terms. Review module selection, source and relinking obligations before any linking or redistribution.

[mltframework/mlt @ 5bf1ea8e88d3](https://github.com/mltframework/mlt/tree/5bf1ea8e88d39583be32b6c65222c46a5f3c0f04) · 1,245 tracked entries · [mlt_multitrack.c L120–154](https://github.com/mltframework/mlt/blob/5bf1ea8e88d39583be32b6c65222c46a5f3c0f04/src/framework/mlt_multitrack.c#L120-L154) · [mlt_multitrack.c L563–607](https://github.com/mltframework/mlt/blob/5bf1ea8e88d39583be32b6c65222c46a5f3c0f04/src/framework/mlt_multitrack.c#L563-L607) · [mlt_playlist.c L1083–1128](https://github.com/mltframework/mlt/blob/5bf1ea8e88d39583be32b6c65222c46a5f3c0f04/src/framework/mlt_playlist.c#L1083-L1128)

[COPYING](https://github.com/mltframework/mlt/blob/5bf1ea8e88d39583be32b6c65222c46a5f3c0f04/COPYING) · [AUTHORS](https://github.com/mltframework/mlt/blob/5bf1ea8e88d39583be32b6c65222c46a5f3c0f04/AUTHORS)

<a id="openshot"></a>

### 12 · libopenshot

**Adapt the animation and timing math.** Bézier interpolation uses both handles to solve the curve for a target time. FrameMapper calculates the source audio samples assigned to an output frame. Naive rounding of each clip independently loses timing precision.

**Studio decision.** Evaluate an animation at absolute project time with deterministic seek results. Derive frame and sample counts from differences of cumulative boundaries. Compare easing at both ends and halfway, including after reverse seeks.

**Terms reviewed.** LGPL-3.0-or-later for reviewed files. Reviewed code is LGPL-3.0-or-later. Prefer an original implementation of the math. A library integration would require a separate distribution and replacement review.

[OpenShot/libopenshot @ 714dac60dd02](https://github.com/OpenShot/libopenshot/tree/714dac60dd02a1c384867b5c0675753f717b6c67) · 523 tracked entries · [KeyFrame.cpp L34–98](https://github.com/OpenShot/libopenshot/blob/714dac60dd02a1c384867b5c0675753f717b6c67/src/KeyFrame.cpp#L34-L98) · [FrameMapper.cpp L268–329](https://github.com/OpenShot/libopenshot/blob/714dac60dd02a1c384867b5c0675753f717b6c67/src/FrameMapper.cpp#L268-L329)

[COPYING](https://github.com/OpenShot/libopenshot/blob/714dac60dd02a1c384867b5c0675753f717b6c67/COPYING) · [AUTHORS](https://github.com/OpenShot/libopenshot/blob/714dac60dd02a1c384867b5c0675753f717b6c67/AUTHORS)

## Rendering, effects and text

<a id="ffmpeg"></a>

### 13 · FFmpeg

**Retain the verified CLI and extend it selectively.** Chroma keying computes a neighborhood chroma distance and maps similarity and blend to alpha. The equalizer computes biquad coefficients. The crossfade filter checks matching time bases and constant frame rates. These are three different requirements for one editor.

**Studio decision.** Compile a structured render plan to explicit filter graphs. Start with the proven key and EQ paths. Normalize frame rates before transitions. Add dedicated tests for cuts, long paths, alpha order and gain. Gate extra codecs on the actual packaged build.

**Terms reviewed.** LGPL base, GPL build with x264. The shipped build enables GPL and x264. Keep corresponding source, build commands and notices for the exact binary, x264 and zlib. Recheck each build configuration, external library and codec distribution separately.

[FFmpeg/FFmpeg @ b591b1fc0f69](https://github.com/FFmpeg/FFmpeg/tree/b591b1fc0f69af869a2462963b96ef8aeeb456b6) · 10,144 tracked entries · [vf_chromakey.c L45–74](https://github.com/FFmpeg/FFmpeg/blob/b591b1fc0f69af869a2462963b96ef8aeeb456b6/libavfilter/vf_chromakey.c#L45-L74) · [af_biquads.c L837–859](https://github.com/FFmpeg/FFmpeg/blob/b591b1fc0f69af869a2462963b96ef8aeeb456b6/libavfilter/af_biquads.c#L837-L859) · [vf_xfade.c L2059–2096](https://github.com/FFmpeg/FFmpeg/blob/b591b1fc0f69af869a2462963b96ef8aeeb456b6/libavfilter/vf_xfade.c#L2059-L2096)

[LICENSE.md](https://github.com/FFmpeg/FFmpeg/blob/b591b1fc0f69af869a2462963b96ef8aeeb456b6/LICENSE.md) · [COPYING.GPLv2](https://github.com/FFmpeg/FFmpeg/blob/b591b1fc0f69af869a2462963b96ef8aeeb456b6/COPYING.GPLv2) · [COPYING.LGPLv2.1](https://github.com/FFmpeg/FFmpeg/blob/b591b1fc0f69af869a2462963b96ef8aeeb456b6/COPYING.LGPLv2.1)

<a id="ocio"></a>

### 14 · OpenColorIO

**Use as a color reference before adding a runtime.** The Cube reader verifies the number of 3D LUT entries and applies domain information. Processor exposes CPU and GPU variants of a transform. A LUT filename alone does not define the expected color input.

**Studio decision.** Begin with explicit SDR input and output spaces plus a validated Cube subset. Compare a gray ramp, color chart and non-default domain in rendered and live output. Evaluate OCIO deployment when multiple managed color spaces are needed.

**Terms reviewed.** BSD-3-Clause. Retain BSD copyright, conditions, disclaimer and non-endorsement terms. Review THIRD-PARTY and the rights to each config and LUT separately.

[AcademySoftwareFoundation/OpenColorIO @ 056325d88424](https://github.com/AcademySoftwareFoundation/OpenColorIO/tree/056325d88424627381572baa039c297ec9411de3) · 1,666 tracked entries · [FileFormatIridasCube.cpp L425–453](https://github.com/AcademySoftwareFoundation/OpenColorIO/blob/056325d88424627381572baa039c297ec9411de3/src/OpenColorIO/fileformats/FileFormatIridasCube.cpp#L425-L453) · [FileFormatIridasCube.cpp L542–563](https://github.com/AcademySoftwareFoundation/OpenColorIO/blob/056325d88424627381572baa039c297ec9411de3/src/OpenColorIO/fileformats/FileFormatIridasCube.cpp#L542-L563) · [Processor.cpp L188–219](https://github.com/AcademySoftwareFoundation/OpenColorIO/blob/056325d88424627381572baa039c297ec9411de3/src/OpenColorIO/Processor.cpp#L188-L219)

[LICENSE](https://github.com/AcademySoftwareFoundation/OpenColorIO/blob/056325d88424627381572baa039c297ec9411de3/LICENSE) · [THIRD-PARTY.md](https://github.com/AcademySoftwareFoundation/OpenColorIO/blob/056325d88424627381572baa039c297ec9411de3/THIRD-PARTY.md)

<a id="frei0r"></a>

### 15 · frei0r

**Adapt the effect description model.** The interface distinguishes sources, filters and mixers. The alpha filter grows and shrinks a matte through neighborhood operations. One operator may support multiple presets and different inputs.

**Studio decision.** Define a versioned internal preset schema with operator, input count, units, parameter bounds and defaults. Start with built-in filters. Test edges, alpha order and the first and last frame, and count unique operators separately from preset variants.

**Terms reviewed.** GPL-2.0-or-later for alpha filter. Keep GPL alpha filter code out of the planned implementation. Check each plugin and its dependencies separately before distributing any binary. A shared interface does not settle plugin rights.

[dyne/frei0r @ ae2957025c23](https://github.com/dyne/frei0r/tree/ae2957025c235481fe251ed7e4c1414d180bbfa0) · 610 tracked entries · [frei0r.h L303–342](https://github.com/dyne/frei0r/blob/ae2957025c235481fe251ed7e4c1414d180bbfa0/include/frei0r.h#L303-L342) · [alpha0ps_alpha0ps.c L219–281](https://github.com/dyne/frei0r/blob/ae2957025c235481fe251ed7e4c1414d180bbfa0/src/filter/alpha0ps/alpha0ps_alpha0ps.c#L219-L281)

[COPYING](https://github.com/dyne/frei0r/blob/ae2957025c235481fe251ed7e4c1414d180bbfa0/COPYING) · [AUTHORS.md](https://github.com/dyne/frei0r/blob/ae2957025c235481fe251ed7e4c1414d180bbfa0/AUTHORS.md)

<a id="opencv"></a>

### 16 · OpenCV

**Evaluate an optional tracking worker.** Pyramidal Lucas–Kanade tracks can be rejected for insufficient local structure. The planar tracking example estimates homography with RANSAC and checks inliers. A tracker can legitimately lose its target.

**Studio decision.** Store editable tracks in source coordinates. Reduce analysis resolution and map results back once. Stop and flag low confidence when a target is occluded. For privacy covers, keep a conservative cover until a human confirms the gap. Test a blank wall and a camera cut.

**Terms reviewed.** Apache-2.0 with file-specific credits. Review Apache-2.0, COPYRIGHT, the Intel notice in the optical-flow file and third-party builds. Preserve notices and document changes. No model rights are implied.

[opencv/opencv @ 96c6e045db12](https://github.com/opencv/opencv/tree/96c6e045db12e19df5d92cac33de7bee18a17667) · 7,506 tracked entries · [lkpyramid.cpp L516–541](https://github.com/opencv/opencv/blob/96c6e045db12e19df5d92cac33de7bee18a17667/modules/video/src/lkpyramid.cpp#L516-L541) · [planar_tracking.cpp L84–135](https://github.com/opencv/opencv/blob/96c6e045db12e19df5d92cac33de7bee18a17667/samples/cpp/tutorial_code/features/AKAZE_tracking/planar_tracking.cpp#L84-L135)

[LICENSE](https://github.com/opencv/opencv/blob/96c6e045db12e19df5d92cac33de7bee18a17667/LICENSE) · [COPYRIGHT](https://github.com/opencv/opencv/blob/96c6e045db12e19df5d92cac33de7bee18a17667/COPYRIGHT)

<a id="ass"></a>

### 17 · libass

**Prototype a single subtitle renderer.** FriBidi resolves paragraph ordering, HarfBuzz shapes glyph runs and libass renders events at a timestamp. A successful SRT text round trip alone says nothing about joined Urdu glyphs.

**Studio decision.** Use one shaping path for preview and export, with an explicit font fallback chain and bounded cache. Compare Urdu with digits, mixed English, diacritics, missing fonts, karaoke timing and line wrapping at two resolutions. The existing binary lacks the ASS filter.

**Terms reviewed.** ISC plus file notices. Preserve ISC attribution and permission plus per-file notices. Inventory FreeType, FriBidi, HarfBuzz and each font before shipment. Treat font embedding as a separate decision.

[libass/libass @ e8d515ae1b70](https://github.com/libass/libass/tree/e8d515ae1b7021fa2c888daec730b7a90bd6f276) · 136 tracked entries · [ass_shaper.c L713–743](https://github.com/libass/libass/blob/e8d515ae1b7021fa2c888daec730b7a90bd6f276/libass/ass_shaper.c#L713-L743) · [ass_shaper.c L980–1026](https://github.com/libass/libass/blob/e8d515ae1b7021fa2c888daec730b7a90bd6f276/libass/ass_shaper.c#L980-L1026) · [ass_render.c L3373–3425](https://github.com/libass/libass/blob/e8d515ae1b7021fa2c888daec730b7a90bd6f276/libass/ass_render.c#L3373-L3425)

[COPYING](https://github.com/libass/libass/blob/e8d515ae1b7021fa2c888daec730b7a90bd6f276/COPYING)

## Audio processing

<a id="audacity"></a>

### 18 · Audacity

**Compare recovery design and EQ behavior.** The AU3 project I/O path checks autosave data alongside the saved project in its database. Its equalization filter applies a frequency response using forward and inverse real FFTs. Filter latency and recovery are separate engineering problems.

**Studio decision.** Keep portable JSON for Studio projects initially. Test a separate revision journal before considering an embedded project database. Prefer biquads for live EQ, then compare FIR by response, latency and ringing on an impulse.

**Terms reviewed.** GPL-3.0 application, mixed files. The application license is GPLv3 with per-file exceptions. Study the selected AU3 code independently. Do not copy the effect or database layer into Studio.

[audacity/audacity @ 9467df710a1d](https://github.com/audacity/audacity/tree/9467df710a1d880dd5afd3e382ca0f404ddf868c) · 5,529 tracked entries · [ProjectFileIO.cpp L2180–2227](https://github.com/audacity/audacity/blob/9467df710a1d880dd5afd3e382ca0f404ddf868c/au3/libraries/au3-project-file-io/ProjectFileIO.cpp#L2180-L2227) · [EqualizationFilter.cpp L138–161](https://github.com/audacity/audacity/blob/9467df710a1d880dd5afd3e382ca0f404ddf868c/au3/libraries/au3-builtin-effects/EqualizationFilter.cpp#L138-L161)

[LICENSE.txt](https://github.com/audacity/audacity/blob/9467df710a1d880dd5afd3e382ca0f404ddf868c/LICENSE.txt)

<a id="rnnoise"></a>

### 19 · RNNoise

**Evaluate per-track speech cleanup.** The C API exposes frame size and denoiser state. Processing uses per-frame features and voice activity. Silence and speech follow distinct paths. Resetting the context every frame would discard continuity.

**Studio decision.** Use one state per microphone stream. Buffer partial frames, keep delay compensation and reset at discontinuities. Compare raw speech, existing FFT reduction and RNNoise on fans, speech pauses and soft syllables. Keep original audio available.

**Terms reviewed.** BSD-3-Clause. Carry BSD attribution, conditions, disclaimer and non-endorsement terms. The upstream build may download model files. Pin and review model provenance and format separately.

[xiph/rnnoise @ 70f1d256acd4](https://github.com/xiph/rnnoise/tree/70f1d256acd4b34a572f999a05c87bf00b67730d) · 78 tracked entries · [rnnoise.h L62–107](https://github.com/xiph/rnnoise/blob/70f1d256acd4b34a572f999a05c87bf00b67730d/include/rnnoise.h#L62-L107) · [denoise.c L457–505](https://github.com/xiph/rnnoise/blob/70f1d256acd4b34a572f999a05c87bf00b67730d/src/denoise.c#L457-L505)

[COPYING](https://github.com/xiph/rnnoise/blob/70f1d256acd4b34a572f999a05c87bf00b67730d/COPYING) · [AUTHORS](https://github.com/xiph/rnnoise/blob/70f1d256acd4b34a572f999a05c87bf00b67730d/AUTHORS)

<a id="ebur"></a>

### 20 · libebur128

**Use as an independent meter reference.** Integrated loudness uses a relative gating step. The API exposes distinct momentary, short-term, integrated and true-peak modes. Sample peak alone cannot characterize perceived loudness.

**Studio decision.** Start with the existing FFmpeg loudness path and compare offline against a second meter. Test silence, a short loud event, stereo channel layouts and a near-full-scale intersample peak. Recheck after encoding.

**Terms reviewed.** MIT. Keep MIT copyright and permission on redistribution. Audit any bundled resampling components in the chosen build.

[jiixyj/libebur128 @ 1f3fc73c9526](https://github.com/jiixyj/libebur128/tree/1f3fc73c9526c462405613e4fedca5d0f9fad9fc) · 37 tracked entries · [ebur128.c L1485–1530](https://github.com/jiixyj/libebur128/blob/1f3fc73c9526c462405613e4fedca5d0f9fad9fc/ebur128/ebur128.c#L1485-L1530) · [ebur128.h L81–94](https://github.com/jiixyj/libebur128/blob/1f3fc73c9526c462405613e4fedca5d0f9fad9fc/ebur128/ebur128.h#L81-L94)

[COPYING](https://github.com/jiixyj/libebur128/blob/1f3fc73c9526c462405613e4fedca5d0f9fad9fc/COPYING)

<a id="stretch"></a>

### 21 · Signalsmith Stretch

**Evaluate independent pitch and time controls.** The processor exposes separate input and output latency, pitch transposition and an explicit flush. A simple speed adjustment cannot account for initial delay and the final tail.

**Studio decision.** Compare pitch-preserving edits with existing atempo. Feed an impulse and known pitch, test 0.5× and 2×, compensate latency, drain the tail and check sync after splitting and seeking.

**Terms reviewed.** MIT. Preserve the MIT notice and review the FFT dependency and gitlink separately before adopting a complete build.

[Signalsmith-Audio/signalsmith-stretch @ 88061fd4eda5](https://github.com/Signalsmith-Audio/signalsmith-stretch/tree/88061fd4eda56a2353c5d65c74aa3f4ccf76f9da) · 26 tracked entries · [signalsmith-stretch.h L41–72](https://github.com/Signalsmith-Audio/signalsmith-stretch/blob/88061fd4eda56a2353c5d65c74aa3f4ccf76f9da/signalsmith-stretch.h#L41-L72) · [signalsmith-stretch.h L107–134](https://github.com/Signalsmith-Audio/signalsmith-stretch/blob/88061fd4eda56a2353c5d65c74aa3f4ccf76f9da/signalsmith-stretch.h#L107-L134) · [signalsmith-stretch.h L427–454](https://github.com/Signalsmith-Audio/signalsmith-stretch/blob/88061fd4eda56a2353c5d65c74aa3f4ccf76f9da/signalsmith-stretch.h#L427-L454)

[LICENSE.txt](https://github.com/Signalsmith-Audio/signalsmith-stretch/blob/88061fd4eda56a2353c5d65c74aa3f4ccf76f9da/LICENSE.txt)

## AI and hardware

<a id="whisper"></a>

### 22 · whisper.cpp

**Prototype opt-in local transcription.** The API exposes language choice, token timing and progress or cancellation hooks. Segment callbacks interact with timestamp processing. Partial recognition and the final caption edit must have independent lifetimes.

**Studio decision.** Run a cancellable worker, map segment times back to the source and preserve edits when clips move. Measure English, Urdu and code-switched speech separately. Compare word errors, boundary error, peak RAM and time per minute with named model weights.

**Terms reviewed.** MIT. Keep the MIT notice and review dependencies. Record weight source, version, digest, language coverage and redistribution terms separately. No speech weights are included.

[ggml-org/whisper.cpp @ c331e9ca30b5](https://github.com/ggml-org/whisper.cpp/tree/c331e9ca30b539cb5104150cabd654b6d6cd011c) · 2,340 tracked entries · [whisper.h L503–540](https://github.com/ggml-org/whisper.cpp/blob/c331e9ca30b539cb5104150cabd654b6d6cd011c/include/whisper.h#L503-L540) · [whisper.h L565–588](https://github.com/ggml-org/whisper.cpp/blob/c331e9ca30b539cb5104150cabd654b6d6cd011c/include/whisper.h#L565-L588) · [whisper.cpp L7853–7888](https://github.com/ggml-org/whisper.cpp/blob/c331e9ca30b539cb5104150cabd654b6d6cd011c/src/whisper.cpp#L7853-L7888)

[LICENSE](https://github.com/ggml-org/whisper.cpp/blob/c331e9ca30b539cb5104150cabd654b6d6cd011c/LICENSE) · [AUTHORS](https://github.com/ggml-org/whisper.cpp/blob/c331e9ca30b539cb5104150cabd654b6d6cd011c/AUTHORS)

<a id="matting"></a>

### 23 · Robust Video Matting

**Study temporal matting only.** The model emits foreground and alpha and carries four recurrent tensors. The inference loop feeds that state into the next chunk. Arbitrary seeks can otherwise reuse unrelated foreground history.

**Studio decision.** Test background removal on hair, fast movement and occlusion. For random access reset on cuts and warm up from a known earlier frame. Compare sequential playback with seek results. Ship basic color keying first.

**Terms reviewed.** GPL-3.0 code. The repository includes GPLv3. Exclude code and weights from the proposed package until both have a separate review. A model export format does not grant distribution permission.

[PeterL1n/RobustVideoMatting @ 53d74c682673](https://github.com/PeterL1n/RobustVideoMatting/tree/53d74c6826735f01f4406b5ca9075eee27bec094) · 44 tracked entries · [model.py L40–72](https://github.com/PeterL1n/RobustVideoMatting/blob/53d74c6826735f01f4406b5ca9075eee27bec094/model/model.py#L40-L72) · [inference.py L117–144](https://github.com/PeterL1n/RobustVideoMatting/blob/53d74c6826735f01f4406b5ca9075eee27bec094/inference.py#L117-L144)

[LICENSE](https://github.com/PeterL1n/RobustVideoMatting/blob/53d74c6826735f01f4406b5ca9075eee27bec094/LICENSE)

<a id="ort"></a>

### 24 · ONNX Runtime

**Evaluate optional model execution.** The graph partitioner iterates execution providers to assign supported work. DirectML exposes Windows adapter selection. A discovered GPU can still leave operations on CPU.

**Studio decision.** Measure actual assigned nodes, transfer overhead and peak memory for each model. Keep a CPU fallback. Test missing devices, interrupted model downloads and cancellation. Do not require a model for basic editing.

**Terms reviewed.** MIT plus dependency notices. Keep Microsoft’s MIT notice and inventory ThirdPartyNotices, execution provider packages and model files for the specific build. Respect separate vendor runtime terms.

[microsoft/onnxruntime @ b99cd75b29a2](https://github.com/microsoft/onnxruntime/tree/b99cd75b29a2873aba1c70be387c348b8d29faca) · 11,717 tracked entries · [graph_partitioner.cc L2154–2204](https://github.com/microsoft/onnxruntime/blob/b99cd75b29a2873aba1c70be387c348b8d29faca/onnxruntime/core/framework/graph_partitioner.cc#L2154-L2204) · [dml_provider_factory.h L77–109](https://github.com/microsoft/onnxruntime/blob/b99cd75b29a2873aba1c70be387c348b8d29faca/include/onnxruntime/core/providers/dml/dml_provider_factory.h#L77-L109)

[LICENSE](https://github.com/microsoft/onnxruntime/blob/b99cd75b29a2873aba1c70be387c348b8d29faca/LICENSE) · [ThirdPartyNotices.txt](https://github.com/microsoft/onnxruntime/blob/b99cd75b29a2873aba1c70be387c348b8d29faca/ThirdPartyNotices.txt)

<a id="vpl"></a>

### 25 · Intel VPL

**Use as a hardware qualification reference.** The example filters available implementations, queries encode parameters and drains delayed frames through asynchronous encode and synchronization. Its sample codec is a demonstration of API sequencing.

**Studio decision.** Keep Windows Media Foundation for capture. Prefer a runtime-tested FFmpeg QSV path if a future build includes it. Probe actual codec, size and rate, then decode first and last frames before enabling a profile. Retest after driver changes.

**Terms reviewed.** MIT plus third-party terms. Retain MIT credit and inspect third-party-programs.txt if shipping dispatcher code. Intel runtime and driver packages need their own review.

[intel/libvpl @ ec718e8ede85](https://github.com/intel/libvpl/tree/ec718e8ede859f16d29c3cdeba3a3025031bc83d) · 659 tracked entries · [hello-encode.cpp L71–104](https://github.com/intel/libvpl/blob/ec718e8ede859f16d29c3cdeba3a3025031bc83d/examples/api2x/hello-encode/src/hello-encode.cpp#L71-L104) · [hello-encode.cpp L127–143](https://github.com/intel/libvpl/blob/ec718e8ede859f16d29c3cdeba3a3025031bc83d/examples/api2x/hello-encode/src/hello-encode.cpp#L127-L143) · [hello-encode.cpp L158–207](https://github.com/intel/libvpl/blob/ec718e8ede859f16d29c3cdeba3a3025031bc83d/examples/api2x/hello-encode/src/hello-encode.cpp#L158-L207)

[LICENSE](https://github.com/intel/libvpl/blob/ec718e8ede859f16d29c3cdeba3a3025031bc83d/LICENSE) · [third-party-programs.txt](https://github.com/intel/libvpl/blob/ec718e8ede859f16d29c3cdeba3a3025031bc83d/third-party-programs.txt)
