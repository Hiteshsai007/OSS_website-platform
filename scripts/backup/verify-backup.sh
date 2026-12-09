#!/usr/bin/env bash
# ==============================================================================
# verify-backup.sh
#
# Verifies backup directory integrity: SHA256SUMS digests (including unterminated
# final records and required sidecar presence), JSON metadata, PostgreSQL
# dump archive structure, and Storage object manifests + binary checksums.
#
# Dependencies:
#   - sha256sum (or shasum / openssl)
#   - node (scripts/backup/lib/storage-helper.mjs)
#   - pg_restore (when verifying custom-format PostgreSQL archives)
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib/common.sh
. "$SCRIPT_DIR/lib/common.sh"

PG_RESTORE_BIN="${PG_RESTORE_BIN:-pg_restore}"

BACKUP_DIR=""
REQUIRE_TYPE="any"

usage() {
  cat <<'EOF'
Usage: verify-backup.sh --backup-dir DIR [--require-type any|database|storage]

Options:
  --backup-dir DIR     Backup directory to verify.
  --require-type TYPE  Assert specific backup type: any (default), database, or storage.
  -h, --help           Show this help message.
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --backup-dir)
      [ "$#" -ge 2 ] || { log_error "--backup-dir requires a value."; exit "$EXIT_USAGE"; }
      BACKUP_DIR="$2"; shift 2 ;;
    --require-type)
      [ "$#" -ge 2 ] || { log_error "--require-type requires a value."; exit "$EXIT_USAGE"; }
      REQUIRE_TYPE="$2"; shift 2 ;;
    -h|--help)
      usage; exit "$EXIT_OK" ;;
    *)
      log_error "Unknown option: $1"
      exit "$EXIT_USAGE" ;;
  esac
done

case "$REQUIRE_TYPE" in
  any|database|storage) ;;
  *)
    log_error "Invalid --require-type '$REQUIRE_TYPE'. Expected any, database, or storage."
    exit "$EXIT_USAGE" ;;
esac

if [ -z "$BACKUP_DIR" ]; then
  log_error "--backup-dir is required."
  exit "$EXIT_USAGE"
fi
if [ ! -d "$BACKUP_DIR" ]; then
  log_error "Backup directory does not exist: $BACKUP_DIR"
  exit "$EXIT_VERIFY"
fi

NODE_CMD="$(resolve_node_bin)"

HAS_DB=0
HAS_STORAGE=0
[ -f "$BACKUP_DIR/metadata.json" ] && HAS_DB=1
[ -f "$BACKUP_DIR/storage-manifest.json" ] && HAS_STORAGE=1

if [ "$HAS_DB" -eq 0 ] && [ "$HAS_STORAGE" -eq 0 ]; then
  log_error "Backup directory contains neither metadata.json nor storage-manifest.json: $BACKUP_DIR"
  exit "$EXIT_VERIFY"
fi
if [ "$REQUIRE_TYPE" = "database" ] && [ "$HAS_DB" -eq 0 ]; then
  log_error "Expected database metadata.json in $BACKUP_DIR"
  exit "$EXIT_VERIFY"
fi
if [ "$REQUIRE_TYPE" = "storage" ] && [ "$HAS_STORAGE" -eq 0 ]; then
  log_error "Expected storage-manifest.json in $BACKUP_DIR"
  exit "$EXIT_VERIFY"
fi

SUMS_FILE="$BACKUP_DIR/SHA256SUMS"
if [ ! -f "$SUMS_FILE" ] || [ ! -s "$SUMS_FILE" ]; then
  log_error "Checksum manifest SHA256SUMS is missing or empty in $BACKUP_DIR"
  exit "$EXIT_VERIFY"
fi

declare -A VERIFIED_PATHS=()
verified_files=0
while IFS= read -r line || [ -n "$line" ]; do
  line="${line%$'\r'}"
  [ -n "$line" ] || continue
  expected_hash="$(printf '%s' "$line" | awk '{ print tolower($1) }')"
  rel_path="$(printf '%s' "$line" | sed -E 's/^[a-fA-F0-9]{64}[[:space:]]+\*?//')"
  if ! printf '%s' "$expected_hash" | grep -Eq '^[a-f0-9]{64}$'; then
    log_error "Malformed SHA256SUMS entry in $SUMS_FILE"
    exit "$EXIT_VERIFY"
  fi
  if [ -z "$rel_path" ] || printf '%s' "$rel_path" | grep -Eq '^/|(\.\./)|(/\.\.)|^\.\.$'; then
    log_error "Unsafe relative path in SHA256SUMS: $rel_path"
    exit "$EXIT_VERIFY"
  fi
  target_file="$BACKUP_DIR/$rel_path"
  if [ ! -f "$target_file" ]; then
    log_error "File listed in SHA256SUMS is missing: $rel_path"
    exit "$EXIT_VERIFY"
  fi
  actual_hash="$(sha256_file "$target_file")"
  if [ "$actual_hash" != "$expected_hash" ]; then
    log_error "SHA-256 checksum mismatch for $rel_path (expected $expected_hash, got $actual_hash)"
    exit "$EXIT_VERIFY"
  fi
  VERIFIED_PATHS["$rel_path"]=1
  verified_files=$((verified_files + 1))
done < "$SUMS_FILE"

if [ "$verified_files" -eq 0 ]; then
  log_error "SHA256SUMS contained zero verifiable file entries."
  exit "$EXIT_VERIFY"
fi

if [ "$HAS_DB" -eq 1 ]; then
  if [ -z "${VERIFIED_PATHS["metadata.json"]:-}" ]; then
    log_error "Database sidecar 'metadata.json' is missing from verified SHA256SUMS entries."
    exit "$EXIT_VERIFY"
  fi

  DB_META="$("$NODE_CMD" "$SCRIPT_DIR/lib/storage-helper.mjs" inspect-db-metadata --file "$BACKUP_DIR/metadata.json")" || exit "$EXIT_VERIFY"
  IFS=$'\t' read -r db_format artifact_name meta_sha meta_size _mig_cnt _started_at _table_csv <<< "$DB_META"
  artifact_path="$BACKUP_DIR/$artifact_name"

  if [ -z "${VERIFIED_PATHS["$artifact_name"]:-}" ]; then
    log_error "Database artifact '$artifact_name' is missing from verified SHA256SUMS entries."
    exit "$EXIT_VERIFY"
  fi
  if [ ! -f "$artifact_path" ] || [ ! -s "$artifact_path" ]; then
    log_error "Referenced database backup artifact is missing or empty: $artifact_name"
    exit "$EXIT_VERIFY"
  fi
  actual_size="$(wc -c < "$artifact_path" | tr -d '[:space:]')"
  actual_sha="$(sha256_file "$artifact_path")"
  if [ "$actual_size" != "$meta_size" ] || [ "$actual_sha" != "$meta_sha" ]; then
    log_error "Database artifact '$artifact_name' does not match metadata.json size/checksum."
    exit "$EXIT_VERIFY"
  fi

  if [ "$db_format" = "custom" ]; then
    require_commands "$PG_RESTORE_BIN"
    toc_out=""
    if ! toc_out="$("$PG_RESTORE_BIN" --list "$artifact_path" 2>&1)"; then
      log_error "pg_restore --list rejected corrupt custom archive '$artifact_name'."
      exit "$EXIT_VERIFY"
    fi
    if [ -z "$(printf '%s' "$toc_out" | tr -d '[:space:]')" ]; then
      log_error "pg_restore --list returned an empty table of contents for '$artifact_name'."
      exit "$EXIT_VERIFY"
    fi
  else
    if ! grep -Eiq '(^CREATE |^SET |^-- |^BEGIN|^SELECT )' "$artifact_path"; then
      log_error "Plain SQL dump '$artifact_name' appears corrupt or missing SQL statements."
      exit "$EXIT_VERIFY"
    fi
  fi
  log_ok "Database archive verified ($db_format, $artifact_name, $actual_size bytes)"
fi

if [ "$HAS_STORAGE" -eq 1 ]; then
  if [ -z "${VERIFIED_PATHS["storage-manifest.json"]:-}" ]; then
    log_error "Storage sidecar 'storage-manifest.json' is missing from verified SHA256SUMS entries."
    exit "$EXIT_VERIFY"
  fi

  STORAGE_INFO="$("$NODE_CMD" "$SCRIPT_DIR/lib/storage-helper.mjs" verify-storage-manifest --backup-dir "$BACKUP_DIR")" || exit "$EXIT_VERIFY"
  while IFS= read -r rel_obj_path; do
    [ -n "$rel_obj_path" ] || continue
    if [ -z "${VERIFIED_PATHS["$rel_obj_path"]:-}" ]; then
      log_error "Storage object '$rel_obj_path' is missing from verified SHA256SUMS entries."
      exit "$EXIT_VERIFY"
    fi
  done < <("$NODE_CMD" "$SCRIPT_DIR/lib/storage-helper.mjs" verify-storage-manifest --backup-dir "$BACKUP_DIR" --list-relpaths)

  IFS=$'\t' read -r s_buckets s_objects s_bytes <<< "$STORAGE_INFO"
  log_ok "Storage backup verified ($s_buckets bucket(s), $s_objects object(s), $s_bytes bytes)"
fi

log_ok "Backup verification succeeded ($verified_files checksum-verified file(s))"
