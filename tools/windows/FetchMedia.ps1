param(
    [string]$Archive = "16757045536",
    [string]$Digest = "57ace17fb56237bc2ffc5763eca3224fcaf9b007ba55d4b85533b86bc754cb9f"
)
$ErrorActionPreference = "Stop"
if ($PSVersionTable.PSVersion -lt [version]"7.4") { throw "Use PowerShell 7.4 or newer" }
New-Item -ItemType Directory build -Force | Out-Null
$repo = "drabkb786/shot-record"
gh api "repos/$repo/actions/artifacts/$Archive/zip" > build/media.zip
if ($LASTEXITCODE -and $Archive -eq "16757045536") {
    gh release download v1.0.0-beta.1 -R $repo --pattern "Studio-media-x64.zip" -O build/media.zip --clobber
}
if ($LASTEXITCODE -or (Get-FileHash build/media.zip).Hash -ne $Digest.Replace("sha256:","")) { throw "Media archive verification failed" }
Expand-Archive build/media.zip build/media -Force
