#!/usr/bin/env bash
# ==============================================================================
# Shared helpers for OSS Club Platform backup, verification, and restoration.
#
# Dependencies:
#   - bash 4+, awk, sed, grep
#   - sha256sum (or shasum / openssl)
#   - node (for URI/JSON/Storage helpers in scripts/backup/lib/storage-helper.mjs)
#
# Security guarantees:
#   - Never echo raw secrets, tokens, query parameters, or database passwords.
#   - Keep database passwords out of child process argv via ephemeral PGPASSFILE.
#   - Validate effective libpq connection targets before any DB operation.
#   - Fail closed on production targets unless explicitly isolated.
# ==============================================================================

# Exit codes shared across all scripts under scripts/backup/.
# shellcheck disable=SC2034
readonly EXIT_OK=0
# shellcheck disable=SC2034
readonly EXIT_USAGE=2
# shellcheck disable=SC2034
readonly EXIT_PROD_GUARD=3
# shellcheck disable=SC2034
readonly EXIT_EXISTS=4
# shellcheck disable=SC2034
readonly EXIT_VERIFY=5
# shellcheck disable=SC2034
readonly EXIT_EXEC=6

# Directory containing scripts/backup/lib/
COMMON_LIB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

log_info()  { printf '[INFO]  %s\n' "$*"; }
log_ok()    { printf '[OK]    %s\n' "$*"; }
log_warn()  { printf '[WARN]  %s\n' "$*" >&2; }
log_error() { printf '[ERROR] %s\n' "$*" >&2; }

utc_timestamp_compact() {
  date -u +%Y%m%dT%H%M%SZ
}

utc_timestamp_iso() {
  date -u +%Y-%m-%dT%H:%M:%SZ
}

is_placeholder_value() {
  local val="${1:-}"
  val="$(printf '%s' "$val" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')"
  [ -z "$val" ] && return 0
  printf '%s' "$val" | grep -Eq '^<[^>]+>$'
}

redact_url() {
  local raw="${1:-}"
  printf '%s' "$raw" | sed -E 's#^([a-zA-Z0-9+.-]+://)([^/@]*@)?([^/?#]*)(/[^?#]*)?.*$#\1\3\4#'
}

resolve_node_bin() {
  if [ -n "${NODE_BIN:-}" ] && { [ -x "$NODE_BIN" ] || command -v "$NODE_BIN" >/dev/null 2>&1; }; then
    printf '%s\n' "$NODE_BIN"
    return 0
  fi
  if command -v node >/dev/null 2>&1; then
    command -v node
    return 0
  fi
  local candidate
  for candidate in \
    "/c/Program Files/nodejs/node.exe" \
    "/c/Program Files (x86)/nodejs/node.exe" \
    "/usr/local/bin/node"; do
    if [ -x "$candidate" ]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  log_error "Required dependency 'node' was not found on PATH."
  return "$EXIT_USAGE"
}

require_commands() {
  local cmd
  for cmd in "$@"; do
    if ! command -v "$cmd" >/dev/null 2>&1; then
      log_error "Required dependency '$cmd' is not installed or not on PATH."
      return "$EXIT_USAGE"
    fi
  done
  return 0
}

sha256_file() {
  local path="$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$path" | awk '{ print tolower($1) }'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$path" | awk '{ print tolower($1) }'
  elif command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha256 -r "$path" | awk '{ print tolower($1) }'
  else
    log_error "No SHA-256 tool found (expected sha256sum, shasum, or openssl)."
    return "$EXIT_USAGE"
  fi
}

inspect_pg_uri() {
  local url="${1:-}"
  local pgpass_out="${2:-}"
  local skip_env_check="${3:-0}"
  local node_cmd
  node_cmd="$(resolve_node_bin)" || return "$EXIT_USAGE"

  local helper_args=("$COMMON_LIB_DIR/storage-helper.mjs" inspect-pg-uri --stdin)
  if [ -n "$pgpass_out" ]; then
    helper_args+=(--pgpass-out "$pgpass_out")
  fi
  if [ "$skip_env_check" -eq 1 ]; then
    helper_args+=(--skip-env-check)
  fi

  if ! printf '%s' "$url" | "$node_cmd" "${helper_args[@]}"; then
    return "$EXIT_USAGE"
  fi
}

validate_pg_url() {
  local url="${1:-}"
  if is_placeholder_value "$url"; then
    return 1
  fi
  inspect_pg_uri "$url" "" 0 >/dev/null 2>&1
}

validate_http_url() {
  local url="${1:-}"
  if is_placeholder_value "$url"; then
    return 1
  fi
  if printf '%s' "$url" | grep -Eq '[[:space:]]'; then
    return 1
  fi
  if ! printf '%s' "$url" | grep -Eq '^https?://[^/?#[:space:]]+(/.*)?$'; then
    return 1
  fi
  case "$url" in
    *@*|*\?*|*\#*) return 1 ;;
  esac
  return 0
}

extract_url_host() {
  local url="${1:-}"
  local without_scheme="${url#*://}"
  local authority="${without_scheme%%/*}"
  authority="${authority%%\?*}"
  local hostport="${authority##*@}"
  local host
  case "$hostport" in
    \[*\]*)
      host="${hostport#\[}"
      host="${host%%\]*}"
      ;;
    *:*)
      host="${hostport%:*}"
      ;;
    *)
      host="$hostport"
      ;;
  esac
  printf '%s' "$host" | tr '[:upper:]' '[:lower:]'
}

extract_url_path() {
  local url="${1:-}"
  local without_scheme="${url#*://}"
  case "$without_scheme" in
    */*)
      local path_part="/${without_scheme#*/}"
      printf '%s' "${path_part%%\?*}" | tr '[:upper:]' '[:lower:]'
      ;;
    *)
      printf ''
      ;;
  esac
}

is_loopback_host() {
  local host
  host="$(printf '%s' "${1:-}" | tr '[:upper:]' '[:lower:]')"
  case "$host" in
    127.0.0.1|localhost|::1) return 0 ;;
    *) return 1 ;;
  esac
}

is_production_label() {
  local value
  value="$(printf '%s' "${1:-}" | tr '[:upper:]' '[:lower:]')"
  case "$value" in
    prod|production|live|prd|main|prod-*|*-prod|production-*|*-production)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

assert_non_production_host_and_path() {
  local target_env="${1:-}"
  local target_host="${2:-}"
  local target_path="${3:-}"
  local allow_remote="${4:-0}"

  if [ -z "$target_env" ]; then
    log_error "TARGET_ENV (--env) is required and must explicitly name a non-production environment."
    return "$EXIT_USAGE"
  fi
  if ! printf '%s' "$target_env" | grep -Eq '^[a-zA-Z][a-zA-Z0-9_-]*$'; then
    log_error "Invalid TARGET_ENV '$target_env'. Use alphanumeric, hyphen, or underscore characters."
    return "$EXIT_USAGE"
  fi
  if is_production_label "$target_env"; then
    log_error "Refusing operation: TARGET_ENV='$target_env' is a protected production identifier."
    return "$EXIT_PROD_GUARD"
  fi

  if [ -z "$target_host" ]; then
    log_error "Could not parse hostname from target URL."
    return "$EXIT_USAGE"
  fi

  if printf '%s' "$target_host" | grep -Eq '(^|[.-])(prod|production|prd|live)([.-]|$)'; then
    log_error "Refusing operation: target hostname '$target_host' matches a protected production label."
    return "$EXIT_PROD_GUARD"
  fi

  if printf '%s' "$target_path" | grep -Eq '^/(prod|production)(/|$)'; then
    log_error "Refusing operation: target database/path matches a protected production label."
    return "$EXIT_PROD_GUARD"
  fi

  if [ -n "${PRODUCTION_PROJECT_REF:-}" ]; then
    local prod_ref_lower
    prod_ref_lower="$(printf '%s' "$PRODUCTION_PROJECT_REF" | tr '[:upper:]' '[:lower:]')"
    if [ -n "$prod_ref_lower" ] && printf '%s' "$target_host" | grep -Fq -- "$prod_ref_lower"; then
      log_error "Refusing operation: target host matches PRODUCTION_PROJECT_REF."
      return "$EXIT_PROD_GUARD"
    fi
  fi

  local prod_db_url="${PRODUCTION_DATABASE_URL:-}"
  if [ -n "$prod_db_url" ] && ! is_placeholder_value "$prod_db_url"; then
    local prod_pg_info prod_db_host _p_path _p_disp _p_nopw _p_hpw
    if prod_pg_info="$(inspect_pg_uri "$prod_db_url" "" 1 2>/dev/null)"; then
      IFS=$'\t' read -r prod_db_host _p_path _p_disp _p_nopw _p_hpw <<< "$prod_pg_info"
    else
      prod_db_host="$(extract_url_host "$prod_db_url")"
    fi
    if [ -n "$prod_db_host" ] && [ "$target_host" = "$prod_db_host" ]; then
      log_error "Refusing operation: target host '$target_host' matches PRODUCTION_DATABASE_URL."
      return "$EXIT_PROD_GUARD"
    fi
  fi

  local prod_sb_url="${PRODUCTION_SUPABASE_URL:-}"
  if [ -n "$prod_sb_url" ] && ! is_placeholder_value "$prod_sb_url"; then
    local prod_sb_host
    prod_sb_host="$(extract_url_host "$prod_sb_url")"
    if [ -n "$prod_sb_host" ] && [ "$target_host" = "$prod_sb_host" ]; then
      log_error "Refusing operation: target host '$target_host' matches PRODUCTION_SUPABASE_URL."
      return "$EXIT_PROD_GUARD"
    fi
  fi

  if ! is_loopback_host "$target_host" && [ "$allow_remote" -ne 1 ]; then
    log_error "Refusing non-loopback target '$target_host' without explicit --allow-remote-nonprod (TARGET_ENV='$target_env')."
    return "$EXIT_PROD_GUARD"
  fi

  return 0
}

assert_non_production_target() {
  local target_env="${1:-}"
  local target_url="${2:-}"
  local allow_remote="${3:-0}"

  if printf '%s' "$target_url" | grep -Eqi '^postgres(ql)?://'; then
    local pg_info eff_host eff_path _disp _nopw _hpw
    pg_info="$(inspect_pg_uri "$target_url" "" 0)" || return "$EXIT_USAGE"
    IFS=$'\t' read -r eff_host eff_path _disp _nopw _hpw <<< "$pg_info"
    assert_non_production_host_and_path "$target_env" "$eff_host" "$eff_path" "$allow_remote"
    return $?
  fi

  local target_host target_path
  target_host="$(extract_url_host "$target_url")"
  target_path="$(extract_url_path "$target_url")"
  assert_non_production_host_and_path "$target_env" "$target_host" "$target_path" "$allow_remote"
}

same_supabase_origin() {
  local a="${1:-}"
  local b="${2:-}"
  local node_cmd
  node_cmd="$(resolve_node_bin)" || return 1
  "$node_cmd" "$COMMON_LIB_DIR/storage-helper.mjs" compare-origins --a "$a" --b "$b" >/dev/null 2>&1
}

resolve_target_storage_key() {
  local target_url="${1:-}"
  local manifest_origin="${2:-}"
  local env_target_key="${TARGET_SUPABASE_SECRET_KEY:-}"
  local env_source_url="${SUPABASE_URL:-}"
  local env_source_key="${SUPABASE_SECRET_KEY:-}"

  if ! is_placeholder_value "$env_target_key"; then
    printf '%s\n' "$env_target_key"
    return 0
  fi

  if [ -n "$env_source_url" ] && ! is_placeholder_value "$env_source_url"; then
    if ! same_supabase_origin "$target_url" "$env_source_url"; then
      log_error "TARGET_SUPABASE_SECRET_KEY is required when targeting a different project than SUPABASE_URL."
      return "$EXIT_USAGE"
    fi
  fi

  if [ -n "$manifest_origin" ] && ! is_placeholder_value "$manifest_origin"; then
    if ! same_supabase_origin "$target_url" "$manifest_origin"; then
      log_error "TARGET_SUPABASE_SECRET_KEY is required when restoring into a different project than the backup manifest origin."
      return "$EXIT_USAGE"
    fi
  fi

  if is_placeholder_value "$env_source_key"; then
    log_error "TARGET_SUPABASE_SECRET_KEY (or same-origin SUPABASE_SECRET_KEY) must be configured."
    return "$EXIT_USAGE"
  fi
  printf '%s\n' "$env_source_key"
}

require_restore_confirmation() {
  local confirm_val="${1:-}"
  local non_interactive="${2:-0}"
  local target_env="${3:-}"
  local target_desc="${4:-target}"

  if [ "$confirm_val" != "RESTORE" ]; then
    log_error "Destructive restore requires explicit '--confirm RESTORE'."
    return "$EXIT_USAGE"
  fi

  if [ "$non_interactive" -eq 1 ]; then
    return 0
  fi

  if [ ! -t 0 ]; then
    log_error "Refusing unattended restore without --non-interactive in non-TTY shell."
    return "$EXIT_PROD_GUARD"
  fi

  local reply=""
  printf "Confirm overwrite of non-production %s (%s) by typing RESTORE: " "$target_env" "$target_desc" >&2
  IFS= read -r reply || true
  if [ "$reply" != "RESTORE" ]; then
    log_error "Interactive confirmation aborted by operator."
    return "$EXIT_PROD_GUARD"
  fi
  return 0
}

resolve_backup_output_dir() {
  local explicit_dir="${1:-}"
  local output_root="${2:-}"
  local prefix="${3:-backup}"
  local ts
  ts="$(utc_timestamp_compact)"

  if [ -n "$explicit_dir" ]; then
    if [ -e "$explicit_dir" ]; then
      log_error "Backup destination already exists and will not be overwritten: $explicit_dir"
      return "$EXIT_EXISTS"
    fi
    printf '%s\n' "$explicit_dir"
    return 0
  fi

  if [ -z "$output_root" ]; then
    log_error "Specify either --output-dir or --output-root."
    return "$EXIT_USAGE"
  fi

  local candidate="${output_root%/}/${prefix}-${ts}"
  if [ -e "$candidate" ]; then
    log_error "Timestamped backup directory already exists: $candidate"
    return "$EXIT_EXISTS"
  fi
  printf '%s\n' "$candidate"
}

claim_exclusive_backup_dir() {
  local target_dir="$1"
  local parent_dir
  parent_dir="$(dirname "$target_dir")"
  mkdir -p "$parent_dir"
  if ! mkdir "$target_dir" 2>/dev/null; then
    log_error "Backup destination already exists and will not be overwritten: $target_dir"
    return "$EXIT_EXISTS"
  fi
  chmod 700 "$target_dir" 2>/dev/null || true
}
