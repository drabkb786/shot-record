param([Parameter(Mandatory)][string]$Installed)
$ErrorActionPreference = "Stop"
$qa = Join-Path $env:RUNNER_TEMP "NowayUI"
$env:STUDIO_QA = $qa
$env:STUDIO_SAMPLE = "$qa\samples"
$env:PATH = "$Installed\resources\media;$env:PATH"
New-Item -ItemType Directory -Path $qa -Force | Out-Null
node tests/studio/render.test.js
if ($LASTEXITCODE) { throw "Media engine test failed" }
$env:PORTABLE_OUT = "$PWD\build\portable"
node tests/studio/projects.cjs
if ($LASTEXITCODE) { throw "Project protection tests failed" }
node tests/studio/timeline.cjs
if ($LASTEXITCODE) { throw "Timeline tests failed" }
node tests/studio/motion.cjs
if ($LASTEXITCODE) { throw "Motion and tracking tests failed" }
node tests/studio/grade.cjs
if ($LASTEXITCODE) { throw "Color grading tests failed" }
node tests/studio/fx.cjs
if ($LASTEXITCODE) { throw "Effects and transitions tests failed" }
node tests/studio/take.cjs
if ($LASTEXITCODE) { throw "Recording import tests failed" }
node tests/studio/library.cjs
if ($LASTEXITCODE) { throw "Library and proxy tests failed" }
$root = "$Installed\resources\app"
$package = "$root\package.json"
$original = [IO.File]::ReadAllBytes($package)
$studio = $null
try {
    Copy-Item tests/studio/ui.cjs "$root\ui.cjs"
    (Get-Content $package -Raw).Replace('"main.js"','"ui.cjs"') | Set-Content -Encoding utf8 $package
    Add-Type -AssemblyName UIAutomationClient
    Add-Type -AssemblyName UIAutomationTypes
    $studio = Start-Process "$Installed\NowayShotStudio.exe" -PassThru
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $tapped = $false
    while (!$studio.HasExited -and $timer.Elapsed.TotalSeconds -lt 300) {
        Start-Sleep -Milliseconds 600
        if ($tapped) { continue }
        $rec = Get-Process -Name NowayShot -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq "$Installed\NowayShot.exe" -and $_.MainWindowHandle.ToInt64() }
        if (!$rec) { continue }
        $rootUi = [Windows.Automation.AutomationElement]::FromHandle($rec.MainWindowHandle)
        $match = [Windows.Automation.PropertyCondition]::new([Windows.Automation.AutomationElement]::AutomationIdProperty,"Record")
        $button = $rootUi.FindFirst([Windows.Automation.TreeScope]::Descendants,$match)
        if (!$button -or !$button.Current.IsEnabled) { continue }
        $invoke = $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
        $invoke.Invoke()
        $ready = [Diagnostics.Stopwatch]::StartNew()
        do {
            Start-Sleep -Milliseconds 300
            $rec.Refresh()
            if ($ready.Elapsed.TotalSeconds -gt 35 -or $rec.HasExited) { throw "Recorder did not start. Last state $($rec.MainWindowTitle)" }
        } until ($rootUi.Current.Name -like 'RECORDING*')
        Write-Host "Recorder active after $($ready.ElapsedMilliseconds) ms"
        Start-Sleep -Seconds 5
        $invoke.Invoke()
        $tapped = $true
    }
    if (!$studio.HasExited) { $studio.Kill(); throw "Studio UI test timed out" }
    if ($studio.ExitCode -ne 0 -or !$tapped) { throw "Studio UI checks failed" }
    ffmpeg -hide_banner -loglevel error -xerror -i "$qa\Studio test.mp4" -f null -
    if ($LASTEXITCODE) { throw "Could not decode the Studio export" }
} finally {
    if (Test-Path "$qa\qa.log") { Get-Content "$qa\qa.log" }
    [IO.File]::WriteAllBytes($package,$original)
    Remove-Item -LiteralPath "$root\ui.cjs" -ErrorAction SilentlyContinue
}
