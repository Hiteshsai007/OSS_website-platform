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


def api(path, payload, bearer, key, method="POST"):
    request = urllib.request.Request(
        api_url + path,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "apikey": key, "Authorization": "Bearer " + bearer},
        method=method,
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        raise RuntimeError(f"Local Auth request failed with HTTP {error.code}") from None


def notice_count(user_id):
    # This test talks only to the fixed local container. The id was returned by
    # local Auth and parsed as UUID before it is interpolated into SQL.
    sql = f"select count(*) from public.notifications where user_id = '{user_id}' and title = 'Account password changed' and priority = 'critical';"
    return subprocess.run(
        ["docker", "exec", "-i", "supabase_db_oss-website-platform", "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres"],
        input=sql, capture_output=True, text=True, check=True, timeout=15,
    ).stdout.strip()


def main():
    email = "local-password-notice@example.test"
    created = api("/auth/v1/admin/users", {"email": email, "password": "Start-local-test-123!", "email_confirm": True}, service_key, service_key)
    user_id = str(uuid.UUID(created["id"]))
    assert notice_count(user_id) == "0", "account creation must not create a password-change alert"
    session = api("/auth/v1/token?grant_type=password", {"email": email, "password": "Start-local-test-123!"}, anon_key, anon_key)
    assert notice_count(user_id) == "0", "sign-in must not create a password-change alert"
    api("/auth/v1/user", {"password": "Changed-local-test-456!"}, session["access_token"], anon_key, "PUT")
    assert notice_count(user_id) == "1", "a real Auth password update must produce one critical notice"
    print("Local Auth password-change notification check passed.")


if __name__ == "__main__":
    main()
