$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..\..")
New-Item -ItemType Directory -Path "build\package" -Force | Out-Null
& "$PSScriptRoot\Icon.ps1" -OutputFile (Join-Path $PWD "build\NowayShot.ico")
dotnet build "tests\Windows\NowayShot.Tests.csproj" -c Release --nologo
if ($LASTEXITCODE -ne 0) { throw "Windows compilation failed" }
Copy-Item "app\Windows\bin\Release\net48\NowayShot.exe" "build\package\NowayShot.exe" -Force
Copy-Item "NOTICE.txt" "build\package\NOTICE.txt" -Force
$compiler = Join-Path ${env:ProgramFiles(x86)} "Inno Setup 6\ISCC.exe"
if (!(Test-Path $compiler)) { $compiler = (Get-Command ISCC.exe -ErrorAction Stop).Source }
& $compiler "/Qp" "$PSScriptRoot\Setup.iss"
if ($LASTEXITCODE -ne 0) { throw "Setup compilation failed" }
Get-ChildItem "build\package\*.exe" | ForEach-Object {
    "{0}  {1}" -f (Get-FileHash $_.FullName).Hash.ToLowerInvariant(), $_.Name
} | Set-Content -Encoding ascii "build\package\SHA256SUMS.txt"
