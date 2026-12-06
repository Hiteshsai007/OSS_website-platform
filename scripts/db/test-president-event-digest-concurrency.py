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


def await_state(name, event_type, event=None):
    end = time.monotonic() + 25
    while time.monotonic() < end:
        event_filter = f" and wait_event = '{event}'" if event else ""
        value = run(f"select count(*) from pg_stat_activity where application_name = '{name}' and wait_event_type = '{event_type}'{event_filter};")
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
      update public.president_event_digest_settings set collection_enabled = true where singleton;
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

        # Test both orderings of profile deletion vs registration. The profile
        # lock lets earlier registrations finish before cleanup and makes later
        # registrations recheck status after waiting for deletion to commit.
        users = [f"ec100000-0000-0000-0000-{i:012d}" for i in range(1, 5)]
        events = [f"ed100000-0000-0000-0000-{i:012d}" for i in range(1, 5)]
        for index, (user, event) in enumerate(zip(users, events), 1):
            run(f"""
              insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
              values ('{user}', 'digest-cleanup-{index}@example.test', now(), '{{}}', '{{}}', now(), now());
              insert into public.events (id, slug, title, summary, starts_at, ends_at, status)
              values ('{event}', 'digest-cleanup-{index}', 'Event', 'Summary', now() + interval '10 days', now() + interval '11 days', 'published');
            """)
        def registration(user, event):
            return f"insert into public.event_registrations (event_id, user_id, status) values ('{event}', '{user}', 'registered');"

        # Deletion first: registration waits, sees the committed deleted status,
        # and must not create either a receipt or a personal confirmation.
        deleting = spawn(f"begin; update public.profiles set account_status = 'deleted' where id = '{users[0]}'; delete from public.notifications where user_id = '{users[0]}'; select pg_sleep(15); commit;", "digest_delete_first")
        processes.append(deleting)
        await_state("digest_delete_first", "Timeout", "PgSleep")
        registering = spawn(f"""
          begin;
          set local role authenticated;
          select set_config('request.jwt.claims', '{{"sub":"{users[0]}","role":"authenticated","aal":"aal1"}}', true);
          do $$ begin
            begin
              perform public.register_for_event('{events[0]}');
              raise exception 'deleted account registration unexpectedly succeeded';
            exception when insufficient_privilege then null;
            end;
          end $$;
          commit;
        """, "digest_register_after_delete")
        processes.append(registering)
        await_state("digest_register_after_delete", "Lock")
        finish(deleting)
        finish(registering)
        assert run(f"select count(*) from public.event_registrations where user_id = '{users[0]}';") == "0"
        # Also simulate a privileged/direct insertion after deletion: triggers
        # independently refuse both notification types for an inactive profile.
        run(registration(users[0], events[0]))
        result = run(f"""
          select count(*) from public.president_event_digest_receipts where registration_id in (select id from public.event_registrations where user_id = '{users[0]}');
          select count(*) from public.notifications where user_id = '{users[0]}' and title = 'Event registration received';
        """)
        assert result.splitlines() == ["0", "0"], result

        # Registration first: deletion waits for the profile share lock, then
        # its cleanup removes the already-committed receipt.
        registering = spawn("begin; " + registration(users[1], events[1]) + " select pg_sleep(15); commit;", "digest_register_first")
        processes.append(registering)
        await_state("digest_register_first", "Timeout", "PgSleep")
        deleting = spawn(f"begin; update public.profiles set account_status = 'deleted' where id = '{users[1]}'; delete from public.notifications where user_id = '{users[1]}'; commit;", "digest_delete_after_register")
        processes.append(deleting)
        await_state("digest_delete_after_register", "Lock")
        finish(registering)
        finish(deleting)
        result = run(f"select count(*) from public.president_event_digest_receipts where registration_id in (select id from public.event_registrations where user_id = '{users[1]}');")
        assert result == "0", result

        # Disabling waits for in-flight enqueue and then purges the queue.
        registering = spawn("begin; " + registration(users[3], events[3]) + " select pg_sleep(15); commit;", "digest_register_before_disable")
        processes.append(registering)
        await_state("digest_register_before_disable", "Timeout", "PgSleep")
        disabling = spawn("begin; update public.president_event_digest_settings set collection_enabled = false where singleton; commit;", "digest_disable")
        processes.append(disabling)
        await_state("digest_disable", "Lock")
        finish(registering)
        finish(disabling)
        assert run("select count(*) from public.president_event_digest_receipts;") == "0"
        run("update public.president_event_digest_settings set collection_enabled = true where singleton;")

        # Deleting a President concurrently must also prevent a late receipt to
        # that recipient. The registrant remains active and gets their own notice.
        deleting = spawn(f"begin; update public.profiles set account_status = 'deleted' where id = '{PRESIDENT}'; select pg_sleep(15); commit;", "digest_recipient_delete")
        processes.append(deleting)
        await_state("digest_recipient_delete", "Timeout", "PgSleep")
        registering = spawn("begin; " + registration(users[2], events[2]) + " commit;", "digest_recipient_register")
        processes.append(registering)
        await_state("digest_recipient_register", "Lock")
        finish(deleting)
        finish(registering)
        result = run(f"""
          select count(*) from public.president_event_digest_receipts where recipient_id = '{PRESIDENT}';
          select count(*) from public.notifications where user_id = '{users[2]}' and title = 'Event registration received';
        """)
        assert result.splitlines() == ["0", "1"], result
        print("Digest deletion and disable race checks passed.")
    finally:
        for process in processes:
            if process.poll() is None:
                process.kill()
                process.communicate()


if __name__ == "__main__":
    main()
