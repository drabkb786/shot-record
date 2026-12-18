# Noway Shot Studio 2.0 roadmap

**Approved 15 December 2026 · Windows PC first · 7 of 15 phases complete · Phase 04 implemented, physical device checks pending**

**In verification** · [Phase 04 · Advanced screen recording](docs/studio/phase-04/README.md). Windows automation covers recording and replay. The remaining acceptance checks need a physical microphone, PC sound, camera and displays. The [Phase 05 editing workflow](docs/studio/phase-05/README.md) has passed the two-camera acceptance check. The [Phase 06 motion workflow](docs/studio/phase-06/README.md) passed the controlled background replacement, tracking and export checks. The [Phase 07 color workflow](docs/studio/phase-07/README.md) passed shot matching, look reload and scope comparisons. The [Phase 08 effects library](docs/studio/phase-08/README.md) passed catalog, preview, export and audio overlap checks. Phase 09 covers the audio studio.

Use [Studio 1.0.0 Beta 1](https://github.com/drabkb786/shot-record/releases/tag/v1.0.0-beta.1) as the working baseline. The [Studio guide](docs/studio/README.md) describes features available today. The checklist below tracks the work and tests for 2.0, including improvements to existing features.

Keep the current interface usable as each feature lands. Redesign the workspace in Phase 13 once the editing tools and their controls are in place. Test each phase as it lands, then link the relevant commits and test results when checking it off. Record remaining device limits explicitly.

## Foundation

- [x] **01 · Research and source review** — Critical

  Review 20–25 open-source projects across capture, editing, compositing, audio, AI and hardware acceleration. Start with the [earlier inventory](docs/phase-1/README.md). Compare the current Windows build against the workflows below.

  **Completion check** — Publish the pinned revisions, source locations, license and attribution requirements, missing features and a reasoned decision on what to reuse, adapt or build for each subsystem.

  **Results** — [Phase 01 report](docs/studio/phase-01/README.md) · [25 pinned sources](docs/studio/phase-01/SOURCES.md) · [Tests and observed limits](docs/studio/phase-01/TESTS.md) · [Research commit](https://github.com/drabkb786/shot-record/commit/493c5aba1ef7d5d565c95e8d70376a9cfbdffdad) · [Windows checks](https://github.com/drabkb786/shot-record/actions/runs/49371606734)

- [x] **02 · Project engine and data protection** — Critical

  Extend non-destructive editing with configurable history, autosave, crash recovery, backups, file locking, project versions, duplication, templates and portable project packages. Preserve access to existing Studio and classic projects.

  **Completion check** — Reopen an older project, recover from an interrupted save, restore a previous version and move a packaged project between PCs. Verify original media remains unchanged.

  **Results** — [Project and recovery guide](docs/studio/phase-02/README.md) · [Test report](docs/studio/phase-02/TESTS.md) · [Project engine](https://github.com/drabkb786/shot-record/commit/8753d7df851a9c22dabd675e953857ac9925cff3) · [Tested revision](https://github.com/drabkb786/shot-record/commit/f278435618be54f42531c08ef6bc00cc158aadc3) · [Windows upgrade and transfer](https://github.com/drabkb786/shot-record/actions/runs/49479792670)

- [x] **03 · Media engine and library** — Critical

  Add folders, collections, favorites, recent media, search, duplicate detection, metadata, image sequences and format conversion. Generate thumbnails, waveforms and low-resolution proxies in the background. Support bulk relinking.

  **Completion check** — Import mixed media, relink a moved folder, edit using proxies and confirm the final export uses the original resolution and timing.

  **Results** — [Media guide](docs/studio/phase-03/README.md) · [Test report](docs/studio/phase-03/TESTS.md) · [Media engine](https://github.com/drabkb786/shot-record/commit/7336a9972214eb3a332b8b69e23edba90006b3d9) · [Tested revision](https://github.com/drabkb786/shot-record/commit/b774d724f01183cf98b24adafa98cd2199c1a7d0) · [Windows installation, export and transfer](https://github.com/drabkb786/shot-record/actions/runs/50004727160)

## Recording and editing

- [ ] **04 · Advanced screen recording** — Critical

  Target 4K and 60/120 fps where hardware permits. Add game, multi-monitor and multi-source capture, scheduled sessions, replay buffer, profiles, timer, automatic file splitting and low-space protection. Separate microphone, system sound and webcam tracks. Include live annotation, spotlight, click and keystroke display, zoom, webcam backgrounds, floating controls, mute shortcuts and scrolling screenshots.

  **Completion check** — Test start, pause, resume, stop, replay and recovery on Windows. Measure frame drops and track synchronization with real devices. Document the tested resolutions and rates. Keep input capture opt-in and exclude sensitive typing from demonstrations.

  **Implementation** — [Recording guide](docs/studio/phase-04/README.md) · [Measurements and remaining checks](docs/studio/phase-04/TESTS.md) · [Native engine](https://github.com/drabkb786/shot-record/commit/baafe23c199921e6c6322079e2cb9b3e7ca4fb4d) · [Recorder and Studio](https://github.com/drabkb786/shot-record/commit/9943f349ec5e81e996e4d419214bde6577104429) · [Tested revision](https://github.com/drabkb786/shot-record/commit/e227b2d2dca921117028518523963570d2607a71) · [Windows run](https://github.com/drabkb786/shot-record/actions/runs/50011572095)

  **Remaining verification** — Measure frame cadence, track onset and drift on physical Windows hardware with a real microphone, loopback endpoint, webcam and two displays. Confirm practical limits with a 4K source and a high-refresh-rate game. Keep this checkbox open until those results are recorded.

- [x] **05 · Professional timeline and editing** — Critical

  Support independent video and audio tracks, locks, mute, visibility, snapping, magnetic and ripple edits, split, trim, join, duplicate, frame stepping and markers. Add grouping, multi-select, nested sequences, compound clips, adjustment layers, attribute copying, J/L cuts, multicamera sync and range export. Include reverse, freeze frame, speed ramps, slow motion and stabilization.

  **Completion check** — Cut a two-camera sequence with separate audio. Check sync after ripple edits, undo, save, reopen and export only the marked range.

  **Verified** — [Editing guide](docs/studio/phase-05/README.md) · [Tests and measurements](docs/studio/phase-05/TESTS.md) · [Timeline and render engine](https://github.com/drabkb786/shot-record/commit/6480a93139b57188b7e5f2683cc6077e973ce01f) · [Editor controls](https://github.com/drabkb786/shot-record/commit/c0c822dacd32bcbf44937f70435fffb34a5e3e26) · [Tested revision](https://github.com/drabkb786/shot-record/commit/ddb3d40d4b9a1842c5590976ecac83ced6982b50) · [Windows run](https://github.com/drabkb786/shot-record/actions/runs/50102218030)

- [x] **06 · Animation, masks and compositing** — Critical

  Animate position, scale, rotation and opacity with keyframes, easing, Bézier curves and a graph editor. Add motion blur, zoom and pan, corner pinning, screen replacement, picture-in-picture, blend modes, 3D-style transforms and motion, object and face tracking. Support green, blue and custom color keys with spill suppression, edge refinement and animated feathered masks.

  **Completion check** — Replace a webcam background, inspect fine edges and track a moving subject. Compare the preview and exported frames at keyframes and between them.

  **Verified with synthetic footage** — [Motion guide and editable sample](docs/studio/phase-06/README.md) · [Tests and measurements](docs/studio/phase-06/TESTS.md) · [Motion engine](https://github.com/drabkb786/shot-record/commit/07ffe41cea1637dd6297932cb8ba72d12b787408) · [Installed editor and tests](https://github.com/drabkb786/shot-record/commit/fb41b64043b363528f8be13ff96d275bbba61c8d) · [Windows run](https://github.com/drabkb786/shot-record/actions/runs/50107589122)

  Tracking follows a user-selected image region. Fine hair, fast movement and uneven lighting still need checks on real camera footage.

- [x] **07 · Color grading** — High

  Add color wheels, RGB curves, HSL, white balance, exposure, highlights, shadows, saturation, skin tone controls, LUT import and presets, shot matching, auto correction, vignette and grain. Include histogram, RGB parade, vectorscope and before/after views.

  **Completion check** — Grade reference clips, match two shots, save and reload a look, and compare scope readings and exported colors.

  **Verified on SDR reference clips** — [Color guide and editable project](docs/studio/phase-07/README.md) · [Measurements and limitations](docs/studio/phase-07/TESTS.md) · [Color engine and editor](https://github.com/drabkb786/shot-record/commit/a7622f5c94d7fb789b1bc6e54a6171808745dd15) · [Tested revision](https://github.com/drabkb786/shot-record/commit/fe1dedeb5683127fd688fbfb13f4dfec02aa94ac) · [Windows run](https://github.com/drabkb786/shot-record/actions/runs/50116882686)

## Creative tools

- [x] **08 · Effects and transitions** — High

  Build an original preset library with live previews, intensity, timing, speed, direction and saved custom presets. Cover cinematic, glitch, distortion, camera motion, neon, light, retro, VHS, weather, music, blur, artistic and social video styles. Include zoom, spin, shake, cube, page turn, film burn, flash, light leak, liquid, ripple, whip pan, lens, shutter, slide, dissolve, reveal and pixel transitions.

  **Completion check** — Render the preset catalog, compare previews with output, verify short-clip behavior and audio overlap, and reopen custom presets without losing settings.

  **Verified on generated media** — [Effects guide and editable project](docs/studio/phase-08/README.md) · [Measurements and checksums](docs/studio/phase-08/TESTS.md) · [Effects engine and panel](https://github.com/drabkb786/shot-record/commit/bd0b677836b7c7454faf6f8c264b8c46e799a277) · [Tested revision](https://github.com/drabkb786/shot-record/commit/b10ad5de7a96c17b46f7bc0e735c55de8a1f0add) · [Windows run](https://github.com/drabkb786/shot-record/actions/runs/50230881149)

- [ ] **09 · Audio studio** — High

  Add 10-band, 31-band and parametric equalizers, bass, treble, vocal clarity, stereo width, pan, compressor, limiter, gate, de-esser, reverb, echo, pitch, normalization and ducking. Include loudness and spectrum meters, voice recording, extraction, beat detection and synchronization. Provide voice effects such as robot, deep voice, radio and telephone, plus searchable music, ambience, impacts and transition sounds.

  **Completion check** — Check EQ response with test tones, compare dialogue and music before and after ducking, measure peaks and verify effect settings survive export and project reload. Document distribution rights for every sound.

- [ ] **10 · Images, text and graphics** — High

  Add thumbnail and collage tools, photo adjustments, transparent PNGs, background removal, image animation, GIFs, stickers, drawing, watermarks, countdowns and reusable intro, outro, lower-third and social templates. Support custom fonts, Urdu, Arabic and English, gradients, neon, outlines, animated text, karaoke captions and SRT, VTT and ASS subtitles.

  **Completion check** — Verify right-to-left shaping and mixed-language captions, transparent images, subtitle timing and appearance in a saved project and its export.

- [ ] **11 · AI-assisted editing** — High

  Prioritize offline processing with optional model downloads. Plan for 17 tools across three workflows.

  - Speech and audio — Auto captions, subtitle translation, noise removal, voice isolation, silence removal and text to speech.
  - Video — Background removal, upscaling, auto reframe, face blur, object removal and frame interpolation.
  - Editing — Scene detection, smart zoom, highlight detection, beat sync and subtitle styling.

  **Completion check** — Record model licenses, download sizes, memory use, processing time and sample results. Verify installed offline models without a network connection, allow cancellation and let users review or undo proposed edits.

## Performance, design and release

- [ ] **12 · Rendering, export and optimization** — Critical

  Plan MP4, MKV, MOV, AVI, WebM, GIF, PNG, JPEG, MP3, WAV, AAC and FLAC outputs. Test H.264, H.265, VP9 and AV1 with supported containers. Add resolution, frame rate, bitrate, size estimates, transparent output, social presets, queued jobs, background rendering and pause/resume. Detect NVENC, AMD AMF and Intel Quick Sync with CPU fallback. Tune memory, proxy playback, preview resolution, cache cleanup and background tasks for low-end PCs.

  **Completion check** — Decode representative exports from 720p through 4K. Compare CPU and available GPU paths, test interrupted jobs and measure playback, memory and export time on a low-spec Windows PC.

- [ ] **13 · Full interface redesign** — Critical

  Design the workspace around the completed tools. Include original branding, dashboard, splash screen, beginner and professional layouts, resizable and detachable panels, themes, accent colors, searchable commands, shortcuts, effect previews, full-screen editing, touch and multi-monitor support. Provide Urdu and English interfaces.

  **Completion check** — Complete a recording, green-screen edit, audio adjustment, caption edit and export in both layouts. Check keyboard access, scaling, right-to-left text and a small laptop display.

- [ ] **14 · Full audit and testing** — Critical

  Review missing or broken workflows, redundant code, memory leaks, offline use, recovery, long recordings, large projects, sync, export quality and third-party notices. Keep explanations in documentation, omit explanatory comments in project code and retain required license notices.

  **Completion check** — Publish Windows 10 and 11 test results for installation, upgrade, removal, data retention and representative hardware. Retest fixes and list unresolved issues and unsupported combinations.

- [ ] **15 · Packaging and distribution** — Critical

  Deliver the Windows installer and portable build first. Plan verified updates, optional effect and AI downloads, plugin management and versioning. Follow with Linux AppImage and DEB, Android APK, macOS DMG and iOS build preparation as each platform is validated.

  **Completion check** — Install or launch each published package on its target platform. Verify checksums, signing status, release assets, required source archives, screenshots, user guides and known limitations. Keep earlier releases accessible.

## Planning targets

| Item | Studio 2.0 target |
| --- | --- |
| Effect presets | 230+ across ten categories · [260 verified in 13 categories](docs/studio/phase-08/Styles.webp) |
| Transition presets | 100+ · [108 verified in 18 families](docs/studio/phase-08/Transitions.webp) |
| Text animations | 100+ |
| Sound assets | 300+ original or licensed for redistribution |
| AI tools | 17, with optional model downloads |
| Video | Up to 4K, with frame rates dependent on hardware |
| Access | Offline editing, no subscription, no export watermark |
| Estimated storage | 1–3 GB for the full app, plus 1–6 GB or more for optional AI models |

Preset counts, storage and hardware capabilities are planning estimates. Report measured sizes and verified features for each release in the [release notes](https://github.com/drabkb786/shot-record/releases).
