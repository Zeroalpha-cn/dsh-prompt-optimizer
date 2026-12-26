# dsh-prompt-optimizer: uninstall / restore backup script (Windows PowerShell 5.1+)
# Usage: powershell -ExecutionPolicy Bypass -File "<path>\scripts\uninstall.ps1" [-RestoreBackup]
param([switch]$RestoreBackup)

$ErrorActionPreference = 'Stop'

# ========== EDIT HERE: environment-specific settings ==========
$DSH_CLI = ""                       # full path to dsh.cmd; empty = auto-detect
$PROFILE_NAME = "desktop"
$PLUGIN_ID = "dsh-prompt-optimizer"
# ============================================================

function Fail([string]$msg) { Write-Error "[prompt-optimizer] $msg"; exit 1 }
function Info([string]$msg) { Write-Output "[prompt-optimizer] $msg" }

$profileDir = Join-Path $HOME ".dsh/profiles/$PROFILE_NAME"
if (-not (Test-Path $profileDir)) { Fail "Profile directory not found: $profileDir" }
$profilePkgPath = Join-Path $profileDir "package.json"

if ($RestoreBackup) {
  $backups = Get-ChildItem -LiteralPath $profileDir -Directory -Filter ".prompt-optimizer-backup-*" |
    Sort-Object Name -Descending
  if (-not $backups) { Fail "No backup directory found in $profileDir." }
  $latest = $backups[0].FullName
  Info "Restoring backup from: $latest"
  foreach ($name in @("package.json", "pnpm-lock.yaml", "cordis.patch.yml")) {
    $src = Join-Path $latest $name
    if (Test-Path $src) { Copy-Item -LiteralPath $src -Destination (Join-Path $profileDir $name) -Force }
  }
  Info "Backup restored. Restart dsh and refresh the chat page."
  exit 0
}

if ([string]::IsNullOrWhiteSpace($DSH_CLI)) {
  $candidates = @()
  if (-not [string]::IsNullOrWhiteSpace($env:DSH_NODE_EXECUTABLE)) {
    $candidates += (Join-Path (Split-Path -Parent $env:DSH_NODE_EXECUTABLE) "resources/runtime/cli/bin/dsh.cmd")
  }
  $candidates += @(
    (Join-Path $env:LOCALAPPDATA "Programs/dsh/resources/runtime/cli/bin/dsh.cmd"),
    (Join-Path $env:ProgramFiles "dsh/resources/runtime/cli/bin/dsh.cmd")
  )
  foreach ($c in $candidates) {
    if ($c -and (Test-Path $c)) { $DSH_CLI = $c; break }
  }
  if ([string]::IsNullOrWhiteSpace($DSH_CLI)) {
    $cmd = Get-Command "dsh.cmd" -ErrorAction SilentlyContinue
    if ($cmd) { $DSH_CLI = $cmd.Source }
  }
}
if ([string]::IsNullOrWhiteSpace($DSH_CLI) -or -not (Test-Path $DSH_CLI)) {
  Fail "dsh CLI not found. Edit `$DSH_CLI at the top of this script."
}

Info "Removing $PLUGIN_ID from profile $PROFILE_NAME ..."
& $DSH_CLI plugin --profile $PROFILE_NAME remove $PLUGIN_ID
$removeExit = $LASTEXITCODE
if (Test-Path $profilePkgPath) {
  $after = Get-Content -Raw -Encoding UTF8 $profilePkgPath | ConvertFrom-Json
  $stillListed = $after.dependencies -and ($after.dependencies.PSObject.Properties.Name -contains $PLUGIN_ID)
  if ($stillListed) {
    Fail "Remove failed (CLI exit $removeExit): $PLUGIN_ID is still listed in profile dependencies."
  }
  if ($removeExit -ne 0) {
    Info "Warning: dsh CLI exited $removeExit after remove, but $PLUGIN_ID is no longer listed (unrelated warnings are ignored)."
  }
} elseif ($removeExit -ne 0) {
  Fail "Remove failed (CLI exit $removeExit); profile package.json not found."
}
Info "DONE. Restart dsh and refresh the chat page."
