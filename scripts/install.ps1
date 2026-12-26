# dsh-prompt-optimizer: install / replace script (Windows PowerShell 5.1+)
# Run from anywhere: powershell -ExecutionPolicy Bypass -File "<path>\scripts\install.ps1"
# All environment-specific values are concentrated in the EDIT HERE block.

$ErrorActionPreference = 'Stop'

# ========== EDIT HERE: environment-specific settings ==========
$DSH_CLI = ""                       # full path to dsh.cmd; empty = auto-detect
$PROFILE_NAME = "desktop"           # target dsh profile name
$PLUGIN_ID = "dsh-prompt-optimizer" # must match package.json name and cordis.patch.yml id
$OLD_PLUGIN_ID = ""                 # optional: another optimizer plugin id to remove before install
$PLUGIN_DIR = ""                    # empty = parent directory of this script
$REMOVE_EXISTING = $true            # remove same-named plugin before installing
# ============================================================

function Fail([string]$msg) {
  Write-Error "[prompt-optimizer] $msg"
  exit 1
}

function Info([string]$msg) {
  Write-Output "[prompt-optimizer] $msg"
}

# Resolve plugin directory
if ([string]::IsNullOrWhiteSpace($PLUGIN_DIR)) {
  $PLUGIN_DIR = Split-Path -Parent $PSScriptRoot
}
$PLUGIN_DIR = [System.IO.Path]::GetFullPath($PLUGIN_DIR)
if (-not (Test-Path (Join-Path $PLUGIN_DIR "package.json"))) {
  Fail "package.json not found in $PLUGIN_DIR. Set PLUGIN_DIR to the unpacked plugin directory."
}

$pkg = Get-Content -Raw -Encoding UTF8 (Join-Path $PLUGIN_DIR "package.json") | ConvertFrom-Json
if ($pkg.name -ne $PLUGIN_ID) {
  Fail "PLUGIN_ID ($PLUGIN_ID) does not match package.json name ($($pkg.name))."
}

# Resolve dsh CLI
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
  Fail "dsh CLI not found. Edit `$DSH_CLI at the top of this script to its full path."
}
Info "dsh CLI: $DSH_CLI"
Info "Profile:  $PROFILE_NAME"
Info "Plugin:   $PLUGIN_DIR"

# Ensure profile exists
$profileDir = Join-Path $HOME ".dsh/profiles/$PROFILE_NAME"
if (-not (Test-Path $profileDir)) {
  Info "Initializing profile $PROFILE_NAME ..."
  & $DSH_CLI --profile $PROFILE_NAME --dump-config | Out-Null
  if ($LASTEXITCODE -ne 0) { Fail "Failed to initialize profile $PROFILE_NAME." }
}
$profilePkgPath = Join-Path $profileDir "package.json"

# Backup profile manifests
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$backupDir = Join-Path $profileDir ".prompt-optimizer-backup-$stamp"
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
foreach ($name in @("package.json", "pnpm-lock.yaml", "cordis.patch.yml")) {
  $src = Join-Path $profileDir $name
  if (Test-Path $src) { Copy-Item -LiteralPath $src -Destination (Join-Path $backupDir $name) -Force }
}
Info "Backup:   $backupDir"

# Remove existing plugin(s)
if ($REMOVE_EXISTING -and (Test-Path $profilePkgPath)) {
  $cur = Get-Content -Raw -Encoding UTF8 $profilePkgPath | ConvertFrom-Json
  if ($cur.dependencies -and $cur.dependencies.PSObject.Properties.Name -contains $PLUGIN_ID) {
    Info "Removing existing $PLUGIN_ID ..."
    & $DSH_CLI plugin --profile $PROFILE_NAME remove $PLUGIN_ID
    $removeExit = $LASTEXITCODE
    $afterRemove = Get-Content -Raw -Encoding UTF8 $profilePkgPath | ConvertFrom-Json
    $stillListed = $afterRemove.dependencies -and ($afterRemove.dependencies.PSObject.Properties.Name -contains $PLUGIN_ID)
    if ($stillListed) {
      Fail "Remove failed (CLI exit $removeExit): $PLUGIN_ID is still listed in profile dependencies."
    }
    if ($removeExit -ne 0) {
      Info "Warning: dsh CLI exited $removeExit after remove, but $PLUGIN_ID is no longer listed (unrelated warnings are ignored)."
    }
  }
}
if (-not [string]::IsNullOrWhiteSpace($OLD_PLUGIN_ID)) {
  Info "Removing old plugin $OLD_PLUGIN_ID ..."
  & $DSH_CLI plugin --profile $PROFILE_NAME remove $OLD_PLUGIN_ID
  if ($LASTEXITCODE -ne 0) { Info "Warning: removal of $OLD_PLUGIN_ID exited with $LASTEXITCODE; continuing." }
}

# Install this package
Info "Installing $PLUGIN_ID ..."
& $DSH_CLI plugin --profile $PROFILE_NAME add $PLUGIN_DIR
$addExit = $LASTEXITCODE

# Verify profile wiring
if (-not (Test-Path $profilePkgPath)) { Fail "Profile package.json not found after install (CLI exit $addExit)." }
$after = Get-Content -Raw -Encoding UTF8 $profilePkgPath | ConvertFrom-Json
if (-not ($after.dependencies -and $after.dependencies.PSObject.Properties.Name -contains $PLUGIN_ID)) {
  Fail "$PLUGIN_ID is not listed in profile dependencies (CLI exit $addExit)."
}
$bundles = @($after.dsh.profile.bundles)
if ($bundles -notcontains $PLUGIN_ID) {
  Fail "$PLUGIN_ID is not listed in dsh.profile.bundles (CLI exit $addExit). Add it manually or check cordis.patch.yml."
}
if ($addExit -ne 0) {
  Info "Warning: dsh CLI exited $addExit after add, but profile dependency and bundle entry are present (unrelated warnings are ignored)."
}
Info "Verified: dependency and bundle entry present."

# Self-check
Push-Location $PLUGIN_DIR
try {
  $npmCmd = Get-Command "npm" -ErrorAction SilentlyContinue
  if ($npmCmd) {
    & npm run check
    if ($LASTEXITCODE -ne 0) { Fail "Syntax check failed." }
    & npm test
    if ($LASTEXITCODE -ne 0) { Fail "Logic smoke test failed." }
    & npm run verify
    if ($LASTEXITCODE -ne 0) { Fail "Delivery verify failed." }
  } else {
    Info "npm not found; skipped self-checks (run 'node scripts/verify.mjs' manually)."
  }
} finally {
  Pop-Location
}

Info "DONE. Restart dsh and refresh the chat page for the plugin to take effect."
Info "To roll back, restore files from: $backupDir"
