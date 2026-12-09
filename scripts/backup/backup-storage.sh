#!/usr/bin/env bash
# ==============================================================================
# backup-storage.sh
#
# Exports all objects from private/public Supabase Storage buckets while
# preserving <bucket>/<object_path>, recording SHA-256 checksums, claiming
# TARGET_DIR exclusively, and writing storage-manifest.json + SHA256SUMS.
#
# Dependencies:
#   - node (scripts/backup/lib/storage-helper.mjs)
#   - sha256sum (or shasum / openssl)
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib/common.sh
. "$SCRIPT_DIR/lib/common.sh"

DEFAULT_BUCKETS="recruitment-resumes,issue-attachments,event-gallery-media"

TARGET_ENV="${TARGET_ENV:-}"
SUPABASE_URL_VAL="${SUPABASE_URL:-}"
BUCKETS="${STORAGE_BUCKETS:-$DEFAULT_BUCKETS}"
OUTPUT_DIR=""
OUTPUT_ROOT=""

usage() {
  cat <<'EOF'
Usage: backup-storage.sh [options]

Environment:
  SUPABASE_SECRET_KEY  Required service-role/secret key (never passed on CLI).

Options:
  --env ENV            Environment label (e.g. local, staging). Or set TARGET_ENV.
  --supabase-url URL   Supabase API base URL. Or set SUPABASE_URL.
  --buckets LIST       Comma-separated bucket IDs (default: recruitment-resumes,issue-attachments,event-gallery-media).
  --output-root DIR    Parent directory where a timestamped backup folder is created.
  --output-dir DIR     Exact backup directory path (must not already exist).
  -h, --help           Show this help message.
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --env)
      [ "$#" -ge 2 ] || { log_error "--env requires a value."; exit "$EXIT_USAGE"; }
      TARGET_ENV="$2"; shift 2 ;;
    --supabase-url)
      [ "$#" -ge 2 ] || { log_error "--supabase-url requires a value."; exit "$EXIT_USAGE"; }
      SUPABASE_URL_VAL="$2"; shift 2 ;;
    --buckets)
      [ "$#" -ge 2 ] || { log_error "--buckets requires a value."; exit "$EXIT_USAGE"; }
      BUCKETS="$2"; shift 2 ;;
    --output-root)
      [ "$#" -ge 2 ] || { log_error "--output-root requires a value."; exit "$EXIT_USAGE"; }
      OUTPUT_ROOT="$2"; shift 2 ;;
    --output-dir)
      [ "$#" -ge 2 ] || { log_error "--output-dir requires a value."; exit "$EXIT_USAGE"; }
      OUTPUT_DIR="$2"; shift 2 ;;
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
if ! validate_http_url "$SUPABASE_URL_VAL"; then
  log_error "Valid SUPABASE_URL (--supabase-url) is required."
  exit "$EXIT_USAGE"
fi
if is_placeholder_value "${SUPABASE_SECRET_KEY:-}"; then
  log_error "SUPABASE_SECRET_KEY environment variable must be set with a non-placeholder value."
  exit "$EXIT_USAGE"
fi
if [ -z "$BUCKETS" ]; then
  log_error "Bucket list (--buckets or STORAGE_BUCKETS) must not be empty."
  exit "$EXIT_USAGE"
fi

NODE_CMD="$(resolve_node_bin)"
TARGET_DIR="$(resolve_backup_output_dir "$OUTPUT_DIR" "$OUTPUT_ROOT" "storage-${TARGET_ENV}")"
BACKUP_STARTED_AT="$(utc_timestamp_iso)"
BACKUP_ID="$(basename "$TARGET_DIR")"
REDACTED_URL="$(redact_url "$SUPABASE_URL_VAL")"

# Claim TARGET_DIR exclusively before registering the cleanup trap.
claim_exclusive_backup_dir "$TARGET_DIR"
BACKUP_COMPLETED=0

cleanup_partial() {
  if [ "$BACKUP_COMPLETED" -ne 1 ]; then
    rm -rf "$TARGET_DIR"
  fi
}
trap cleanup_partial EXIT

log_info "Starting Supabase Storage backup ($BUCKETS) from $REDACTED_URL -> $TARGET_DIR"

SUMMARY="$(
  SUPABASE_SECRET_KEY="$SUPABASE_SECRET_KEY" \
    "$NODE_CMD" "$SCRIPT_DIR/lib/storage-helper.mjs" backup-storage \
      --supabase-url "$SUPABASE_URL_VAL" \
      --target-env "$TARGET_ENV" \
      --buckets "$BUCKETS" \
      --output-dir "$TARGET_DIR" \
      --backup-started-at "$BACKUP_STARTED_AT" \
      --created-at "$(utc_timestamp_iso)" \
      --backup-id "$BACKUP_ID"
)" || {
  log_error "Storage backup failed."
  exit "$EXIT_EXEC"
}

MANIFEST_SHA="$(sha256_file "$TARGET_DIR/storage-manifest.json")"
{
  printf '%s  %s\n' "$MANIFEST_SHA" "storage-manifest.json"
  if [ -d "$TARGET_DIR/storage" ]; then
    while IFS= read -r rel_file; do
      [ -n "$rel_file" ] || continue
      file_sha="$(sha256_file "$TARGET_DIR/$rel_file")"
      printf '%s  %s\n' "$file_sha" "$rel_file"
    done < <(cd "$TARGET_DIR" && find storage -type f | LC_ALL=C sort)
  fi
} > "$TARGET_DIR/SHA256SUMS"
chmod 600 "$TARGET_DIR/storage-manifest.json" "$TARGET_DIR/SHA256SUMS" 2>/dev/null || true
BACKUP_COMPLETED=1

IFS=$'\t' read -r b_count o_count total_bytes <<< "$SUMMARY"
log_ok "Storage backup created at $TARGET_DIR ($b_count bucket(s), $o_count object(s), $total_bytes bytes)"
