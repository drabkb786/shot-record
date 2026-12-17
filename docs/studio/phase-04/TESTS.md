# Phase 04 verification

[Recording guide](README.md) · [Revision](https://github.com/drabkb786/shot-record/commit/e227b2d2dca921117028518523963570d2607a71) · [Windows setup and recorder](https://github.com/drabkb786/shot-record/actions/runs/50011572095/job/154162235367) · [Transfer](https://github.com/drabkb786/shot-record/actions/runs/50011572095/job/154164421979)

**17 December 2026 · Windows x64 Alpha 4.** Automated checks ran on hosted Windows Server 2022. The host exposed one virtual display and no active audio endpoints. Physical microphone, loopback, camera, multi-monitor and gaming checks remain open. The Linux run exercised Studio’s media and project modules.

## Simultaneous recording

The [Windows test](../../../tests/Windows/Program.cs) starts a cropped animated window and a separate region of the virtual desktop. It pauses and resumes both, requests a replay before stopping the main take, fully decodes the two recordings and checks the timing report. The animation timer requests an update every 33 ms. Several encoded frames can show the same source picture.

| Source | Requested fps | Submitted frames | First to last | Effective fps | Estimated missed slots | Source updates |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Animated window · 320 × 200 | 60 | 335 | 5,635 ms | 59.27 | 4 | 232 |
| Desktop area · 352 × 240 | 120 | 668 | 5,635 ms | 118.37 | 9 | 241 |

The saved files decoded to 335 and 668 frames. Both decoded timestamp spans were 5,634 ms, within 1 ms of the recorder’s millisecond-rounded timing. The measured second-source offset was −1 ms. The recorder uses a performance counter shared by processes plus the first frame time of each stream. It measures onset. It does not continually correct drift between independent devices. Effective fps uses the intervals between submitted frames divided by their time span. Missed slots compare those counts with the requested cadence. Updates count new capture frames seen by the engine. None of these numbers establishes 120 distinct game frames per second or sustained 4K performance.

**Replay** · A five-second rolling window produced a 5,000 ms H.264 video with 60 decoded frames at 320 × 200. The main recording was still running at the save event. The [first integrated run](https://github.com/drabkb786/shot-record/actions/runs/50010578012) produced 61 frames and a duration of 5,083 ms. The updated buffer limits a five-second window to 60 frames and rounds the next sampling deadline upward. Up to 360 NV12 frames can be retained for 30 seconds. At 640 × 360 that is about 119 MiB of picture data, plus audio and working memory. A pending save can temporarily keep an older set of frames alive.

## Audio, effects and editing

- The [native mixer test](../../../tests/Windows/tracks.cpp) fed different known PCM values into both input queues, muted each in turn, paused and resumed. It checked the sums, stereo file sizes, WAV headers, silence and the position of every 10 ms block. In this run the clock covered 1,650 ms, with 52 blocks containing both test signals, 23 with microphone alone and 28 with PC audio alone. The two WAV tracks had equal sample counts. The inputs have the same sample rate and channel layout. The test measures the mixer clock without a microphone.
- The synthetic 440 Hz test checks decoded H.264 and AAC. The 320 × 240 sample contained 60 frames at 25 fps. Its decoded audio began at 0 ms and ended at 2,410 ms, 10 ms past the expected video endpoint. The setup report flags a simulated audio end that is 400 ms late and a simulated video shortfall of 40 slots. It compares stream endpoints. A clap test is still needed to measure content sync.
- The presenter test checks pixel values for dimmed surroundings, a drawn mark, clearing and 2× zoom. The input display accepts only a seven-bit modifier and arrow mask. Green keying needs a physical webcam check with varied lighting.
- [Studio handoff](../../../tests/studio/take.cjs) checked five track roles, a 40 ms audio trim, staggered overlays, save and decode, missing-source fallback, validation of names and duplicate roles. An installed Studio session separately launched the recorder and returned a real screen clip to its timeline.
- A local Linux render used two seconds of generated video and sound. A black screen had a 250 Hz mixed track. The red camera began at 0.4 s, the green window at 0.8 s. Their center pixels were checked at 0.2, 0.6 and 1.2 s. Separate 500 and 1,000 Hz WAV sources were audible in the 60-frame export. The original 250 Hz tone was absent. A second render omitted the microphone file. Only the 250 Hz backup mix remained. The measured amplitudes at 250, 500 and 1,000 Hz were 0, 2,893 and 2,893 for the complete take, then 2,886, 0 and 0 for the fallback.

## Safety and installation

| Exercise | Observation |
| --- | --- |
| Schedule and stop | Arming locked source settings. Cancelling created no files. A later scheduled start produced a report and a 2,167 ms clip with a two-second timer. The recorder polls every 200 ms. The separate native eight-second test produced 8,000 ms. |
| File splitting | The test invoked the splitter at two-second intervals. At least three verified, numbered MP4 parts were written and the original remained. The UI accepts whole minutes. |
| Interrupted recording | The test killed the capture process and recovered a 656 × 400 H.264 copy with 155 decoded frames over 5,133 ms. The interrupted file retained its original size. |
| UI | Profile save and reload excluded input consent, sources and schedule. Game mode required explicit selection. Two 160 × 200 images with an 80 px overlap produced a 160 × 320 page. An unchanged repeat was rejected. |
| Regression | Windows beta upgrade, launch, Studio import, proxy export, 501-item reopen, rollback, removal with project retention, recorder handoff and the second Windows host’s four-source portable project all passed. |

[Setup ZIP](https://github.com/drabkb786/shot-record/actions/runs/50011572095/artifacts/17095378194) · The downloaded ZIP matched the Actions digest. The unsigned setup, corresponding media sources and two preview images matched the archive’s `SHA256SUMS.txt`.

| Item | Bytes | SHA-256 |
| --- | ---: | --- |
| ZIP | 177,950,554 | `295a544134d8fffee3fc05a3cbd985bb61d1318bd6743d74df6a1924e4a1c211` |
| `NowayShot-Studio-2.0.0-alpha.4-Setup-x64.exe` | 157,250,336 | `90ecaf82678df163eced45a2bc543aea925840b14893c7e485aafd6e9ac4e9e5` |

## Repeat the checks

Run [Noway Shot Windows](../../../.github/workflows/windows.yml) to build the native engine, execute its six tests, upgrade the previous installer and run the [installed Studio](../../../tests/studio/Run.ps1) and [WPF checks](../../../tests/Windows/Views.cs). The recording tests use a temporary folder, automated file dialogs and a generated test window. Use the [Phase 03 local commands](../phase-03/TESTS.md) and `node tests/studio/take.cjs` from the repository root for the Linux checks.

<details>
<summary>Repeat the extra five-source export on Linux with Node 24 and FFmpeg on PATH</summary>

Run from the repository root. To repeat the fallback separately, insert `files.splice(3,1)` before `const p=S.blank()` and use `amp(250)>1500&&amp(500)<30&&amp(1000)<30` for the final assertion.

```sh
node - <<'JS'
'use strict'
process.env.NODE_ENV='test'
const S=require('./studio/model'),R=require('./studio/render'),D=require('./studio/document')
const path=require('node:path'),fs=require('node:fs'),{execFileSync}=require('node:child_process'),assert=require('node:assert/strict')
const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'noway-sync-'))
const ff=(...args)=>execFileSync('ffmpeg',['-hide_banner','-v','error','-xerror','-nostdin','-n',...args],{maxBuffer:6000000})
async function run(){
  const files=[],tracks=[]
  for(const [role,color,frequency,offsetMs] of [['screen','black',250,0],['camera','red',0,400],['second','lime',0,800],['mic',null,500,-40],['pc',null,1000,-40]]){
    const name='Noway Shot '+role+(color?'.mp4':'.wav')
    const file=path.join(root,name)
    const vf=color?['-f','lavfi','-i','color='+color+':s=320x180:r=30:d=2']:[]
    const af=frequency?['-f','lavfi','-i','sine=frequency='+frequency+':sample_rate=48000:duration=2']:[]
    ff(...vf,...af,...(color?['-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac']:[]),file)
    files.push(await D.inspect(file,{},new Map(),{quick:true}))
    tracks.push({role,name,offsetMs})
  }
  const p=S.blank()
  p.size=480
  S.appendTake(p,files,S.takeTracks({version:1,tracks},tracks[0].name))
  const output=path.join(root,'take.mp4')
  const media=await R.render(p,files,{},'mp4',output,null,()=>{})
  const pixels=t=>ff('-ss',String(t),'-i',output,'-frames:v','1','-vf','scale=100:100','-pix_fmt','rgb24','-f','rawvideo','pipe:1')
  for(const t of [.2,.6,1.2]){
    const data=pixels(t)
    const at=(x,y)=>[...data.subarray((x+100*y)*3,(x+100*y)*3+3)]
    console.log('seconds',t,'camera',at(84,84),'second',at(22,24))
    assert.equal(at(84,84)[0]>200,t>.4)
    assert.equal(at(22,24)[1]>200,t>.8)
  }
  const pcm=ff('-ss','0.5','-i',output,'-t','1','-ac','1','-ar','48000','-f','s16le','pipe:1')
  function amp(hz){
    let s=0,c=0
    for(let i=0;i<48000;i++){
      const a=pcm.readInt16LE(i*2),phi=2*Math.PI*hz*i/48000
      s+=a*Math.sin(phi);c+=a*Math.cos(phi)
    }
    return Math.round(Math.hypot(s,c)/24000)
  }
  console.log('frame count',media.frames,'250, 500 and 1000 Hz amplitudes',[250,500,1000].map(amp))
  assert.ok(amp(250)<30&&amp(500)>1500&&amp(1000)>1500)
}
run().finally(()=>fs.rmSync(root,{force:true,recursive:true}))
JS
```

</details>

## Physical-device checks still required

1. On Windows 10 and 11, note CPU, GPU, encoder, driver, monitor resolution and refresh rate. Use disposable test content. Run **Test setup** for the primary source at 30 and 60 fps, then 120 fps on a suitable screen. Record the reported frame counts and actual output dimensions.
2. Record a 4K display at 30 and 60 fps and a high-refresh windowed game at 1080p. Compare a single source with the same session using a second monitor and separate camera. Preserve the timing reports. Inspect motion for repeats even if the encoded cadence is high.
3. Record a visible clap with microphone and webcam, plus a generated flash and simultaneous tone through PC audio. Repeat near the beginning and end of a long take, pausing and resuming in between. Measure offsets from decoded frames and PCM peaks, then subtract initial offset from final offset to report drift. Verify each mute against its isolated WAV and the mixed MP4.
4. Verify camera backgrounds, pointer position on mixed DPI displays, replay during motion, a target disappearing, low-space stop on a disposable test volume and recovery after process interruption. Keep sensitive content out of the captures. Publish the measured limits alongside the tested device configuration.
