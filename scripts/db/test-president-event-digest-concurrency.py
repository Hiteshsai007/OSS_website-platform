#!/usr/bin/env python3
"""Exercise overlapping transactions against the disposable local Supabase stack only."""
import subprocess
import time
from pathlib import Path

# Fixed local container name from supabase/config.jsonc. No external DB URL or
# credentials are accepted: this test must never target a deployed database.
CONTAINER = "supabase_db_oss-website-platform"
BASE = ["docker", "exec", "-i", CONTAINER, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres"]
PRESIDENT = "ec000000-0000-0000-0000-000000000001"
FIRST = "ec000000-0000-0000-0000-000000000002"
SECOND = "ec000000-0000-0000-0000-000000000003"
EVENT = "ed000000-0000-0000-0000-000000000001"
DAY = "(clock_timestamp() at time zone 'Asia/Kolkata')::date - 1"


def run(sql):
    return subprocess.run(BASE, input=sql, text=True, capture_output=True, check=True, timeout=30).stdout.strip()


def spawn(sql, name):
    cmd = BASE.copy()
    cmd[3:3] = ["-e", f"PGAPPNAME={name}"]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    p.stdin.write(sql)
    p.stdin.close()
    p.stdin = None
    return p


def await_state(name, event_type, event):
    end = time.monotonic() + 25
    while time.monotonic() < end:
        value = run(f"select count(*) from pg_stat_activity where application_name = '{name}' and wait_event_type = '{event_type}' and wait_event = '{event}';")
        if value == "1":
            return
        time.sleep(0.15)
    raise AssertionError(f"{name} never reached {event_type}/{event}")


def finish(p):
    out, err = p.communicate(timeout=35)
    if p.returncode:
        raise AssertionError(f"subprocess failed: {err}\n{out}")
    return out.strip()


def service_sql(body):
    return "begin; set local role service_role; select set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true); " + body + " commit;"


def main():
    fixture = Path("supabase/tests/helpers/rbac-fixtures.inc").read_text()
    run(fixture + f"""
      insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
        ('{PRESIDENT}', 'digest-concurrency-president@example.test', now(), '{{}}', '{{}}', now(), now()),
        ('{FIRST}', 'digest-concurrency-first@example.test', now(), '{{}}', '{{}}', now(), now()),
        ('{SECOND}', 'digest-concurrency-second@example.test', now(), '{{}}', '{{}}', now(), now());
      insert into public.leadership_assignments (user_id, role_id) select '{PRESIDENT}', id from public.roles where key = 'president';
      select pg_temp.prepare_rbac_fixture();
      insert into public.events (id, slug, title, summary, starts_at, ends_at, status)
      values ('{EVENT}', 'digest-concurrency-test', 'Event', 'Summary', now() + interval '10 days', now() + interval '11 days', 'published');
      insert into public.event_registrations (event_id, user_id, status) values ('{EVENT}', '{FIRST}', 'registered');
      update public.president_event_digest_receipts set digest_day = {DAY} where recipient_id = '{PRESIDENT}';
    """)
    processes = []
    try:
        # This actual registration transaction queues a receipt, but does not
        # commit until after the first processor has produced its digest.
        producer = spawn(f"""
          begin;
          insert into public.event_registrations (event_id, user_id, status) values ('{EVENT}', '{SECOND}', 'registered');
          update public.president_event_digest_receipts set digest_day = {DAY}
            where recipient_id = '{PRESIDENT}' and registration_id = (select id from public.event_registrations where event_id = '{EVENT}' and user_id = '{SECOND}');
          select pg_sleep(15);
          commit;
        """, "digest_late_producer")
        processes.append(producer)
        await_state("digest_late_producer", "Timeout", "PgSleep")
        result = run(service_sql("select public.process_president_event_digests();"))
        assert result.splitlines()[-1] == "1", result
        finish(producer)
        result = run(service_sql("select public.process_president_event_digests();"))
        assert result.splitlines()[-1] == "0", result
        result = run(f"""
          select count(*) || ':' || max(registration_count) from public.president_event_digest_runs where recipient_id = '{PRESIDENT}' and digest_day = {DAY};
          select count(*) from public.notifications where user_id = '{PRESIDENT}' and title = 'Daily event registration summary' and body like '2 event registration activity%';
          select count(*) from public.president_event_digest_receipts where recipient_id = '{PRESIDENT}' and processed_at is null;
        """)
        assert result.splitlines() == ["1:2", "1", "0"], result

        # A second processor sees a pending row before the first commits, then
        # blocks on the per-recipient/day advisory lock and must not duplicate.
        run(f"insert into public.president_event_digest_receipts (recipient_id, registration_id, digest_day) values ('{PRESIDENT}', gen_random_uuid(), {DAY} - 1);")
        first = spawn(service_sql("select public.process_president_event_digests(); select pg_sleep(15);"), "digest_processor_first")
        processes.append(first)
        await_state("digest_processor_first", "Timeout", "PgSleep")
        second = spawn(service_sql("select public.process_president_event_digests();"), "digest_processor_second")
        processes.append(second)
        await_state("digest_processor_second", "Lock", "advisory")
        finish(first)
        finish(second)
        result = run(f"""
          select count(*) || ':' || max(registration_count) from public.president_event_digest_runs where recipient_id = '{PRESIDENT}' and digest_day = {DAY} - 1;
          select count(*) from public.notifications where user_id = '{PRESIDENT}' and title = 'Daily event registration summary';
          select count(*) from public.president_event_digest_receipts where recipient_id = '{PRESIDENT}' and processed_at is null;
        """)
        assert result.splitlines() == ["1:1", "2", "0"], result
        print("Digest late-commit and concurrent-processor checks passed.")
    finally:
        for process in processes:
            if process.poll() is None:
                process.kill()
                process.communicate()


if __name__ == "__main__":
    main()
