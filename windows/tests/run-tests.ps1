[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
. (Join-Path $Root 'scripts\common-windows.ps1')
. (Join-Path $Root 'scripts\theme-windows.ps1')

$temporaryRoot = Join-Path ([System.IO.Path]::GetTempPath()) "codex-dream-skin-tests-$PID-$([guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory -Path $temporaryRoot | Out-Null

try {
  $configPath = Join-Path $temporaryRoot 'config.toml'
  $backupPath = Join-Path $temporaryRoot 'config.before-dream-skin.toml'
  $projectName = -join @([char]0x4EE3, [char]0x7801, [char]0x9879, [char]0x76EE, [char]0x7532)
  $laterValue = -join @([char]0x4FDD, [char]0x7559)
  $sample = "model = `"gpt-5`"`r`n`r`n[other]`r`nappearanceTheme = `"keep-other`"`r`n`r`n[projects.'C:\$projectName']`r`ntrust_level = `"trusted`"`r`n`r`n[desktop]`r`nappearanceTheme = `"system`"`r`nappearanceLightCodeThemeId = `"theme-`$special`"`r`n"
  $utf8NoBom = [System.Text.UTF8Encoding]::new($false, $true)
  [System.IO.File]::WriteAllText($configPath, $sample, $utf8NoBom)
  $originalBytes = [System.IO.File]::ReadAllBytes($configPath)

  Install-DreamSkinBaseTheme -ConfigPath $configPath -BackupPath $backupPath
  $installed = Read-DreamSkinUtf8File -Path $configPath
  if (-not $installed.Contains($projectName) -or $installed -notmatch 'appearanceTheme = "system"' -or
    $installed -notmatch 'appearanceLightCodeThemeId = "codex"') {
    throw 'Install changed a non-ASCII project name or failed to preserve the native appearance.'
  }
  if (-not (Test-Path -LiteralPath (Get-DreamSkinAppearanceMarkerPath -BackupPath $backupPath))) {
    throw 'Install did not record the appearance-preservation marker.'
  }
  $backupBytes = [System.IO.File]::ReadAllBytes($backupPath)
  if ([Convert]::ToBase64String($backupBytes) -cne [Convert]::ToBase64String($originalBytes)) {
    throw 'Install did not preserve an exact pre-change config backup.'
  }

  $written = [System.IO.File]::ReadAllBytes($configPath)
  if ($written.Length -ge 3 -and $written[0] -eq 0xEF -and $written[1] -eq 0xBB -and $written[2] -eq 0xBF) {
    throw 'Config writer added an unexpected UTF-8 BOM.'
  }

  $installed += "afterInstall = `"$laterValue`"`r`n"
  $installed = $installed -replace 'appearanceTheme = "system"', 'appearanceTheme = "dark"'
  Write-DreamSkinUtf8FileAtomically -Path $configPath -Content $installed
  Restore-DreamSkinBaseTheme -ConfigPath $configPath -BackupPath $backupPath
  $restored = Read-DreamSkinUtf8File -Path $configPath
  if (-not $restored.Contains($projectName) -or -not $restored.Contains($laterValue)) {
    throw 'Restore changed a project name or unrelated post-install setting.'
  }
  if ($restored -notmatch 'appearanceTheme = "dark"' -or -not $restored.Contains('appearanceLightCodeThemeId = "theme-$special"')) {
    throw 'Restore overwrote the user appearance or failed to restore the light code theme.'
  }
  if ($restored -notmatch '(?ms)^\[other\].*?appearanceTheme = "keep-other"') {
    throw 'Restore changed an appearance key outside the desktop section.'
  }

  $legacyConfigPath = Join-Path $temporaryRoot 'legacy-light.toml'
  $legacyBackupPath = Join-Path $temporaryRoot 'legacy-light.before.toml'
  $legacyCurrent = "[desktop]`r`n$($script:DreamSkinLegacyAppearanceTheme)`r`n$($script:DreamSkinManagedLightCodeTheme)`r`n$($script:DreamSkinManagedLightChromeTheme)`r`n"
  $legacyOriginal = "[desktop]`r`nappearanceTheme = `"system`"`r`nappearanceLightCodeThemeId = `"theme-original`"`r`nappearanceLightChromeTheme = { surface = `"original`" }`r`n"
  [System.IO.File]::WriteAllText($legacyConfigPath, $legacyCurrent, $utf8NoBom)
  [System.IO.File]::WriteAllText($legacyBackupPath, $legacyOriginal, $utf8NoBom)
  Install-DreamSkinBaseTheme -ConfigPath $legacyConfigPath -BackupPath $legacyBackupPath
  $legacyMigrated = Read-DreamSkinUtf8File -Path $legacyConfigPath
  if ($legacyMigrated -notmatch 'appearanceTheme = "system"' -or
    $legacyMigrated -notmatch 'appearanceLightCodeThemeId = "codex"') {
    throw 'Exact legacy managed light trio was not migrated to the saved native appearance.'
  }
  $legacyMigrated = $legacyMigrated -replace 'appearanceTheme = "system"', 'appearanceTheme = "dark"'
  Write-DreamSkinUtf8FileAtomically -Path $legacyConfigPath -Content $legacyMigrated
  Restore-DreamSkinBaseTheme -ConfigPath $legacyConfigPath -BackupPath $legacyBackupPath
  if ((Read-DreamSkinUtf8File -Path $legacyConfigPath) -notmatch 'appearanceTheme = "dark"') {
    throw 'A current install restore overwrote the user appearance after legacy migration.'
  }

  $lfConfigPath = Join-Path $temporaryRoot 'config-lf.toml'
  $lfBackupPath = Join-Path $temporaryRoot 'config-lf.before.toml'
  $lfOriginal = "model = `"gpt-5`"`n[projects.'C:\$projectName']`ntrust_level = `"trusted`"`n"
  [System.IO.File]::WriteAllText($lfConfigPath, $lfOriginal, $utf8NoBom)
  Install-DreamSkinBaseTheme -ConfigPath $lfConfigPath -BackupPath $lfBackupPath
  $lfInstalled = Read-DreamSkinUtf8File -Path $lfConfigPath
  if ($lfInstalled.Contains("`r") -or $lfInstalled -notmatch '(?m)^\[desktop\]$') {
    throw 'Install did not preserve LF line endings or create the desktop section.'
  }
  Restore-DreamSkinBaseTheme -ConfigPath $lfConfigPath -BackupPath $lfBackupPath
  $lfRestored = Read-DreamSkinUtf8File -Path $lfConfigPath
  if ($lfRestored.Contains("`r") -or $lfRestored -match '(?m)^\[desktop\]$' -or -not $lfRestored.Contains($projectName)) {
    throw 'Restore did not preserve LF content or remove the generated empty desktop section.'
  }

  $quotedConfigPath = Join-Path $temporaryRoot 'config-quoted.toml'
  $quotedBackupPath = Join-Path $temporaryRoot 'config-quoted.before.toml'
  $quotedOriginal = "[`"desktop`"] # retained comment`r`n`"appearanceTheme`" = `"system`"`r`n'appearanceLightCodeThemeId' = `"theme-`$special`"`r`n"
  [System.IO.File]::WriteAllText($quotedConfigPath, $quotedOriginal, $utf8NoBom)
  Install-DreamSkinBaseTheme -ConfigPath $quotedConfigPath -BackupPath $quotedBackupPath
  $quotedInstalled = Read-DreamSkinUtf8File -Path $quotedConfigPath
  if ([regex]::Matches($quotedInstalled, '(?m)^\s*\[(?:"desktop"|desktop)\]').Count -ne 1) {
    throw 'A commented or quoted desktop table was duplicated during install.'
  }
  Restore-DreamSkinBaseTheme -ConfigPath $quotedConfigPath -BackupPath $quotedBackupPath
  if ((Read-DreamSkinUtf8File -Path $quotedConfigPath) -cne $quotedOriginal) {
    throw 'Quoted desktop keys or a table-header comment were not restored exactly.'
  }

  $singleLineArrayPath = Join-Path $temporaryRoot 'config-single-line-array.toml'
  $singleLineArrayBackup = Join-Path $temporaryRoot 'config-single-line-array.before.toml'
  $singleLineArray = "labels = [`"name[1]`", `"#tag]`"]`r`n"
  [System.IO.File]::WriteAllText($singleLineArrayPath, $singleLineArray, $utf8NoBom)
  Install-DreamSkinBaseTheme -ConfigPath $singleLineArrayPath -BackupPath $singleLineArrayBackup
  if (-not (Read-DreamSkinUtf8File -Path $singleLineArrayPath).Contains($singleLineArray.TrimEnd())) {
    throw 'A safe single-line array containing bracket text was changed or rejected.'
  }

  foreach ($unsupported in @(
    'desktop.appearanceTheme = "system"',
    'desktop = { appearanceTheme = "system" }',
    '[[desktop]]',
    '[desktop.appearanceTheme]',
    '["desktop".layout]',
    '["desk\u0074op".layout]',
    '["desk\u0074op"]',
    "note = `"`"`"fake`r`n[desktop]`r`nappearanceTheme = `"dark`"`r`n`"`"`"",
    "[desktop]`r`nappearanceTheme = [`r`n  `"light`"`r`n]",
    "[desktop]`r`nlayout = [`r`n  [1, 2],`r`n  [3, 4],`r`n]`r`nappearanceTheme = `"dark`"",
    "[desktop]`r`nlayout = [`"]`",`r`n  [`"[`", `"]`"],`r`n]`r`nappearanceTheme = `"dark`""
  )) {
    $unsupportedPath = Join-Path $temporaryRoot ("unsupported-$([guid]::NewGuid().ToString('N')).toml")
    $unsupportedBackup = "$unsupportedPath.before"
    [System.IO.File]::WriteAllText($unsupportedPath, $unsupported, $utf8NoBom)
    $unsupportedRejected = $false
    try { Install-DreamSkinBaseTheme -ConfigPath $unsupportedPath -BackupPath $unsupportedBackup } catch { $unsupportedRejected = $true }
    if (-not $unsupportedRejected -or (Test-Path -LiteralPath $unsupportedBackup)) {
      throw "Unsupported TOML desktop representation was not rejected safely: $unsupported"
    }
  }

  $recoveryPath = Join-Path $temporaryRoot 'config.before-recovery.toml'
  Write-DreamSkinUtf8FileAtomically -Path $configPath -Content 'intentionally changed'
  Restore-DreamSkinConfigBackup -ConfigPath $configPath -BackupPath $backupPath -RecoveryBackupPath $recoveryPath
  $recoveredBytes = [System.IO.File]::ReadAllBytes($configPath)
  if ([Convert]::ToBase64String($recoveredBytes) -cne [Convert]::ToBase64String($originalBytes)) {
    throw 'Exact config recovery did not restore the original bytes.'
  }
  if ((Read-DreamSkinUtf8File -Path $recoveryPath) -cne 'intentionally changed') {
    throw 'Exact config recovery did not preserve the replaced current config.'
  }
  $archivePath = Join-Path $temporaryRoot 'config.restored.toml'
  Archive-DreamSkinConfigBackup -BackupPath $backupPath -ArchivePath $archivePath
  if ((Test-Path -LiteralPath $backupPath) -or -not (Test-Path -LiteralPath $archivePath)) {
    throw 'Completed config backup was not archived for a safe future reinstall.'
  }
  $secondBaseline = "[desktop]`r`nappearanceTheme = `"dark`"`r`n"
  [System.IO.File]::WriteAllText($configPath, $secondBaseline, $utf8NoBom)
  $secondBaselineBytes = [System.IO.File]::ReadAllBytes($configPath)
  Install-DreamSkinBaseTheme -ConfigPath $configPath -BackupPath $backupPath
  if (-not (Test-DreamSkinBytesEqual -Left $secondBaselineBytes -Right ([System.IO.File]::ReadAllBytes($backupPath)))) {
    throw 'Reinstall did not capture a fresh config baseline after completed restore.'
  }

  $invalidPath = Join-Path $temporaryRoot 'invalid.toml'
  $invalidBackupPath = Join-Path $temporaryRoot 'invalid.before.toml'
  [System.IO.File]::WriteAllBytes($invalidPath, [byte[]](0x66, 0x6f, 0x80))
  $rejected = $false
  try { Install-DreamSkinBaseTheme -ConfigPath $invalidPath -BackupPath $invalidBackupPath } catch { $rejected = $true }
  if (-not $rejected -or (Test-Path -LiteralPath $invalidBackupPath)) {
    throw 'Invalid UTF-8 input was not rejected before backup creation.'
  }
  $utf16Path = Join-Path $temporaryRoot 'utf16.toml'
  $utf16BackupPath = Join-Path $temporaryRoot 'utf16.before.toml'
  [System.IO.File]::WriteAllText($utf16Path, 'model = "gpt-5"', [System.Text.Encoding]::Unicode)
  $utf16Rejected = $false
  try { Install-DreamSkinBaseTheme -ConfigPath $utf16Path -BackupPath $utf16BackupPath } catch { $utf16Rejected = $true }
  if (-not $utf16Rejected -or (Test-Path -LiteralPath $utf16BackupPath)) {
    throw 'A UTF-16 config was silently transcoded instead of being rejected.'
  }
  $utf16NoBomPath = Join-Path $temporaryRoot 'utf16-no-bom.toml'
  $utf16NoBomBackupPath = Join-Path $temporaryRoot 'utf16-no-bom.before.toml'
  [System.IO.File]::WriteAllBytes($utf16NoBomPath, [System.Text.Encoding]::Unicode.GetBytes('model = "gpt-5"'))
  $utf16NoBomRejected = $false
  try { Install-DreamSkinBaseTheme -ConfigPath $utf16NoBomPath -BackupPath $utf16NoBomBackupPath } catch { $utf16NoBomRejected = $true }
  if (-not $utf16NoBomRejected -or (Test-Path -LiteralPath $utf16NoBomBackupPath)) {
    throw 'A BOM-less UTF-16 config was silently treated as UTF-8 instead of being rejected.'
  }
  $racePath = Join-Path $temporaryRoot 'race.toml'
  [System.IO.File]::WriteAllText($racePath, 'before', $utf8NoBom)
  $raceExpected = [System.IO.File]::ReadAllBytes($racePath)
  [System.IO.File]::WriteAllText($racePath, 'after', $utf8NoBom)
  $raceRejected = $false
  try { Assert-DreamSkinFileUnchanged -Path $racePath -ExpectedBytes $raceExpected } catch { $raceRejected = $true }
  if (-not $raceRejected) { throw 'Concurrent config modification was not detected.' }
  $conditionalWriteRejected = $false
  try {
    Write-DreamSkinUtf8FileAtomically -Path $racePath -Content 'replacement' -ExpectedBytes $raceExpected
  } catch {
    $conditionalWriteRejected = $true
  }
  if (-not $conditionalWriteRejected -or (Read-DreamSkinUtf8File -Path $racePath) -cne 'after') {
    throw 'Conditional atomic write replaced newer config content.'
  }

  if (-not (Test-DreamSkinWebSocketUrl -Value 'ws://127.0.0.1:9335/devtools/page/test' -Port 9335)) {
    throw 'PowerShell loopback WebSocket validation rejected a safe target.'
  }
  foreach ($unsafe in @(
    'ws://example.com:9335/devtools/page/test',
    'ws://127.0.0.1:9336/devtools/page/test',
    'wss://127.0.0.1:9335/devtools/page/test',
    'ws://user@127.0.0.1:9335/devtools/page/test',
    'ws://127.0.0.1:9335/unexpected/test',
    'ws://127.0.0.1:9335/devtools/page/test?query=1'
  )) {
    if (Test-DreamSkinWebSocketUrl -Value $unsafe -Port 9335) { throw "Accepted unsafe CDP target: $unsafe" }
  }
  $safePageTarget = [pscustomobject]@{
    id = 'page-123'
    type = 'page'
    url = 'app://codex/'
    webSocketDebuggerUrl = 'ws://127.0.0.1:9335/devtools/page/page-123'
  }
  if (-not (Test-DreamSkinCdpPageTarget -Target $safePageTarget -Port 9335)) {
    throw 'A valid same-ID CDP page target was rejected.'
  }
  foreach ($unsafePageTarget in @(
    [pscustomobject]@{ id = 'page-123'; type = 'page'; url = 'app://codex/'; webSocketDebuggerUrl = 'ws://127.0.0.1:9335/devtools/browser/page-123' },
    [pscustomobject]@{ id = 'other-page'; type = 'page'; url = 'app://codex/'; webSocketDebuggerUrl = 'ws://127.0.0.1:9335/devtools/page/page-123' },
    [pscustomobject]@{ id = 123; type = 'page'; url = 'app://codex/'; webSocketDebuggerUrl = 'ws://127.0.0.1:9335/devtools/page/123' },
    [pscustomobject]@{ id = 'page-123'; type = 'other'; url = 'app://codex/'; webSocketDebuggerUrl = 'ws://127.0.0.1:9335/devtools/page/page-123' }
  )) {
    if (Test-DreamSkinCdpPageTarget -Target $unsafePageTarget -Port 9335) {
      throw 'Accepted an inconsistent CDP page target.'
    }
  }
  $watchCommand = '"C:\Program Files\nodejs\node.exe" "C:\Dream Skin\injector.mjs" --watch --port 9335 --browser-id browser-123'
  if (-not (Test-DreamSkinCommandLineToken -CommandLine $watchCommand -Token 'C:\Dream Skin\injector.mjs') -or
    (Test-DreamSkinCommandLineToken -CommandLine $watchCommand -Token 'Dream Skin\injector.mjs')) {
    throw 'Injector command-line token validation is not boundary-safe.'
  }
  if (-not (Test-DreamSkinBrowserId -Value 'browser-123') -or
    (Test-DreamSkinBrowserId -Value 'browser 123')) {
    throw 'CDP browser ID validation is not boundary-safe.'
  }
  $quotedProfile = ConvertTo-DreamSkinProcessArgument -Value '--user-data-dir=C:\Dream Skin\Profile\'
  if ($quotedProfile -cne '"--user-data-dir=C:\Dream Skin\Profile\\"') {
    throw 'Process argument quoting did not protect spaces and a trailing backslash.'
  }

  $statePath = Join-Path $temporaryRoot 'state.json'
  $state = [pscustomobject]@{
    schemaVersion = 3
    platform = 'windows'
    port = 9335
    injectorPid = 1234
    injectorStartedAt = '2026-01-01T00:00:00.0000000Z'
    injectorPath = 'C:\Dream Skin\injector.mjs'
    nodePath = 'C:\Program Files\nodejs\node.exe'
    codexExe = 'C:\Program Files\WindowsApps\OpenAI.Codex\app\ChatGPT.exe'
    codexPackageRoot = 'C:\Program Files\WindowsApps\OpenAI.Codex'
    codexPackageFullName = 'OpenAI.Codex_1.2.3.4_x64__test'
    codexPackageFamilyName = 'OpenAI.Codex_test'
    browserId = 'browser-123'
  }
  Write-DreamSkinState -Path $statePath -State $state
  $loadedState = Read-DreamSkinState -Path $statePath
  if ($loadedState.schemaVersion -ne 3 -or $loadedState.port -ne 9335 -or
    $loadedState.browserId -cne 'browser-123') { throw 'State round-trip failed.' }
  $missingIdentityState = [pscustomobject]@{ schemaVersion = 3; platform = 'windows'; port = 9335 }
  Write-DreamSkinState -Path $statePath -State $missingIdentityState
  $missingIdentityRejected = $false
  try { $null = Read-DreamSkinState -Path $statePath } catch { $missingIdentityRejected = $true }
  if (-not $missingIdentityRejected) { throw 'Schema 3 accepted a state missing process and package identity.' }
  $legacyState = [pscustomobject]@{ schemaVersion = 2; platform = 'windows'; port = 9335; injectorPid = 1234 }
  Write-DreamSkinState -Path $statePath -State $legacyState
  if ((Read-DreamSkinState -Path $statePath).schemaVersion -ne 2) {
    throw 'A supported schema 2 state was rejected.'
  }

  $fakePackageRoot = Join-Path $temporaryRoot 'OpenAI.Codex_1.2.3.4_x64__test'
  $fakeExecutable = Join-Path $fakePackageRoot 'app\ChatGPT.exe'
  New-Item -ItemType Directory -Path (Split-Path -Parent $fakeExecutable) -Force | Out-Null
  [System.IO.File]::WriteAllBytes($fakeExecutable, [byte[]]@())
  $fakePackage = [pscustomobject]@{
    Name = 'OpenAI.Codex'
    InstallLocation = $fakePackageRoot
    PackageFullName = 'OpenAI.Codex_1.2.3.4_x64__test'
    PackageFamilyName = 'OpenAI.Codex_test'
    SignatureKind = 'Store'
    IsDevelopmentMode = $false
    Version = [version]'1.2.3.4'
  }
  $fakeInstall = ConvertTo-DreamSkinCodexInstall -Package $fakePackage
  if ($null -eq $fakeInstall -or $fakeInstall.PackageFullName -cne $fakePackage.PackageFullName -or
    -not (Test-DreamSkinPathEqual -Left $fakeInstall.Executable -Right $fakeExecutable)) {
    throw 'Registered Appx package identity conversion failed.'
  }
  $fakePackage.SignatureKind = 'Developer'
  if ($null -ne (ConvertTo-DreamSkinCodexInstall -Package $fakePackage)) {
    throw 'A non-Store Appx package was accepted as official Codex.'
  }
  $fakePackage.SignatureKind = 'Store'
  $pathOnlyState = [pscustomobject]@{
    codexExe = $fakeExecutable
    codexPackageRoot = $fakePackageRoot
    codexVersion = '1.2.3.4'
  }
  if ($null -eq (Get-DreamSkinCodexStatePathCandidate -State $pathOnlyState)) {
    throw 'A structurally valid legacy Codex path was not recognized for read-only activity checks.'
  }
  if ($null -eq (Resolve-DreamSkinCodexInstallFromState -State $pathOnlyState `
    -RegisteredInstalls @($fakeInstall))) {
    throw 'A legacy state path was not revalidated against a registered Store package.'
  }
  $verifiedPackageState = [pscustomobject]@{
    codexExe = $fakeExecutable
    codexPackageRoot = $fakePackageRoot
    codexVersion = '1.2.3.4'
    codexPackageFullName = $fakePackage.PackageFullName
    codexPackageFamilyName = $fakePackage.PackageFamilyName
  }
  $resolvedInstall = Resolve-DreamSkinCodexInstallFromState -State $verifiedPackageState `
    -RegisteredInstalls @($fakeInstall)
  if ($null -eq $resolvedInstall -or -not $resolvedInstall.RegisteredPackageVerified) {
    throw 'State package identity did not resolve against the registered Appx package.'
  }
  $verifiedPackageState.codexPackageFamilyName = 'OpenAI.Codex_wrong'
  if ($null -ne (Resolve-DreamSkinCodexInstallFromState -State $verifiedPackageState `
    -RegisteredInstalls @($fakeInstall))) {
    throw 'A mismatched Appx package family was accepted from state.'
  }
  Write-DreamSkinUtf8FileAtomically -Path $statePath -Content '[]'
  $badStateRejected = $false
  try { $null = Read-DreamSkinState -Path $statePath } catch { $badStateRejected = $true }
  if (-not $badStateRejected) { throw 'A non-object state file was accepted.' }
  $staleStatePath = Archive-DreamSkinStateFile -Path $statePath
  if ((Test-Path -LiteralPath $statePath) -or -not (Test-Path -LiteralPath $staleStatePath)) {
    throw 'Stale state was not preserved under an archive name.'
  }

  $themeStateRoot = Join-Path $temporaryRoot 'theme-state'
  $themePaths = Initialize-DreamSkinThemeStore -SkillRoot $Root -StateRoot $themeStateRoot
  $initialTheme = Read-DreamSkinTheme -ThemeDirectory $themePaths.Active
  if ($initialTheme.Theme.id -cne 'preset-romantic-rose' -or
    $initialTheme.Theme.name -cne '桥本有菜' -or
    $initialTheme.Theme.appearance -cne 'auto' -or
    $initialTheme.Theme.art.safeArea -cne 'left' -or
    $initialTheme.Theme.art.taskMode -cne 'ambient' -or
    [System.IO.Path]::GetExtension($initialTheme.ImagePath) -cne '.jpg') {
    throw 'Default Windows theme did not seed the Arina Hashimoto wallpaper contract.'
  }
  $initialSavedThemes = @(Get-DreamSkinSavedThemes -StateRoot $themeStateRoot)
  $iceSeaPreset = @($initialSavedThemes | Where-Object { $_.Id -ceq 'ice-sea-starlight' })
  $twilightPreset = @($initialSavedThemes | Where-Object { $_.Id -ceq 'twilight-floral-traces' })
  $clearwindPreset = @($initialSavedThemes | Where-Object { $_.Id -ceq 'clearwind-flower-song' })
  if ($initialSavedThemes.Count -ne 4 -or $iceSeaPreset.Count -ne 1 -or
    $iceSeaPreset[0].Name -cne '冰海星辉' -or
    (Split-Path -Leaf $iceSeaPreset[0].Path) -cne 'ice-sea-starlight') {
    throw 'Ice Sea Starlight was not seeded exactly once alongside the existing preset.'
  }
  if ($twilightPreset.Count -ne 1 -or
    $twilightPreset[0].Name -cne '暮光花迹' -or
    (Split-Path -Leaf $twilightPreset[0].Path) -cne 'twilight-floral-traces') {
    throw 'Twilight Floral Traces was not seeded exactly once alongside the existing presets.'
  }
  if ($clearwindPreset.Count -ne 1 -or
    $clearwindPreset[0].Name -cne '晴风花语' -or
    (Split-Path -Leaf $clearwindPreset[0].Path) -cne 'clearwind-flower-song') {
    throw 'Clearwind Flower Song was not seeded exactly once alongside the existing presets.'
  }
  $thumbnail = Join-Path $temporaryRoot 'thumbs\sample.jpg'
  & (Join-Path $Root 'scripts\theme-thumbnail-windows.ps1') `
    -InputPath (Join-Path $Root 'presets\preset-clearwind-flower-song\home-light.png') `
    -OutputPath $thumbnail -Width 320 -Height 180
  $metadata = Get-DreamSkinValidatedImageMetadata -Path $thumbnail
  if ($metadata.width -ne 320 -or $metadata.height -ne 180) {
    throw 'Theme thumbnail helper did not produce an exact 320x180 image.'
  }

  $thumbnailInputDirectory = Join-Path $temporaryRoot 'thumbnail-input-directory'
  New-Item -ItemType Directory -Path $thumbnailInputDirectory | Out-Null
  Copy-Item -LiteralPath (Join-Path $Root 'presets\preset-clearwind-flower-song\home-light.png') `
    -Destination (Join-Path $thumbnailInputDirectory 'source.png')
  $thumbnailInputJunction = Join-Path $temporaryRoot 'thumbnail-input-junction'
  $null = New-Item -ItemType Junction -Path $thumbnailInputJunction -Target $thumbnailInputDirectory
  $thumbnailInputReparseRejected = $false
  try {
    & (Join-Path $Root 'scripts\theme-thumbnail-windows.ps1') `
      -InputPath (Join-Path $thumbnailInputJunction 'source.png') `
      -OutputPath (Join-Path $temporaryRoot 'thumbs\reparse-input.jpg')
  } catch { $thumbnailInputReparseRejected = $true }
  [System.IO.Directory]::Delete($thumbnailInputJunction)
  if (-not $thumbnailInputReparseRejected) {
    throw 'Theme thumbnail helper followed a reparse-point input ancestor.'
  }

  $thumbnailOutputDirectory = Join-Path $temporaryRoot 'thumbnail-output-directory'
  New-Item -ItemType Directory -Path $thumbnailOutputDirectory | Out-Null
  Copy-Item -LiteralPath (Join-Path $Root 'presets\preset-clearwind-flower-song\home-light.png') `
    -Destination (Join-Path $thumbnailOutputDirectory 'existing-output.jpg')
  $thumbnailOutputJunction = Join-Path $temporaryRoot 'thumbnail-output-junction'
  $null = New-Item -ItemType Junction -Path $thumbnailOutputJunction -Target $thumbnailOutputDirectory
  $thumbnailOutputReparseRejected = $false
  try {
    & (Join-Path $Root 'scripts\theme-thumbnail-windows.ps1') `
      -InputPath (Join-Path $Root 'presets\preset-clearwind-flower-song\home-light.png') `
      -OutputPath (Join-Path $thumbnailOutputJunction 'existing-output.jpg')
  } catch { $thumbnailOutputReparseRejected = $true }
  [System.IO.Directory]::Delete($thumbnailOutputJunction)
  if (-not $thumbnailOutputReparseRejected) {
    throw 'Theme thumbnail helper followed a reparse-point output component.'
  }

  $switchResult = & (Join-Path $Root 'scripts\theme-switch-windows.ps1') `
    -ThemeId 'clearwind-flower-song' -StateRoot $themeStateRoot -SkillRoot $Root | ConvertFrom-Json
  if (-not $switchResult.ok -or $switchResult.themeId -cne 'clearwind-flower-song') {
    throw 'Managed theme switch helper did not publish the selected theme.'
  }
  foreach ($invalidId in @('../escape', 'C:\escape', 'theme.name', "bad`nname", 'unknown-theme')) {
    $accepted = $true
    try { & (Join-Path $Root 'scripts\theme-switch-windows.ps1') -ThemeId $invalidId -StateRoot $themeStateRoot -SkillRoot $Root *> $null } catch { $accepted = $false }
    if ($accepted) { throw "Unsafe or unknown theme ID was accepted: $invalidId" }
  }

  $iceSeaPackage = Read-DreamSkinTheme -ThemeDirectory $iceSeaPreset[0].Path
  $iceSeaManifest = Read-DreamSkinUtf8File -Path (Join-Path $iceSeaPreset[0].Path 'theme.json') | ConvertFrom-Json
  if ($iceSeaPackage.Theme.appearance -cne 'auto' -or
    $iceSeaPackage.Theme.image -cne 'task-ambient.png' -or
    $iceSeaPackage.Theme.art.homeLight -cne 'home-light.png' -or
    $iceSeaPackage.Theme.art.homeDark -cne 'home-dark.png' -or
    $iceSeaPackage.Theme.art.taskAmbient -cne 'task-ambient.png' -or
    $iceSeaPackage.Theme.art.focusX -ne 0.76 -or
    $iceSeaPackage.Theme.art.focusY -ne 0.44 -or
    $iceSeaPackage.Theme.art.safeArea -cne 'left' -or
    $iceSeaPackage.Theme.art.taskMode -cne 'ambient' -or
    $iceSeaManifest.colors.accent -cne '#20CFC3' -or
    $iceSeaManifest.colors.secondary -cne '#49AEE8' -or
    $iceSeaManifest.colors.darkSurface -cne '#071A35' -or
    $iceSeaManifest.colors.lightSurface -cne '#EAF8FA' -or
    $iceSeaManifest.colors.highlight -cne '#9EF27A' -or
    $iceSeaManifest.colors.spark -cne '#F06EB8' -or
    $iceSeaPackage.ImagePaths.background -cne (Join-Path $iceSeaPreset[0].Path 'task-ambient.png') -or
    $iceSeaPackage.ImagePaths.homeLight -cne (Join-Path $iceSeaPreset[0].Path 'home-light.png') -or
    $iceSeaPackage.ImagePaths.homeDark -cne (Join-Path $iceSeaPreset[0].Path 'home-dark.png') -or
    $iceSeaPackage.ImagePaths.taskAmbient -cne (Join-Path $iceSeaPreset[0].Path 'task-ambient.png')) {
    throw 'Ice Sea Starlight adaptive artwork paths were not seeded correctly.'
  }
  $twilightPackage = Read-DreamSkinTheme -ThemeDirectory $twilightPreset[0].Path
  $twilightManifest = Read-DreamSkinUtf8File -Path (Join-Path $twilightPreset[0].Path 'theme.json') | ConvertFrom-Json
  if ($twilightPackage.Theme.appearance -cne 'auto' -or
    $twilightPackage.Theme.image -cne 'task-ambient.png' -or
    $twilightPackage.Theme.art.homeLight -cne 'home-light.png' -or
    $twilightPackage.Theme.art.homeDark -cne 'home-dark.png' -or
    $twilightPackage.Theme.art.taskAmbient -cne 'task-ambient.png' -or
    $twilightPackage.Theme.art.focusX -ne 0.76 -or
    $twilightPackage.Theme.art.focusY -ne 0.44 -or
    $twilightPackage.Theme.art.safeArea -cne 'left' -or
    $twilightPackage.Theme.art.taskMode -cne 'ambient' -or
    $twilightManifest.colors.accent -cne '#E48EC7' -or
    $twilightManifest.colors.secondary -cne '#78AEEA' -or
    $twilightManifest.colors.darkSurface -cne '#111A38' -or
    $twilightManifest.colors.lightSurface -cne '#F4F1FA' -or
    $twilightManifest.colors.highlight -cne '#F2C36B' -or
    $twilightManifest.colors.spark -cne '#FFB7D9' -or
    $twilightPackage.ImagePaths.background -cne (Join-Path $twilightPreset[0].Path 'task-ambient.png') -or
    $twilightPackage.ImagePaths.homeLight -cne (Join-Path $twilightPreset[0].Path 'home-light.png') -or
    $twilightPackage.ImagePaths.homeDark -cne (Join-Path $twilightPreset[0].Path 'home-dark.png') -or
    $twilightPackage.ImagePaths.taskAmbient -cne (Join-Path $twilightPreset[0].Path 'task-ambient.png')) {
    throw 'Twilight Floral Traces adaptive artwork paths were not seeded correctly.'
  }
  $clearwindPackage = Read-DreamSkinTheme -ThemeDirectory $clearwindPreset[0].Path
  $clearwindManifest = Read-DreamSkinUtf8File -Path (Join-Path $clearwindPreset[0].Path 'theme.json') | ConvertFrom-Json
  if ($clearwindPackage.Theme.appearance -cne 'auto' -or
    $clearwindPackage.Theme.image -cne 'task-ambient.png' -or
    $clearwindPackage.Theme.art.homeLight -cne 'home-light.png' -or
    $clearwindPackage.Theme.art.homeDark -cne 'home-dark.png' -or
    $clearwindPackage.Theme.art.taskAmbient -cne 'task-ambient.png' -or
    $clearwindPackage.Theme.art.focusX -ne 0.78 -or
    $clearwindPackage.Theme.art.focusY -ne 0.36 -or
    $clearwindPackage.Theme.art.safeArea -cne 'left' -or
    $clearwindPackage.Theme.art.taskMode -cne 'ambient' -or
    $clearwindManifest.colors.accent -cne '#36B9D4' -or
    $clearwindManifest.colors.secondary -cne '#8D7BE8' -or
    $clearwindManifest.colors.darkSurface -cne '#101A38' -or
    $clearwindManifest.colors.lightSurface -cne '#F3FAFC' -or
    $clearwindManifest.colors.highlight -cne '#F2C94C' -or
    $clearwindManifest.colors.spark -cne '#F4A7D3' -or
    $clearwindPackage.ImagePaths.background -cne (Join-Path $clearwindPreset[0].Path 'task-ambient.png') -or
    $clearwindPackage.ImagePaths.homeLight -cne (Join-Path $clearwindPreset[0].Path 'home-light.png') -or
    $clearwindPackage.ImagePaths.homeDark -cne (Join-Path $clearwindPreset[0].Path 'home-dark.png') -or
    $clearwindPackage.ImagePaths.taskAmbient -cne (Join-Path $clearwindPreset[0].Path 'task-ambient.png')) {
    throw 'Clearwind Flower Song adaptive artwork paths were not seeded correctly.'
  }
  $adaptiveTheme = Join-Path $temporaryRoot 'adaptive-theme'
  New-Item -ItemType Directory -Path $adaptiveTheme | Out-Null
  foreach ($adaptiveImage in @('home-light.jpg', 'home-dark.jpg', 'task-ambient.jpg')) {
    Copy-Item -LiteralPath (Join-Path $Root 'assets\dream-reference.jpg') `
      -Destination (Join-Path $adaptiveTheme $adaptiveImage)
  }
  Write-DreamSkinUtf8FileAtomically -Path (Join-Path $adaptiveTheme 'theme.json') -Content @'
{
  "image": "task-ambient.jpg",
  "art": {
    "homeLight": "home-light.jpg",
    "homeDark": "home-dark.jpg",
    "taskAmbient": "task-ambient.jpg"
  }
}
'@
  $adaptiveThemeData = Read-DreamSkinTheme -ThemeDirectory $adaptiveTheme -SkipImageMetadata
  if ($adaptiveThemeData.ImagePath -cne (Join-Path $adaptiveTheme 'task-ambient.jpg') -or
    $adaptiveThemeData.ImagePaths.background -cne $adaptiveThemeData.ImagePath -or
    $adaptiveThemeData.ImagePaths.homeLight -cne (Join-Path $adaptiveTheme 'home-light.jpg') -or
    $adaptiveThemeData.ImagePaths.homeDark -cne (Join-Path $adaptiveTheme 'home-dark.jpg') -or
    $adaptiveThemeData.ImagePaths.taskAmbient -cne (Join-Path $adaptiveTheme 'task-ambient.jpg')) {
    throw 'Adaptive theme artwork paths were not resolved alongside the legacy image path.'
  }
  $adaptiveOutsideImage = Join-Path $temporaryRoot 'adaptive-outside.jpg'
  Copy-Item -LiteralPath (Join-Path $Root 'assets\dream-reference.jpg') -Destination $adaptiveOutsideImage
  foreach ($unsafeHomeLight in @('..\adaptive-outside.jpg', $adaptiveOutsideImage, 'missing.png')) {
    $unsafeAdaptiveTheme = [ordered]@{
      image = 'task-ambient.jpg'
      art = [ordered]@{
        homeLight = $unsafeHomeLight
        homeDark = 'home-dark.jpg'
        taskAmbient = 'task-ambient.jpg'
      }
    }
    Remove-Item -LiteralPath (Join-Path $adaptiveTheme 'theme.json') -Force
    Write-DreamSkinUtf8FileAtomically -Path (Join-Path $adaptiveTheme 'theme.json') `
      -Content (($unsafeAdaptiveTheme | ConvertTo-Json -Depth 4) + "`r`n")
    $unsafeArtworkRejected = $false
    try {
      $null = Read-DreamSkinTheme -ThemeDirectory $adaptiveTheme -SkipImageMetadata
    } catch { $unsafeArtworkRejected = $true }
    if (-not $unsafeArtworkRejected) {
      throw "Unsafe adaptive artwork path was accepted: $unsafeHomeLight"
    }
  }
  Write-DreamSkinUtf8FileAtomically -Path (Join-Path $adaptiveTheme 'theme.json') -Content @'
{
  "id": "adaptive-fixture",
  "name": "Adaptive fixture",
  "image": "task-ambient.jpg",
  "art": {
    "homeLight": "home-light.jpg",
    "homeDark": "home-dark.jpg",
    "taskAmbient": "task-ambient.jpg"
  }
}
'@
  $activeAdaptive = Copy-DreamSkinThemeToActive -SourceDirectory $adaptiveTheme -StateRoot $themeStateRoot
  $savedAdaptive = Save-DreamSkinCurrentTheme -Name '已保存自适应主题' -StateRoot $themeStateRoot
  $null = Set-DreamSkinActiveTheme -ImagePath (Join-Path $Root 'assets\dream-reference.jpg') `
    -Theme $null -Name '单图主题' -StateRoot $themeStateRoot
  $restoredAdaptive = Use-DreamSkinSavedTheme -ThemeDirectory $savedAdaptive.Directory -StateRoot $themeStateRoot
  foreach ($artName in @('background', 'homeLight', 'homeDark', 'taskAmbient')) {
    if (-not $activeAdaptive.ImagePaths.PSObject.Properties[$artName] -or
      -not $savedAdaptive.ImagePaths.PSObject.Properties[$artName] -or
      -not $restoredAdaptive.ImagePaths.PSObject.Properties[$artName] -or
      -not (Test-DreamSkinThemePathWithin -Path $restoredAdaptive.ImagePaths.$artName -Root $themePaths.Active)) {
      throw "Adaptive artwork did not survive active/save/restore roundtrip: $artName"
    }
  }
  if ($restoredAdaptive.ImagePaths.background -cne $restoredAdaptive.ImagePaths.taskAmbient) {
    throw 'Duplicate background/taskAmbient source artwork was not deduplicated in the active package.'
  }
  $activeBeforePublishFailure = Read-DreamSkinTheme -ThemeDirectory $themePaths.Active
  $publishFailureRejected = $false
  try {
    $null = Copy-DreamSkinThemePackage -SourceDirectory $adaptiveTheme `
      -DestinationDirectory $themePaths.Active -BeforePublish { throw 'Forced publish failure.' }
  } catch { $publishFailureRejected = $true }
  $activeAfterPublishFailure = Read-DreamSkinTheme -ThemeDirectory $themePaths.Active
  foreach ($artName in @('background', 'homeLight', 'homeDark', 'taskAmbient')) {
    if (-not $publishFailureRejected -or
      $activeAfterPublishFailure.ImagePaths.$artName -cne $activeBeforePublishFailure.ImagePaths.$artName) {
      throw "Publish rollback did not restore prior active artwork: $artName"
    }
  }
  $publishArtifacts = @(Get-ChildItem -LiteralPath $themePaths.Root -Force | Where-Object {
      $_.Name -like '.dream-tmp-package-*' -or $_.Name -like '.dream-backup-package-*'
    })
  if ($publishArtifacts.Count -ne 0) {
    throw 'Publish rollback left a temporary package or backup directory.'
  }
  $activeBeforeFailedCopy = Read-DreamSkinTheme -ThemeDirectory $themePaths.Active
  Remove-Item -LiteralPath (Join-Path $adaptiveTheme 'home-dark.jpg') -Force
  $failedActivationRejected = $false
  try {
    $null = Copy-DreamSkinThemeToActive -SourceDirectory $adaptiveTheme -StateRoot $themeStateRoot
  } catch { $failedActivationRejected = $true }
  $activeAfterFailedCopy = Read-DreamSkinTheme -ThemeDirectory $themePaths.Active
  if (-not $failedActivationRejected -or
    $activeAfterFailedCopy.Theme.id -cne $activeBeforeFailedCopy.Theme.id -or
    $activeAfterFailedCopy.ImagePaths.homeDark -cne $activeBeforeFailedCopy.ImagePaths.homeDark) {
    throw 'Failed package activation did not preserve the prior valid active theme.'
  }
  $savedDirectoriesBeforeFailure = @(Get-ChildItem -LiteralPath $themePaths.Saved -Directory -Force)
  $lockedImage = [System.IO.File]::Open($activeAfterFailedCopy.ImagePaths.homeLight,
    [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::None)
  $failedSaveRejected = $false
  try {
    try { $null = Save-DreamSkinCurrentTheme -Name '应失败保存' -StateRoot $themeStateRoot } catch {
      $failedSaveRejected = $true
    }
  } finally { $lockedImage.Dispose() }
  $savedDirectoriesAfterFailure = @(Get-ChildItem -LiteralPath $themePaths.Saved -Directory -Force)
  if (-not $failedSaveRejected -or
    $savedDirectoriesAfterFailure.Count -ne $savedDirectoriesBeforeFailure.Count -or
    @($savedDirectoriesAfterFailure | Where-Object { $_.Name -like '.dream-tmp-*' }).Count -ne 0) {
    throw 'Failed theme save left a discovered or partial saved-theme directory.'
  }
  $preseededThemes = @(Get-DreamSkinSavedThemes -StateRoot $themeStateRoot)
  $preseededPreset = @($preseededThemes | Where-Object { $_.Id -ceq 'preset-romantic-rose' })
  if ($preseededThemes.Count -ne 5 -or
    $preseededPreset.Count -ne 1 -or
    $preseededPreset[0].Name -cne '桥本有菜') {
    throw 'Arina Hashimoto was not preseeded in the Windows saved-theme menu.'
  }
  $updatedTheme = Set-DreamSkinActiveTheme -ImagePath (Join-Path $Root 'assets\dream-reference.jpg') `
    -Theme $null -Name '测试主题' -StateRoot $themeStateRoot
  if ($updatedTheme.Theme.name -cne '测试主题' -or
    $updatedTheme.Theme.id -cne 'custom' -or
    $updatedTheme.Theme.art.safeArea -cne 'auto' -or
    $updatedTheme.Theme.art.taskMode -cne 'auto' -or
    -not (Test-DreamSkinThemePathWithin -Path $updatedTheme.ImagePath -Root $themePaths.Active)) {
    throw 'Imported image did not reset to the generic adaptive contract inside the managed directory.'
  }
  $iceSeaThemePath = Join-Path $iceSeaPreset[0].Path 'theme.json'
  $iceSeaThemeBefore = Read-DreamSkinUtf8File -Path $iceSeaThemePath
  Write-DreamSkinUtf8FileAtomically -Path $iceSeaThemePath -Content ($iceSeaThemeBefore + "`r`n")
  $null = Initialize-DreamSkinThemeStore -SkillRoot $Root -StateRoot $themeStateRoot
  $idempotentTheme = Read-DreamSkinTheme -ThemeDirectory $themePaths.Active
  if ($idempotentTheme.Theme.id -cne 'custom' -or
    (@(Get-DreamSkinSavedThemes -StateRoot $themeStateRoot)).Count -ne 5 -or
    (Read-DreamSkinUtf8File -Path $iceSeaThemePath) -cne ($iceSeaThemeBefore + "`r`n")) {
    throw 'Theme-store initialization overwrote the active custom theme or duplicated its bundled preset.'
  }
  $savedTheme = Save-DreamSkinCurrentTheme -Name '已保存主题' -StateRoot $themeStateRoot
  if ($savedTheme.Theme.name -cne '已保存主题' -or
    (@(Get-DreamSkinSavedThemes -StateRoot $themeStateRoot)).Count -ne 6) {
    throw 'Saved theme creation or discovery failed.'
  }
  $null = Use-DreamSkinSavedTheme -ThemeDirectory $savedTheme.Directory -StateRoot $themeStateRoot

  $outsideTheme = Join-Path $temporaryRoot 'outside-theme'
  New-Item -ItemType Directory -Path $outsideTheme | Out-Null
  Copy-Item -LiteralPath (Join-Path $Root 'assets\dream-reference.jpg') `
    -Destination (Join-Path $outsideTheme 'dream-reference.jpg')
  Copy-Item -LiteralPath (Join-Path $Root 'assets\theme.json') `
    -Destination (Join-Path $outsideTheme 'theme.json')
  $junctionTheme = Join-Path $themePaths.Saved 'junction-escape'
  $null = New-Item -ItemType Junction -Path $junctionTheme -Target $outsideTheme
  $junctionRejected = $false
  try {
    $null = Use-DreamSkinSavedTheme -ThemeDirectory $junctionTheme -StateRoot $themeStateRoot
  } catch { $junctionRejected = $true }
  if (-not $junctionRejected) { throw 'Saved-theme junction escaped the managed theme directory.' }
  [System.IO.Directory]::Delete($junctionTheme)

  Set-DreamSkinPaused -Paused $true -StateRoot $themeStateRoot | Out-Null
  if (-not (Test-DreamSkinPaused -StateRoot $themeStateRoot)) { throw 'Pause marker was not created.' }
  Set-DreamSkinPaused -Paused $false -StateRoot $themeStateRoot | Out-Null
  if (Test-DreamSkinPaused -StateRoot $themeStateRoot) { throw 'Pause marker was not removed.' }

  $oversizedTheme = Join-Path $temporaryRoot 'oversized-theme'
  New-Item -ItemType Directory -Path $oversizedTheme | Out-Null
  $oversizedImage = Join-Path $oversizedTheme 'oversized.jpg'
  $oversizedStream = [System.IO.File]::Open($oversizedImage, [System.IO.FileMode]::CreateNew)
  try { $oversizedStream.SetLength((16 * 1024 * 1024) + 1) } finally { $oversizedStream.Dispose() }
  Write-DreamSkinUtf8FileAtomically -Path (Join-Path $oversizedTheme 'theme.json') `
    -Content "{`"image`":`"oversized.jpg`"}`r`n"
  $oversizedReadRejected = $false
  try { $null = Read-DreamSkinTheme -ThemeDirectory $oversizedTheme } catch { $oversizedReadRejected = $true }
  $oversizedSetRejected = $false
  try {
    $null = Set-DreamSkinActiveTheme -ImagePath $oversizedImage -Theme $null -StateRoot $themeStateRoot
  } catch { $oversizedSetRejected = $true }
  if (-not $oversizedReadRejected -or -not $oversizedSetRejected) {
    throw 'The 16 MB image limit was not enforced before theme copy or payload construction.'
  }
  $oversizedThumbnailRejected = $false
  try {
    & (Join-Path $Root 'scripts\theme-thumbnail-windows.ps1') -InputPath $oversizedImage `
      -OutputPath (Join-Path $temporaryRoot 'thumbs\oversized.jpg')
  } catch { $oversizedThumbnailRejected = $true }
  if (-not $oversizedThumbnailRejected) {
    throw 'Theme thumbnail helper accepted an image over the 16 MB limit.'
  }

  $oversizedDimensionImage = Join-Path $temporaryRoot 'oversized-dimension.png'
  $pngHeader = New-Object byte[] 24
  [byte[]](0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) | ForEach-Object -Begin { $i = 0 } -Process { $pngHeader[$i++] = $_ }
  $pngHeader[8] = 0; $pngHeader[9] = 0; $pngHeader[10] = 0; $pngHeader[11] = 13
  [byte[]](0x49, 0x48, 0x44, 0x52) | ForEach-Object -Begin { $i = 12 } -Process { $pngHeader[$i++] = $_ }
  $pngHeader[16] = 0; $pngHeader[17] = 0; $pngHeader[18] = 0x27; $pngHeader[19] = 0x10
  $pngHeader[20] = 0; $pngHeader[21] = 0; $pngHeader[22] = 0x17; $pngHeader[23] = 0x70
  [System.IO.File]::WriteAllBytes($oversizedDimensionImage, $pngHeader)
  $oversizedDimensionRejected = $false
  try { $null = Set-DreamSkinActiveTheme -ImagePath $oversizedDimensionImage -Theme $null -StateRoot $themeStateRoot } catch { $oversizedDimensionRejected = $true }
  if (-not $oversizedDimensionRejected) { throw 'A 16384px/50MP-invalid import was copied into the active theme.' }
  $oversizedDimensionThumbnailRejected = $false
  try {
    & (Join-Path $Root 'scripts\theme-thumbnail-windows.ps1') -InputPath $oversizedDimensionImage `
      -OutputPath (Join-Path $temporaryRoot 'thumbs\oversized-dimension.jpg')
  } catch { $oversizedDimensionThumbnailRejected = $true }
  if (-not $oversizedDimensionThumbnailRejected) {
    throw 'Theme thumbnail helper accepted an image over the 16384px/50MP limit.'
  }

  $reparseStateRoot = Join-Path $temporaryRoot 'reparse-state'
  New-Item -ItemType Directory -Path $reparseStateRoot | Out-Null
  $outsideActive = Join-Path $temporaryRoot 'outside-active'
  New-Item -ItemType Directory -Path $outsideActive | Out-Null
  $reparseActive = Join-Path $reparseStateRoot 'active-theme'
  $null = New-Item -ItemType Junction -Path $reparseActive -Target $outsideActive
  $reparseInitRejected = $false
  try { $null = Initialize-DreamSkinThemeStore -SkillRoot $Root -StateRoot $reparseStateRoot } catch { $reparseInitRejected = $true }
  if (-not $reparseInitRejected) { throw 'Theme-store initialization followed an active-theme junction.' }
  [System.IO.Directory]::Delete($reparseActive)

  $css = Read-DreamSkinUtf8File -Path (Join-Path $Root 'assets\dream-skin.css')
  foreach ($requiredCss in @(
    'background-image: var(--dream-art)',
    'main.main-surface > header.app-header-tint',
    '.app-shell-main-content-top-fade',
    '.thread-scroll-container .bg-gradient-to-t.from-token-main-surface-primary',
    '--dream-immersive-composer',
    '.dream-scene-home-light',
    '.dream-scene-home-dark',
    '.dream-scene-task',
    '--dream-scene-surface-strength',
    '--dream-task-surface-strength: 96%',
    '--dream-secondary',
    '--dream-dark-surface',
    '--dream-light-surface',
    '--dream-highlight',
    '--dream-spark',
    '.dream-art-has-home-light.dream-scene-home-light',
    '.dream-art-has-home-dark.dream-scene-home-dark',
    '.dream-art-has-task-ambient.dream-scene-task',
    'var(--dream-immersive-edge) var(--dream-scene-surface-strength)',
    'calc(100% - var(--dream-scene-surface-strength))',
    'background-position: var(--dream-art-position)',
    '.dream-home-utility',
    ':has(.dream-home-utility) .composer-surface-chrome',
    ':is(.dream-task-ambient, .dream-task-banner):has(main.main-surface:not(.dream-home-shell))'
  )) {
    if (-not $css.Contains($requiredCss)) { throw "Windows immersive CSS is missing: $requiredCss" }
  }
  $sceneStrengthContracts = [ordered]@{
    ':root.codex-dream-skin.dream-art-has-home-light.dream-scene-home-light' = '72%'
    ':root.codex-dream-skin.dream-art-has-home-dark.dream-scene-home-dark' = '78%'
    ':root.codex-dream-skin.dream-art-has-task-ambient.dream-scene-task' = 'var(--dream-task-surface-strength)'
  }
  foreach ($sceneSelector in $sceneStrengthContracts.Keys) {
    $scenePattern = [regex]::Escape($sceneSelector) + '\s*\{[^}]*--dream-scene-surface-strength:\s*' +
      [regex]::Escape($sceneStrengthContracts[$sceneSelector]) + '\s*;'
    if ($css -notmatch $scenePattern) {
      throw "Windows adaptive CSS does not pair $sceneSelector with $($sceneStrengthContracts[$sceneSelector])."
    }
  }
  $traySource = Read-DreamSkinUtf8File -Path (Join-Path $Root 'scripts\tray-dream-skin.ps1')
  foreach ($requiredTrayAction in @('System.Windows.Forms.NotifyIcon', '暂停皮肤', '更换背景图', '已保存主题', '完全恢复 Codex')) {
    if (-not $traySource.Contains($requiredTrayAction)) { throw "Tray action is missing: $requiredTrayAction" }
  }
  if (-not $traySource.Contains('$nextPaused') -or -not $traySource.Contains('[System.Windows.Forms.Application]::Exit()')) {
    throw 'Tray pause/restore closures do not terminate cleanly.'
  }
  if (-not $traySource.Contains('Read-DreamSkinTheme -ThemeDirectory $paths.Active -SkipImageMetadata') -or
    -not $traySource.Contains('Get-DreamSkinSavedThemes -StateRoot $StateRoot -SkipImageMetadata')) {
    throw 'Tray menu metadata enumeration still performs full image parsing on every open.'
  }
  $restoreSource = Read-DreamSkinUtf8File -Path (Join-Path $Root 'scripts\restore-dream-skin.ps1')
  if (-not $restoreSource.Contains('Stop-DreamSkinTrayProcess')) {
    throw 'Complete restore does not stop a separately launched tray process.'
  }
  $startSource = Read-DreamSkinUtf8File -Path (Join-Path $Root 'scripts\start-dream-skin.ps1')
  $stateReadIndex = $startSource.IndexOf('$previousState = Read-DreamSkinState', [System.StringComparison]::Ordinal)
  $restartPromptIndex = $startSource.IndexOf('$restartAuthorized = Confirm-DreamSkinRestart', [System.StringComparison]::Ordinal)
  $recordedStopIndex = $startSource.IndexOf('$recordedInjectorStopped = Stop-DreamSkinRecordedInjector', [System.StringComparison]::Ordinal)
  $cancelIndex = $startSource.IndexOf("Write-Host 'Dream Skin launch was cancelled", [System.StringComparison]::Ordinal)
  $pauseClearIndex = $startSource.IndexOf('Set-DreamSkinPaused -Paused $false', [System.StringComparison]::Ordinal)
  if ($stateReadIndex -lt 0 -or $pauseClearIndex -le $stateReadIndex -or
    ($restartPromptIndex -ge 0 -and $pauseClearIndex -le $restartPromptIndex) -or
    ($recordedStopIndex -ge 0 -and $pauseClearIndex -le $recordedStopIndex) -or
    ($cancelIndex -ge 0 -and $cancelIndex -ge $pauseClearIndex)) {
    throw 'Start clears the pause marker before state validation or restart consent, or before its cancellation branch.'
  }
  if (-not $startSource.Contains('$pauseWasSet = Test-DreamSkinPaused') -or
    -not $startSource.Contains('$pauseCleared = $true') -or
    -not $startSource.Contains('Set-DreamSkinPaused -Paused $true -StateRoot $StateRoot')) {
    throw 'Start does not preserve an existing pause marker when startup rolls back.'
  }

  $rendererSource = Read-DreamSkinUtf8File -Path (Join-Path $Root 'assets\renderer-inject.js')
  foreach ($requiredRendererBehavior in @(
    'dream-home-utility', 'artMetadata', 'detectShellAppearance',
    'codex-dream-theme-switcher', 'codex-dream-theme-menu', 'setThemeCatalog',
    'resolveThemeSwitch', 'openThemeMenu', 'closeThemeMenu'
  )) {
    if (-not $rendererSource.Contains($requiredRendererBehavior)) {
      throw "Renderer adaptive behavior is missing: $requiredRendererBehavior"
    }
  }
  if ($rendererSource -match 'addEventListener\s*\(\s*["'']keydown["'']') {
    throw 'Theme switcher must not register a keydown listener or intercept Codex keyboard input.'
  }
  $injectorSource = Read-DreamSkinUtf8File -Path (Join-Path $Root 'scripts\injector.mjs')
  foreach ($requiredInjectorBehavior in @(
    'MAX_ART_BYTES', 'createHash', 'readImageMetadata', '50MP safety limit', 'STRONG_THEME_AUDIT_MS',
    'Page.addScriptToEvaluateOnNewDocument', 'Page.removeScriptToEvaluateOnNewDocument', 'earlyPayloadFor',
    'Runtime.addBinding', '__codexDreamSkinThemeSwitch', 'setThemeCatalog'
  )) {
    if (-not $injectorSource.Contains($requiredInjectorBehavior)) {
      throw "Injector theme safety is missing: $requiredInjectorBehavior"
    }
  }
  $verifySource = Read-DreamSkinUtf8File -Path (Join-Path $Root 'scripts\verify-dream-skin.ps1')
  foreach ($requiredVerificationField in @(
    'themeSwitcherPresent', 'themeSwitcherCompact', 'themeCardCount', 'activeThemeId',
    'themeSwitcherBindingReady'
  )) {
    if (-not $verifySource.Contains($requiredVerificationField)) {
      throw "Runtime theme-switcher verification is missing: $requiredVerificationField"
    }
  }
  foreach ($requiredVerificationBehavior in @(
    'Runtime.evaluate', '/json/version', 'codex-dream-theme-switcher',
    '__codexDreamSkinThemeSwitch', 'setThemeCatalog', 'resolveThemeSwitch',
    '$target.result.themeCardCount -gt 0'
  )) {
    if (-not $verifySource.Contains($requiredVerificationBehavior)) {
      throw "Runtime theme-switcher verification behavior is missing: $requiredVerificationBehavior"
    }
  }
  $verifyTokens = $null
  $verifyParseErrors = $null
  $null = [System.Management.Automation.Language.Parser]::ParseFile(
    (Join-Path $Root 'scripts\verify-dream-skin.ps1'), [ref]$verifyTokens, [ref]$verifyParseErrors)
  if ($verifyParseErrors.Count -ne 0) {
    throw "Runtime verification script has PowerShell syntax errors: $($verifyParseErrors[0].Message)"
  }
  $catalogSource = Read-DreamSkinUtf8File -Path (Join-Path $Root 'scripts\theme-catalog.mjs')
  foreach ($requiredCatalogBehavior in @(
    'theme-thumbnails', 'const CACHE_VERSION = "v1"', 'theme-switch-windows.ps1'
  )) {
    if (-not $catalogSource.Contains($requiredCatalogBehavior)) {
      throw "Managed theme catalog behavior is missing: $requiredCatalogBehavior"
    }
  }
  $switchHelperSource = Read-DreamSkinUtf8File -Path (Join-Path $Root 'scripts\theme-switch-windows.ps1')
  foreach ($requiredSwitchHelperBehavior in @('Use-DreamSkinSavedTheme', 'Theme ID is unknown or ambiguous.')) {
    if (-not $switchHelperSource.Contains($requiredSwitchHelperBehavior)) {
      throw "Managed theme switch helper behavior is missing: $requiredSwitchHelperBehavior"
    }
  }
  $themeSource = Read-DreamSkinUtf8File -Path (Join-Path $Root 'scripts\theme-windows.ps1')
  foreach ($requiredThemeSafety in @(
    '[System.IO.FileAttributes]::ReparsePoint',
    'Ensure-DreamSkinManagedDirectory',
    'Get-DreamSkinValidatedImageMetadata',
    '16384px / 50MP safety limit',
    'Assert-DreamSkinImageFile -Path $temporary',
    'Assert-DreamSkinImageFile -Path $imageArchive'
  )) {
    if (-not $themeSource.Contains($requiredThemeSafety)) {
      throw "PowerShell theme-store safety is missing: $requiredThemeSafety"
    }
  }
  $commonSource = Read-DreamSkinUtf8File -Path (Join-Path $Root 'scripts\common-windows.ps1')
  if (-not $commonSource.Contains('State was preserved.')) {
    throw 'Mismatched live injector identity does not fail closed with preserved state.'
  }

  $node = Get-DreamSkinNodeRuntime
  $probeMatch = [regex]::Match(
    $verifySource, "\`$themeSwitcherProbe = @'\r?\n(?<probe>[\s\S]*?)\r?\n'@")
  if (-not $probeMatch.Success) { throw 'Runtime theme-switcher Node probe source is missing.' }
  $probeMatch.Groups['probe'].Value | & $node.Path --input-type=module --check -
  if ($LASTEXITCODE -ne 0) { throw 'Runtime theme-switcher Node probe has syntax errors.' }

  $verificationFixtureRoot = Join-Path $temporaryRoot 'verification-fixture'
  New-Item -ItemType Directory -Path $verificationFixtureRoot | Out-Null
  $verificationFixtureScript = Join-Path $verificationFixtureRoot 'verify-dream-skin.ps1'
  Copy-Item -LiteralPath (Join-Path $Root 'scripts\verify-dream-skin.ps1') `
    -Destination $verificationFixtureScript
  [System.IO.File]::WriteAllText((Join-Path $verificationFixtureRoot 'injector.mjs'), '', $utf8NoBom)
  [System.IO.File]::WriteAllText((Join-Path $verificationFixtureRoot 'common-windows.ps1'), @'
function Enter-DreamSkinOperationLock { [pscustomobject]@{ fixture = $true } }
function Exit-DreamSkinOperationLock { param($Mutex) }
function Read-DreamSkinState { param([string]$Path) $null }
function Assert-DreamSkinPort { param([int]$Port) }
function Get-DreamSkinNodeRuntime { [pscustomobject]@{ Path = 'Invoke-DreamSkinFakeNode' } }
function Get-DreamSkinCodexInstall { [pscustomobject]@{ Executable = 'C:\Codex\ChatGPT.exe' } }
function Get-DreamSkinVerifiedCdpIdentity {
  param([int]$Port, $Codex)
  [pscustomobject]@{ BrowserId = 'browser-fixture' }
}
function Invoke-DreamSkinFakeNode {
  param([Parameter(ValueFromRemainingArguments = $true)][object[]]$Arguments)
  $probe = @($Arguments | Where-Object { "$_" -ceq '--input-type=module' }).Count -gt 0
  $kind = if ($probe) { 'probe' } else { 'verify' }
  $serializedArguments = @($Arguments | ForEach-Object {
    "$_".Replace("`r", '\r').Replace("`n", '\n')
  }) -join [char]31
  [System.IO.File]::AppendAllText($env:DREAM_TEST_NODE_LOG,
    "$kind|$serializedArguments`r`n", [System.Text.UTF8Encoding]::new($false))
  if ($probe) {
    Write-Output $env:DREAM_TEST_PROBE_OUTPUT
    $global:LASTEXITCODE = [int]$env:DREAM_TEST_PROBE_EXIT
  } else {
    Write-Output $env:DREAM_TEST_VERIFY_OUTPUT
    $global:LASTEXITCODE = [int]$env:DREAM_TEST_VERIFY_EXIT
  }
}
'@, $utf8NoBom)
  $verificationFixtureLog = Join-Path $verificationFixtureRoot 'node-calls.log'
  function Invoke-DreamSkinVerificationFixture {
    param(
      [Parameter(Mandatory = $true)][string]$VerificationOutput,
      [Parameter(Mandatory = $true)][int]$VerificationExitCode,
      [string]$ProbeOutput = '[]',
      [int]$ProbeExitCode = 0
    )
    Remove-Item -LiteralPath $verificationFixtureLog -Force -ErrorAction SilentlyContinue
    $env:DREAM_TEST_NODE_LOG = $verificationFixtureLog
    $env:DREAM_TEST_VERIFY_OUTPUT = $VerificationOutput
    $env:DREAM_TEST_VERIFY_EXIT = "$VerificationExitCode"
    $env:DREAM_TEST_PROBE_OUTPUT = $ProbeOutput
    $env:DREAM_TEST_PROBE_EXIT = "$ProbeExitCode"
    try {
      $output = @(& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $verificationFixtureScript)
      $exitCode = $LASTEXITCODE
      $calls = if (Test-Path -LiteralPath $verificationFixtureLog) {
        @(Get-Content -LiteralPath $verificationFixtureLog -Encoding UTF8)
      } else { @() }
      [pscustomobject]@{ Output = ($output -join "`n"); ExitCode = $exitCode; Calls = $calls }
    } finally {
      Remove-Item Env:DREAM_TEST_NODE_LOG, Env:DREAM_TEST_VERIFY_OUTPUT, Env:DREAM_TEST_VERIFY_EXIT,
        Env:DREAM_TEST_PROBE_OUTPUT, Env:DREAM_TEST_PROBE_EXIT -ErrorAction SilentlyContinue
    }
  }
  $verificationPassJson = [ordered]@{
    mode = 'verify'
    port = 9335
    targets = @([ordered]@{
      targetId = 'page-fixture'
      markers = [ordered]@{ codex = $true }
      result = [ordered]@{ pass = $true; installed = $true }
    })
  } | ConvertTo-Json -Depth 8 -Compress
  $verificationFailJson = [ordered]@{
    mode = 'verify'
    port = 9335
    targets = @([ordered]@{
      targetId = 'page-fixture'
      markers = [ordered]@{ codex = $true }
      result = [ordered]@{ pass = $false; installed = $true }
    })
  } | ConvertTo-Json -Depth 8 -Compress
  $verificationProbeJson = @([ordered]@{
    targetId = 'page-fixture'
    codexShellVerified = $true
    themeSwitcherPresent = $true
    themeSwitcherCompact = $false
    themeCardCount = 4
    activeThemeId = 'ice-sea-starlight'
    themeSwitcherBindingReady = $true
  }) | ConvertTo-Json -Depth 5 -Compress

  $exitZeroFixture = Invoke-DreamSkinVerificationFixture -VerificationOutput $verificationPassJson `
    -VerificationExitCode 0 -ProbeOutput $verificationProbeJson
  $exitZeroResult = $exitZeroFixture.Output | ConvertFrom-Json
  if ($exitZeroFixture.ExitCode -ne 0 -or $exitZeroFixture.Calls.Count -ne 2 -or
    -not @($exitZeroFixture.Calls)[0].StartsWith('verify|') -or
    -not @($exitZeroFixture.Calls)[1].StartsWith('probe|') -or
    -not @($exitZeroFixture.Calls)[1].Contains('data:text/javascript;base64,') -or
    -not $exitZeroResult.targets[0].result.pass -or
    -not $exitZeroResult.targets[0].result.themeSwitcherPresent -or
    $exitZeroResult.targets[0].result.themeSwitcherCompact -ne $false -or
    $exitZeroResult.targets[0].result.themeCardCount -ne 4 -or
    $exitZeroResult.targets[0].result.activeThemeId -cne 'ice-sea-starlight' -or
    -not $exitZeroResult.targets[0].result.themeSwitcherBindingReady) {
    throw 'Exit-0 structured verification was not enriched through the mocked Node probe.'
  }

  $exitTwoFixture = Invoke-DreamSkinVerificationFixture -VerificationOutput $verificationFailJson `
    -VerificationExitCode 2 -ProbeOutput $verificationProbeJson
  $exitTwoResult = $exitTwoFixture.Output | ConvertFrom-Json
  if ($exitTwoFixture.ExitCode -ne 2 -or $exitTwoFixture.Calls.Count -ne 2 -or
    -not @($exitTwoFixture.Calls)[1].StartsWith('probe|') -or
    $exitTwoResult.targets[0].result.pass -or
    -not $exitTwoResult.targets[0].result.themeSwitcherPresent -or
    $exitTwoResult.targets[0].result.themeSwitcherCompact -ne $false -or
    $exitTwoResult.targets[0].result.themeCardCount -ne 4 -or
    $exitTwoResult.targets[0].result.activeThemeId -cne 'ice-sea-starlight' -or
    -not $exitTwoResult.targets[0].result.themeSwitcherBindingReady) {
    throw 'Exit-2 structured verification was not enriched while preserving the original failure.'
  }

  foreach ($unstructuredOutput in @('not-json', 'null')) {
    $unstructuredFixture = Invoke-DreamSkinVerificationFixture -VerificationOutput $unstructuredOutput `
      -VerificationExitCode 2
    if ($unstructuredFixture.ExitCode -ne 2 -or $unstructuredFixture.Output -cne $unstructuredOutput -or
      $unstructuredFixture.Calls.Count -ne 1 -or -not @($unstructuredFixture.Calls)[0].StartsWith('verify|')) {
      throw "Unstructured verification failure was not passed through unchanged: $unstructuredOutput"
    }
  }
  $duplicateVerificationJson = [ordered]@{
    mode = 'verify'
    targets = @(
      [ordered]@{ targetId = 'page-fixture'; result = [ordered]@{ pass = $false } },
      [ordered]@{ targetId = 'page-fixture'; result = [ordered]@{ pass = $false } }
    )
  } | ConvertTo-Json -Depth 6 -Compress
  $duplicateFixture = Invoke-DreamSkinVerificationFixture -VerificationOutput $duplicateVerificationJson `
    -VerificationExitCode 2
  if ($duplicateFixture.ExitCode -ne 2 -or $duplicateFixture.Output -cne $duplicateVerificationJson -or
    $duplicateFixture.Calls.Count -ne 1 -or -not @($duplicateFixture.Calls)[0].StartsWith('verify|')) {
    throw 'Duplicate structured target IDs were not rejected before the runtime probe.'
  }
  $emptyTargetsVerificationJson = [ordered]@{ mode = 'verify'; targets = @() } |
    ConvertTo-Json -Depth 4 -Compress
  foreach ($invalidExitZeroOutput in @(
    'not-json', 'null', $emptyTargetsVerificationJson, $duplicateVerificationJson
  )) {
    $invalidExitZeroFixture = Invoke-DreamSkinVerificationFixture `
      -VerificationOutput $invalidExitZeroOutput -VerificationExitCode 0
    if ($invalidExitZeroFixture.ExitCode -ne 2 -or
      $invalidExitZeroFixture.Output -cne $invalidExitZeroOutput -or
      $invalidExitZeroFixture.Calls.Count -ne 1 -or
      -not @($invalidExitZeroFixture.Calls)[0].StartsWith('verify|')) {
      throw "Invalid exit-0 verification output failed open: $invalidExitZeroOutput"
    }
  }
  $invalidNonzeroFixture = Invoke-DreamSkinVerificationFixture `
    -VerificationOutput 'not-json' -VerificationExitCode 7
  if ($invalidNonzeroFixture.ExitCode -ne 7 -or $invalidNonzeroFixture.Output -cne 'not-json' -or
    $invalidNonzeroFixture.Calls.Count -ne 1 -or
    -not @($invalidNonzeroFixture.Calls)[0].StartsWith('verify|')) {
    throw 'Invalid nonzero verification output did not preserve its original exit code.'
  }

  $mockedCdpPrelude = @'
import vm from "node:vm";

const navigated = process.env.DREAM_TEST_NAVIGATED === "true";
let menuOpen = false;
let openCalls = 0;
let closeCalls = 0;
const connectedUrls = [];
const capsule = {
  classList: { contains: (name) => name === "dream-theme-switcher-compact" },
};
const activeCard = {
  dataset: { themeId: "ice-sea-starlight" },
  getAttribute: (name) => name === "aria-current" ? "true" : null,
};
const menu = { querySelectorAll: () => [activeCard] };
const state = {
  openThemeMenu() { openCalls += 1; menuOpen = true; },
  closeThemeMenu() { closeCalls += 1; menuOpen = false; },
  setThemeCatalog() {},
  resolveThemeSwitch() {},
};
const document = {
  documentElement: { classList: { contains: () => !navigated } },
  getElementById(id) {
    if (id === "codex-dream-theme-switcher") return capsule;
    if (id === "codex-dream-theme-menu") return menuOpen ? menu : null;
    return null;
  },
  querySelector(selector) {
    if (navigated) return null;
    if (selector === "main.main-surface" || selector === "aside.app-shell-left-panel" ||
        selector === ".composer-surface-chrome" || selector === '[role="main"]') return {};
    return null;
  },
};
const targetContext = {
  document,
  location: { protocol: navigated ? "https:" : "app:" },
  window: {
    __CODEX_DREAM_SKIN_STATE__: state,
    __codexDreamSkinThemeSwitch() {},
  },
};

globalThis.fetch = async (url) => ({
  ok: true,
  status: 200,
  async json() {
    if (String(url).endsWith("/json/version")) {
      return { webSocketDebuggerUrl: "ws://127.0.0.1:9335/devtools/browser/browser-fixture" };
    }
    return [
      { id: "page-decoy", type: "page", url: "app://codex/",
        webSocketDebuggerUrl: "ws://127.0.0.1:9335/devtools/page/page-decoy" },
      { id: "page-fixture", type: "page", url: "app://codex/",
        webSocketDebuggerUrl: "ws://127.0.0.1:9335/devtools/page/page-fixture" },
    ];
  },
});

globalThis.WebSocket = class MockWebSocket {
  constructor(url) {
    connectedUrls.push(url);
    if (url.includes("page-decoy")) throw new Error("Connected to an unrequested target");
    this.listeners = new Map();
    queueMicrotask(() => this.emit("open", {}));
  }
  addEventListener(name, callback) {
    const callbacks = this.listeners.get(name) ?? [];
    callbacks.push(callback);
    this.listeners.set(name, callbacks);
  }
  emit(name, event) {
    for (const callback of this.listeners.get(name) ?? []) callback(event);
  }
  send(raw) {
    const request = JSON.parse(raw);
    let value;
    try {
      value = vm.runInNewContext(request.params.expression, targetContext);
    } catch (error) {
      queueMicrotask(() => this.emit("message", {
        data: JSON.stringify({ id: request.id, result: { exceptionDetails: { text: error.message } } }),
      }));
      return;
    }
    queueMicrotask(() => this.emit("message", {
      data: JSON.stringify({ id: request.id, result: { result: { value } } }),
    }));
  }
  close() { queueMicrotask(() => this.emit("close", {})); }
};

const originalLog = console.log.bind(console);
console.log = (value) => originalLog(JSON.stringify({
  results: JSON.parse(value), openCalls, closeCalls, connectedUrls,
}));
'@
  function Invoke-DreamSkinMockedCdpProbe {
    param([bool]$Navigated)
    $env:DREAM_TEST_NAVIGATED = if ($Navigated) { 'true' } else { 'false' }
    try {
      $mockedProbeSource = $mockedCdpPrelude + "`n" + $probeMatch.Groups['probe'].Value
      $mockedProbeUrl = 'data:text/javascript;base64,' + [Convert]::ToBase64String(
        [System.Text.Encoding]::UTF8.GetBytes($mockedProbeSource))
      $mockedProbeOutput = @(& $node.Path --input-type=module -e 'import(process.argv[1])' `
          $mockedProbeUrl 9335 browser-fixture 250 page-fixture)
      if ($LASTEXITCODE -ne 0) { throw 'Mocked CDP theme-switcher probe process failed.' }
      ($mockedProbeOutput -join "`n") | ConvertFrom-Json
    } finally {
      Remove-Item Env:DREAM_TEST_NAVIGATED -ErrorAction SilentlyContinue
    }
  }
  $verifiedCdpProbe = Invoke-DreamSkinMockedCdpProbe -Navigated $false
  if ($verifiedCdpProbe.results.Count -ne 1 -or
    $verifiedCdpProbe.results[0].targetId -cne 'page-fixture' -or
    -not $verifiedCdpProbe.results[0].themeSwitcherPresent -or
    -not $verifiedCdpProbe.results[0].themeSwitcherBindingReady -or
    $verifiedCdpProbe.openCalls -ne 1 -or $verifiedCdpProbe.closeCalls -ne 1 -or
    $verifiedCdpProbe.connectedUrls.Count -ne 1 -or
    -not $verifiedCdpProbe.connectedUrls[0].EndsWith('/devtools/page/page-fixture')) {
    throw 'Mocked CDP probe did not select and verify the requested Codex target.'
  }
  $navigatedCdpProbe = Invoke-DreamSkinMockedCdpProbe -Navigated $true
  if ($navigatedCdpProbe.results.Count -ne 1 -or
    $navigatedCdpProbe.results[0].codexShellVerified -ne $false -or
    $navigatedCdpProbe.results[0].themeSwitcherPresent -ne $false -or
    $navigatedCdpProbe.results[0].themeSwitcherBindingReady -ne $false -or
    $navigatedCdpProbe.results[0].themeCardCount -ne 0 -or
    $null -ne $navigatedCdpProbe.results[0].activeThemeId -or
    $navigatedCdpProbe.openCalls -ne 0 -or $navigatedCdpProbe.closeCalls -ne 0) {
    throw 'A navigated target was probed without atomic Codex shell revalidation.'
  }
  & $node.Path (Join-Path $Root 'scripts\injector.mjs') --self-test *> $null
  if ($LASTEXITCODE -ne 0) { throw 'Injector CDP self-test failed.' }
  & $node.Path (Join-Path $Root 'scripts\injector.mjs') --check-payload *> $null
  if ($LASTEXITCODE -ne 0) { throw 'Injector self-test failed.' }
  & $node.Path (Join-Path $Root 'scripts\injector.mjs') --check-payload --theme-dir $themePaths.Active *> $null
  if ($LASTEXITCODE -ne 0) { throw 'Managed theme payload validation failed.' }
  $savedErrorActionPreference = $ErrorActionPreference
  try {
    $ErrorActionPreference = 'Continue'
    & $node.Path (Join-Path $Root 'scripts\injector.mjs') --check-payload --theme-dir $oversizedTheme *> $null
  } finally {
    $ErrorActionPreference = $savedErrorActionPreference
  }
  if ($LASTEXITCODE -eq 0) { throw 'Node injector accepted an image over the 16 MB limit.' }
  & $node.Path (Join-Path $PSScriptRoot 'renderer-inject.test.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'Renderer auxiliary-window regression test failed.' }
  & $node.Path (Join-Path $PSScriptRoot 'injector-bootstrap.test.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'Injector early-bootstrap regression test failed.' }
  & $node.Path (Join-Path $PSScriptRoot 'injector-one-shot.test.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'Injector one-shot Browser ID regression test failed.' }
  & $node.Path (Join-Path $PSScriptRoot 'image-metadata.test.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'Image metadata regression test failed.' }
  & $node.Path (Join-Path $PSScriptRoot 'usage-core.test.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'Dashboard usage aggregation regression test failed.' }
  & $node.Path (Join-Path $PSScriptRoot 'dashboard-server.test.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'Dashboard server regression test failed.' }
  & $node.Path (Join-Path $PSScriptRoot 'dashboard-ui.test.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'Dashboard visual-layer regression test failed.' }
  & $node.Path (Join-Path $PSScriptRoot 'dashboard-exe.test.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'Dashboard executable packaging contract test failed.' }
  & $node.Path (Join-Path $PSScriptRoot 'dashboard-host.test.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'Dashboard WebView2 host contract test failed.' }
  & $node.Path (Join-Path $PSScriptRoot 'liquid-glass-preview.test.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'Liquid Glass preview regression test failed.' }

  Write-Host 'PASS: config transactions, restore scoping, state safety, argument quoting, and loopback CDP validation.'
} finally {
  Remove-Item -LiteralPath $temporaryRoot -Recurse -Force -ErrorAction SilentlyContinue
}
