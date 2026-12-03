# Creates (or refreshes) the Desktop shortcut Griffin.lnk for the built app:
#   powershell -ExecutionPolicy Bypass -File tools\make-griffin-shortcut.ps1 [-Exe <path to Griffin.exe>]
# Target: showcase\tauri\src-tauri\target\release\Griffin.exe (./build.sh exe), with the helpers, Node runtime and
# sidecar beside it. Working folder: the exe's folder. Icon: the exe's own icon (index 0). Changes no Windows settings.
param(
  [string]$Exe = (Join-Path (Split-Path $PSScriptRoot -Parent) 'showcase\tauri\src-tauri\target\release\Griffin.exe')
)
$ErrorActionPreference = 'Stop'
$Exe = (Resolve-Path -LiteralPath $Exe).Path
$dir = Split-Path $Exe -Parent
foreach ($part in @('griffin-neuron-sandbox.exe', 'roamies-node.exe', 'sidecar\sidekick.mjs', 'sidecar\neuron-reason-worker.mjs')) {
  if (-not (Test-Path -LiteralPath (Join-Path $dir $part))) { throw "$part is missing beside $Exe; build with ./build.sh exe first." }
}
$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Griffin.lnk'
$shell = New-Object -ComObject WScript.Shell
$s = $shell.CreateShortcut($lnk)
$s.TargetPath = $Exe
$s.WorkingDirectory = $dir
$s.IconLocation = "$Exe,0"
$s.Description = 'G.R.I.F.F.I.N.'
$s.Save()
Write-Host "shortcut: $lnk -> $Exe"
