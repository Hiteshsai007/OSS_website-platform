#!/usr/bin/env python3
"""Exercise outbox claims and disable races on the disposable Supabase stack."""
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("db_helpers", Path(__file__).with_name("test-president-event-digest-concurrency.py"))
helpers = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helpers)
run, spawn, await_state, finish, service_sql = helpers.run, helpers.spawn, helpers.await_state, helpers.finish, helpers.service_sql
USER = "f8100000-0000-0000-0000-000000000001"
EVENT1 = "f9100000-0000-0000-0000-000000000001"
EVENT2 = "f9100000-0000-0000-0000-000000000002"


def main():
    run(f"""
      update public.password_security_email_settings set collection_enabled = true where singleton;
      insert into auth.users(id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
      values ('{USER}', 'password-outbox-concurrency@example.test', now(), '{{}}', '{{}}', now(), now());
      insert into auth.audit_log_entries(id, payload, created_at, ip_address)
      values ('{EVENT1}', '{{"action":"user_updated_password","actor_id":"{USER}"}}', now(), '');
    """)
    processes = []
    try:
        first = spawn(service_sql("select count(*) from public.claim_password_security_emails(); select pg_sleep(15);"), "password_email_first_claim")
        processes.append(first)
        await_state("password_email_first_claim", "Timeout", "PgSleep")
        other = run(service_sql("select count(*) from public.claim_password_security_emails();"))
        assert other.splitlines()[-1] == "0", other
        finish(first)
        before = run("select id || ':' || lease_token from public.password_security_email_outbox;")
        job, old_token = before.split(":")
        run("update public.password_security_email_outbox set lease_until = clock_timestamp() - interval '1 second';")
        result = run(service_sql("select count(*) from public.claim_password_security_emails();"))
        assert result.splitlines()[-1] == "1", result
        new_token = run("select lease_token from public.password_security_email_outbox;")
        assert old_token != new_token
        stale = run(service_sql(f"select public.finish_password_security_email('{job}', '{old_token}', true, null);"))
        assert stale.splitlines()[-1] == "f", stale
        good = run(service_sql(f"select public.finish_password_security_email('{job}', '{new_token}', true, null);"))
        assert good.splitlines()[-1] == "t", good
        # A disable cannot commit until an enqueue that already saw enabled has
        # committed; it then purges that queued row.
        producer = spawn(f"""
          begin; insert into auth.audit_log_entries(id, payload, created_at, ip_address)
          values ('{EVENT2}', '{{"action":"user_updated_password","actor_id":"{USER}"}}', now(), '');
          select pg_sleep(15); commit;
        """, "password_email_producer")
        processes.append(producer)
        await_state("password_email_producer", "Timeout", "PgSleep")
        disable = spawn("begin; update public.password_security_email_settings set collection_enabled = false where singleton; commit;", "password_email_disable")
        processes.append(disable)
        await_state("password_email_disable", "Lock")
        finish(producer)
        finish(disable)
        assert run("select count(*) from public.password_security_email_outbox;") == "0"
        print("Password email claim, lease expiry and disable races passed.")
    finally:
        for process in processes:
            if process.poll() is None:
                process.kill()
                process.wait(timeout=5)


if __name__ == "__main__":
    main()
