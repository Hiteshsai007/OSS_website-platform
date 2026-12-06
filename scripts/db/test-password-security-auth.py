#!/usr/bin/env python3
"""Exercise the password notice through a disposable local Supabase Auth API."""
import json
import shlex
import subprocess
import urllib.error
import urllib.parse
import urllib.request
import uuid

# Only the local stack is allowed. Never accept or send credentials to a hosted URL.
status = subprocess.run(["supabase", "status", "--output", "env"], capture_output=True, text=True, check=True, timeout=30).stdout
local_env = {}
for line in status.splitlines():
    if "=" in line:
        key, value = line.split("=", 1)
        if key in {"API_URL", "ANON_KEY", "SERVICE_ROLE_KEY"}:
            parsed_value = shlex.split(value)
            if len(parsed_value) == 1:
                local_env[key] = parsed_value[0]
api_url = local_env["API_URL"].rstrip("/")
parsed = urllib.parse.urlsplit(api_url)
if parsed.scheme != "http" or parsed.hostname not in ("127.0.0.1", "localhost") or parsed.port != 54321:
    raise RuntimeError("The Auth integration test only runs against the fixed local Supabase stack")
anon_key = local_env["ANON_KEY"]
service_key = local_env["SERVICE_ROLE_KEY"]


def api(path, payload, bearer, key, method="POST", prefer=None, expected_error=None):
    request = urllib.request.Request(
        api_url + path,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "apikey": key, "Authorization": "Bearer " + bearer, **({"Prefer": prefer} if prefer else {})},
        method=method,
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            if expected_error is not None:
                raise AssertionError(f"Expected HTTP {expected_error}, but request succeeded")
            return json.load(response)
    except urllib.error.HTTPError as error:
        if error.code == expected_error:
            return None
        raise RuntimeError(f"Local API request failed with HTTP {error.code}") from None


def local_sql(sql):
    return subprocess.run(
        ["docker", "exec", "-i", "supabase_db_oss-website-platform", "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres"],
        input=sql, capture_output=True, text=True, check=True, timeout=15,
    ).stdout.strip()


def notice_count(user_id):
    # This test talks only to the fixed local container. The id was returned by
    # local Auth and parsed as UUID before it is interpolated into SQL.
    sql = f"select count(*) from public.notifications where user_id = '{user_id}' and title = 'Account password changed' and priority = 'critical';"
    return local_sql(sql)


def main():
    email = "local-password-notice@example.test"
    created = api("/auth/v1/admin/users", {"email": email, "password": "Start-local-test-123!", "email_confirm": True}, service_key, service_key)
    user_id = str(uuid.UUID(created["id"]))
    assert notice_count(user_id) == "0", "account creation must not create a password-change alert"
    session = api("/auth/v1/token?grant_type=password", {"email": email, "password": "Start-local-test-123!"}, anon_key, anon_key)
    assert notice_count(user_id) == "0", "sign-in must not create a password-change alert"
    # Exercise the same PostgREST merge-duplicates upsert used by settings,
    # including the id column in ON CONFLICT DO UPDATE.
    token = session["access_token"]
    prefer = "resolution=merge-duplicates,return=representation"
    path = "/rest/v1/notification_outreach_consent?on_conflict=user_id"
    choices = {"user_id": user_id, "public_events": True, "public_announcements": False, "membership_opportunities": False}
    assert api(path, choices, token, anon_key, prefer=prefer)[0]["public_events"] is True
    choices["public_events"] = False
    assert api(path, choices, token, anon_key, prefer=prefer)[0]["public_events"] is False
    other = api("/auth/v1/admin/users", {"email": "outreach-other@example.test", "password": "Other-local-test-123!", "email_confirm": True}, service_key, service_key)
    other_id = str(uuid.UUID(other["id"]))
    api(path, {**choices, "user_id": other_id}, token, anon_key, prefer=prefer, expected_error=403)
    api("/rest/v1/notification_outreach_consent?user_id=eq." + user_id, {"user_id": other_id}, token, anon_key, "PATCH", expected_error=403)
    print("Local PostgREST outreach upsert and ownership checks passed.")
    api("/auth/v1/user", {"password": "Changed-local-test-456!"}, session["access_token"], anon_key, "PUT")
    assert notice_count(user_id) == "1", "a real Auth password update must produce one critical notice"
    print("Local Auth password-change notification check passed.")
    # Check the experimental outbox against an actual Auth update, not just a
    # synthetic audit fixture. Everything remains within the disposable stack.
    local_sql("update public.password_security_email_settings set collection_enabled = true where singleton;")
    try:
        api("/auth/v1/user", {"password": "Changed-again-local-test-789!"}, session["access_token"], anon_key, "PUT")
        assert local_sql(f"select count(*) from public.password_security_email_outbox where user_id = '{user_id}';") == "1"
        assert notice_count(user_id) == "2"
    finally:
        local_sql(f"update public.password_security_email_settings set collection_enabled = false where singleton; delete from public.password_security_email_outbox where user_id = '{user_id}';")
    print("Local Auth password email outbox check passed.")


if __name__ == "__main__":
    main()
