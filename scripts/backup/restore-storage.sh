#!/usr/bin/env bash
# ==============================================================================
# restore-storage.sh
#
# Safely restores backed-up Supabase Storage buckets and objects into an
# isolated non-production target project after verifying SHA-256 checksums,
# enforcing production-target guards, and requiring explicit confirmation.
#
# Dependencies:
#   - verify-backup.sh + node (pre-restore verification and HTTP uploads)
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib/common.sh
. "$SCRIPT_DIR/lib/common.sh"

TARGET_ENV="${TARGET_ENV:-}"
BACKUP_DIR=""
TARGET_URL="${TARGET_SUPABASE_URL:-${SUPABASE_URL:-}}"
SECRET_KEY="${TARGET_SUPABASE_SECRET_KEY:-${SUPABASE_SECRET_KEY:-}}"
ALLOW_REMOTE_NONPROD=0
CONFIRM_TOKEN=""
NON_INTERACTIVE=0

usage() {
  cat <<'EOF'
Usage: restore-storage.sh [options]

Environment:
  TARGET_SUPABASE_SECRET_KEY (or SUPABASE_SECRET_KEY)  Required secret key.

Options:
  --env ENV                  Non-production target environment (e.g. local, staging).
  --backup-dir DIR           Verified Storage backup directory.
  --target-url URL           Target Supabase URL. Or set TARGET_SUPABASE_URL / SUPABASE_URL.
  --allow-remote-nonprod     Required when target Supabase host is non-loopback.
  --confirm RESTORE          Explicit confirmation token required for restore.
  --non-interactive          Skip interactive TTY prompt after --confirm RESTORE.
  -h, --help                 Show this help message.
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --env)
      [ "$#" -ge 2 ] || { log_error "--env requires a value."; exit "$EXIT_USAGE"; }
      TARGET_ENV="$2"; shift 2 ;;
    --backup-dir)
      [ "$#" -ge 2 ] || { log_error "--backup-dir requires a value."; exit "$EXIT_USAGE"; }
      BACKUP_DIR="$2"; shift 2 ;;
    --target-url)
      [ "$#" -ge 2 ] || { log_error "--target-url requires a value."; exit "$EXIT_USAGE"; }
      TARGET_URL="$2"; shift 2 ;;
    --allow-remote-nonprod)
      ALLOW_REMOTE_NONPROD=1; shift ;;
    --confirm)
      [ "$#" -ge 2 ] || { log_error "--confirm requires a value."; exit "$EXIT_USAGE"; }
      CONFIRM_TOKEN="$2"; shift 2 ;;
    --non-interactive)
      NON_INTERACTIVE=1; shift ;;
    -h|--help)
      usage; exit "$EXIT_OK" ;;
    *)
      log_error "Unknown option: $1"
      exit "$EXIT_USAGE" ;;
  esac
done

if ! validate_http_url "$TARGET_URL"; then
  log_error "Valid target Supabase URL is required (--target-url or TARGET_SUPABASE_URL)."
  exit "$EXIT_USAGE"
fi
if is_placeholder_value "$SECRET_KEY"; then
  log_error "TARGET_SUPABASE_SECRET_KEY (or SUPABASE_SECRET_KEY) must be configured."
  exit "$EXIT_USAGE"
fi

assert_non_production_target "$TARGET_ENV" "$TARGET_URL" "$ALLOW_REMOTE_NONPROD"

if [ -z "$BACKUP_DIR" ]; then
  log_error "--backup-dir is required."
  exit "$EXIT_USAGE"
fi

require_restore_confirmation "$CONFIRM_TOKEN" "$NON_INTERACTIVE" "$TARGET_ENV" "storage"
NODE_CMD="$(resolve_node_bin)"

log_info "Verifying Storage backup integrity prior to restoration..."
bash "$SCRIPT_DIR/verify-backup.sh" --backup-dir "$BACKUP_DIR" --require-type storage

REDACTED_TARGET="$(redact_url "$TARGET_URL")"
START_EPOCH="$(date -u +%s)"
STARTED_AT="$(utc_timestamp_iso)"

log_info "Restoring Storage buckets and objects into $REDACTED_TARGET (started $STARTED_AT)..."
RESULT="$(
  TARGET_SUPABASE_SECRET_KEY="$SECRET_KEY" \
    "$NODE_CMD" "$SCRIPT_DIR/lib/storage-helper.mjs" restore-storage \
      --backup-dir "$BACKUP_DIR" \
      --target-url "$TARGET_URL"
)" || {
  log_error "Storage restoration failed against $REDACTED_TARGET"
  exit "$EXIT_EXEC"
}

END_EPOCH="$(date -u +%s)"
COMPLETED_AT="$(utc_timestamp_iso)"
ELAPSED_SEC=$((END_EPOCH - START_EPOCH))

IFS=$'\t' read -r b_count o_count <<< "$RESULT"
log_ok "Storage restore completed cleanly at $COMPLETED_AT ($b_count bucket(s), $o_count object(s), elapsed=${ELAPSED_SEC}s)"
