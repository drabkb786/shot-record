# Noway Shot 0.6.0 for Windows

[Downloads](../../README.md#builds) · [Windows file hashes](SHA256SUMS.txt) · [0.5.0 platform guide](../phase-5/README.md) · [Editor](../phase-4/README.md#edit-a-local-project)

This Windows x64 preview adds a short recording check before a longer take. Other platforms remain at 0.5.0. The Windows installer and portable app are unsigned.

## Check a recording setup

1. Choose **Screen**, **Window** or **Area**. For Area, select a rectangle. Choose 15, 30 or 60 fps.
2. Turn on the inputs you plan to use. Select a microphone and PC playback device if needed. The webcam uses the first available camera. Review the source and close any private content before you start.
3. Select **Test setup**. Review the five rows. Opening this window does not start capture. Select **Start 8-second test** to begin. Move something on the chosen screen. Speak into the microphone and play a sound if you enabled those inputs. Move in front of the camera if it is on.
4. The capture engine stops the test automatically. **Stop early** ends the sample sooner. Allow time for Windows to finish writing and decoding the file.
5. Select **Play test** to check voice clarity, balance, synchronization, camera position and picture quality. Use **Delete test** to remove that sample or **Close** to keep it. Return to the main window to change inputs or start a normal recording.

Test MP4s stay in the **Setup tests** subfolder of your chosen recording folder until you delete them. A recording can include the recorder itself if you select the display it is on. Tests omit pointer tracking and do not edit previous projects. **Copy results** places the version, target frame rate, check states and measurements on the clipboard. The summary omits source titles, paths, device names and media.

## Read the results

| Item | What the app measures | If the row says CHECK |
| --- | --- | --- |
| Video | H.264 dimensions, decoded frames, elapsed video timestamps and average encoded frame rate. | Keep the source visible for the whole test. If the encoded rate is below 90% of your target, try a lower rate or smaller area. |
| Microphone | Peak level and sound activity before mixing. | Select the correct input, check access and speak for several seconds. |
| PC audio | Playback signal from the selected Windows output before mixing. | Play a sound through the selected speakers or headphones during the test. |
| Saved audio | Signal decoded from the finished MP4. | Check the inputs and listen to the clip. When both inputs are on, the MP4 contains one mixed track. |
| Webcam | Fresh, visible frames delivered by the camera. | Check lighting, the privacy shutter, camera access and other apps using the device. Review the actual overlay in the video. |

**OFF** means the input was disabled. An audio check looks for at least 50 ms of accumulated sample activity around or above −50 dBFS. A peak near 0 dBFS may still sound distorted. The video check flags an interrupted sample or less than seven seconds of video. Encoders can repeat frames on a static desktop. The webcam check expects at least two updates with one in the final two seconds. A passing test cannot confirm content, intelligibility or synchronization.

Ordinary recordings keep their existing start, pause and stop controls. When the capture engine reports no signal at all on a selected audio input, or no recent webcam frames, the main window shows a warning after saving. Silence may be intentional.

## Install and verify

Close the earlier preview before running the installer under the same user account. For a portable installation, extract the Windows ZIP and keep the notices with the EXE. Compare the file hashes in PowerShell with the [published list](SHA256SUMS.txt).

```powershell
Get-FileHash .\NowayShot-Setup-x64.exe -Algorithm SHA256
Get-FileHash .\NowayShot.exe -Algorithm SHA256
```

## Maintainer packaging

Follow the [Windows build steps](../phase-2/README.md#build-locally) from the repository root. The default package command produces an unsigned preview. An explicitly signed build requires a trusted code signing certificate in the current user's Personal store, access to its private key, Windows SDK SignTool on PATH and the timestamp URL supplied by the signing provider. The two variables below refer to the public certificate thumbprint and timestamp service URL.

```powershell
./tools/windows/Package.ps1 -CertificateThumbprint $thumbprint -TimestampServer $timestampUrl
```

The signed build stages a copy of the capture engine and verifies that the same bytes are embedded in the app. It checks the signatures, publisher thumbprint and timestamp on the helper, app and installer before moving the package into a new directory under `build`. An incomplete signing request fails. Keep private keys out of source control.

## Verification and remaining checks

The [Windows Server 2022 run](https://github.com/drabkb786/shot-record/actions/runs/49150052585) built [this revision](https://github.com/drabkb786/shot-record/commit/0f95f0400085d5bd6773f5f04178537c6f1ab861) and passed all five native tests. The application build reported zero warnings and zero errors.

| Check | Result |
| --- | --- |
| Launch and setup | A responsive window opened and closed. A 0.5.0 installation upgraded to 0.6.0. The installed executable and notices matched the package. An existing project marker remained after upgrade and removal. |
| Test recording | Opening the test waited for an explicit start. A 352 × 240 crop produced 240 decoded frames at 30.0 fps in 8,001 ms, with no leftover partial file. |
| Input checks | A generated 440 Hz tone decoded from AAC. Tests of the result logic used simulated input readings for a silent playback source and a stalled webcam. The runner had zero active audio endpoints. Its screen recording used neither audio nor a camera. |
| Recorder and editor | Pause, resume, source closure, trimming, batch export, cursor effects, blur and captions passed. A deliberately interrupted recording yielded 155 decoded frames after recovery. |
| Signing | The build rejected incomplete signing settings and a missing certificate. No trusted signing certificate was available to test a successful signature. |
| Downloads | The ZIP digest matched GitHub's artifact digest. Both executable hashes matched the packaged checksum list. |

The workflow screenshot shows the result of the screen-only test. Disabled inputs appear as **OFF**. These rows do not represent hardware test passes.

Before a stable release, repeat setup and playback on Windows 10 and 11 with a real microphone, PC audio and webcam. Test long recordings, device changes, mixed-DPI screens and live pointer tracking. Use a trusted publisher certificate to verify the full signing and upgrade path. Physical mobile and Apple device checks from the [0.5.0 checklist](../phase-5/README.md#checks-still-required-for-a-stable-release) remain outstanding.
