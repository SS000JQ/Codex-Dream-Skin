$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
. (Join-Path $root 'windows\scripts\config-utf8.ps1')

$testRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('dream-skin-atomic-' + [guid]::NewGuid().ToString('N'))
$target = Join-Path $testRoot 'config.toml'
try {
  New-Item -ItemType Directory -Path $testRoot | Out-Null
  [System.IO.File]::WriteAllText($target, 'before')
  $expected = [System.IO.File]::ReadAllBytes($target)

  Write-DreamSkinUtf8FileAtomically -Path $target -Content 'after' -ExpectedBytes $expected

  if ([System.IO.File]::ReadAllText($target) -cne 'after') {
    throw 'Atomic replacement did not publish the new content.'
  }
  $artifacts = @(Get-ChildItem -LiteralPath $testRoot -Force | Where-Object { $_.Name -ne 'config.toml' })
  if ($artifacts.Count -ne 0) {
    throw 'Atomic replacement left a temporary or backup artifact.'
  }
  Write-Output 'PASS: atomic replacement works on Windows PowerShell 5.1.'
} finally {
  if (Test-Path -LiteralPath $testRoot) {
    Remove-Item -LiteralPath $testRoot -Recurse -Force
  }
}
