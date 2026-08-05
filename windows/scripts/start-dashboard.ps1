[CmdletBinding()]
param(
  [int]$Port = 0,
  [switch]$NoOpen
)

$ErrorActionPreference = 'Stop'
$dashboardRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\dashboard'))
$server = Join-Path $dashboardRoot 'server.mjs'
$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) { $node = Get-Command node -ErrorAction SilentlyContinue }
if (-not $node) { throw 'Node.js is required to run the Codex Dashboard.' }
$arguments = @($server, '--port', "$Port", '--sessions', (Join-Path $env:USERPROFILE '.codex\sessions'))
$stateRoot = Join-Path $env:LOCALAPPDATA 'CodexDreamSkin'
New-Item -ItemType Directory -Force -Path $stateRoot | Out-Null
$stdoutPath = Join-Path $stateRoot 'dashboard.stdout.log'
$stderrPath = Join-Path $stateRoot 'dashboard.stderr.log'
$process = Start-Process -FilePath $node.Source -ArgumentList $arguments -WindowStyle Hidden -PassThru -RedirectStandardOutput $stdoutPath -RedirectStandardError $stderrPath
$deadline = (Get-Date).AddSeconds(5)
$url = $null
while ((Get-Date) -lt $deadline -and -not $url) {
  Start-Sleep -Milliseconds 120
  try { $output = Get-Content -LiteralPath $stdoutPath -Raw -ErrorAction SilentlyContinue } catch { $output = $null }
  if ($output) { try { $info = ($output.Trim().Split("`n") | Select-Object -Last 1) | ConvertFrom-Json; $url = "$($info.url)" } catch {} }
  if ($process.HasExited -and -not $url) { throw "Dashboard server exited during startup. See $stderrPath" }
}
if (-not $url) { throw "Dashboard server did not report a listening URL. See $stderrPath" }
if (-not $NoOpen) {
  $edgeCandidates = @(
    (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe')
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) }
  if ($edgeCandidates.Count -gt 0) { Start-Process -FilePath $edgeCandidates[0] -ArgumentList @("--app=$url", '--disable-features=msEdgeSidebarV2') | Out-Null }
  else { Start-Process $url | Out-Null }
}
Write-Host "Codex Dashboard is running at $url"
