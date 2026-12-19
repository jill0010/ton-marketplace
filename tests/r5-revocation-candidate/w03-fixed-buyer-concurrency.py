#!/usr/bin/env python3
"""W03-A review-only PostgreSQL contention tests. Never run against a deployed DB."""
import os
from pathlib import Path
import select
import subprocess
import time
import uuid

BASE = "wallet_identity_test"
ROLE = "r6_fixed_buyer_reader"
SOURCE = Path(__file__).with_name("fixed-buyer-atomic-read.test.sql")
TAG = uuid.uuid4().hex[:12]
CLONE = "w03_buyer_review_" + TAG
EXPECTED = {"PGHOST": "127.0.0.1", "PGPORT": "5432", "PGDATABASE": BASE,
            "PGUSER": "postgres", "PGPASSWORD": "postgres"}
EVENT = os.environ.get("GITHUB_EVENT_NAME")
REF = os.environ.get("GITHUB_REF", "")
BRANCH = "feature/v4-consolidated"
if (os.environ.get("GITHUB_ACTIONS") != "true" or
        os.environ.get("RUNNER_OS") != "Linux" or
        not all(os.environ.get(k) == v for k, v in EXPECTED.items()) or
        not ((EVENT == "push" and REF == "refs/heads/" + BRANCH) or
             (EVENT == "pull_request" and REF.startswith("refs/pull/") and
              REF.endswith("/merge") and os.environ.get("GITHUB_BASE_REF") == BRANCH))):
    raise SystemExit("W03 requires the isolated candidate CI PostgreSQL service")
# Pass only the literal CI fixture connection, never inherited libpq overrides.
ENV = {k: os.environ[k] for k in ("PATH", "HOME") if k in os.environ}
ENV.update(EXPECTED, PGOPTIONS="-c statement_timeout=30000 -c lock_timeout=25000")
PSQL = ["psql", "-X", "-qAt", "-w", "--set", "ON_ERROR_STOP=1"]

def env(db, app="w03_" + TAG):
    return dict(ENV, PGDATABASE=db, PGAPPNAME=app)

def query(sql, db=CLONE):
    p = subprocess.run(PSQL + ["-c", sql], env=env(db),
                       text=True, capture_output=True, timeout=40, check=True)
    return p.stdout.strip()

def expect(actual, expected, label):
    if actual != expected:
        raise AssertionError(f"{label}: expected {expected!r}, got {actual!r}")

def run_script(sql, db):
    subprocess.run(PSQL + ["-f", "-"], input=sql, text=True, env=env(db),
                   cwd=SOURCE.parent, timeout=60, check=True)

def actor(n):
    return f"'fd000000-0000-4000-8000-00000000000{n}'"

A, S, W, C, I, O = [actor(n) for n in (1, 3, 5, 6, 7, 8)]
SESSION = "auth.sessions"
PROOF = "private.wallet_identity_sessions"
ORDER = "public.marketplace_v3_mainnet_orders"
RECEIPT = "public.marketplace_v3_mainnet_receipts"
WA = "'0:" + "f"*63 + "1'"
M = "'0:" + "f"*63 + "2'"

def observation(revision, deadline):
    return (f"select r6_fixed_buyer_review.observe({A},{S},'aal1',"
            f"'{deadline}',{W},{WA},'{revision}','9999-12-31 23:59:59+00',"
            f"{C},{M},9007199254740993,{I},{O});")

def as_service(sql):
    return query("set role service_role; " + sql)

def send(proc, line):
    proc.stdin.write(line + "\n")
    proc.stdin.flush()

def receive(proc):
    if not select.select([proc.stdout], [], [], 12)[0]:
        raise AssertionError("holder did not acknowledge")
    value = proc.stdout.readline().strip()
    if not value:
        raise AssertionError("holder terminated before acknowledgement")
    return value

def stop(proc):
    if proc.poll() is None:
        proc.kill()
    proc.communicate(timeout=5)

def race(label, held, waiting, expected_held, expected_waiting, before_release=None):
    """Require an actual PostgreSQL blocker edge, not a timing-only guess."""
    holder_app, waiter_app = "w03_hold_" + TAG, "w03_wait_" + TAG
    holder = subprocess.Popen(PSQL, env=env(CLONE, holder_app),
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              text=True, bufsize=1)
    waiter = None
    try:
        send(holder, "begin; " + held)
        expect(receive(holder), expected_held, label + " holder")
        waiter = subprocess.Popen(PSQL + ["-c", waiting], env=env(CLONE, waiter_app),
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        end = time.monotonic() + 10
        while time.monotonic() < end:
            if waiter.poll() is not None:
                raise AssertionError(f"{label}: waiter completed before blocking: {waiter.communicate()}")
            blocked = query(
                "select exists(select 1 from pg_stat_activity w join pg_stat_activity h "
                "on h.pid=any(pg_blocking_pids(w.pid)) "
                f"where w.application_name='{waiter_app}' and h.application_name='{holder_app}' "
                "and w.datname=current_database() and h.datname=current_database());")
            if blocked == "t":
                break
            time.sleep(0.05)
        else:
            raise AssertionError(label + ": no actual blocker edge")
        if before_release:
            before_release()
        send(holder, "commit; select 'released';")
        expect(receive(holder), "released", label + " release")
        out, err = waiter.communicate(timeout=35)
        if waiter.returncode:
            raise AssertionError(f"{label}: waiter failed: {err}")
        expect(out.strip(), expected_waiting, label + " waiter")
        print("PASS", label, flush=True)
    finally:
        if waiter is not None:
            stop(waiter)
        stop(holder)

def main():
    expect(query("select current_database() || ':' || current_user;", BASE),
           BASE + ":postgres", "base guard")
    expect(query(f"select exists(select 1 from pg_roles where rolname='{ROLE}');", "postgres"),
           "f", "review role must not exist")
    # Run the original E blob unmodified, in its own rollback-only transaction.
    subprocess.run(PSQL + ["-f", str(SOURCE.resolve())], env=env(BASE), timeout=90, check=True)
    expect(query(f"select exists(select 1 from pg_roles where rolname='{ROLE}');", "postgres"),
           "f", "historical rollback must remove role")
    query(f"create database {CLONE} template {BASE};", "postgres")
    try:
        # Reuse the audited candidate definition and synthetic fixture verbatim.
        # Only swap the disposable DB guard and commit the fixture in the CLONE.
        raw = SOURCE.read_text(encoding="utf-8")
        prefix, tail = raw.split(" if has_function_privilege('anon',sig,'EXECUTE')", 1)
        assert tail and prefix.count("current_database()<>'wallet_identity_test'") == 1
        setup = prefix.replace("current_database()<>'wallet_identity_test'",
                               f"current_database()<>'{CLONE}'")
        run_script(setup + "\nend $test$;\ncommit;\n", CLONE)
        revision = query(f"select proof_verified_at from {PROOF} where auth_user_id={A};")
        deadline = query(f"select not_after from {SESSION} where id={S};")
        observe = observation(revision, deadline)
        read = "set role service_role; " + observe
        expect(as_service(observe), "t", "initial exact observation")

        # Revoke/reproof/changed tuple wins when its transaction holds the row first.
        race("logout first", f"delete from {SESSION} where id={S}; select 'held';",
             read, "held", "f")
        query(f"insert into {SESSION} values({S},{A},'aal1','{deadline}');")
        race("same-expiry reproof first",
             f"update {PROOF} set proof_verified_at=proof_verified_at+interval '1 microsecond' "
             f"where auth_user_id={A}; select 'held';", read, "held", "f")
        query(f"update {PROOF} set proof_verified_at='{revision}' where auth_user_id={A};")
        race("order tuple changes first",
             f"update {ORDER} set price_nano=price_nano+1 where id={O}; select 'held';",
             read, "held", "f")
        query(f"update {ORDER} set price_nano=1000000000 where id={O};")

        # Deadline must be live when the waiter is blocked, expired before release.
        expires = query("select clock_timestamp()+interval '8 seconds';")
        def expire():
            expect(query(f"select clock_timestamp()<'{expires}'::timestamptz;"), "t",
                   "token live while blocked")
            end = time.monotonic() + 12
            while time.monotonic() < end:
                if query(f"select clock_timestamp()>='{expires}'::timestamptz;") == "t":
                    return
                time.sleep(0.1)
            raise AssertionError("DB clock did not cross deadline")
        race("token expires during order wait",
             f"select 'held' from {ORDER} where id={O} for update;",
             "set role service_role; " + observation(revision, expires),
             "held", "f", expire)

        # Reverse order: current read keeps the native and order locks until commit.
        race("read first blocks native logout", "set local role service_role; " + observe,
             f"delete from {SESSION} where id={S} returning true;", "t", "t")
        expect(as_service(observe), "f", "post-logout read")
        query(f"insert into {SESSION} values({S},{A},'aal1','{deadline}');")
        race("read first blocks new receipt FK", "set local role service_role; " + observe,
             f"insert into {RECEIPT}(order_id,evidence_kind,account_raw,tx_hash,message_hash,lt,tx_success) "
             f"values({O},'payment_inbound',{M},repeat('e',64),repeat('d',64),2,true) returning true;",
             "t", "t")
        expect(query(f"select count(*) from {RECEIPT} where order_id={O};"), "2", "receipts")
        expect(query(f"select payment_state from {ORDER} where id={O};"), "unverified", "no finality")
        expect(as_service(observe), "t", "read is not finality")
        print("PASS W03-A review races; no runtime wiring or payment authority", flush=True)
    finally:
        # Only this job's uniquely named disposable DB and previously absent test role.
        query(f"drop database {CLONE} with (force);", "postgres")
        query(f"drop role if exists {ROLE};", "postgres")

if __name__ == "__main__":
    main()
