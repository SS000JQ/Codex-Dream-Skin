if (-not (Get-Command Read-DreamSkinUtf8File -ErrorAction SilentlyContinue)) {
  . (Join-Path $PSScriptRoot 'config-utf8.ps1')
}

$script:DreamSkinMaxImageBytes = 16 * 1024 * 1024

function Assert-DreamSkinNoReparseComponents {
  param([Parameter(Mandatory = $true)][string]$Path)
  $fullPath = [System.IO.Path]::GetFullPath($Path)
  $root = [System.IO.Path]::GetPathRoot($fullPath)
  $current = $fullPath
  while ($true) {
    if (Test-Path -LiteralPath $current) {
      $item = Get-Item -LiteralPath $current -Force -ErrorAction Stop
      if (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "Managed Dream Skin path contains a junction or symbolic link: $current"
      }
    }
    $currentNormalized = $current.TrimEnd('\')
    $rootNormalized = $root.TrimEnd('\')
    if ($currentNormalized.Equals($rootNormalized, [System.StringComparison]::OrdinalIgnoreCase)) { break }
    $parent = [System.IO.Path]::GetDirectoryName($current)
    if (-not $parent -or $parent.Equals($current, [System.StringComparison]::OrdinalIgnoreCase)) { break }
    $current = $parent
  }
}

function Ensure-DreamSkinManagedDirectory {
  param(
    [Parameter(Mandatory = $true)][string]$Path,
    [Parameter(Mandatory = $true)][string]$Root
  )
  $fullPath = [System.IO.Path]::GetFullPath($Path)
  $fullRoot = [System.IO.Path]::GetFullPath($Root).TrimEnd('\')
  if (-not ($fullPath.Equals($fullRoot, [System.StringComparison]::OrdinalIgnoreCase) -or
      $fullPath.StartsWith($fullRoot + '\', [System.StringComparison]::OrdinalIgnoreCase))) {
    throw "Managed Dream Skin path escaped its state root: $fullPath"
  }
  Assert-DreamSkinNoReparseComponents -Path $fullPath
  if (Test-Path -LiteralPath $fullPath -PathType Leaf) {
    throw "Managed Dream Skin path is a file, not a directory: $fullPath"
  }
  New-Item -ItemType Directory -Force -Path $fullPath | Out-Null
  Assert-DreamSkinNoReparseComponents -Path $fullPath
  if (-not (Test-Path -LiteralPath $fullPath -PathType Container)) {
    throw "Managed Dream Skin directory could not be created: $fullPath"
  }
}

function Get-DreamSkinValidatedImageMetadata {
  param([Parameter(Mandatory = $true)][string]$Path)
  if (-not (Get-Command Get-DreamSkinNodeRuntime -ErrorAction SilentlyContinue)) {
    throw 'Node.js runtime validation is unavailable for image metadata checks.'
  }
  $node = Get-DreamSkinNodeRuntime
  $metadataScript = Join-Path $PSScriptRoot 'image-metadata.mjs'
  $output = @(& $node.Path $metadataScript '--check' ([System.IO.Path]::GetFullPath($Path)) 2>&1)
  if ($LASTEXITCODE -ne 0) {
    throw "Image metadata is invalid or exceeds the 16384px / 50MP safety limit: $Path"
  }
  try { $metadata = ($output -join "`n") | ConvertFrom-Json -ErrorAction Stop } catch {
    throw "Image metadata helper returned invalid output: $Path"
  }
  if ($null -eq $metadata -or $null -eq $metadata.width -or $null -eq $metadata.height) {
    throw "Image metadata is invalid or exceeds the 16384px / 50MP safety limit: $Path"
  }
  return $metadata
}

function Assert-DreamSkinImageFile {
  param(
    [Parameter(Mandatory = $true)][string]$Path,
    [switch]$SkipImageMetadata
  )
  $fullPath = [System.IO.Path]::GetFullPath($Path)
  if (-not (Test-Path -LiteralPath $fullPath -PathType Leaf)) {
    throw "Image does not exist: $fullPath"
  }
  $extension = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
  if ($extension -notin @('.png', '.jpg', '.jpeg', '.webp')) {
    throw "Unsupported image format: $extension"
  }
  $length = (Get-Item -LiteralPath $fullPath -Force).Length
  if ($length -lt 1) { throw 'Theme image cannot be empty.' }
  if ($length -gt $script:DreamSkinMaxImageBytes) {
    throw 'Theme image exceeds the 16 MB limit.'
  }
  if (-not $SkipImageMetadata) {
    $null = Get-DreamSkinValidatedImageMetadata -Path $fullPath
  }
}

function Get-DreamSkinThemePaths {
  param([string]$StateRoot = (Join-Path $env:LOCALAPPDATA 'CodexDreamSkin'))
  $fullRoot = [System.IO.Path]::GetFullPath($StateRoot)
  return [pscustomobject]@{
    Root = $fullRoot
    Active = Join-Path $fullRoot 'active-theme'
    Saved = Join-Path $fullRoot 'themes'
    Images = Join-Path $fullRoot 'images'
    PauseFile = Join-Path $fullRoot 'paused'
    State = Join-Path $fullRoot 'state.json'
  }
}

function Test-DreamSkinThemePathWithin {
  param([string]$Path, [string]$Root)
  if (-not $Path -or -not $Root) { return $false }
  try {
    $fullPath = [System.IO.Path]::GetFullPath($Path)
    $fullRoot = [System.IO.Path]::GetFullPath($Root).TrimEnd('\')
    $inside = $fullPath.Equals($fullRoot, [System.StringComparison]::OrdinalIgnoreCase) -or
      $fullPath.StartsWith($fullRoot + '\', [System.StringComparison]::OrdinalIgnoreCase)
    if (-not $inside) { return $false }

    $current = $fullPath.TrimEnd('\')
    while ($true) {
      if (-not (Test-Path -LiteralPath $current)) { return $false }
      $item = Get-Item -LiteralPath $current -Force -ErrorAction Stop
      if (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
        return $false
      }
      if ($current.Equals($fullRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
        return $true
      }
      $parent = [System.IO.Path]::GetDirectoryName($current)
      if (-not $parent -or $parent.Equals($current, [System.StringComparison]::OrdinalIgnoreCase)) {
        return $false
      }
      $current = $parent.TrimEnd('\')
    }
  } catch {
    return $false
  }
}

function Resolve-DreamSkinThemeImage {
  param(
    [Parameter(Mandatory = $true)][string]$ThemeDirectory,
    [Parameter(Mandatory = $true)][string]$RelativePath,
    [switch]$SkipImageMetadata
  )
  if ([System.IO.Path]::IsPathRooted($RelativePath)) {
    throw 'Theme image path must be relative.'
  }
  $directory = [System.IO.Path]::GetFullPath($ThemeDirectory)
  $imagePath = [System.IO.Path]::GetFullPath((Join-Path $directory $RelativePath))
  if (-not (Test-DreamSkinThemePathWithin -Path $imagePath -Root $directory) -or
    -not (Test-Path -LiteralPath $imagePath -PathType Leaf)) {
    throw 'Theme image must remain inside its theme directory and exist.'
  }
  Assert-DreamSkinImageFile -Path $imagePath -SkipImageMetadata:$SkipImageMetadata
  return $imagePath
}

function Read-DreamSkinTheme {
  param(
    [Parameter(Mandatory = $true)][string]$ThemeDirectory,
    [switch]$SkipImageMetadata
  )
  $directory = [System.IO.Path]::GetFullPath($ThemeDirectory)
  Assert-DreamSkinNoReparseComponents -Path $directory
  $themePath = Join-Path $directory 'theme.json'
  Assert-DreamSkinNoReparseComponents -Path $themePath
  if (-not (Test-Path -LiteralPath $themePath -PathType Leaf)) {
    throw "Theme metadata is missing: $themePath"
  }
  try {
    $theme = (Read-DreamSkinUtf8File -Path $themePath) | ConvertFrom-Json -ErrorAction Stop
  } catch {
    throw "Theme metadata is invalid JSON: $themePath"
  }
  if ($null -eq $theme -or $theme -is [string] -or $theme -is [array] -or -not $theme.image) {
    throw "Theme metadata must be an object with a relative image path: $themePath"
  }
  $imagePath = Resolve-DreamSkinThemeImage -ThemeDirectory $directory `
    -RelativePath "$($theme.image)" -SkipImageMetadata:$SkipImageMetadata
  $imagePaths = [ordered]@{ background = $imagePath }
  if ($null -ne $theme.art) {
    foreach ($artName in @('homeLight', 'homeDark', 'taskAmbient')) {
      $artProperty = $theme.art.PSObject.Properties[$artName]
      if ($null -ne $artProperty -and $null -ne $artProperty.Value) {
        $imagePaths[$artName] = Resolve-DreamSkinThemeImage -ThemeDirectory $directory `
          -RelativePath "$($artProperty.Value)" -SkipImageMetadata:$SkipImageMetadata
      }
    }
  }
  return [pscustomobject]@{
    Directory = $directory
    ThemePath = $themePath
    ImagePath = $imagePath
    ImagePaths = [pscustomobject]$imagePaths
    Theme = $theme
  }
}

function Write-DreamSkinTheme {
  param(
    [Parameter(Mandatory = $true)][string]$ThemeDirectory,
    [Parameter(Mandatory = $true)][object]$Theme
  )
  Assert-DreamSkinNoReparseComponents -Path $ThemeDirectory
  New-Item -ItemType Directory -Force -Path $ThemeDirectory | Out-Null
  Assert-DreamSkinNoReparseComponents -Path $ThemeDirectory
  $json = $Theme | ConvertTo-Json -Depth 8
  $themePath = Join-Path $ThemeDirectory 'theme.json'
  Assert-DreamSkinNoReparseComponents -Path $themePath
  Write-DreamSkinUtf8FileAtomically -Path $themePath -Content ($json + "`r`n")
}

function Initialize-DreamSkinThemeStore {
  param(
    [Parameter(Mandatory = $true)][string]$SkillRoot,
    [string]$StateRoot = (Join-Path $env:LOCALAPPDATA 'CodexDreamSkin')
  )
  $paths = Get-DreamSkinThemePaths -StateRoot $StateRoot
  foreach ($directory in @($paths.Root, $paths.Active, $paths.Saved, $paths.Images)) {
    Ensure-DreamSkinManagedDirectory -Path $directory -Root $paths.Root
  }
  $assetRoot = Join-Path $SkillRoot 'assets'
  $assetImage = Join-Path $assetRoot 'dream-reference.jpg'
  Assert-DreamSkinImageFile -Path $assetImage
  $activeTheme = Join-Path $paths.Active 'theme.json'
  Assert-DreamSkinNoReparseComponents -Path $activeTheme
  if (-not (Test-Path -LiteralPath $activeTheme -PathType Leaf)) {
    Ensure-DreamSkinManagedDirectory -Path $paths.Active -Root $paths.Root
    Assert-DreamSkinNoReparseComponents -Path (Join-Path $paths.Active 'dream-reference.jpg')
    $activeImage = Join-Path $paths.Active 'dream-reference.jpg'
    Copy-Item -LiteralPath (Join-Path $assetRoot 'dream-reference.jpg') `
      -Destination $activeImage -Force
    Assert-DreamSkinNoReparseComponents -Path $activeImage
    Assert-DreamSkinImageFile -Path $activeImage
    $imageArchive = Join-Path $paths.Images 'dream-reference.jpg'
    Assert-DreamSkinNoReparseComponents -Path $imageArchive
    Copy-Item -LiteralPath (Join-Path $assetRoot 'dream-reference.jpg') `
      -Destination $imageArchive -Force
    Assert-DreamSkinNoReparseComponents -Path $imageArchive
    Assert-DreamSkinImageFile -Path $imageArchive
    Assert-DreamSkinNoReparseComponents -Path $activeTheme
    Copy-Item -LiteralPath (Join-Path $assetRoot 'theme.json') -Destination $activeTheme -Force
  }
  $presetDirectory = Join-Path $paths.Saved 'preset-romantic-rose'
  $presetTheme = Join-Path $presetDirectory 'theme.json'
  Assert-DreamSkinNoReparseComponents -Path $presetDirectory
  Assert-DreamSkinNoReparseComponents -Path $presetTheme
  if (-not (Test-Path -LiteralPath $presetTheme -PathType Leaf)) {
    Ensure-DreamSkinManagedDirectory -Path $presetDirectory -Root $paths.Root
    $presetImage = Join-Path $presetDirectory 'dream-reference.jpg'
    Assert-DreamSkinNoReparseComponents -Path $presetImage
    Copy-Item -LiteralPath (Join-Path $assetRoot 'dream-reference.jpg') `
      -Destination $presetImage -Force
    Assert-DreamSkinNoReparseComponents -Path $presetImage
    Assert-DreamSkinImageFile -Path $presetImage
    Assert-DreamSkinNoReparseComponents -Path $presetTheme
    Copy-Item -LiteralPath (Join-Path $assetRoot 'theme.json') -Destination $presetTheme -Force
  }
  $iceSeaSource = Join-Path $SkillRoot 'presets\preset-ice-sea-starlight'
  $iceSeaDestination = Join-Path $paths.Saved 'ice-sea-starlight'
  $iceSeaDestinationTheme = Join-Path $iceSeaDestination 'theme.json'
  $null = Read-DreamSkinTheme -ThemeDirectory $iceSeaSource
  Assert-DreamSkinNoReparseComponents -Path $iceSeaDestination
  Assert-DreamSkinNoReparseComponents -Path $iceSeaDestinationTheme
  if (-not (Test-Path -LiteralPath $iceSeaDestinationTheme -PathType Leaf)) {
    $null = Copy-DreamSkinThemePackage -SourceDirectory $iceSeaSource `
      -DestinationDirectory $iceSeaDestination
  }
  $twilightSource = Join-Path $SkillRoot 'presets\preset-twilight-floral-traces'
  $twilightDestination = Join-Path $paths.Saved 'twilight-floral-traces'
  $twilightDestinationTheme = Join-Path $twilightDestination 'theme.json'
  $null = Read-DreamSkinTheme -ThemeDirectory $twilightSource
  Assert-DreamSkinNoReparseComponents -Path $twilightDestination
  Assert-DreamSkinNoReparseComponents -Path $twilightDestinationTheme
  if (-not (Test-Path -LiteralPath $twilightDestinationTheme -PathType Leaf)) {
    $null = Copy-DreamSkinThemePackage -SourceDirectory $twilightSource `
      -DestinationDirectory $twilightDestination
  }
  $clearwindSource = Join-Path $SkillRoot 'presets\preset-clearwind-flower-song'
  $clearwindDestination = Join-Path $paths.Saved 'clearwind-flower-song'
  $clearwindDestinationTheme = Join-Path $clearwindDestination 'theme.json'
  $null = Read-DreamSkinTheme -ThemeDirectory $clearwindSource
  Assert-DreamSkinNoReparseComponents -Path $clearwindDestination
  Assert-DreamSkinNoReparseComponents -Path $clearwindDestinationTheme
  if (-not (Test-Path -LiteralPath $clearwindDestinationTheme -PathType Leaf)) {
    $null = Copy-DreamSkinThemePackage -SourceDirectory $clearwindSource `
      -DestinationDirectory $clearwindDestination
  }
  $null = Read-DreamSkinTheme -ThemeDirectory $paths.Active
  return $paths
}

function New-DreamSkinThemeImageName {
  param([Parameter(Mandatory = $true)][string]$Extension)
  return 'art-' + (Get-Date).ToString('yyyyMMdd-HHmmss-fff') + '-' +
    [guid]::NewGuid().ToString('N').Substring(0, 8) + $Extension.ToLowerInvariant()
}

function New-DreamSkinThemePackageContent {
  param(
    [Parameter(Mandatory = $true)][object]$Source,
    [Parameter(Mandatory = $true)][string]$DestinationDirectory,
    [AllowNull()][object]$Theme
  )
  $destination = [System.IO.Path]::GetFullPath($DestinationDirectory)
  Assert-DreamSkinNoReparseComponents -Path $destination
  New-Item -ItemType Directory -Force -Path $destination | Out-Null
  Assert-DreamSkinNoReparseComponents -Path $destination
  if ($null -eq $Theme) { $Theme = $Source.Theme | ConvertTo-Json -Depth 8 | ConvertFrom-Json }
  $references = [ordered]@{ image = $Source.ImagePath }
  foreach ($artName in @('homeLight', 'homeDark', 'taskAmbient')) {
    if ($Source.ImagePaths.PSObject.Properties[$artName]) {
      $references["art.$artName"] = $Source.ImagePaths.$artName
    }
  }
  $copiedBySource = @{}
  $usedNames = @{}
  $temporaryFiles = @()
  try {
    foreach ($referenceName in $references.Keys) {
      $sourceImage = [System.IO.Path]::GetFullPath($references[$referenceName])
      $sourceKey = $sourceImage.ToLowerInvariant()
      if ($copiedBySource.ContainsKey($sourceKey)) {
        $imageName = $copiedBySource[$sourceKey]
      } else {
        $imageName = [System.IO.Path]::GetFileName($sourceImage)
        $nameKey = $imageName.ToLowerInvariant()
        if ($usedNames.ContainsKey($nameKey)) {
          $extension = [System.IO.Path]::GetExtension($sourceImage).ToLowerInvariant()
          $imageName = New-DreamSkinThemeImageName -Extension $extension
          $nameKey = $imageName.ToLowerInvariant()
        }
        $usedNames[$nameKey] = $true
        $extension = [System.IO.Path]::GetExtension($sourceImage).ToLowerInvariant()
        $temporary = Join-Path $destination ('.dream-tmp-' + [guid]::NewGuid().ToString('N') + $extension)
        Assert-DreamSkinNoReparseComponents -Path $temporary
        Copy-Item -LiteralPath $sourceImage -Destination $temporary
        Assert-DreamSkinNoReparseComponents -Path $temporary
        Assert-DreamSkinImageFile -Path $temporary
        $temporaryFiles += [pscustomobject]@{ Temporary = $temporary; Name = $imageName }
        $copiedBySource[$sourceKey] = $imageName
      }
      if ($referenceName -eq 'image') {
        $Theme.image = $imageName
      } else {
        $artName = $referenceName.Substring(4)
        $Theme.art.PSObject.Properties[$artName].Value = $imageName
      }
    }

    $currentTemporaryPaths = @{}
    foreach ($file in $temporaryFiles) {
      $currentTemporaryPaths[[System.IO.Path]::GetFullPath($file.Temporary).ToLowerInvariant()] = $true
    }
    foreach ($item in Get-ChildItem -LiteralPath $destination -Force) {
      $itemKey = [System.IO.Path]::GetFullPath($item.FullName).ToLowerInvariant()
      if ($currentTemporaryPaths.ContainsKey($itemKey)) { continue }
      Assert-DreamSkinNoReparseComponents -Path $item.FullName
      Remove-Item -LiteralPath $item.FullName -Recurse -Force
    }
    foreach ($file in $temporaryFiles) {
      $target = Join-Path $destination $file.Name
      Assert-DreamSkinNoReparseComponents -Path $target
      Move-Item -LiteralPath $file.Temporary -Destination $target
      Assert-DreamSkinImageFile -Path $target
    }
    Write-DreamSkinTheme -ThemeDirectory $destination -Theme $Theme
  } finally {
    foreach ($file in $temporaryFiles) {
      Remove-Item -LiteralPath $file.Temporary -Force -ErrorAction SilentlyContinue
    }
  }
  return Read-DreamSkinTheme -ThemeDirectory $destination
}

function Copy-DreamSkinThemePackage {
  param(
    [Parameter(Mandatory = $true)][string]$SourceDirectory,
    [Parameter(Mandatory = $true)][string]$DestinationDirectory,
    [AllowNull()][scriptblock]$BeforePublish
  )
  $source = Read-DreamSkinTheme -ThemeDirectory $SourceDirectory
  $destination = [System.IO.Path]::GetFullPath($DestinationDirectory)
  if ($source.Directory.Equals($destination, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw 'Theme package source and destination must be different directories.'
  }
  $parent = [System.IO.Path]::GetDirectoryName($destination)
  Assert-DreamSkinNoReparseComponents -Path $parent
  New-Item -ItemType Directory -Force -Path $parent | Out-Null
  Assert-DreamSkinNoReparseComponents -Path $parent
  if (Test-Path -LiteralPath $destination -PathType Leaf) {
    throw "Theme package destination is a file: $destination"
  }
  Assert-DreamSkinNoReparseComponents -Path $destination
  $stage = Join-Path $parent ('.dream-tmp-package-' + [guid]::NewGuid().ToString('N'))
  $backup = Join-Path $parent ('.dream-backup-package-' + [guid]::NewGuid().ToString('N'))
  $hadDestination = Test-Path -LiteralPath $destination -PathType Container
  $published = $false
  try {
    $null = New-DreamSkinThemePackageContent -Source $source -DestinationDirectory $stage -Theme $null
    $null = Read-DreamSkinTheme -ThemeDirectory $stage
    if ($hadDestination) {
      Assert-DreamSkinNoReparseComponents -Path $destination
      Move-Item -LiteralPath $destination -Destination $backup
    }
    try {
      if ($null -ne $BeforePublish) { & $BeforePublish }
      Move-Item -LiteralPath $stage -Destination $destination
      $published = $true
    } catch {
      if ($hadDestination -and (Test-Path -LiteralPath $backup)) {
        Move-Item -LiteralPath $backup -Destination $destination
      }
      throw
    }
    if (Test-Path -LiteralPath $backup) {
      Assert-DreamSkinNoReparseComponents -Path $backup
      Remove-Item -LiteralPath $backup -Recurse -Force -ErrorAction SilentlyContinue
      if (Test-Path -LiteralPath $backup) {
        Remove-Item -LiteralPath $backup -Recurse -Force -ErrorAction SilentlyContinue
      }
    }
  } finally {
    foreach ($cleanup in @($stage)) {
      if (Test-Path -LiteralPath $cleanup) {
        Assert-DreamSkinNoReparseComponents -Path $cleanup
        Remove-Item -LiteralPath $cleanup -Recurse -Force -ErrorAction SilentlyContinue
      }
    }
    if (-not $published -and $hadDestination -and (Test-Path -LiteralPath $backup) -and
      -not (Test-Path -LiteralPath $destination)) {
      Move-Item -LiteralPath $backup -Destination $destination
    }
  }
  return Read-DreamSkinTheme -ThemeDirectory $destination
}

function Copy-DreamSkinThemeToActive {
  param(
    [Parameter(Mandatory = $true)][string]$SourceDirectory,
    [string]$StateRoot = (Join-Path $env:LOCALAPPDATA 'CodexDreamSkin')
  )
  $paths = Get-DreamSkinThemePaths -StateRoot $StateRoot
  Ensure-DreamSkinManagedDirectory -Path $paths.Root -Root $paths.Root
  Ensure-DreamSkinManagedDirectory -Path $paths.Active -Root $paths.Root
  $null = Copy-DreamSkinThemePackage -SourceDirectory $SourceDirectory -DestinationDirectory $paths.Active
  return Read-DreamSkinTheme -ThemeDirectory $paths.Active
}

function Set-DreamSkinActiveTheme {
  param(
    [Parameter(Mandatory = $true)][string]$ImagePath,
    [AllowNull()][object]$Theme,
    [string]$Name,
    [string]$StateRoot = (Join-Path $env:LOCALAPPDATA 'CodexDreamSkin')
  )
  $paths = Get-DreamSkinThemePaths -StateRoot $StateRoot
  Ensure-DreamSkinManagedDirectory -Path $paths.Root -Root $paths.Root
  Ensure-DreamSkinManagedDirectory -Path $paths.Active -Root $paths.Root
  Ensure-DreamSkinManagedDirectory -Path $paths.Images -Root $paths.Root
  $source = [System.IO.Path]::GetFullPath($ImagePath)
  Assert-DreamSkinImageFile -Path $source
  $extension = [System.IO.Path]::GetExtension($source).ToLowerInvariant()
  $oldImage = $null
  try { $oldImage = (Read-DreamSkinTheme -ThemeDirectory $paths.Active).ImagePath } catch {}
  if ($null -eq $Theme) {
    $Theme = [pscustomobject]@{
      id = 'custom'
      name = '自定义主题'
      appearance = 'auto'
      art = [pscustomobject]@{ focusX = $null; focusY = $null; safeArea = 'auto'; taskMode = 'auto' }
      palette = [pscustomobject]@{}
    }
  }
  $imageName = New-DreamSkinThemeImageName -Extension $extension
  $target = Join-Path $paths.Active $imageName
  $temporary = Join-Path $paths.Active ('.dream-tmp-' + [guid]::NewGuid().ToString('N') + $extension)
  try {
    Assert-DreamSkinNoReparseComponents -Path $target
    Assert-DreamSkinNoReparseComponents -Path $temporary
    Copy-Item -LiteralPath $source -Destination $temporary -Force
    Assert-DreamSkinNoReparseComponents -Path $temporary
    Assert-DreamSkinImageFile -Path $temporary
    Move-Item -LiteralPath $temporary -Destination $target -Force
    Assert-DreamSkinNoReparseComponents -Path $target
    Assert-DreamSkinImageFile -Path $target
    $Theme | Add-Member -NotePropertyName image -NotePropertyValue $imageName -Force
    if ($Name) { $Theme | Add-Member -NotePropertyName name -NotePropertyValue $Name -Force }
    if (-not $Theme.id) { $Theme | Add-Member -NotePropertyName id -NotePropertyValue 'custom' -Force }
    if (-not $Theme.appearance) { $Theme | Add-Member -NotePropertyName appearance -NotePropertyValue 'auto' -Force }
    if (-not $Theme.art) {
      $Theme | Add-Member -NotePropertyName art -NotePropertyValue `
        ([pscustomobject]@{ focusX = $null; focusY = $null; safeArea = 'auto'; taskMode = 'auto' }) -Force
    }
    if (-not $Theme.palette) {
      $Theme | Add-Member -NotePropertyName palette -NotePropertyValue ([pscustomobject]@{}) -Force
    }
    Write-DreamSkinTheme -ThemeDirectory $paths.Active -Theme $Theme
  } finally {
    Remove-Item -LiteralPath $temporary -Force -ErrorAction SilentlyContinue
  }
  $sameImage = $oldImage -and ([System.IO.Path]::GetFullPath($oldImage) -ieq [System.IO.Path]::GetFullPath($target))
  if ($oldImage -and -not $sameImage -and
    (Test-DreamSkinThemePathWithin -Path $oldImage -Root $paths.Active)) {
    Remove-Item -LiteralPath $oldImage -Force -ErrorAction SilentlyContinue
  }
  $imageArchive = Join-Path $paths.Images $imageName
  Assert-DreamSkinNoReparseComponents -Path $imageArchive
  Copy-Item -LiteralPath $target -Destination $imageArchive -Force
  Assert-DreamSkinNoReparseComponents -Path $imageArchive
  Assert-DreamSkinImageFile -Path $imageArchive
  return Read-DreamSkinTheme -ThemeDirectory $paths.Active
}

function Save-DreamSkinCurrentTheme {
  param(
    [Parameter(Mandatory = $true)][string]$Name,
    [string]$StateRoot = (Join-Path $env:LOCALAPPDATA 'CodexDreamSkin')
  )
  $trimmed = $Name.Trim()
  if (-not $trimmed -or $trimmed.Length -gt 80 -or $trimmed -match '[\u0000-\u001f]') {
    throw 'Theme name must be between 1 and 80 visible characters.'
  }
  $paths = Get-DreamSkinThemePaths -StateRoot $StateRoot
  Ensure-DreamSkinManagedDirectory -Path $paths.Root -Root $paths.Root
  Ensure-DreamSkinManagedDirectory -Path $paths.Saved -Root $paths.Root
  $active = Read-DreamSkinTheme -ThemeDirectory $paths.Active
  $id = (Get-Date).ToString('yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
  $destination = Join-Path $paths.Saved $id
  $temporary = Join-Path $paths.Saved ('.dream-tmp-theme-' + [guid]::NewGuid().ToString('N'))
  $theme = $active.Theme | ConvertTo-Json -Depth 8 | ConvertFrom-Json
  $theme.id = $id
  $theme.name = $trimmed
  try {
    $null = New-DreamSkinThemePackageContent -Source $active -DestinationDirectory $temporary -Theme $theme
    $null = Read-DreamSkinTheme -ThemeDirectory $temporary
    Assert-DreamSkinNoReparseComponents -Path $destination
    Move-Item -LiteralPath $temporary -Destination $destination
  } finally {
    if (Test-Path -LiteralPath $temporary) {
      Assert-DreamSkinNoReparseComponents -Path $temporary
      Remove-Item -LiteralPath $temporary -Recurse -Force -ErrorAction SilentlyContinue
    }
  }
  return Read-DreamSkinTheme -ThemeDirectory $destination
}

function Get-DreamSkinSavedThemes {
  param(
    [string]$StateRoot = (Join-Path $env:LOCALAPPDATA 'CodexDreamSkin'),
    [switch]$SkipImageMetadata
  )
  $paths = Get-DreamSkinThemePaths -StateRoot $StateRoot
  Ensure-DreamSkinManagedDirectory -Path $paths.Root -Root $paths.Root
  Ensure-DreamSkinManagedDirectory -Path $paths.Saved -Root $paths.Root
  if (-not (Test-Path -LiteralPath $paths.Saved -PathType Container)) { return @() }
  $themes = @()
  foreach ($directory in Get-ChildItem -LiteralPath $paths.Saved -Directory -ErrorAction SilentlyContinue) {
    try {
      $loaded = Read-DreamSkinTheme -ThemeDirectory $directory.FullName -SkipImageMetadata:$SkipImageMetadata
      $themes += [pscustomobject]@{
        Id = "$($loaded.Theme.id)"
        Name = if ($loaded.Theme.name) { "$($loaded.Theme.name)" } else { $directory.Name }
        Path = $directory.FullName
      }
    } catch {}
  }
  return @($themes | Sort-Object Name)
}

function Use-DreamSkinSavedTheme {
  param(
    [Parameter(Mandatory = $true)][string]$ThemeDirectory,
    [string]$StateRoot = (Join-Path $env:LOCALAPPDATA 'CodexDreamSkin')
  )
  $paths = Get-DreamSkinThemePaths -StateRoot $StateRoot
  Ensure-DreamSkinManagedDirectory -Path $paths.Root -Root $paths.Root
  Ensure-DreamSkinManagedDirectory -Path $paths.Saved -Root $paths.Root
  $directory = [System.IO.Path]::GetFullPath($ThemeDirectory)
  if (-not (Test-DreamSkinThemePathWithin -Path $directory -Root $paths.Saved)) {
    throw 'Saved theme must remain inside the Dream Skin themes folder.'
  }
  return Copy-DreamSkinThemeToActive -SourceDirectory $directory -StateRoot $StateRoot
}

function Set-DreamSkinPaused {
  param(
    [Parameter(Mandatory = $true)][bool]$Paused,
    [string]$StateRoot = (Join-Path $env:LOCALAPPDATA 'CodexDreamSkin')
  )
  $paths = Get-DreamSkinThemePaths -StateRoot $StateRoot
  Ensure-DreamSkinManagedDirectory -Path $paths.Root -Root $paths.Root
  if ($Paused) {
    Assert-DreamSkinNoReparseComponents -Path $paths.PauseFile
    Write-DreamSkinUtf8FileAtomically -Path $paths.PauseFile -Content "paused`r`n"
  } else {
    if (Test-Path -LiteralPath $paths.PauseFile) { Assert-DreamSkinNoReparseComponents -Path $paths.PauseFile }
    Remove-Item -LiteralPath $paths.PauseFile -Force -ErrorAction SilentlyContinue
  }
  return $Paused
}

function Test-DreamSkinPaused {
  param([string]$StateRoot = (Join-Path $env:LOCALAPPDATA 'CodexDreamSkin'))
  return (Test-Path -LiteralPath (Get-DreamSkinThemePaths -StateRoot $StateRoot).PauseFile -PathType Leaf)
}
