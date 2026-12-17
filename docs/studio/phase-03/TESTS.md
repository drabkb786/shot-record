# Phase 03 verification

[Media guide](README.md) · [Tested revision](https://github.com/drabkb786/shot-record/commit/b774d724f01183cf98b24adafa98cd2199c1a7d0) · [Windows run](https://github.com/drabkb786/shot-record/actions/runs/50004727160) · [Windows editor and setup](https://github.com/drabkb786/shot-record/actions/runs/50004727160/job/154139275430) · [Transfer to another Windows host](https://github.com/drabkb786/shot-record/actions/runs/50004727160/job/154141169349)

**Passed on 17 December 2026.** The installed editor switched between a small proxy and its original, then exported the selected second from the full-resolution source. A moved folder reconnected all four references, including a renamed video.

## Export from the original

The [media test](../../../tests/studio/library.cjs) generated a moving test pattern with a tone. The [installed editor test](../../../tests/studio/ui.cjs) opened that media and checked the dimensions of the playing video before and after each switch. It switched back to the proxy before trimming.

| Media | Dimensions | Frames | Duration |
| --- | ---: | ---: | ---: |
| Original H.264 and AAC | 1920 × 1080 | 60 | 2 s |
| Playback proxy | 640 × 360 | 60 | 2 s |
| Export from 0.5 s up to 1.5 s | 1920 × 1080 | 30 | 1 s |

Resolution alone cannot show whether an exporter enlarged the preview. The test checked that the FFmpeg inputs used the original path and excluded the proxy. It also compared the first exported frame to the original frame at 0.5 s. The mean absolute difference on an 8-bit grayscale scale was **0.1879** for the export and **1.8322** for the enlarged proxy. The installed Windows app independently produced the same export error. Verification rejected missing and changed originals.

A second synthetic video used irregular intervals from a 30000/1001 fps source with 90° rotation. The 360 × 640 preview kept all 72 presentation timestamps at FFprobe’s reported precision. Its reported duration was 3.003 s, compared with 2.969633 s for the original. The difference at the end was about **33 ms**. Studio uses the original for edit timing. These samples do not establish sync over a long camera recording.

## Media and project checks

| Exercise | Result |
| --- | --- |
| Import and search | A nested folder yielded one video, one WAV and two identical pictures under different paths. Reimporting the same video by an alternate path did not create a fifth item. Resolution, collection and codec search returned one match. Both pictures appeared in Duplicates. |
| Organize and reopen | The installed editor saved the favorite, two folders and overlapping collections. The batch action added all four sources to a second collection. A separate save test removed library data and confirmed that a reopen did not restore stale groups. |
| Reconnect a folder | The module test moved the directory, renamed the video and put a same-size decoy under its old name. Reconnection found 4/4 by content and preserved the edit, IDs and fingerprints after saving. A separate UI test reconnected four offline entries and reused the proxy. |
| Background work | At most two jobs ran together, including at most one proxy encode. Five cached results were reused. Identical stills shared a thumbnail. A corrupt proxy was regenerated. Cancellation and cache clearing passed. All 1,024 waveform buckets contained audio for a 30 min 1 s tone. |
| Convert and sequence | MP4, WAV, M4A, PNG and JPG conversions produced readable files. Existing output paths were refused. PNGs 11, 10 and 9 became frames 9, 10 and 11 in color order at 3 fps for one second. Checks covered gaps, repeated frame numbers, invalid rates and cancellation. The result is a flattened MP4. |
| Regression checks | Beta upgrade, 501-item reopen, interrupted saves, recovery, rollback, recorder checks, export decode and removal with project retention passed. A second Windows runner received the Phase 02 portable project fixture, verified four source hashes, opened the edit and saved a local copy. Preview caches stay local. |

An [earlier run](https://github.com/drabkb786/shot-record/actions/runs/49812097461) exposed Windows case aliases during import. [Path normalization and history fixes](https://github.com/drabkb786/shot-record/commit/2e3395c6cb7bbc15b2d374a7858aa292e769cc84) passed the next run. Reviewing its screenshots exposed a narrow Add files button. The final UI check measures button widths in both dialogs and exercises batch assignment.

## Windows x64 installer

[Download the test ZIP](https://github.com/drabkb786/shot-record/actions/runs/50004727160/artifacts/17093171175) while the Actions artifact is retained. The unsigned installer upgrades the current user’s Studio installation. The downloaded archive matched GitHub’s digest. The extracted setup, media source archive and both previews matched the bundled `SHA256SUMS.txt`.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| Actions ZIP | 177,914,276 | `1ec07d85e03952c19fbec333990759dad0f81b3a60c931ab13c9d5c1a492c8d1` |
| `NowayShot-Studio-2.0.0-alpha.3-Setup-x64.exe` | 157,214,009 | `3dac58168fca9c01b3ac1259b188e9d1c1269037cf3c9dda8a98b1ba146a1313` |

## Reproduce

Use the [Windows workflow](../../../.github/workflows/windows.yml) for installation, UI checks and transfer. The editor runs with a disposable profile and automated file dialogs on hosted Windows Server 2022. Physical Windows laptops, GPU load and long real-world sessions remain untested here. The Linux pass covered the modules with Node 24.24.0 and FFmpeg 7.1.6. From the repository root with FFmpeg and FFprobe on PATH, run the following in Bash.

```sh
set -e
work=$(mktemp -d)
export STUDIO_SAMPLE="$work/samples" PORTABLE_OUT="$work/portable"
node tests/studio/render.test.js
node tests/studio/projects.cjs
node tests/studio/projects.cjs receive "$PORTABLE_OUT/project.nshot"
node tests/studio/library.cjs
```

### Optional metadata benchmark

A separate Linux check used 10,000 synthetic records with paired fingerprints, 80 folders, 80 collections and 50 favorites. The manifest was 2,369,212 bytes. Over five passes in one process, median encode and validation time was 90 ms. The median search and numeric name sort took 24 ms for 125 matches. These timings cover in-memory metadata only. File I/O, media decoding and painting cards are excluded.

<details>
<summary>Repeat the five passes from the repository root on Linux</summary>

```sh
node - <<'JS'
const S=require('./studio/model')
const D=require('./studio/document')
const {randomUUID}=require('node:crypto')
const assert=require('node:assert/strict')
const items=Array.from({length:10000},(_,i)=>({
  id:'a'+i,name:i+'.mp4',file:'/tmp/media/'+i+'.mp4',type:'video',duration:5,audio:true,
  codec:'h264',width:1920,height:1080,sha256:D.digest(String(Math.floor(i/2)))
}))
const groups=prefix=>Array.from({length:80},(_,i)=>({
  name:prefix+String(i).padStart(2,'0'),ids:items.slice(i*125,(i+1)*125).map(a=>a.id)
}))
const p=S.blank()
p.library={folders:groups('Bin'),collections:groups('Set'),favorites:items.slice(0,50).map(a=>a.id)}
for(let i=0;i<5;i++){
  const t=performance.now()
  const {text,doc}=D.encode({id:randomUUID()},p,items)
  const u=performance.now()
  const view=S.libraryView(doc.project,doc.media,'all','Set47 1920x1080 h264','name')
  const v=performance.now()
  assert.equal(view.rows.length,125)
  assert.equal(view.displays,10000)
  assert.equal(view.favorites.size,50)
  assert.equal(view.rows[0].name,'5875.mp4')
  assert.equal(S.libraryView(doc.project,doc.media,'recent','','added').rows.length,30)
  console.log(Buffer.byteLength(text),Math.round(u-t),Math.round(v-u))
}
JS
```

</details>
