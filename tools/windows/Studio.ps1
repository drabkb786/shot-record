param([Parameter(Mandatory)][string]$Destination)
$ErrorActionPreference = "Stop"
$runtime = Join-Path $PWD "build\electron.zip"
$url = "https://github.com/electron/electron/releases/download/v45.7.0/electron-v45.7.0-win32-x64.zip"
if (!(Test-Path $runtime)) {
    curl.exe --fail --location --retry 3 --silent --show-error --output $runtime $url
    if ($LASTEXITCODE) { throw "Cannot download the desktop runtime" }
}
if ((Get-FileHash $runtime).Hash -ne "911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82") {
    throw "Unexpected Electron archive"
}
if (Test-Path $Destination) { throw "Choose a clean Studio staging folder" }
New-Item -ItemType Directory $Destination | Out-Null
7z x $runtime "-o$Destination" -y -bso0
if ($LASTEXITCODE) { throw "Could not expand Electron" }
Rename-Item "$Destination\electron.exe" "NowayShotStudio.exe"
Remove-Item "$Destination\resources\default_app.asar" -ErrorAction SilentlyContinue
Copy-Item "build\NowayShot.ico" "$Destination\resources"
Copy-Item "studio" "$Destination\resources\app" -Recurse
$engine = "$Destination\resources\media"
New-Item -ItemType Directory $engine | Out-Null
foreach ($line in (Get-Content "build\media\media.sha256")) {
    if ($line -notmatch '^([0-9a-f]{64})\s+(ffmpeg|ffprobe)\.exe$') { throw "Invalid engine checksum file" }
    $hash = $Matches[1]
    $name = $Matches[2]+".exe"
    if ((Get-FileHash "build\media\$name").Hash -ne $hash) { throw "Unexpected binary $name" }
}
foreach ($name in @("ffmpeg.exe","ffprobe.exe","GPL-2.0.txt","FFmpeg-license.md","x264-license.txt","zlib-license.txt","MEDIA-NOTICES.md","media.sha256")) {
    Copy-Item "build\media\$name" $engine
}
Get-ChildItem $Destination -Recurse -File | Measure-Object -Property Length -Sum | Format-List Count,Sum
