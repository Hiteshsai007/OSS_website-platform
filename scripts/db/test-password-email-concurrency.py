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
        ready = run(service_sql(f"select result from public.begin_password_security_email_attempt('{job}', '{new_token}', repeat('a', 64));"))
        assert ready.splitlines()[-1] == "ready", ready
        good = run(service_sql(f"select public.finish_password_security_email('{job}', '{new_token}', true, null);"))
        assert good.splitlines()[-1] == "t", good
        # A disable cannot commit until an enqueue that already saw enabled has
        # committed; it then preserves the queued row for later recovery.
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
        assert run("select count(*) from public.password_security_email_outbox;") == "2"
        # Both orderings of password event vs profile anonymization. The
        # in-app and email triggers share a lock with deletion cleanup.
        users = ["f8100000-0000-0000-0000-000000000002", "f8100000-0000-0000-0000-000000000003"]
        event_ids = ["f9100000-0000-0000-0000-000000000003", "f9100000-0000-0000-0000-000000000004"]
        run(f"""
          update public.password_security_email_settings set collection_enabled = true where singleton;
          insert into auth.users(id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
          values ('{users[0]}', 'password-delete-first@example.test', now(), '{{}}', '{{}}', now(), now()),
                 ('{users[1]}', 'password-event-first@example.test', now(), '{{}}', '{{}}', now(), now());
        """)
        def audit(user, event):
            return f"insert into auth.audit_log_entries(id, payload, created_at, ip_address) values ('{event}', '{{\"action\":\"user_updated_password\",\"actor_id\":\"{user}\"}}', now(), '');"
        def deletion(user):
            return f"update public.profiles set account_status = 'deleted' where id = '{user}'; delete from public.notifications where user_id = '{user}';"
        deleting = spawn("begin; " + deletion(users[0]) + " select pg_sleep(15); commit;", "password_delete_first")
        processes.append(deleting)
        await_state("password_delete_first", "Timeout", "PgSleep")
        producer = spawn("begin; " + audit(users[0], event_ids[0]) + " commit;", "password_event_after_delete")
        processes.append(producer)
        await_state("password_event_after_delete", "Lock")
        finish(deleting)
        finish(producer)
        producer = spawn("begin; " + audit(users[1], event_ids[1]) + " select pg_sleep(15); commit;", "password_event_first")
        processes.append(producer)
        await_state("password_event_first", "Timeout", "PgSleep")
        deleting = spawn("begin; " + deletion(users[1]) + " commit;", "password_delete_after_event")
        processes.append(deleting)
        await_state("password_delete_after_event", "Lock")
        finish(producer)
        finish(deleting)
        result = run(f"""
          select count(*) from public.password_security_email_outbox where user_id in ('{users[0]}','{users[1]}');
          select count(*) from public.notifications where user_id in ('{users[0]}','{users[1]}');
        """)
        assert result.splitlines() == ["0", "0"], result
        # Exercise actual hard Auth deletion in both orders as well. Its
        # cascades and before-delete cleanup differ from profile anonymization.
        hard_users = ["f8100000-0000-0000-0000-000000000004", "f8100000-0000-0000-0000-000000000005"]
        hard_events = ["f9100000-0000-0000-0000-000000000005", "f9100000-0000-0000-0000-000000000006"]
        run(f"""
          insert into auth.users(id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
          values ('{hard_users[0]}', 'password-hard-delete-first@example.test', now(), '{{}}', '{{}}', now(), now()),
                 ('{hard_users[1]}', 'password-hard-event-first@example.test', now(), '{{}}', '{{}}', now(), now());
        """)
        deleting = spawn(f"begin; delete from auth.users where id = '{hard_users[0]}'; select pg_sleep(15); commit;", "password_hard_delete_first")
        processes.append(deleting)
        await_state("password_hard_delete_first", "Timeout", "PgSleep")
        producer = spawn("begin; " + audit(hard_users[0], hard_events[0]) + " commit;", "password_event_after_hard_delete")
        processes.append(producer)
        await_state("password_event_after_hard_delete", "Lock")
        finish(deleting)
        finish(producer)
        producer = spawn("begin; " + audit(hard_users[1], hard_events[1]) + " select pg_sleep(15); commit;", "password_event_before_hard_delete")
        processes.append(producer)
        await_state("password_event_before_hard_delete", "Timeout", "PgSleep")
        deleting = spawn(f"begin; delete from auth.users where id = '{hard_users[1]}'; commit;", "password_hard_delete_after_event")
        processes.append(deleting)
        await_state("password_hard_delete_after_event", "Lock")
        finish(producer)
        finish(deleting)
        result = run(f"""
          select count(*) from public.password_security_email_outbox where user_id in ('{hard_users[0]}','{hard_users[1]}');
          select count(*) from public.notifications where user_id in ('{hard_users[0]}','{hard_users[1]}');
        """)
        assert result.splitlines() == ["0", "0"], result
        # Real deletion RPC vs Auth's user-row-first password transaction.
        # Exercise both orderings with collection on and off: the in-app audit
        # trigger locks profiles regardless of the email setting.
        admin = "f8100000-0000-0000-0000-000000000010"
        race_users = [f"f8100000-0000-0000-0001-{i:012d}" for i in range(1, 5)]
        race_requests = [f"f8200000-0000-0000-0001-{i:012d}" for i in range(1, 5)]
        race_events = [f"f9100000-0000-0000-0001-{i:012d}" for i in range(1, 5)]
        fixture = Path("supabase/tests/helpers/rbac-fixtures.inc").read_text()
        run(fixture + f"""
          insert into auth.users(id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
          values ('{admin}', 'password-race-admin@example.test', now(), '{{}}', '{{}}', now(), now());
          insert into public.leadership_assignments(user_id, role_id) select '{admin}', id from public.roles where key = 'president';
          select pg_temp.prepare_rbac_fixture();
        """)
        for i, (user, req, event) in enumerate(zip(race_users, race_requests, race_events)):
            run(f"""
              update public.password_security_email_settings set collection_enabled = {'true' if i < 2 else 'false'} where singleton;
              insert into auth.users(id, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
              values ('{user}', 'password-delete-race-{i}@example.test', now(), '{{}}', '{{}}', now(), now());
              insert into public.account_deletion_requests(id, user_id) values ('{req}', '{user}');
            """)
            password_update = f"update auth.users set updated_at = clock_timestamp() where id = '{user}'; " + audit(user, event)
            delete_rpc = f"set local role authenticated; select set_config('request.jwt.claims', '{{\"sub\":\"{admin}\",\"session_id\":\"{admin}\",\"role\":\"authenticated\",\"aal\":\"aal2\"}}', true); select public.process_account_deletion_request('{req}', 'complete');"
            if i % 2 == 0:
                first = spawn(f"begin; update auth.users set updated_at = clock_timestamp() where id = '{user}'; select pg_sleep(5); " + audit(user, event) + " commit;", f"auth_first_{i}")
                processes.append(first)
                await_state(f"auth_first_{i}", "Timeout", "PgSleep")
                second = spawn("begin; " + delete_rpc + " commit;", f"delete_after_auth_{i}")
                processes.append(second)
                await_state(f"delete_after_auth_{i}", "Lock")
            else:
                first = spawn("begin; " + delete_rpc + " select pg_sleep(5); commit;", f"delete_first_{i}")
                processes.append(first)
                await_state(f"delete_first_{i}", "Timeout", "PgSleep")
                second = spawn("begin; " + password_update + " commit;", f"auth_after_delete_{i}")
                processes.append(second)
                await_state(f"auth_after_delete_{i}", "Lock")
            finish(first)
            finish(second)
            result = run(f"select (select account_status from public.profiles where id = '{user}') || ':' || (select count(*) from public.notifications where user_id = '{user}') || ':' || (select count(*) from public.password_security_email_outbox where user_id = '{user}');")
            assert result == "deleted:0:0", result
        print("Actual deletion RPC and Auth row-lock ordering checks passed.")
        print("Password email claims, lease expiry, disable and soft/hard deletion races passed.")
    finally:
        for process in processes:
            if process.poll() is None:
                process.kill()
                process.wait(timeout=5)


if __name__ == "__main__":
    main()
