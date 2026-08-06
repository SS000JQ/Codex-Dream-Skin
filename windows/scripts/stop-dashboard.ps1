[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$stateRoot = Join-Path $env:LOCALAPPDATA 'CodexDreamSkin'
$statePath = Join-Path $stateRoot 'dashboard.state.json'
if (-not (Test-Path -LiteralPath $statePath)) {
  $server = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\dashboard\server.mjs'))
  $orphans = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -in @('node.exe','node') -and $_.CommandLine -like "*$server*" })
  foreach ($orphan in $orphans) { Stop-Process -Id ([int]$orphan.ProcessId) -Force -ErrorAction SilentlyContinue }
  Write-Host 'Codex Dashboard is not running.'; exit 0
}
try { $state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json } catch { Remove-Item -LiteralPath $statePath -Force; Write-Host 'Removed invalid Dashboard state.'; exit 0 }
if ($state.pid) {
  $process = Get-Process -Id ([int]$state.pid) -ErrorAction SilentlyContinue
  if ($process) {
    $server = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\dashboard\server.mjs'))
    $processInfo = Get-CimInstance Win32_Process -Filter "ProcessId = $([int]$state.pid)" -ErrorAction SilentlyContinue
    if (-not $processInfo -or $processInfo.Name -notin @('node.exe','node') -or $processInfo.CommandLine -notlike "*$server*") {
      throw 'Dashboard state points to a process that cannot be verified as this Dashboard instance.'
    }
    Stop-Process -Id $process.Id -Force
    try { $process.WaitForExit(5000) } catch {}
    Write-Host "Stopped Codex Dashboard process $($process.Id)."
  } else { Write-Host 'Codex Dashboard process is already stopped.' }
}
Remove-Item -LiteralPath $statePath -Force -ErrorAction SilentlyContinue
foreach ($log in @($state.stdoutPath, $state.stderrPath)) {
  if ($log -and (Test-Path -LiteralPath $log)) { Remove-Item -LiteralPath $log -Force -ErrorAction SilentlyContinue }
}
$server = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\dashboard\server.mjs'))
$orphans = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -in @('node.exe','node') -and $_.CommandLine -like "*$server*" })
foreach ($orphan in $orphans) { Stop-Process -Id ([int]$orphan.ProcessId) -Force -ErrorAction SilentlyContinue }
