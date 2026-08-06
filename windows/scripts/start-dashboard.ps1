[CmdletBinding()]
param(
  [int]$Port = 0,
  [switch]$NoOpen,
  [switch]$ForceRestart
)

$ErrorActionPreference = 'Stop'
$dashboardRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\dashboard'))
$server = [System.IO.Path]::GetFullPath((Join-Path $dashboardRoot 'server.mjs'))
$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) { $node = Get-Command node -ErrorAction SilentlyContinue }
if (-not $node) { throw 'Node.js is required to run the Codex Dashboard.' }
$arguments = @($server, '--port', "$Port", '--sessions', (Join-Path $env:USERPROFILE '.codex\sessions'))
$stateRoot = Join-Path $env:LOCALAPPDATA 'CodexDreamSkin'
New-Item -ItemType Directory -Force -Path $stateRoot | Out-Null
$statePath = Join-Path $stateRoot 'dashboard.state.json'
$existing = $null
if (Test-Path -LiteralPath $statePath) { try { $existing = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json } catch {} }
if ($existing -and $existing.pid) {
  $old = Get-Process -Id ([int]$existing.pid) -ErrorAction SilentlyContinue
  if ($old) {
    $oldInfo = Get-CimInstance Win32_Process -Filter "ProcessId = $([int]$existing.pid)" -ErrorAction SilentlyContinue
    if (-not $oldInfo -or $oldInfo.Name -notin @('node.exe','node')) { $old = $null }
    elseif ($oldInfo.CommandLine -notlike "*$server*") { $old = $null }
  }
  if ($old -and -not $ForceRestart) { throw "Codex Dashboard is already running (PID $($existing.pid)). Use -ForceRestart or stop-dashboard.ps1 first." }
  if ($old) { Stop-Process -Id $old.Id -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 250 }
}
# Recover orphaned Dashboard processes from older versions only when their full
# command line points at this repository's server entry point.
$orphaned = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
  $_.Name -in @('node.exe','node') -and $_.CommandLine -like "*$server*"
})
foreach ($candidate in $orphaned) {
  if (-not $existing -or [int]$candidate.ProcessId -ne [int]$existing.pid) {
    Stop-Process -Id ([int]$candidate.ProcessId) -Force -ErrorAction SilentlyContinue
  }
}
$runId = [guid]::NewGuid().ToString('N')
$stdoutPath = Join-Path $stateRoot "dashboard.stdout.$runId.log"
$stderrPath = Join-Path $stateRoot "dashboard.stderr.$runId.log"
New-Item -ItemType File -Path $stdoutPath -Force | Out-Null
New-Item -ItemType File -Path $stderrPath -Force | Out-Null
$process = Start-Process -FilePath $node.Source -ArgumentList $arguments -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdoutPath -RedirectStandardError $stderrPath
$state = [pscustomobject]@{ schemaVersion = 1; pid = $process.Id; startedAt = (Get-Date).ToUniversalTime().ToString('o'); port = $null; url = $null; stdoutPath = $stdoutPath; stderrPath = $stderrPath }
$state | ConvertTo-Json -Compress | Set-Content -LiteralPath $statePath -Encoding utf8
$deadline = (Get-Date).AddSeconds(5)
$url = $null
while ((Get-Date) -lt $deadline -and -not $url) {
  Start-Sleep -Milliseconds 120
  try { $output = Get-Content -LiteralPath $stdoutPath -Raw -ErrorAction SilentlyContinue } catch { $output = $null }
  if ($output) { try { $info = ($output.Trim().Split("`n") | Select-Object -Last 1) | ConvertFrom-Json; $url = "$($info.url)" } catch {} }
  if ($process.HasExited -and -not $url) { throw "Dashboard server exited during startup. See $stderrPath" }
}
if (-not $url) {
  if (-not $process.HasExited) { Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue }
  Remove-Item -LiteralPath $statePath -Force -ErrorAction SilentlyContinue
  throw "Dashboard server did not report a listening URL. See $stderrPath"
}
$info | Add-Member -NotePropertyName pid -NotePropertyValue $process.Id -Force
$info | Add-Member -NotePropertyName startedAt -NotePropertyValue $state.startedAt -Force
$info | Add-Member -NotePropertyName stdoutPath -NotePropertyValue $stdoutPath -Force
$info | Add-Member -NotePropertyName stderrPath -NotePropertyValue $stderrPath -Force
$info | ConvertTo-Json -Compress | Set-Content -LiteralPath $statePath -Encoding utf8
if (-not $NoOpen) {
  $edgeCandidates = @(
    (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe')
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) }
  if ($edgeCandidates.Count -gt 0) { Start-Process -FilePath $edgeCandidates[0] -ArgumentList @("--app=$url", '--disable-features=msEdgeSidebarV2') | Out-Null }
  else { Start-Process $url | Out-Null }
}
Write-Host "Codex Dashboard is running at $url"
