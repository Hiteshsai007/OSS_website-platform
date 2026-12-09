#!/usr/bin/env bash
# ==============================================================================
# backup-database.sh
#
# Creates an integrity-checked logical PostgreSQL backup preserving object ACLs,
# recording baseline migration & core table row counts, using ephemeral
# PGPASSFILE credentials (never exposing passwords in child-process argv), and
# claiming the destination directory exclusively without overwriting.
#
# Dependencies:
#   - pg_dump (PostgreSQL client matching target major version 17)
#   - sha256sum (or shasum / openssl)
#   - node (scripts/backup/lib/storage-helper.mjs)
#   - psql (optional; records baseline migration & domain table row counts)
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib/common.sh
. "$SCRIPT_DIR/lib/common.sh"

PG_DUMP_BIN="${PG_DUMP_BIN:-pg_dump}"
PSQL_BIN="${PSQL_BIN:-psql}"

TARGET_ENV="${TARGET_ENV:-}"
DB_URL="${SOURCE_DATABASE_URL:-${DATABASE_URL:-}}"
OUTPUT_DIR=""
OUTPUT_ROOT=""
FORMAT="custom"

usage() {
  cat <<'EOF'
Usage: backup-database.sh [options]

Options:
  --env ENV            Environment label (e.g. local, staging). Or set TARGET_ENV.
  --db-url URL         PostgreSQL connection URI. Or set SOURCE_DATABASE_URL / DATABASE_URL.
  --output-root DIR    Parent directory where a timestamped backup folder is created.
  --output-dir DIR     Exact backup directory path (must not already exist).
  --format FMT         Backup format: custom (default, pg_dump -Fc) or plain (SQL with --clean).
  -h, --help           Show this help message.
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --env)
      [ "$#" -ge 2 ] || { log_error "--env requires a value."; exit "$EXIT_USAGE"; }
      TARGET_ENV="$2"; shift 2 ;;
    --db-url)
      [ "$#" -ge 2 ] || { log_error "--db-url requires a value."; exit "$EXIT_USAGE"; }
      DB_URL="$2"; shift 2 ;;
    --output-root)
      [ "$#" -ge 2 ] || { log_error "--output-root requires a value."; exit "$EXIT_USAGE"; }
      OUTPUT_ROOT="$2"; shift 2 ;;
    --output-dir)
      [ "$#" -ge 2 ] || { log_error "--output-dir requires a value."; exit "$EXIT_USAGE"; }
      OUTPUT_DIR="$2"; shift 2 ;;
    --format)
      [ "$#" -ge 2 ] || { log_error "--format requires a value."; exit "$EXIT_USAGE"; }
      FORMAT="$2"; shift 2 ;;
    -h|--help)
      usage; exit "$EXIT_OK" ;;
    *)
      log_error "Unknown option: $1"
      exit "$EXIT_USAGE" ;;
  esac
done

if [ -z "$TARGET_ENV" ]; then
  log_error "Environment label is required (--env or TARGET_ENV)."
  exit "$EXIT_USAGE"
fi
if ! printf '%s' "$TARGET_ENV" | grep -Eq '^[a-zA-Z][a-zA-Z0-9_-]*$'; then
  log_error "Invalid environment label '$TARGET_ENV'."
  exit "$EXIT_USAGE"
fi
if [ -z "$DB_URL" ]; then
  log_error "Source database URI is required (SOURCE_DATABASE_URL, DATABASE_URL, or --db-url)."
  exit "$EXIT_USAGE"
fi
case "$FORMAT" in
  custom|plain) ;;
  *)
    log_error "Invalid --format '$FORMAT'. Expected 'custom' or 'plain'."
    exit "$EXIT_USAGE" ;;
esac

require_commands "$PG_DUMP_BIN"
NODE_CMD="$(resolve_node_bin)"

TEMP_PGPASS=""
cleanup_pgpass() {
  if [ -n "$TEMP_PGPASS" ] && [ -f "$TEMP_PGPASS" ]; then
    rm -f "$TEMP_PGPASS"
  fi
}

if is_placeholder_value "$DB_URL"; then
  log_error "Invalid or placeholder PostgreSQL connection URI."
  exit "$EXIT_USAGE"
fi

TEMP_PGPASS="$(mktemp "${TMPDIR:-/tmp}/oss-pgpass.XXXXXX")"
chmod 600 "$TEMP_PGPASS" 2>/dev/null || true

PG_INFO="$(inspect_pg_uri "$DB_URL" "$TEMP_PGPASS" 0)" || {
  cleanup_pgpass
  log_error "Invalid or unsafe PostgreSQL connection URI."
  exit "$EXIT_USAGE"
}
IFS=$'\t' read -r _eff_host _eff_path DISPLAY_TARGET PASSWORDLESS_DB_URL HAS_PW <<< "$PG_INFO"

TARGET_DIR="$(resolve_backup_output_dir "$OUTPUT_DIR" "$OUTPUT_ROOT" "db-${TARGET_ENV}")" || {
  cleanup_pgpass
  exit "$EXIT_EXISTS"
}

if [ "$FORMAT" = "custom" ]; then
  ARTIFACT_NAME="database.dump"
else
  ARTIFACT_NAME="database.sql"
fi

BACKUP_STARTED_AT="$(utc_timestamp_iso)"
BACKUP_ID="$(basename "$TARGET_DIR")"
TOOL_VERSION="$("$PG_DUMP_BIN" --version 2>/dev/null | head -n 1 || printf 'pg_dump')"
GIT_COMMIT="$(git rev-parse --short HEAD 2>/dev/null || printf 'unknown')"

# Claim destination exclusively BEFORE installing cleanup trap that touches TARGET_DIR.
claim_exclusive_backup_dir "$TARGET_DIR" || {
  cleanup_pgpass
  exit "$EXIT_EXISTS"
}

ARTIFACT_PATH="$TARGET_DIR/$ARTIFACT_NAME"
PART_PATH="$TARGET_DIR/${ARTIFACT_NAME}.part"
BACKUP_COMPLETED=0

cleanup_on_exit() {
  cleanup_pgpass
  rm -f "$PART_PATH"
  if [ "$BACKUP_COMPLETED" -ne 1 ]; then
    rm -rf "$TARGET_DIR"
  fi
}
trap cleanup_on_exit EXIT

if [ "$HAS_PW" = "1" ]; then
  export PGPASSFILE="$TEMP_PGPASS"
  unset PGPASSWORD || true
fi

log_info "Starting PostgreSQL backup ($FORMAT) from $DISPLAY_TARGET -> $TARGET_DIR"

export PGCONNECT_TIMEOUT="${PGCONNECT_TIMEOUT:-10}"
if [ "$FORMAT" = "custom" ]; then
  if ! "$PG_DUMP_BIN" --format=custom --no-owner --dbname="$PASSWORDLESS_DB_URL" --file="$PART_PATH"; then
    log_error "pg_dump failed while creating custom archive."
    exit "$EXIT_EXEC"
  fi
else
  if ! "$PG_DUMP_BIN" --format=plain --clean --if-exists --no-owner --dbname="$PASSWORDLESS_DB_URL" --file="$PART_PATH"; then
    log_error "pg_dump failed while creating plain SQL dump."
    exit "$EXIT_EXEC"
  fi
fi

if [ ! -s "$PART_PATH" ]; then
  log_error "Database backup produced an empty output file."
  exit "$EXIT_EXEC"
fi

mv "$PART_PATH" "$ARTIFACT_PATH"
chmod 600 "$ARTIFACT_PATH" 2>/dev/null || true

MIGRATIONS_COUNT=""
TABLE_COUNTS_CSV=""
if command -v "$PSQL_BIN" >/dev/null 2>&1; then
  MIGRATIONS_COUNT="$("$PSQL_BIN" "$PASSWORDLESS_DB_URL" -v ON_ERROR_STOP=1 -tAc \
    "SELECT count(*) FROM supabase_migrations.schema_migrations;" 2>/dev/null | tr -d '[:space:]' || true)"
  if ! printf '%s' "$MIGRATIONS_COUNT" | grep -Eq '^[0-9]+$'; then
    MIGRATIONS_COUNT=""
  fi
  table_counts_sql=$(cat <<'SQL'
SELECT
  'profiles=' || (SELECT count(*) FROM public.profiles) ||
  ',memberships=' || (SELECT count(*) FROM public.memberships) ||
  ',projects=' || (SELECT count(*) FROM public.projects) ||
  ',events=' || (SELECT count(*) FROM public.events) ||
  ',event_registrations=' || (SELECT count(*) FROM public.event_registrations) ||
  ',certificates=' || (SELECT count(*) FROM public.certificates) ||
  ',recruitment_applications=' || (SELECT count(*) FROM public.recruitment_applications) ||
  ',issues=' || (SELECT count(*) FROM public.issues) ||
  ',audit_logs=' || (SELECT count(*) FROM public.audit_logs);
SQL
)
  TABLE_COUNTS_CSV="$("$PSQL_BIN" "$PASSWORDLESS_DB_URL" -v ON_ERROR_STOP=1 -tAc "$table_counts_sql" 2>/dev/null | tr -d '[:space:]' || true)"
fi

CREATED_AT="$(utc_timestamp_iso)"
SIZE_BYTES="$(wc -c < "$ARTIFACT_PATH" | tr -d '[:space:]')"
ARTIFACT_SHA="$(sha256_file "$ARTIFACT_PATH")"

"$NODE_CMD" "$SCRIPT_DIR/lib/storage-helper.mjs" write-db-metadata \
  --out "$TARGET_DIR/metadata.json" \
  --backup-id "$BACKUP_ID" \
  --backup-started-at "$BACKUP_STARTED_AT" \
  --created-at "$CREATED_AT" \
  --target-env "$TARGET_ENV" \
  --target-redacted "$DISPLAY_TARGET" \
  --format "$FORMAT" \
  --artifact-filename "$ARTIFACT_NAME" \
  --size-bytes "$SIZE_BYTES" \
  --sha256 "$ARTIFACT_SHA" \
  --tool-version "$TOOL_VERSION" \
  --git-commit "$GIT_COMMIT" \
  --migrations-count "$MIGRATIONS_COUNT" \
  --table-counts "$TABLE_COUNTS_CSV"

META_SHA="$(sha256_file "$TARGET_DIR/metadata.json")"
{
  printf '%s  %s\n' "$ARTIFACT_SHA" "$ARTIFACT_NAME"
  printf '%s  %s\n' "$META_SHA" "metadata.json"
} > "$TARGET_DIR/SHA256SUMS"
chmod 600 "$TARGET_DIR/metadata.json" "$TARGET_DIR/SHA256SUMS" 2>/dev/null || true
BACKUP_COMPLETED=1

log_ok "Database backup created at $TARGET_DIR ($SIZE_BYTES bytes, sha256=$ARTIFACT_SHA)"
