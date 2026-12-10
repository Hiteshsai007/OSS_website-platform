#!/usr/bin/env bash
# ==============================================================================
# run-recovery-exercise.sh
#
# Executes an end-to-end disaster recovery exercise against an isolated
# non-production environment: backup DB + Storage, verify integrity, restore
# DB + Storage, run baseline/RLS/ACL/Storage/smoke verification, and record
# conservative RPO (measured from snapshot boundary/backup start) and RTO
# durations into EXERCISE_SUMMARY.md.
#
# Never alters or targets production environments.
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib/common.sh
. "$SCRIPT_DIR/lib/common.sh"

TARGET_ENV="${TARGET_ENV:-}"
SOURCE_DB_URL="${SOURCE_DATABASE_URL:-${DATABASE_URL:-}}"
TARGET_DB_URL="${TARGET_DATABASE_URL:-}"
SOURCE_SUPABASE_URL="${SUPABASE_URL:-}"
TARGET_SUPABASE_URL_VAL="${TARGET_SUPABASE_URL:-}"
APP_URL=""
WORK_DIR=""
ALLOW_REMOTE_NONPROD=0
CONFIRM_TOKEN=""
NON_INTERACTIVE=0
INCLUDE_STORAGE=1
VERIFY_CHECKSUMS=1
EXPECTED_MIN_MIGRATIONS=1

usage() {
  cat <<'EOF'
Usage: run-recovery-exercise.sh [options]

Options:
  --env ENV                      Isolated target env (e.g. local, staging).
  --source-db-url URL            Source Postgres URI for drill backup.
  --target-db-url URL            Isolated destination Postgres URI for restore.
  --source-supabase-url URL      Source Supabase URL (required unless --skip-storage).
  --target-supabase-url URL      Target Supabase URL (required unless --skip-storage).
  --work-dir DIR                 Drill workspace directory where timestamped outputs are stored.
  --app-url URL                  Optional app base URL for smoke tests (/ and /api/health/sync).
  --expected-min-migrations N    Minimum migrations expected after restore (default: 1).
  --allow-remote-nonprod         Required if either source/target host is non-loopback.
  --skip-storage                 Skip Storage backup/restore/verify steps during DB-only drills.
  --confirm RESTORE              Explicit confirmation token required for restore steps.
  --non-interactive              Pass --non-interactive to restore commands.
  -h, --help                     Show this help message.
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --env)
      [ "$#" -ge 2 ] || { log_error "--env requires a value."; exit "$EXIT_USAGE"; }
      TARGET_ENV="$2"; shift 2 ;;
    --source-db-url)
      [ "$#" -ge 2 ] || { log_error "--source-db-url requires a value."; exit "$EXIT_USAGE"; }
      SOURCE_DB_URL="$2"; shift 2 ;;
    --target-db-url)
      [ "$#" -ge 2 ] || { log_error "--target-db-url requires a value."; exit "$EXIT_USAGE"; }
      TARGET_DB_URL="$2"; shift 2 ;;
    --source-supabase-url)
      [ "$#" -ge 2 ] || { log_error "--source-supabase-url requires a value."; exit "$EXIT_USAGE"; }
      SOURCE_SUPABASE_URL="$2"; shift 2 ;;
    --target-supabase-url)
      [ "$#" -ge 2 ] || { log_error "--target-supabase-url requires a value."; exit "$EXIT_USAGE"; }
      TARGET_SUPABASE_URL_VAL="$2"; shift 2 ;;
    --work-dir)
      [ "$#" -ge 2 ] || { log_error "--work-dir requires a value."; exit "$EXIT_USAGE"; }
      WORK_DIR="$2"; shift 2 ;;
    --app-url)
      [ "$#" -ge 2 ] || { log_error "--app-url requires a value."; exit "$EXIT_USAGE"; }
      APP_URL="$2"; shift 2 ;;
    --expected-min-migrations)
      [ "$#" -ge 2 ] || { log_error "--expected-min-migrations requires a value."; exit "$EXIT_USAGE"; }
      EXPECTED_MIN_MIGRATIONS="$2"; shift 2 ;;
    --allow-remote-nonprod)
      ALLOW_REMOTE_NONPROD=1; shift ;;
    --skip-storage)
      INCLUDE_STORAGE=0; shift ;;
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

if [ -z "$WORK_DIR" ]; then
  log_error "--work-dir is required for storing drill artifacts."
  exit "$EXIT_USAGE"
fi
if [ -z "$TARGET_DB_URL" ] || ! validate_pg_url "$TARGET_DB_URL" || ! validate_pg_url "$SOURCE_DB_URL"; then
  log_error "Valid --source-db-url and --target-db-url are required."
  exit "$EXIT_USAGE"
fi

assert_non_production_target "$TARGET_ENV" "$TARGET_DB_URL" "$ALLOW_REMOTE_NONPROD"

if [ "$INCLUDE_STORAGE" -eq 1 ]; then
  if ! validate_http_url "$SOURCE_SUPABASE_URL" || ! validate_http_url "$TARGET_SUPABASE_URL_VAL"; then
    log_error "Valid --source-supabase-url and --target-supabase-url are required unless --skip-storage is set."
    exit "$EXIT_USAGE"
  fi
  assert_non_production_target "$TARGET_ENV" "$TARGET_SUPABASE_URL_VAL" "$ALLOW_REMOTE_NONPROD"
  if is_placeholder_value "${SUPABASE_SECRET_KEY:-}"; then
    log_error "SUPABASE_SECRET_KEY is required when Storage steps are enabled."
    exit "$EXIT_USAGE"
  fi
  SUPABASE_URL="$SOURCE_SUPABASE_URL" resolve_target_storage_key "$TARGET_SUPABASE_URL_VAL" "$SOURCE_SUPABASE_URL" >/dev/null || exit "$EXIT_USAGE"
fi

require_restore_confirmation "$CONFIRM_TOKEN" "$NON_INTERACTIVE" "$TARGET_ENV" "recovery exercise"

DRILL_ID="drill-${TARGET_ENV}-$(utc_timestamp_compact)"
DRILL_DIR="${WORK_DIR%/}/$DRILL_ID"
claim_exclusive_backup_dir "$DRILL_DIR"

DB_BACKUP_DIR="$DRILL_DIR/database"
STORAGE_BACKUP_DIR="$DRILL_DIR/storage"

log_info "=== Disaster Recovery Exercise: $DRILL_ID (env=$TARGET_ENV) ==="

# Measure RPO conservatively from the earliest snapshot / backup start boundary.
SNAPSHOT_BOUNDARY_ISO="$(utc_timestamp_iso)"
SNAPSHOT_BOUNDARY_EPOCH="$(date -u +%s)"

bash "$SCRIPT_DIR/backup-database.sh" \
  --env "$TARGET_ENV" \
  --db-url "$SOURCE_DB_URL" \
  --output-dir "$DB_BACKUP_DIR"

bash "$SCRIPT_DIR/verify-backup.sh" \
  --backup-dir "$DB_BACKUP_DIR" \
  --require-type database

if [ "$INCLUDE_STORAGE" -eq 1 ]; then
  bash "$SCRIPT_DIR/backup-storage.sh" \
    --env "$TARGET_ENV" \
    --supabase-url "$SOURCE_SUPABASE_URL" \
    --output-dir "$STORAGE_BACKUP_DIR"

  bash "$SCRIPT_DIR/verify-backup.sh" \
    --backup-dir "$STORAGE_BACKUP_DIR" \
    --require-type storage
fi

BACKUP_DONE_ISO="$(utc_timestamp_iso)"

RESTORE_START_ISO="$(utc_timestamp_iso)"
RESTORE_START_EPOCH="$(date -u +%s)"
MEASURED_RPO_SEC=$((RESTORE_START_EPOCH - SNAPSHOT_BOUNDARY_EPOCH))

remote_args=()
[ "$ALLOW_REMOTE_NONPROD" -eq 1 ] && remote_args+=(--allow-remote-nonprod)

noninteractive_args=()
[ "$NON_INTERACTIVE" -eq 1 ] && noninteractive_args+=(--non-interactive)

bash "$SCRIPT_DIR/restore-database.sh" \
  --env "$TARGET_ENV" \
  --backup-dir "$DB_BACKUP_DIR" \
  --target-db-url "$TARGET_DB_URL" \
  ${remote_args[@]+"${remote_args[@]}"} \
  --confirm RESTORE \
  ${noninteractive_args[@]+"${noninteractive_args[@]}"}

if [ "$INCLUDE_STORAGE" -eq 1 ]; then
  SUPABASE_URL="$SOURCE_SUPABASE_URL" bash "$SCRIPT_DIR/restore-storage.sh" \
    --env "$TARGET_ENV" \
    --backup-dir "$STORAGE_BACKUP_DIR" \
    --target-url "$TARGET_SUPABASE_URL_VAL" \
    ${remote_args[@]+"${remote_args[@]}"} \
    --confirm RESTORE \
    ${noninteractive_args[@]+"${noninteractive_args[@]}"}
fi

verify_args=(
  --env "$TARGET_ENV"
  --db-url "$TARGET_DB_URL"
  --backup-dir "$DB_BACKUP_DIR"
  --expected-min-migrations "$EXPECTED_MIN_MIGRATIONS"
)
if [ "$INCLUDE_STORAGE" -eq 1 ]; then
  verify_args+=(--supabase-url "$TARGET_SUPABASE_URL_VAL" --storage-dir "$STORAGE_BACKUP_DIR")
  [ "$VERIFY_CHECKSUMS" -eq 1 ] && verify_args+=(--verify-checksums)
else
  verify_args+=(--no-storage)
fi
if [ -n "$APP_URL" ]; then
  verify_args+=(--app-url "$APP_URL")
fi

SUPABASE_URL="$SOURCE_SUPABASE_URL" bash "$SCRIPT_DIR/verify-restoration.sh" "${verify_args[@]}"

RESTORE_END_ISO="$(utc_timestamp_iso)"
RESTORE_END_EPOCH="$(date -u +%s)"
MEASURED_RTO_SEC=$((RESTORE_END_EPOCH - RESTORE_START_EPOCH))

{
  printf '# Disaster Recovery Exercise Summary\n\n'
  printf -- '- Drill ID: %s\n' "$DRILL_ID"
  printf -- '- Target Environment: %s\n' "$TARGET_ENV"
  printf -- '- Recoverable Snapshot Boundary / Backup Started (UTC): %s\n' "$SNAPSHOT_BOUNDARY_ISO"
  printf -- '- Backup & Verification Completed (UTC): %s\n' "$BACKUP_DONE_ISO"
  printf -- '- Recovery Started (UTC): %s\n' "$RESTORE_START_ISO"
  printf -- '- Recovery Verified (UTC): %s\n' "$RESTORE_END_ISO"
  printf -- '- Measured RPO (seconds from snapshot boundary to recovery start; hosted PRD RPO remains unverified): %s\n' "$MEASURED_RPO_SEC"
  printf -- '- Measured RTO (seconds from recovery start to verification pass): %s\n' "$MEASURED_RTO_SEC"
} > "$DRILL_DIR/EXERCISE_SUMMARY.md"

log_ok "Exercise $DRILL_ID succeeded (RPO=${MEASURED_RPO_SEC}s, RTO=${MEASURED_RTO_SEC}s). Summary: $DRILL_DIR/EXERCISE_SUMMARY.md"
