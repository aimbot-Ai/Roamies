# Copies the icon made by tools/make-griffin-icon.py into the app's icon folder, then prints how to rebuild Griffin.exe
# and refresh its Desktop shortcut. Run it only with the output made from the owner's exact logo file.
#
#   python tools\make-griffin-icon.py C:\path\to\owner-logo.png
#   powershell -ExecutionPolicy Bypass -File tools\install-griffin-icon.ps1 [-From tools\icon-out]
#
# Replaces in showcase\tauri\src-tauri\icons: icon.ico, 32x32.png, 64x64.png, 128x128.png, 128x128@2x.png, icon.png.
# The previous files are backed up to %TEMP%\griffin-icons-backup-<time> first (never into the repo). The tray icon
# (tray-32.*), icon.icns (macOS) and the Store logos are left as they are.
param(
  [string]$From = (Join-Path $PSScriptRoot 'icon-out')
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$icons = Join-Path $repo 'showcase\tauri\src-tauri\icons'
$map = [ordered]@{
  'griffin.ico'    = 'icon.ico'
  '32x32.png'      = '32x32.png'
  '64x64.png'      = '64x64.png'
  '128x128.png'    = '128x128.png'
  '128x128@2x.png' = '128x128@2x.png'
  'icon.png'       = 'icon.png'
}
foreach ($name in $map.Keys) {
  if (-not (Test-Path -LiteralPath (Join-Path $From $name))) { throw "Missing $name in $From. Run tools\make-griffin-icon.py on the owner's logo first." }
}
$backup = Join-Path $env:TEMP ("griffin-icons-backup-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $backup | Out-Null
foreach ($name in $map.Keys) {
  $dest = Join-Path $icons $map[$name]
  if (Test-Path -LiteralPath $dest) { Copy-Item -LiteralPath $dest -Destination $backup }
  Copy-Item -LiteralPath (Join-Path $From $name) -Destination $dest -Force
  Write-Host "installed $($map[$name])"
}
Write-Host "previous icons backed up to $backup"
Write-Host ''
Write-Host 'Next (the .exe embeds icon.ico when it is compiled, so rebuild it):'
Write-Host '  cd showcase\tauri'
Write-Host '  bash -c "touch src-tauri/build.rs && ./build.sh exe"'
Write-Host 'Then refresh the Desktop shortcut and the Windows icon cache:'
Write-Host '  powershell -ExecutionPolicy Bypass -File tools\make-griffin-shortcut.ps1'
Write-Host '  ie4uinit.exe -show'
