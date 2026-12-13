#Requires -Version 5.1
<# Crop the Almahy calligraphy mark and write a multi-size Windows .ico plus PWA PNGs. #>
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$logoPath = Join-Path $root 'public\almahy-logo.png'
$icoPath = Join-Path $root 'windows-desk-app\almahy.ico'
$png192 = Join-Path $root 'public\icon-192.png'
$png512 = Join-Path $root 'public\icon-512.png'

$src = [Drawing.Image]::FromFile((Resolve-Path $logoPath))
$w = $src.Width
$h = $src.Height
$bmp = New-Object Drawing.Bitmap $w, $h
$g0 = [Drawing.Graphics]::FromImage($bmp)
$g0.DrawImage($src, 0, 0, $w, $h)
$g0.Dispose()
$src.Dispose()

# Gold pixels in the upper part are the calligraphy (the wordmark sits lower).
$minX = $w; $minY = $h; $maxX = 0; $maxY = 0
$limitY = [int]($h * 0.62)
for ($y = 0; $y -lt $limitY; $y++) {
  for ($x = 0; $x -lt $w; $x++) {
    $c = $bmp.GetPixel($x, $y)
    if ($c.R -gt 140 -and $c.G -gt 90 -and $c.B -lt 90 -and ($c.R - $c.B) -gt 60) {
      if ($x -lt $minX) { $minX = $x }
      if ($y -lt $minY) { $minY = $y }
      if ($x -gt $maxX) { $maxX = $x }
      if ($y -gt $maxY) { $maxY = $y }
    }
  }
}
if ($maxX -le $minX) { throw 'Could not find the gold mark in almahy-logo.png' }

$pad = [int](($maxX - $minX) * 0.08)
$minX = [Math]::Max(0, $minX - $pad)
$minY = [Math]::Max(0, $minY - $pad)
$maxX = [Math]::Min($w - 1, $maxX + $pad)
$maxY = [Math]::Min($h - 1, $maxY + $pad)
$crop = New-Object Drawing.Rectangle $minX, $minY, ($maxX - $minX + 1), ($maxY - $minY + 1)
$raw = $bmp.Clone($crop, $bmp.PixelFormat)
$bmp.Dispose()
# Keep only the gold calligraphy. The black around it becomes transparent.
$mark = New-Object Drawing.Bitmap $raw.Width, $raw.Height
for ($y = 0; $y -lt $raw.Height; $y++) {
  for ($x = 0; $x -lt $raw.Width; $x++) {
    $c = $raw.GetPixel($x, $y)
    $gold = ($c.R -gt 140 -and $c.G -gt 90 -and $c.B -lt 120 -and ($c.R - $c.B) -gt 40)
    if ($gold) {
      $mark.SetPixel($x, $y, [Drawing.Color]::FromArgb(255, 184, 146, 74))
    } else {
      $mark.SetPixel($x, $y, [Drawing.Color]::Transparent)
    }
  }
}
$raw.Dispose()

function New-IconBitmap([int]$size) {
  $canvas = New-Object Drawing.Bitmap $size, $size
  $g = [Drawing.Graphics]::FromImage($canvas)
  $g.SmoothingMode = 'AntiAlias'
  $g.InterpolationMode = 'HighQualityBicubic'
  $g.PixelOffsetMode = 'HighQuality'
  $g.Clear([Drawing.Color]::Transparent)

  $radius = [int]($size * 0.22)
  $path = New-Object Drawing.Drawing2D.GraphicsPath
  $d = $radius * 2
  $path.AddArc(0, 0, $d, $d, 180, 90)
  $path.AddArc($size - $d - 1, 0, $d, $d, 270, 90)
  $path.AddArc($size - $d - 1, $size - $d - 1, $d, $d, 0, 90)
  $path.AddArc(0, $size - $d - 1, $d, $d, 90, 90)
  $path.CloseFigure()
  $bg = New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(255, 255, 248, 240))
  $g.FillPath($bg, $path)
  $bg.Dispose()
  $penW = [Math]::Max(1, [int]($size * 0.035))
  $pen = New-Object Drawing.Pen ([Drawing.Color]::FromArgb(255, 184, 146, 74)), $penW
  $g.DrawPath($pen, $path)
  $pen.Dispose()

  $inset = [int]($size * 0.1)
  $box = $size - (2 * $inset)
  $scale = [Math]::Min($box / $mark.Width, $box / $mark.Height)
  $dw = [int]($mark.Width * $scale)
  $dh = [int]($mark.Height * $scale)
  $dx = [int](($size - $dw) / 2)
  $dy = [int](($size - $dh) / 2)
  $g.SetClip($path)
  $g.DrawImage($mark, $dx, $dy, $dw, $dh)
  $g.ResetClip()
  $g.Dispose()
  $path.Dispose()
  return $canvas
}

function Convert-BitmapToIcoEntry([Drawing.Bitmap]$image) {
  $ms = New-Object IO.MemoryStream
  $image.Save($ms, [Drawing.Imaging.ImageFormat]::Png)
  return ,$ms.ToArray()
}

$sizes = 16, 24, 32, 48, 64, 128, 256
$entries = @()
foreach ($s in $sizes) {
  $canvas = New-IconBitmap $s
  if ($s -eq 192 -or $s -eq 512) { }
  if ($s -eq 256) {
    # also used as the large preview source
  }
  $entries += ,(Convert-BitmapToIcoEntry $canvas)
  if ($s -eq 256) {
    $big = New-IconBitmap 512
    $big.Save($png512, [Drawing.Imaging.ImageFormat]::Png)
    $big.Dispose()
    $mid = New-IconBitmap 192
    $mid.Save($png192, [Drawing.Imaging.ImageFormat]::Png)
    $mid.Dispose()
    $canvas.Save((Join-Path $root 'public\icon-preview.png'), [Drawing.Imaging.ImageFormat]::Png)
  }
  $canvas.Dispose()
}

$fs = [IO.File]::Create($icoPath)
$bw = New-Object IO.BinaryWriter $fs
$bw.Write([uint16]0)
$bw.Write([uint16]1)
$bw.Write([uint16]$entries.Count)
$offset = 6 + (16 * $entries.Count)
for ($n = 0; $n -lt $entries.Count; $n++) {
  $dim = $sizes[$n]
  $bw.Write([byte]($(if ($dim -ge 256) { 0 } else { $dim })))
  $bw.Write([byte]($(if ($dim -ge 256) { 0 } else { $dim })))
  $bw.Write([byte]0)
  $bw.Write([byte]0)
  $bw.Write([uint16]1)
  $bw.Write([uint16]32)
  $bw.Write([uint32]$entries[$n].Length)
  $bw.Write([uint32]$offset)
  $offset += $entries[$n].Length
}
foreach ($entry in $entries) { $bw.Write($entry) }
$bw.Close()
$mark.Dispose()

Write-Host "Icon: $icoPath ($((Get-Item $icoPath).Length) bytes)"
Write-Host "PNG:  $png192"
Write-Host "PNG:  $png512"
