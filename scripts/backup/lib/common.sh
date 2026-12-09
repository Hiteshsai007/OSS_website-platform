#!/usr/bin/env bash
# ==============================================================================
# Shared helpers for OSS Club Platform backup, verification, and restoration.
#
# Dependencies:
#   - bash 4+, awk, sed, grep
#   - sha256sum (or shasum / openssl)
#   - node (for JSON/HTTP helpers in scripts/backup/lib/storage-helper.mjs)
#
# Security guarantees:
#   - Never echo raw secrets, tokens, or database passwords.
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
  printf '%s' "$raw" | sed -E \
    -e 's#^([a-zA-Z0-9+.-]+://[^:/@]+):[^@]*@#\1:***@#' \
    -e 's#([?&](password|apikey|token|secret)=)[^&#]*#\1***#gI'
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

validate_pg_url() {
  local url="${1:-}"
  if is_placeholder_value "$url"; then
    return 1
  fi
  if printf '%s' "$url" | grep -Eq '[[:space:]]'; then
    return 1
  fi
  if ! printf '%s' "$url" | grep -Eq '^postgres(ql)?://'; then
    return 1
  fi
  local authority="${url#*://}"
  authority="${authority%%/*}"
  authority="${authority%%\?*}"
  local hostport="${authority##*@}"
  [ -n "$hostport" ]
}

validate_http_url() {
  local url="${1:-}"
  if is_placeholder_value "$url"; then
    return 1
  fi
  if printf '%s' "$url" | grep -Eq '[[:space:]]'; then
    return 1
  fi
  if ! printf '%s' "$url" | grep -Eq '^https?://[^/[:space:]]+'; then
    return 1
  fi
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

assert_non_production_target() {
  local target_env="${1:-}"
  local target_url="${2:-}"
  local allow_remote="${3:-0}"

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

  local target_host target_path
  target_host="$(extract_url_host "$target_url")"
  target_path="$(extract_url_path "$target_url")"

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

  local prod_url prod_host
  for prod_url in "${PRODUCTION_DATABASE_URL:-}" "${PRODUCTION_SUPABASE_URL:-}"; do
    if [ -n "$prod_url" ] && ! is_placeholder_value "$prod_url"; then
      prod_host="$(extract_url_host "$prod_url")"
      if [ -n "$prod_host" ] && [ "$target_host" = "$prod_host" ]; then
        log_error "Refusing operation: target host '$target_host' matches configured production URL."
        return "$EXIT_PROD_GUARD"
      fi
    fi
  done

  if ! is_loopback_host "$target_host" && [ "$allow_remote" -ne 1 ]; then
    log_error "Refusing non-loopback target '$target_host' without explicit --allow-remote-nonprod (TARGET_ENV='$target_env')."
    return "$EXIT_PROD_GUARD"
  fi

  return 0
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
