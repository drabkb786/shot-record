param(
    [string]$CertificateThumbprint,
    [string]$TimestampServer
)
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..\..")
$signing = $PSBoundParameters.ContainsKey("CertificateThumbprint") -or $PSBoundParameters.ContainsKey("TimestampServer")
if ($signing) {
    if ($CertificateThumbprint -notmatch '^[a-fA-F0-9]{40}$' -or
        ![Uri]::IsWellFormedUriString($TimestampServer, [UriKind]::Absolute) -or
        ([Uri]$TimestampServer).Scheme -notin @("https","http")) {
        throw "Signing requires a 40-digit certificate thumbprint and an HTTP or HTTPS timestamp URL."
    }
    $certificate = Get-Item -LiteralPath "Cert:\CurrentUser\My\$CertificateThumbprint" -ErrorAction SilentlyContinue
    if (!$certificate -or !$certificate.HasPrivateKey -or !$certificate.Verify()) {
        throw "A trusted signing certificate with a private key is required."
    }
    $tool = (Get-Command signtool.exe -CommandType Application -ErrorAction Stop).Source
}

function Set-NowaySignature([string]$File) {
    & $tool sign /s My /sha1 $CertificateThumbprint /fd SHA256 /tr $TimestampServer /td SHA256 $File
    if ($LASTEXITCODE) { throw "Signing failed for $File" }
    & $tool verify /pa /all $File
    if ($LASTEXITCODE) { throw "Signature verification failed for $File" }
    $signature = Get-AuthenticodeSignature -LiteralPath $File
    if ($signature.Status -ne "Valid" -or !$signature.TimeStamperCertificate -or
        $signature.SignerCertificate.Thumbprint -ne $CertificateThumbprint) {
        throw "Publisher or timestamp verification failed for $File"
    }
}

$package = "build\package"
$native = (Resolve-Path "build\native\Release\NowayShot.Capture.exe").Path
$compiler = Join-Path ${env:ProgramFiles(x86)} "Inno Setup 6\ISCC.exe"
if (!(Test-Path $compiler)) { $compiler = (Get-Command ISCC.exe -ErrorAction Stop).Source }
if ($signing) {
    $stage = Join-Path "build" ("signing-" + [Guid]::NewGuid().ToString("N"))
    $package = Join-Path $stage "package"
}
New-Item -ItemType Directory -Path $package -Force | Out-Null
try {
    if ($signing) {
        $copy = Join-Path $stage "NowayShot.Capture.exe"
        Copy-Item $native $copy
        $native = (Resolve-Path $copy).Path
        Set-NowaySignature $native
    }
    & "$PSScriptRoot\Icon.ps1" -OutputFile (Join-Path $PWD "build\NowayShot.ico")
    dotnet build "tests\Windows\NowayShot.Tests.csproj" -c Release --nologo --no-incremental "-p:CaptureBinary=$native"
    if ($LASTEXITCODE -ne 0) { throw "Windows compilation failed" }
    $app = Join-Path $package "NowayShot.exe"
    Copy-Item "app\Windows\bin\Release\net48\NowayShot.exe" $app -Force
    Copy-Item "NOTICE.txt" "$package\NOTICE.txt" -Force
    $assembly = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes((Resolve-Path $app).Path))
    $stream = $assembly.GetManifestResourceStream("Capture.exe")
    try {
        if (!$stream -or (Get-FileHash -InputStream $stream).Hash -ne (Get-FileHash $native).Hash) {
            throw "Embedded capture helper mismatch"
        }
    } finally { if ($stream) { $stream.Dispose() } }
    $bundle = Join-Path $package "Studio"
    if (Test-Path $bundle) { $bundle = Join-Path $package "Studio-$([Guid]::NewGuid().ToString('N'))" }
    & "$PSScriptRoot\Studio.ps1" -Destination $bundle
    if ($signing) {
        Set-NowaySignature $app
        Set-NowaySignature "$bundle\NowayShotStudio.exe"
    }
    & $compiler "/Qp" "/DPackagePath=$((Resolve-Path $package).Path)" "/DStudioPath=$((Resolve-Path $bundle).Path)" "$PSScriptRoot\Setup.iss"
    if ($LASTEXITCODE -ne 0) { throw "Setup compilation failed" }
    if ($signing) { Set-NowaySignature "$package\NowayShot-Setup-x64.exe" }
    Get-ChildItem "$package\*.exe" | ForEach-Object {
        "{0}  {1}" -f (Get-FileHash $_.FullName).Hash.ToLowerInvariant(), $_.Name
    } | Set-Content -Encoding ascii "$package\SHA256SUMS.txt"
    if ($signing) {
        $destination = "build\signed-$([Guid]::NewGuid().ToString('N'))"
        Move-Item $package $destination
        Write-Host "Verified signed files in $destination"
    }
} finally {
    if ($signing) { Remove-Item -LiteralPath $stage -Recurse -Force }
}
