#!/usr/bin/env bash
# dsh-prompt-optimizer: uninstall / restore backup script (Bash)
# Usage: bash scripts/uninstall.sh [--restore-backup]
set -euo pipefail

# ========== EDIT HERE: environment-specific settings ==========
DSH_CLI=""                          # full path to dsh.cmd; empty = auto-detect
PROFILE_NAME="desktop"
PLUGIN_ID="dsh-prompt-optimizer"
# ============================================================

info() { printf '[prompt-optimizer] %s\n' "$*"; }
fail() { printf '[prompt-optimizer] ERROR: %s\n' "$*" >&2; exit 1; }

PROFILE_DIR="$HOME/.dsh/profiles/$PROFILE_NAME"
[ -d "$PROFILE_DIR" ] || fail "Profile directory not found: $PROFILE_DIR"

if [ "${1:-}" = "--restore-backup" ]; then
  LATEST="$(ls -1d "$PROFILE_DIR"/.prompt-optimizer-backup-* 2>/dev/null | sort -r | head -n 1 || true)"
  [ -n "$LATEST" ] && [ -d "$LATEST" ] || fail "No backup directory found in $PROFILE_DIR."
  info "Restoring backup from: $LATEST"
  for f in package.json pnpm-lock.yaml cordis.patch.yml; do
    [ -f "$LATEST/$f" ] && cp -f "$LATEST/$f" "$PROFILE_DIR/$f" || true
  done
  info "Backup restored. Restart dsh and refresh the chat page."
  exit 0
fi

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
  if [ -z "$DSH_CLI" ]; then DSH_CLI="$(command -v dsh.cmd || command -v dsh || true)"; fi
fi
[ -n "$DSH_CLI" ] && [ -f "$DSH_CLI" ] || fail "dsh CLI not found. Edit DSH_CLI at the top of this script."

info "Removing $PLUGIN_ID from profile $PROFILE_NAME ..."
PROFILE_PKG="$PROFILE_DIR/package.json"
set +e
"$DSH_CLI" plugin --profile "$PROFILE_NAME" remove "$PLUGIN_ID"
REMOVE_EXIT=$?
set -e
if [ -f "$PROFILE_PKG" ]; then
  if node -e "const p=require(process.argv[1]); process.exit(p.dependencies && p.dependencies[process.argv[2]] ? 0 : 1)" "$PROFILE_PKG" "$PLUGIN_ID"; then
    fail "Remove failed (CLI exit $REMOVE_EXIT): $PLUGIN_ID is still listed in profile dependencies."
  fi
  if [ "$REMOVE_EXIT" -ne 0 ]; then
    info "Warning: dsh CLI exited $REMOVE_EXIT after remove, but $PLUGIN_ID is no longer listed (unrelated warnings are ignored)."
  fi
elif [ "$REMOVE_EXIT" -ne 0 ]; then
  fail "Remove failed (CLI exit $REMOVE_EXIT); profile package.json not found."
fi
info "DONE. Restart dsh and refresh the chat page."
