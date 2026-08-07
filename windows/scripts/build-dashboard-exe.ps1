[CmdletBinding()]
param(
  [string]$OutputDirectory = '',
  [switch]$SkipZip
)

$ErrorActionPreference = 'Stop'
$repoRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $nodeCommand) { throw 'Node.js 22 or newer is required to build the Dashboard executable.' }
$nodePath = $nodeCommand.Source
$nodeVersion = (& $nodePath --version).Trim()
if ($nodeVersion -notmatch '^v(2[2-9]|[3-9]\d)\.') { throw "Node.js 22 or newer is required; found $nodeVersion." }
$dotnetRoot = Join-Path $repoRoot '.tools\dotnet'
$dotnetPath = Join-Path $dotnetRoot 'dotnet.exe'
$installedDotnet = Get-Command dotnet.exe -ErrorAction SilentlyContinue
$dotnetHasSdk = $false
if ($installedDotnet) {
  $dotnetPath = $installedDotnet.Source
  $dotnetHasSdk = @(& $dotnetPath --list-sdks 2>$null).Count -gt 0
}

if (-not $OutputDirectory) { $OutputDirectory = Join-Path $repoRoot 'release\Codex Dashboard' }
$outputRoot = [System.IO.Path]::GetFullPath($OutputDirectory)
$releaseRoot = [System.IO.Path]::GetFullPath((Join-Path $repoRoot 'release'))
if (-not $outputRoot.StartsWith("$releaseRoot$([System.IO.Path]::DirectorySeparatorChar)", [System.StringComparison]::OrdinalIgnoreCase)) {
  throw 'OutputDirectory must remain inside the repository release directory.'
}

$stageRoot = Join-Path ([System.IO.Path]::GetTempPath()) "codex-dashboard-sea-$PID-$([guid]::NewGuid().ToString('N'))"
$stageDashboard = Join-Path $stageRoot 'dashboard'
$stageScripts = Join-Path $stageRoot 'scripts'
$stageAssets = Join-Path $stageRoot 'assets'
$stagePresets = Join-Path $stageRoot 'presets'
$seaConfig = Join-Path $stageRoot 'service-sea-config.json'
$seaBlob = Join-Path $stageRoot 'service-sea-prep.blob'
$nodeCopy = Join-Path $stageRoot 'Codex Dashboard Server.exe'
$launcher = Join-Path $repoRoot 'windows\dashboard\service-launcher.cjs'
$hostProject = Join-Path $repoRoot 'windows\host\CodexDashboardHost.csproj'
$hostPublish = Join-Path $stageRoot 'host-publish'
$utf8NoBom = [System.Text.UTF8Encoding]::new($false)
function Write-Utf8NoBom([string]$Path, [string]$Content) {
  [System.IO.File]::WriteAllText($Path, $Content, $utf8NoBom)
}

try {
  New-Item -ItemType Directory -Force -Path $stageRoot | Out-Null
  if (-not $dotnetHasSdk -and -not (Test-Path -LiteralPath (Join-Path $dotnetRoot 'sdk'))) {
    $dotnetInstallScript = Join-Path $stageRoot 'dotnet-install.ps1'
    Invoke-WebRequest -UseBasicParsing 'https://dot.net/v1/dotnet-install.ps1' -OutFile $dotnetInstallScript
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $dotnetInstallScript -Channel 9.0 -InstallDir $dotnetRoot -Quality GA
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $dotnetPath)) { throw 'Unable to bootstrap the .NET 9 SDK.' }
  }
  if (-not $dotnetHasSdk) { $dotnetPath = Join-Path $dotnetRoot 'dotnet.exe' }
  New-Item -ItemType Directory -Force -Path $stageDashboard, $stageScripts, $stageAssets, $stagePresets | Out-Null
  Copy-Item -LiteralPath (Join-Path $repoRoot 'windows\dashboard\index.html') -Destination $stageDashboard -Force
  Copy-Item -LiteralPath (Join-Path $repoRoot 'windows\dashboard\server.mjs') -Destination $stageDashboard -Force
  Copy-Item -LiteralPath (Join-Path $repoRoot 'windows\dashboard\usage-core.mjs') -Destination $stageDashboard -Force
  $bundlePath = Join-Path $stageDashboard 'server-bundle.cjs'
  & npx --yes esbuild (Join-Path $repoRoot 'windows\dashboard\server.mjs') --bundle --platform=node --format=cjs --target=node22 --outfile=$bundlePath
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $bundlePath)) { throw 'Dashboard server bundle generation failed.' }
  foreach ($scriptName in @('common-windows.ps1', 'theme-windows.ps1', 'theme-switch-windows.ps1')) {
    Copy-Item -LiteralPath (Join-Path $repoRoot "windows\scripts\$scriptName") -Destination $stageScripts -Force
  }
  Copy-Item -Path (Join-Path $repoRoot 'windows\assets\*') -Destination $stageAssets -Recurse -Force
  Copy-Item -Path (Join-Path $repoRoot 'windows\presets\*') -Destination $stagePresets -Recurse -Force

  $seaConfigValue = [ordered]@{
    main = $launcher
    output = $seaBlob
    disableExperimentalSEAWarning = $true
    useCodeCache = $true
    assets = [ordered]@{
      'index.html' = (Join-Path $repoRoot 'windows\dashboard\index.html')
      'server-bundle.cjs' = $bundlePath
    }
  } | ConvertTo-Json -Compress
  Write-Utf8NoBom -Path $seaConfig -Content $seaConfigValue
  & $nodePath --experimental-sea-config $seaConfig
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $seaBlob)) { throw 'Node SEA blob generation failed.' }

  Copy-Item -LiteralPath $nodePath -Destination $nodeCopy -Force
  $fuse = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'
  & npx --yes postject $nodeCopy NODE_SEA_BLOB $seaBlob --sentinel-fuse $fuse
  if ($LASTEXITCODE -ne 0) { throw 'Embedding the SEA blob into the executable failed.' }

  & $dotnetPath restore $hostProject -r win-x64
  if ($LASTEXITCODE -ne 0) { throw 'WebView2 host restore failed.' }
  & $dotnetPath publish $hostProject -c Release -r win-x64 --self-contained true -o $hostPublish /p:PublishSingleFile=true /p:DebugType=None
  if ($LASTEXITCODE -ne 0) { throw 'WebView2 host publish failed.' }
  $hostCopy = Join-Path $hostPublish 'Codex Dashboard.exe'
  if (-not (Test-Path -LiteralPath $hostCopy)) { throw "WebView2 host output is missing: $hostCopy" }

  if (Test-Path -LiteralPath $outputRoot) { Remove-Item -LiteralPath $outputRoot -Recurse -Force }
  New-Item -ItemType Directory -Force -Path $outputRoot | Out-Null
  Copy-Item -LiteralPath $stageDashboard -Destination $outputRoot -Recurse -Force
  Copy-Item -LiteralPath $stageScripts -Destination $outputRoot -Recurse -Force
  Copy-Item -LiteralPath $stageAssets -Destination $outputRoot -Recurse -Force
  Copy-Item -LiteralPath $stagePresets -Destination $outputRoot -Recurse -Force
  Copy-Item -LiteralPath $hostCopy -Destination (Join-Path $outputRoot 'Codex Dashboard.exe') -Force
  Copy-Item -LiteralPath $nodeCopy -Destination (Join-Path $outputRoot 'Codex Dashboard Server.exe') -Force
  @'
Codex Dashboard
===============

Double-click "Codex Dashboard.exe" to open the local usage dashboard.
The app reads local Codex sessions and configuration in read-only mode.
The app uses the installed Microsoft Edge WebView2 Runtime; it does not open Edge.
If WebView2 Runtime is missing, install it from https://developer.microsoft.com/microsoft-edge/webview2/

Close the Dashboard window to stop its local server.
'@ | ForEach-Object { Write-Utf8NoBom -Path (Join-Path $outputRoot 'README.txt') -Content $_ }

  if (-not $SkipZip) {
    $zipPath = Join-Path (Split-Path $outputRoot -Parent) 'Codex-Dashboard-windows-x64.zip'
    if (Test-Path -LiteralPath $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
    Compress-Archive -Path (Join-Path $outputRoot '*') -DestinationPath $zipPath -CompressionLevel Optimal
    Write-Host "Created $zipPath"
  }
  Write-Host "Created $(Join-Path $outputRoot 'Codex Dashboard.exe')"
  Write-Host "Created $(Join-Path $outputRoot 'Codex Dashboard Server.exe')"
} finally {
  if (Test-Path -LiteralPath $stageRoot) { Remove-Item -LiteralPath $stageRoot -Recurse -Force -ErrorAction SilentlyContinue }
}
