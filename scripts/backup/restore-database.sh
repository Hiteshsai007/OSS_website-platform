#!/usr/bin/env bash
# ==============================================================================
# restore-database.sh
#
# Safely restores a verified PostgreSQL backup into an isolated non-production
# target database after validating environment guards and explicit confirmation.
#
# Dependencies:
#   - verify-backup.sh + node (pre-restore verification)
#   - psql (connectivity check + plain SQL restore)
#   - pg_restore (custom archive restore)
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib/common.sh
. "$SCRIPT_DIR/lib/common.sh"

PG_RESTORE_BIN="${PG_RESTORE_BIN:-pg_restore}"
PSQL_BIN="${PSQL_BIN:-psql}"

TARGET_ENV="${TARGET_ENV:-}"
BACKUP_DIR=""
TARGET_DB_URL="${TARGET_DATABASE_URL:-}"
ALLOW_REMOTE_NONPROD=0
CONFIRM_TOKEN=""
NON_INTERACTIVE=0

usage() {
  cat <<'EOF'
Usage: restore-database.sh [options]

Options:
  --env ENV                  Non-production target environment (e.g. local, staging).
  --backup-dir DIR           Verified database backup directory.
  --target-db-url URL        Target PostgreSQL URI. Or set TARGET_DATABASE_URL.
  --allow-remote-nonprod     Required when target database host is non-loopback.
  --confirm RESTORE          Explicit confirmation token required for destructive restore.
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
    --target-db-url)
      [ "$#" -ge 2 ] || { log_error "--target-db-url requires a value."; exit "$EXIT_USAGE"; }
      TARGET_DB_URL="$2"; shift 2 ;;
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

if [ -z "$TARGET_DB_URL" ]; then
  log_error "Target PostgreSQL URI is required (--target-db-url or TARGET_DATABASE_URL)."
  exit "$EXIT_USAGE"
fi
if ! validate_pg_url "$TARGET_DB_URL"; then
  log_error "Invalid or placeholder target PostgreSQL URI."
  exit "$EXIT_USAGE"
fi

assert_non_production_target "$TARGET_ENV" "$TARGET_DB_URL" "$ALLOW_REMOTE_NONPROD"

if [ -z "$BACKUP_DIR" ]; then
  log_error "--backup-dir is required."
  exit "$EXIT_USAGE"
fi

require_restore_confirmation "$CONFIRM_TOKEN" "$NON_INTERACTIVE" "$TARGET_ENV" "database"

require_commands "$PSQL_BIN"
NODE_CMD="$(resolve_node_bin)"

log_info "Verifying backup bundle integrity prior to restoration..."
bash "$SCRIPT_DIR/verify-backup.sh" --backup-dir "$BACKUP_DIR" --require-type database

DB_META="$("$NODE_CMD" "$SCRIPT_DIR/lib/storage-helper.mjs" inspect-db-metadata --file "$BACKUP_DIR/metadata.json")"
IFS=$'\t' read -r db_format artifact_name _meta_sha _meta_size <<< "$DB_META"
ARTIFACT_PATH="$BACKUP_DIR/$artifact_name"

REDACTED_TARGET="$(redact_url "$TARGET_DB_URL")"
START_EPOCH="$(date -u +%s)"
STARTED_AT="$(utc_timestamp_iso)"

export PGCONNECT_TIMEOUT="${PGCONNECT_TIMEOUT:-10}"

log_info "Checking connectivity to isolated target $REDACTED_TARGET..."
if ! "$PSQL_BIN" "$TARGET_DB_URL" -v ON_ERROR_STOP=1 -tAc "SELECT 1;" >/dev/null; then
  log_error "Unable to connect to target database $REDACTED_TARGET"
  exit "$EXIT_EXEC"
fi

log_info "Restoring ($db_format) database backup started at $STARTED_AT..."
if [ "$db_format" = "custom" ]; then
  require_commands "$PG_RESTORE_BIN"
  if ! "$PG_RESTORE_BIN" \
    --clean \
    --if-exists \
    --no-owner \
    --no-privileges \
    --exit-on-error \
    --dbname="$TARGET_DB_URL" \
    "$ARTIFACT_PATH"; then
    log_error "pg_restore failed while restoring $artifact_name into $REDACTED_TARGET"
    exit "$EXIT_EXEC"
  fi
else
  if ! "$PSQL_BIN" "$TARGET_DB_URL" -v ON_ERROR_STOP=1 --file="$ARTIFACT_PATH"; then
    log_error "psql failed while restoring $artifact_name into $REDACTED_TARGET"
    exit "$EXIT_EXEC"
  fi
fi

END_EPOCH="$(date -u +%s)"
COMPLETED_AT="$(utc_timestamp_iso)"
ELAPSED_SEC=$((END_EPOCH - START_EPOCH))

log_ok "Database restore completed cleanly at $COMPLETED_AT (elapsed=${ELAPSED_SEC}s, target=$REDACTED_TARGET)"
