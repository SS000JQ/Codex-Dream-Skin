[CmdletBinding()]
param(
  [switch]$Remove
)

$ErrorActionPreference = 'Stop'
$skillRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$startScript = Join-Path $PSScriptRoot 'start-dashboard.ps1'
$stopScript = Join-Path $PSScriptRoot 'stop-dashboard.ps1'
$desktop = [Environment]::GetFolderPath('Desktop')
$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Codex Dream Skin'
$shell = New-Object -ComObject WScript.Shell
$powershell = (Get-Command powershell.exe -ErrorAction Stop).Source
$targets = @(
  @{ Path = (Join-Path $desktop 'Codex Dashboard.lnk'); Args = "-NoProfile -ExecutionPolicy Bypass -File `"$startScript`""; Description = 'Open the Codex usage dashboard' },
  @{ Path = (Join-Path $desktop 'Codex Dashboard - Stop.lnk'); Args = "-NoProfile -ExecutionPolicy Bypass -File `"$stopScript`""; Description = 'Stop the Codex usage dashboard' }
)
if ($Remove) {
  foreach ($target in $targets) { Remove-Item -LiteralPath $target.Path -Force -ErrorAction SilentlyContinue }
  Remove-Item -LiteralPath $startMenu -Recurse -Force -ErrorAction SilentlyContinue
  Write-Host 'Codex Dashboard shortcuts removed.'
  exit 0
}
New-Item -ItemType Directory -Force -Path $startMenu | Out-Null
foreach ($target in $targets) {
  $shortcut = $shell.CreateShortcut($target.Path)
  $shortcut.TargetPath = $powershell
  $shortcut.Arguments = $target.Args
  $shortcut.WorkingDirectory = $skillRoot
  $shortcut.Description = $target.Description
  $shortcut.Save()
  $menuShortcut = $shell.CreateShortcut((Join-Path $startMenu ([System.IO.Path]::GetFileName($target.Path))))
  $menuShortcut.TargetPath = $powershell
  $menuShortcut.Arguments = $target.Args
  $menuShortcut.WorkingDirectory = $skillRoot
  $menuShortcut.Description = $target.Description
  $menuShortcut.Save()
}
Write-Host 'Codex Dashboard shortcuts installed on the Desktop and Start Menu.'
