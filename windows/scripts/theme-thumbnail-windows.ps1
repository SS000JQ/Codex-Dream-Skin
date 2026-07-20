[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$InputPath,
  [Parameter(Mandatory = $true)][string]$OutputPath,
  [ValidateRange(1, 2048)][int]$Width = 320,
  [ValidateRange(1, 2048)][int]$Height = 180
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
. (Join-Path $PSScriptRoot 'common-windows.ps1')
. (Join-Path $PSScriptRoot 'theme-windows.ps1')

$inputFullPath = [System.IO.Path]::GetFullPath($InputPath)
$outputFullPath = [System.IO.Path]::GetFullPath($OutputPath)
Assert-DreamSkinNoReparseComponents -Path $inputFullPath
Assert-DreamSkinImageFile -Path $inputFullPath
Assert-DreamSkinNoReparseComponents -Path $outputFullPath

$outputParent = [System.IO.Path]::GetDirectoryName($outputFullPath)
if (-not $outputParent) { throw "Thumbnail output path has no parent directory: $outputFullPath" }
if (-not (Test-Path -LiteralPath $outputParent)) {
  New-Item -ItemType Directory -Path $outputParent -ErrorAction Stop | Out-Null
}
if (-not (Test-Path -LiteralPath $outputParent -PathType Container)) {
  throw "Thumbnail output parent is not a directory: $outputParent"
}
Assert-DreamSkinNoReparseComponents -Path $outputFullPath

$temporaryPath = "$outputFullPath.$([guid]::NewGuid().ToString('N')).tmp"
$sourceImage = $null
$outputBitmap = $null
$graphics = $null
$stream = $null
$encoderParameters = $null
$qualityParameter = $null
$published = $false
try {
  try {
    Assert-DreamSkinNoReparseComponents -Path $inputFullPath
    $sourceImage = [System.Drawing.Bitmap]::new($inputFullPath)
    if ($sourceImage.Width -lt 1 -or $sourceImage.Height -lt 1) {
      throw "Thumbnail input image has invalid dimensions: $inputFullPath"
    }

    $scale = [Math]::Max($Width / [double]$sourceImage.Width, $Height / [double]$sourceImage.Height)
    $drawWidth = [Math]::Ceiling($sourceImage.Width * $scale)
    $drawHeight = [Math]::Ceiling($sourceImage.Height * $scale)
    $drawX = [Math]::Floor(($Width - $drawWidth) / 2)
    $drawY = [Math]::Floor(($Height - $drawHeight) / 2)

    $outputBitmap = [System.Drawing.Bitmap]::new($Width, $Height, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $graphics = [System.Drawing.Graphics]::FromImage($outputBitmap)
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.DrawImage($sourceImage, [int]$drawX, [int]$drawY, [int]$drawWidth, [int]$drawHeight)

    $jpegEncoder = @([System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() |
      Where-Object { $_.MimeType -ceq 'image/jpeg' })
    if ($jpegEncoder.Count -ne 1) { throw 'JPEG image encoder is unavailable.' }
    $encoderParameters = [System.Drawing.Imaging.EncoderParameters]::new(1)
    $qualityParameter = [System.Drawing.Imaging.EncoderParameter]::new(
      [System.Drawing.Imaging.Encoder]::Quality, [long]82)
    $encoderParameters.Param[0] = $qualityParameter
    $stream = [System.IO.FileStream]::new($temporaryPath, [System.IO.FileMode]::CreateNew,
      [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
    $outputBitmap.Save($stream, $jpegEncoder[0], $encoderParameters)
    $stream.Flush($true)
  } finally {
    if ($stream) { $stream.Dispose() }
    if ($qualityParameter) { $qualityParameter.Dispose() }
    if ($encoderParameters) { $encoderParameters.Dispose() }
    if ($graphics) { $graphics.Dispose() }
    if ($outputBitmap) { $outputBitmap.Dispose() }
    if ($sourceImage) { $sourceImage.Dispose() }
  }

  if (Test-Path -LiteralPath $outputFullPath) {
    Assert-DreamSkinNoReparseComponents -Path $outputFullPath
    [System.IO.File]::Replace($temporaryPath, $outputFullPath, $null)
  } else {
    Assert-DreamSkinNoReparseComponents -Path $outputFullPath
    [System.IO.File]::Move($temporaryPath, $outputFullPath)
  }
  $published = $true
} finally {
  if (-not $published -and (Test-Path -LiteralPath $temporaryPath)) {
    Remove-Item -LiteralPath $temporaryPath -Force -ErrorAction SilentlyContinue
  }
}
