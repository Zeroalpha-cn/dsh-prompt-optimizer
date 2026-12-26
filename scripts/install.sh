#!/usr/bin/env bash
# dsh-prompt-optimizer: install / replace script (Bash / Git Bash / macOS / Linux)
# All environment-specific values are concentrated in the EDIT HERE block.
set -euo pipefail

# ========== EDIT HERE: environment-specific settings ==========
DSH_CLI=""                          # full path to dsh.cmd; empty = auto-detect
PROFILE_NAME="desktop"              # target dsh profile name
PLUGIN_ID="dsh-prompt-optimizer"    # must match package.json name and cordis.patch.yml id
OLD_PLUGIN_ID=""                    # optional: another optimizer plugin id to remove before install
PLUGIN_DIR=""                       # empty = parent directory of this script
REMOVE_EXISTING=true                # remove same-named plugin before installing
# ============================================================

info() { printf '[prompt-optimizer] %s\n' "$*"; }
fail() { printf '[prompt-optimizer] ERROR: %s\n' "$*" >&2; exit 1; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -z "$PLUGIN_DIR" ]; then PLUGIN_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"; fi
[ -f "$PLUGIN_DIR/package.json" ] || fail "package.json not found in $PLUGIN_DIR. Set PLUGIN_DIR."

NAME="$(node -p "require('$PLUGIN_DIR/package.json').name" 2>/dev/null || true)"
[ "$NAME" = "$PLUGIN_ID" ] || fail "PLUGIN_ID ($PLUGIN_ID) does not match package.json name ($NAME)."

if [ -z "$DSH_CLI" ]; then
  DSH_CLI_FROM_EXE=""
  if [ -n "${DSH_NODE_EXECUTABLE:-}" ]; then
    DSH_CLI_FROM_EXE="$(dirname "$DSH_NODE_EXECUTABLE")/resources/runtime/cli/bin/dsh.cmd"
  fi
  for c in \
    "$DSH_CLI_FROM_EXE" \
    "$LOCALAPPDATA/Programs/dsh/resources/runtime/cli/bin/dsh.cmd" \
    "$HOME/.dsh/bin/dsh"; do
    if [ -n "$c" ] && [ -f "$c" ]; then DSH_CLI="$c"; break; fi
  done
  if [ -z "$DSH_CLI" ]; then
    DSH_CLI="$(command -v dsh.cmd || command -v dsh || true)"
  fi
fi
[ -n "$DSH_CLI" ] && [ -f "$DSH_CLI" ] || fail "dsh CLI not found. Edit DSH_CLI at the top of this script."

info "dsh CLI: $DSH_CLI"
info "Profile: $PROFILE_NAME"
info "Plugin:  $PLUGIN_DIR"

PROFILE_DIR="$HOME/.dsh/profiles/$PROFILE_NAME"
if [ ! -d "$PROFILE_DIR" ]; then
  info "Initializing profile $PROFILE_NAME ..."
  "$DSH_CLI" --profile "$PROFILE_NAME" --dump-config >/dev/null || fail "Failed to initialize profile."
fi
PROFILE_PKG="$PROFILE_DIR/package.json"

STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_DIR="$PROFILE_DIR/.prompt-optimizer-backup-$STAMP"
mkdir -p "$BACKUP_DIR"
for f in package.json pnpm-lock.yaml cordis.patch.yml; do
  [ -f "$PROFILE_DIR/$f" ] && cp -f "$PROFILE_DIR/$f" "$BACKUP_DIR/$f" || true
done
info "Backup:  $BACKUP_DIR"

if [ "$REMOVE_EXISTING" = true ] && [ -f "$PROFILE_PKG" ]; then
  if node -e "process.exit(require(process.argv[1]).dependencies && require(process.argv[1]).dependencies[process.argv[2]] ? 0 : 1)" "$PROFILE_PKG" "$PLUGIN_ID"; then
    info "Removing existing $PLUGIN_ID ..."
    set +e
    "$DSH_CLI" plugin --profile "$PROFILE_NAME" remove "$PLUGIN_ID"
    REMOVE_EXIT=$?
    set -e
    if node -e "const p=require(process.argv[1]); process.exit(p.dependencies && p.dependencies[process.argv[2]] ? 0 : 1)" "$PROFILE_PKG" "$PLUGIN_ID"; then
      fail "Remove failed (CLI exit $REMOVE_EXIT): $PLUGIN_ID is still listed in profile dependencies."
    fi
    if [ "$REMOVE_EXIT" -ne 0 ]; then
      info "Warning: dsh CLI exited $REMOVE_EXIT after remove, but $PLUGIN_ID is no longer listed (unrelated warnings are ignored)."
    fi
  fi
fi
if [ -n "$OLD_PLUGIN_ID" ]; then
  info "Removing old plugin $OLD_PLUGIN_ID ..."
  "$DSH_CLI" plugin --profile "$PROFILE_NAME" remove "$OLD_PLUGIN_ID" || info "Warning: removal of $OLD_PLUGIN_ID failed; continuing."
fi

info "Installing $PLUGIN_ID ..."
set +e
"$DSH_CLI" plugin --profile "$PROFILE_NAME" add "$PLUGIN_DIR"
ADD_EXIT=$?
set -e

[ -f "$PROFILE_PKG" ] || fail "Profile package.json not found after install (CLI exit $ADD_EXIT)."
node -e "
const p = require(process.argv[1]), id = process.argv[2];
if (!p.dependencies || !p.dependencies[id]) process.exit(1);
if (!(p.dsh && p.dsh.profile && Array.isArray(p.dsh.profile.bundles) && p.dsh.profile.bundles.includes(id))) process.exit(2);
" "$PROFILE_PKG" "$PLUGIN_ID" || fail "Profile missing dependency or bundle entry for $PLUGIN_ID (CLI exit $ADD_EXIT)."
if [ "$ADD_EXIT" -ne 0 ]; then
  info "Warning: dsh CLI exited $ADD_EXIT after add, but profile dependency and bundle entry are present (unrelated warnings are ignored)."
fi
info "Verified: dependency and bundle entry present."

if command -v npm >/dev/null 2>&1; then
  (cd "$PLUGIN_DIR" && npm run check && npm test && npm run verify) || fail "Self-check failed."
else
  info "npm not found; skipped self-checks (run 'node scripts/verify.mjs' manually)."
fi

info "DONE. Restart dsh and refresh the chat page for the plugin to take effect."
info "To roll back, restore files from: $BACKUP_DIR"
