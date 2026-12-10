#!/usr/bin/env bash
# ==============================================================================
# verify-restoration.sh
#
# Runs read-only post-restoration integrity checks across:
#   - Database connectivity, migrations, core domain tables, FKs, RLS, effective
#     function privilege revocations, and optional metadata baseline comparison
#   - Storage private bucket existence (public=false), exact keyset parity, and checksums
#   - Optional application HTTP smoke endpoints (/ and /api/health/sync)
#
# Dependencies:
#   - psql + node (when --db-url is verified)
#   - node (when Storage verification is requested)
#   - curl (when --app-url is verified)
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=lib/common.sh
. "$SCRIPT_DIR/lib/common.sh"

PSQL_BIN="${PSQL_BIN:-psql}"
CURL_BIN="${CURL_BIN:-curl}"

TARGET_ENV="${TARGET_ENV:-}"
DB_URL="${TARGET_DATABASE_URL:-${DATABASE_URL:-}}"
SUPABASE_URL_VAL="${TARGET_SUPABASE_URL:-${SUPABASE_URL:-}}"
NO_STORAGE=0
BACKUP_DIR=""
STORAGE_DIR=""
VERIFY_CHECKSUMS=0
APP_URL=""
EXPECTED_MIN_MIGRATIONS=1
BUCKETS="recruitment-resumes,issue-attachments,event-gallery-media"

usage() {
  cat <<'EOF'
Usage: verify-restoration.sh [options]

Options:
  --env ENV                      Target environment label (e.g. local, staging).
  --db-url URL                   PostgreSQL URI to verify.
  --backup-dir DIR               Optional DB backup dir to compare migration/row baselines against.
  --supabase-url URL             Supabase URL for Storage verification.
  --no-storage                   Skip Storage checks even when SUPABASE_URL env vars are set.
  --storage-dir DIR              Storage backup directory to match against live buckets.
  --verify-checksums             Re-download Storage objects and verify SHA-256 digests.
  --buckets LIST                 Expected buckets (default: recruitment-resumes,issue-attachments,event-gallery-media).
  --app-url URL                  Optional Next.js URL to probe / and /api/health/sync.
  --expected-min-migrations N    Minimum schema_migrations rows expected (default: 1).
  -h, --help                     Show this help message.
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
    --backup-dir)
      [ "$#" -ge 2 ] || { log_error "--backup-dir requires a value."; exit "$EXIT_USAGE"; }
      BACKUP_DIR="$2"; shift 2 ;;
    --supabase-url)
      [ "$#" -ge 2 ] || { log_error "--supabase-url requires a value."; exit "$EXIT_USAGE"; }
      SUPABASE_URL_VAL="$2"; shift 2 ;;
    --no-storage)
      NO_STORAGE=1; shift ;;
    --storage-dir)
      [ "$#" -ge 2 ] || { log_error "--storage-dir requires a value."; exit "$EXIT_USAGE"; }
      STORAGE_DIR="$2"; shift 2 ;;
    --verify-checksums)
      VERIFY_CHECKSUMS=1; shift ;;
    --buckets)
      [ "$#" -ge 2 ] || { log_error "--buckets requires a value."; exit "$EXIT_USAGE"; }
      BUCKETS="$2"; shift 2 ;;
    --app-url)
      [ "$#" -ge 2 ] || { log_error "--app-url requires a value."; exit "$EXIT_USAGE"; }
      APP_URL="$2"; shift 2 ;;
    --expected-min-migrations)
      [ "$#" -ge 2 ] || { log_error "--expected-min-migrations requires a value."; exit "$EXIT_USAGE"; }
      EXPECTED_MIN_MIGRATIONS="$2"; shift 2 ;;
    -h|--help)
      usage; exit "$EXIT_OK" ;;
    *)
      log_error "Unknown option: $1"
      exit "$EXIT_USAGE" ;;
  esac
done

if [ -z "$TARGET_ENV" ]; then
  log_error "--env (or TARGET_ENV) is required."
  exit "$EXIT_USAGE"
fi
if [ "$NO_STORAGE" -eq 1 ]; then
  SUPABASE_URL_VAL=""
fi

if [ "$VERIFY_CHECKSUMS" -eq 1 ]; then
  if [ -z "$SUPABASE_URL_VAL" ] || [ -z "$STORAGE_DIR" ]; then
    log_error "--verify-checksums requires both a non-disabled Storage endpoint (--supabase-url) and --storage-dir manifest."
    exit "$EXIT_USAGE"
  fi
fi

if [ -z "$DB_URL" ] && [ -z "$SUPABASE_URL_VAL" ] && [ -z "$APP_URL" ]; then
  log_error "Specify at least one verification target (--db-url, --supabase-url, or --app-url)."
  exit "$EXIT_USAGE"
fi
if ! printf '%s' "$EXPECTED_MIN_MIGRATIONS" | grep -Eq '^[0-9]+$'; then
  log_error "--expected-min-migrations must be a non-negative integer."
  exit "$EXIT_USAGE"
fi

TEMP_PGPASS=""
cleanup_pgpass() {
  if [ -n "$TEMP_PGPASS" ] && [ -f "$TEMP_PGPASS" ]; then
    rm -f "$TEMP_PGPASS"
  fi
}
trap cleanup_pgpass EXIT

NODE_CMD="$(resolve_node_bin)"

if [ -n "$DB_URL" ]; then
  if is_placeholder_value "$DB_URL"; then
    log_error "Invalid or placeholder PostgreSQL URI supplied to verify-restoration.sh."
    exit "$EXIT_USAGE"
  fi

  TEMP_PGPASS="$(mktemp "${TMPDIR:-/tmp}/oss-verify-pgpass.XXXXXX")"
  chmod 600 "$TEMP_PGPASS" 2>/dev/null || true

  PG_INFO="$(inspect_pg_uri "$DB_URL" "$TEMP_PGPASS" 0)" || {
    log_error "Invalid or unsafe PostgreSQL URI supplied to verify-restoration.sh."
    exit "$EXIT_USAGE"
  }
  IFS=$'\t' read -r _eff_host _eff_path DISPLAY_DB PASSWORDLESS_DB_URL HAS_PW <<< "$PG_INFO"

  require_commands "$PSQL_BIN"
  export PGCONNECT_TIMEOUT="${PGCONNECT_TIMEOUT:-10}"
  if [ "$HAS_PW" = "1" ]; then
    export PGPASSFILE="$TEMP_PGPASS"
    unset PGPASSWORD || true
  fi

  baseline_mig=""
  baseline_table_csv=""
  if [ -n "$BACKUP_DIR" ]; then
    DB_META="$("$NODE_CMD" "$SCRIPT_DIR/lib/storage-helper.mjs" inspect-db-metadata --file "$BACKUP_DIR/metadata.json")" || exit "$EXIT_VERIFY"
    IFS=$'\t' read -r _fmt _art _sha _sz baseline_mig _started baseline_table_csv <<< "$DB_META"
    [ "$baseline_mig" != "-" ] || baseline_mig=""
    [ "$baseline_table_csv" != "-" ] || baseline_table_csv=""
    if printf '%s' "$baseline_mig" | grep -Eq '^[0-9]+$' && [ "$baseline_mig" -gt "$EXPECTED_MIN_MIGRATIONS" ]; then
      EXPECTED_MIN_MIGRATIONS="$baseline_mig"
    fi
  fi

  log_info "Verifying PostgreSQL state on $DISPLAY_DB (env=$TARGET_ENV)..."

  ping_out="$("$PSQL_BIN" "$PASSWORDLESS_DB_URL" -v ON_ERROR_STOP=1 -tAc "SELECT 1;" 2>&1 || true)"
  if [ "$(printf '%s' "$ping_out" | tr -d '[:space:]')" != "1" ]; then
    log_error "Database connectivity check failed on $DISPLAY_DB"
    exit "$EXIT_EXEC"
  fi

  mig_count="$("$PSQL_BIN" "$PASSWORDLESS_DB_URL" -v ON_ERROR_STOP=1 -tAc \
    "SELECT count(*) FROM supabase_migrations.schema_migrations;" 2>/dev/null | tr -d '[:space:]' || true)"
  if ! printf '%s' "$mig_count" | grep -Eq '^[0-9]+$' || [ "$mig_count" -lt "$EXPECTED_MIN_MIGRATIONS" ]; then
    log_error "Migration check failed: expected >= $EXPECTED_MIN_MIGRATIONS applied migrations, got '${mig_count:-unknown}'."
    exit "$EXIT_VERIFY"
  fi
  if [ -n "$baseline_mig" ] && printf '%s' "$baseline_mig" | grep -Eq '^[0-9]+$' && [ "$mig_count" -ne "$baseline_mig" ]; then
    log_error "Migration baseline mismatch: backup recorded $baseline_mig migration(s), restored DB has $mig_count."
    exit "$EXIT_VERIFY"
  fi
  log_ok "Database migrations verified ($mig_count recorded)"

  core_count="$("$PSQL_BIN" "$PASSWORDLESS_DB_URL" -v ON_ERROR_STOP=1 -tAc \
    "SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('profiles','memberships','projects','events','event_registrations','certificates','recruitment_applications','issues','audit_logs');" \
    2>/dev/null | tr -d '[:space:]' || true)"
  if ! printf '%s' "$core_count" | grep -Eq '^[0-9]+$' || [ "$core_count" -lt 9 ]; then
    log_error "Core domain table verification failed: expected 9 tables present, found '${core_count:-0}'."
    exit "$EXIT_VERIFY"
  fi

  row_counts_sql=$(cat <<'SQL'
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
  row_summary="$("$PSQL_BIN" "$PASSWORDLESS_DB_URL" -v ON_ERROR_STOP=1 -tAc "$row_counts_sql" 2>/dev/null | tr -d '[:space:]' || true)"
  if [ -z "$row_summary" ] || ! printf '%s' "$row_summary" | grep -Eq \
    '^profiles=[0-9]+,memberships=[0-9]+,projects=[0-9]+,events=[0-9]+,event_registrations=[0-9]+,certificates=[0-9]+,recruitment_applications=[0-9]+,issues=[0-9]+,audit_logs=[0-9]+$'; then
    log_error "Core domain row-count query failed or returned unreadable results."
    exit "$EXIT_VERIFY"
  fi

  if [ -n "$baseline_table_csv" ]; then
    declare -A ACTUAL_COUNTS=()
    IFS=',' read -ra actual_pairs <<< "$row_summary"
    for pair in "${actual_pairs[@]}"; do
      t_name="${pair%%=*}"
      t_val="${pair#*=}"
      ACTUAL_COUNTS["$t_name"]="$t_val"
    done
    IFS=',' read -ra base_pairs <<< "$baseline_table_csv"
    for pair in "${base_pairs[@]}"; do
      t_name="${pair%%=*}"
      b_val="${pair#*=}"
      a_val="${ACTUAL_COUNTS["$t_name"]:-}"
      if [ -z "$a_val" ] || [ "$a_val" -lt "$b_val" ]; then
        log_error "Row-count regression for public.$t_name: backup had $b_val, restored DB has '${a_val:-missing}'."
        exit "$EXIT_VERIFY"
      fi
    done
  fi
  log_ok "Core domain tables verified ($row_summary)"

  bad_fk="$("$PSQL_BIN" "$PASSWORDLESS_DB_URL" -v ON_ERROR_STOP=1 -tAc \
    "SELECT count(*) FROM pg_constraint WHERE contype = 'f' AND NOT convalidated;" \
    2>/dev/null | tr -d '[:space:]' || true)"
  if [ "$bad_fk" != "0" ]; then
    log_error "Foreign-key integrity check failed: found '${bad_fk:-unknown}' unvalidated FK constraint(s)."
    exit "$EXIT_VERIFY"
  fi
  log_ok "Foreign-key constraints validated (0 invalid constraints)"

  unprotected_rls="$("$PSQL_BIN" "$PASSWORDLESS_DB_URL" -v ON_ERROR_STOP=1 -tAc \
    "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity;" \
    2>/dev/null | tr -d '[:space:]' || true)"
  if [ "$unprotected_rls" != "0" ]; then
    log_error "RLS check failed: '${unprotected_rls:-unknown}' table(s) in schema 'public' have RLS disabled."
    exit "$EXIT_VERIFY"
  fi
  log_ok "Row Level Security enabled across all public tables"

  bad_privs="$("$PSQL_BIN" "$PASSWORDLESS_DB_URL" -v ON_ERROR_STOP=1 -tAc \
    "SELECT count(*) FROM (VALUES ('public.record_auth_audit_event(text,text,text,jsonb,uuid)'), ('public.export_my_personal_data_unscoped_internal()')) AS fn(sig) WHERE to_regprocedure(fn.sig) IS NOT NULL AND (has_function_privilege('anon', fn.sig, 'EXECUTE') OR has_function_privilege('authenticated', fn.sig, 'EXECUTE'));" \
    2>/dev/null | tr -d '[:space:]' || true)"
  if [ "$bad_privs" != "0" ]; then
    log_error "Privilege verification failed: '${bad_privs:-unknown}' restricted internal function(s) grant EXECUTE to anon/authenticated."
    exit "$EXIT_VERIFY"
  fi
  log_ok "Restricted security-definer function ACLs verified (0 leaked EXECUTE grants)"
fi

if [ -n "$SUPABASE_URL_VAL" ]; then
  if ! validate_http_url "$SUPABASE_URL_VAL"; then
    log_error "Invalid SUPABASE_URL supplied to verify-restoration.sh."
    exit "$EXIT_USAGE"
  fi

  manifest_origin=""
  if [ -n "$STORAGE_DIR" ]; then
    manifest_origin="$("$NODE_CMD" "$SCRIPT_DIR/lib/storage-helper.mjs" inspect-storage-origin --backup-dir "$STORAGE_DIR")" || exit "$EXIT_VERIFY"
  fi
  SECRET_KEY="$(resolve_target_storage_key "$SUPABASE_URL_VAL" "$manifest_origin")" || exit "$EXIT_USAGE"

  helper_args=(
    "$SCRIPT_DIR/lib/storage-helper.mjs"
    verify-restored-storage
    --supabase-url "$SUPABASE_URL_VAL"
    --buckets "$BUCKETS"
  )
  if [ -n "$STORAGE_DIR" ]; then
    helper_args+=(--storage-dir "$STORAGE_DIR")
  fi
  if [ "$VERIFY_CHECKSUMS" -eq 1 ]; then
    helper_args+=(--verify-checksums)
  fi

  log_info "Verifying private Storage buckets & objects on $(redact_url "$SUPABASE_URL_VAL")..."
  s_out="$(TARGET_SUPABASE_SECRET_KEY="$SECRET_KEY" "$NODE_CMD" "${helper_args[@]}")" || exit "$EXIT_VERIFY"
  IFS=$'\t' read -r verified_buckets verified_objects <<< "$s_out"
  log_ok "Storage verified ($verified_buckets private bucket(s), $verified_objects manifest object(s))"
fi

if [ -n "$APP_URL" ]; then
  if ! validate_http_url "$APP_URL"; then
    log_error "Invalid --app-url '$APP_URL'."
    exit "$EXIT_USAGE"
  fi
  require_commands "$CURL_BIN"
  base_app="${APP_URL%/}"
  app_host="$(extract_url_host "$base_app")"
  noproxy_args=()
  if is_loopback_host "$app_host"; then
    noproxy_args=(--noproxy "127.0.0.1,localhost,::1")
  fi
  log_info "Running HTTP smoke verification against $base_app..."

  root_code="$("$CURL_BIN" ${noproxy_args[@]+"${noproxy_args[@]}"} --silent --show-error --max-time 15 --output /dev/null --write-out '%{http_code}' "$base_app/" || echo "000")"
  if [ "$root_code" != "200" ]; then
    log_error "Application smoke check failed: GET / returned HTTP $root_code."
    exit "$EXIT_EXEC"
  fi

  sync_code="$("$CURL_BIN" ${noproxy_args[@]+"${noproxy_args[@]}"} --silent --show-error --max-time 15 --output /dev/null --write-out '%{http_code}' "$base_app/api/health/sync" || echo "000")"
  if [ "$sync_code" != "200" ]; then
    log_error "Health smoke check failed: GET /api/health/sync returned HTTP $sync_code."
    exit "$EXIT_EXEC"
  fi
  log_ok "Application HTTP smoke checks passed (GET / -> 200, GET /api/health/sync -> 200)"
fi

log_ok "Post-restoration verification passed for environment '$TARGET_ENV'"
