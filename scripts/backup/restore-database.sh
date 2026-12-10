#!/usr/bin/env bash
# ==============================================================================
# restore-database.sh
#
# Safely restores a verified PostgreSQL backup into an isolated non-production
# target database after validating effective libpq target guards, preserving
# object ACLs, using ephemeral PGPASSFILE credentials (never exposing passwords
# in CLI args), and rolling back on error via single-transaction replay.
#
# Dependencies:
#   - verify-backup.sh + node (pre-restore verification & URI inspection)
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
if is_placeholder_value "$TARGET_DB_URL"; then
  log_error "Invalid or placeholder target PostgreSQL URI."
  exit "$EXIT_USAGE"
fi
if ! validate_pg_url "$TARGET_DB_URL"; then
  log_error "Invalid or unsafe target PostgreSQL URI."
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

TEMP_PGPASS=""
cleanup_pgpass() {
  if [ -n "$TEMP_PGPASS" ] && [ -f "$TEMP_PGPASS" ]; then
    rm -f "$TEMP_PGPASS"
  fi
}
trap cleanup_pgpass EXIT

TEMP_PGPASS="$(mktemp "${TMPDIR:-/tmp}/oss-restore-pgpass.XXXXXX")"
chmod 600 "$TEMP_PGPASS" 2>/dev/null || true

PG_INFO="$(inspect_pg_uri "$TARGET_DB_URL" "$TEMP_PGPASS" 0)" || exit "$EXIT_USAGE"
IFS=$'\t' read -r _eff_host _eff_path DISPLAY_TARGET PASSWORDLESS_TARGET_DB_URL HAS_PW <<< "$PG_INFO"

log_info "Verifying backup bundle integrity prior to restoration..."
bash "$SCRIPT_DIR/verify-backup.sh" --backup-dir "$BACKUP_DIR" --require-type database

DB_META="$("$NODE_CMD" "$SCRIPT_DIR/lib/storage-helper.mjs" inspect-db-metadata --file "$BACKUP_DIR/metadata.json")"
IFS=$'\t' read -r db_format artifact_name _meta_sha _meta_size _mig_cnt _started_at _table_csv <<< "$DB_META"
ARTIFACT_PATH="$BACKUP_DIR/$artifact_name"

START_EPOCH="$(date -u +%s)"
STARTED_AT="$(utc_timestamp_iso)"

export PGCONNECT_TIMEOUT="${PGCONNECT_TIMEOUT:-10}"
if [ "$HAS_PW" = "1" ]; then
  export PGPASSFILE="$TEMP_PGPASS"
  unset PGPASSWORD || true
fi

log_info "Checking connectivity to isolated target $DISPLAY_TARGET..."
if ! "$PSQL_BIN" "$PASSWORDLESS_TARGET_DB_URL" -v ON_ERROR_STOP=1 -tAc "SELECT 1;" >/dev/null; then
  log_error "Unable to connect to target database $DISPLAY_TARGET"
  exit "$EXIT_EXEC"
fi

log_info "Restoring ($db_format) database backup started at $STARTED_AT (ACLs preserved, single-transaction)..."
if [ "$db_format" = "custom" ]; then
  require_commands "$PG_RESTORE_BIN"
  if ! "$PG_RESTORE_BIN" \
    --clean \
    --if-exists \
    --no-owner \
    --single-transaction \
    --exit-on-error \
    --dbname="$PASSWORDLESS_TARGET_DB_URL" \
    "$ARTIFACT_PATH"; then
    log_error "pg_restore failed while restoring $artifact_name into $DISPLAY_TARGET (transaction rolled back)"
    exit "$EXIT_EXEC"
  fi
else
  if ! "$PSQL_BIN" "$PASSWORDLESS_TARGET_DB_URL" --single-transaction -v ON_ERROR_STOP=1 --file="$ARTIFACT_PATH"; then
    log_error "psql failed while restoring $artifact_name into $DISPLAY_TARGET (transaction rolled back)"
    exit "$EXIT_EXEC"
  fi
fi

END_EPOCH="$(date -u +%s)"
COMPLETED_AT="$(utc_timestamp_iso)"
ELAPSED_SEC=$((END_EPOCH - START_EPOCH))

log_ok "Database restore completed cleanly at $COMPLETED_AT (elapsed=${ELAPSED_SEC}s, target=$DISPLAY_TARGET)"
