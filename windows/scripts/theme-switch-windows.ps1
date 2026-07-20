[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$ThemeId,
  [Parameter(Mandatory = $true)][string]$StateRoot,
  [Parameter(Mandatory = $true)][string]$SkillRoot
)
$ErrorActionPreference = 'Stop'
if ($ThemeId -cnotmatch '^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$') { throw 'Theme ID is invalid.' }
. (Join-Path $SkillRoot 'scripts\common-windows.ps1')
. (Join-Path $SkillRoot 'scripts\theme-windows.ps1')
$lock = Enter-DreamSkinOperationLock
try {
  $paths = Initialize-DreamSkinThemeStore -SkillRoot $SkillRoot -StateRoot $StateRoot
  $theme = @(Get-DreamSkinSavedThemes -StateRoot $StateRoot | Where-Object { $_.Id -ceq $ThemeId })
  if ($theme.Count -ne 1) { throw 'Theme ID is unknown or ambiguous.' }
  $active = Use-DreamSkinSavedTheme -ThemeDirectory $theme[0].Path -StateRoot $StateRoot
  [ordered]@{ ok = $true; themeId = $active.Theme.id; name = $active.Theme.name } | ConvertTo-Json -Compress
} finally { Exit-DreamSkinOperationLock -Mutex $lock }
