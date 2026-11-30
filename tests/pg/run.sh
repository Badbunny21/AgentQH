#!/usr/bin/env bash
# Isolated PostgreSQL battery for AgentHQ.
#
# This script ignores inherited database settings and starts a disposable
# cluster on 127.0.0.1. It never connects to a host that was supplied in the
# environment, and it never drops a database it did not create. Cleanup removes
# only that temporary cluster.
#
#   tests/pg/run.sh
#   tests/pg/run.sh --self-test
#   tests/pg/run.sh --probe-merge
#
# A remote PGHOST, PGHOSTADDR, or DATABASE_URL is rejected before any client
# is started. PGDATABASE is ignored. --self-test passes only when migrations
# finished and the only failed assertion is negative_control_intentional_failure.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
MIGRATIONS_DIR="${AGENTHQ_PG_MIGRATIONS_DIR:-$ROOT/supabase/migrations}"
MODE="${1:-}"

say() { printf '%s\n' "$*"; }
fail() { say "FAIL: $*" >&2; exit 1; }

reject_remote_targets() {
  python3 - "${PGHOST-}" "${PGHOSTADDR-}" "${DATABASE_URL-}" <<'PY'
import sys
from urllib.parse import urlparse
host, addr, url = (sys.argv[1:] + ["", "", ""])[:3]
local = {"", "localhost", "127.0.0.1", "::1"}

def remote(value):
    value = (value or "").strip()
    if not value or value in local or value.startswith("/") or value.startswith("."):
        return False
    return True

bad = []
if remote(host):
    bad.append("PGHOST")
if remote(addr):
    bad.append("PGHOSTADDR")
if url:
    target = urlparse(url).hostname or ""
    if target and target not in {"localhost", "127.0.0.1", "::1"}:
        bad.append("DATABASE_URL")
if bad:
    print("refusing remote database target (" + ", ".join(bad) + ") before any connection")
    sys.exit(1)
PY
}

if ! reject_remote_targets; then
  exit 1
fi

if [ -n "${PGDATABASE:-}" ]; then
  say "ignoring inherited PGDATABASE; this run creates its own database"
fi
if [ -n "${DATABASE_URL-}${PGHOST-}${PGHOSTADDR-}${PGPORT-}${PGUSER-}" ]; then
  say "ignoring inherited database connection settings"
fi

unset PGHOST PGHOSTADDR PGPORT PGUSER PGDATABASE PGPASSWORD PGSERVICE PGSERVICEFILE PGOPTIONS DATABASE_URL PGSSLMODE PGREQUIRESSL PGCHANNELBINDING PGSERVICEFILE

if [ ! -d "$MIGRATIONS_DIR" ]; then
  fail "migrations directory is missing"
fi
case "$MIGRATIONS_DIR" in
  *://*) fail "migrations directory must be a local path" ;;
esac

find_bin() {
  local name="$1"
  if [ -n "${PG_BIN_DIR:-}" ] && [ -x "${PG_BIN_DIR}/$name" ]; then
    printf '%s\n' "${PG_BIN_DIR}/$name"
    return
  fi
  local candidate
  for candidate in /opt/homebrew/opt/postgresql@16/bin /usr/lib/postgresql/16/bin /usr/local/opt/postgresql@16/bin; do
    if [ -x "$candidate/$name" ]; then
      printf '%s\n' "$candidate/$name"
      return
    fi
  done
  command -v "$name" 2>/dev/null || true
}

INITDB="$(find_bin initdb)"
POSTGRES="$(find_bin postgres)"
PSQL_BIN="$(find_bin psql)"
[ -n "$INITDB" ] && [ -x "$INITDB" ] || fail "initdb was not found; the battery needs a local PostgreSQL install"
[ -n "$POSTGRES" ] && [ -x "$POSTGRES" ] || fail "postgres was not found"
[ -n "$PSQL_BIN" ] && [ -x "$PSQL_BIN" ] || fail "psql was not found"

WORKDIR="$(mktemp -d "${TMPDIR:-/tmp}/agenthq-pg.XXXXXX")"
PGDATA="$WORKDIR/data"
PGLOG="$WORKDIR/postgres.log"
DB=""
PORT=""
PG_CTL="$(find_bin pg_ctl)"
stop_cluster() {
  if [ -n "$PG_CTL" ] && [ -x "$PG_CTL" ] && [ -d "$PGDATA" ]; then
    "$PG_CTL" -D "$PGDATA" -m fast stop >/dev/null 2>&1 || true
  elif [ -f "$PGDATA/postmaster.pid" ]; then
    kill "$(head -1 "$PGDATA/postmaster.pid")" >/dev/null 2>&1 || true
  fi
}
cleanup() {
  stop_cluster
  if [ -n "${WORKDIR:-}" ] && [ -d "$WORKDIR" ]; then
    rm -rf "$WORKDIR"
  fi
}
trap cleanup EXIT

# macOS postmaster aborts with "became multithreaded" unless LC_ALL is a real locale.
export LC_ALL=C
"$INITDB" -D "$PGDATA" --username=agenthq_test --auth=trust --no-sync --encoding=UTF8 --locale=C >"$WORKDIR/initdb.log" 2>&1 \
  || { tail -n 20 "$WORKDIR/initdb.log" >&2 || true; fail "initdb failed"; }

PORT="$(python3 - <<'PY'
import socket
s = socket.socket()
s.bind(("127.0.0.1", 0))
print(s.getsockname()[1])
s.close()
PY
)"
"$POSTGRES" -D "$PGDATA" -h 127.0.0.1 -p "$PORT" -c listen_addresses=127.0.0.1 -c unix_socket_directories="$WORKDIR" \
  >"$PGLOG" 2>&1 &
POSTMASTER_PID=$!

ready=0
for _ in $(seq 1 50); do
  if "$PSQL_BIN" -h 127.0.0.1 -p "$PORT" -U agenthq_test -d postgres -X -q -c 'select 1' >/dev/null 2>&1; then
    ready=1
    break
  fi
  if ! kill -0 "$POSTMASTER_PID" >/dev/null 2>&1; then
    break
  fi
  sleep 0.2
done
[ "$ready" = 1 ] || { tail -n 20 "$PGLOG" >&2 || true; fail "disposable PostgreSQL did not start on 127.0.0.1:$PORT"; }

DB="agenthq_pg_test_$(python3 -c 'import secrets; print(secrets.token_hex(8))')"
if ! printf '%s' "$DB" | grep -Eq '^agenthq_pg_test_[a-z0-9_]+$'; then
  fail "refusing generated database name"
fi
"$PSQL_BIN" -h 127.0.0.1 -p "$PORT" -U agenthq_test -d postgres -X -v ON_ERROR_STOP=1 -q \
  -c "create database \"$DB\"" >/dev/null || fail "could not create the disposable database"

PSQL=("$PSQL_BIN" -h 127.0.0.1 -p "$PORT" -U agenthq_test -X -q -v ON_ERROR_STOP=1)

distinct_names() {
  python3 - "$@" <<'PY'
import re, sys
names = []
for path in sys.argv[1:]:
    text = open(path, encoding="utf8").read()
    names += re.findall(r"isolation_(?:ok|denied)\(\s*'([^']+)'", text)
print(len(set(names)))
PY
}

apply_file() {
  local label="$1" file="$2"
  if ! "${PSQL[@]}" -d "$DB" -f "$file" >"$WORKDIR/step.log" 2>&1; then
    say "  stopped at: $label"
    say "  $(tail -n 5 "$WORKDIR/step.log" | tr '\n' ' ')"
    return 1
  fi
  return 0
}

require_signature() {
  local name="$1" args="$2" found
  found="$("${PSQL[@]}" -d "$DB" -At -c "select pg_catalog.pg_get_function_identity_arguments(p.oid) from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = '$name'")"
  if ! printf '%s\n' "$found" | grep -Fxq "$args"; then
    say "  required signature public.${name}(${args}) is missing"
    say "  found: ${found:-none}"
    return 1
  fi
}

if [ "$MODE" = "--probe-merge" ]; then
  apply_file "bootstrap" "$ROOT/tests/pg/bootstrap.sql" || fail "probe bootstrap failed"
  "${PSQL[@]}" -d "$DB" <<'SQL' || fail "assertion merge let a later pass hide an earlier failure"
create table if not exists public.isolation_results (
  name text primary key,
  ok boolean not null,
  detail text not null default ''
);
create or replace function public.isolation_ok(check_name text, pass boolean, detail text default '')
returns void language plpgsql as $fn$
begin
  insert into public.isolation_results (name, ok, detail)
  values (check_name, pass, coalesce(detail, ''))
  on conflict (name) do update
  set ok = public.isolation_results.ok and excluded.ok,
      detail = case when not public.isolation_results.ok then public.isolation_results.detail else excluded.detail end;
end;
$fn$;
select public.isolation_ok('hidden_earlier_failure', false, 'earlier failure');
select public.isolation_ok('hidden_earlier_failure', true, 'later pass hides it');
do $$
declare row public.isolation_results%rowtype;
begin
  select * into row from public.isolation_results where name = 'hidden_earlier_failure';
  if row.ok is distinct from false or row.detail is distinct from 'earlier failure' then
    raise exception 'merge hid the earlier failure (ok=%, detail=%)', row.ok, row.detail;
  end if;
end $$;
SQL
  say "PASS: a later assertion did not hide the earlier failure"
  exit 0
fi

run_battery() {
  local extra="${1:-}" status=0
  say "isolated cluster: 127.0.0.1:$PORT database $DB"
  apply_file "tests/pg/bootstrap.sql" "$ROOT/tests/pg/bootstrap.sql" || return 2
  local migration
  local count=0
  for migration in "$MIGRATIONS_DIR"/*.sql; do
    count=$((count + 1))
    if ! apply_file "migration $(basename "$migration")" "$migration"; then
      say "  migration failed: $(basename "$migration")"
      say "negative control did not run"
      return 2
    fi
  done
  say "  migrations applied: $count"

  require_signature claim_pending_commands "p_agent_id uuid, p_limit integer, p_lease_until timestamp with time zone" || return 2
  require_signature agent_belongs_to_org "p_agent_id uuid, p_org uuid" || return 2
  require_signature request_early_access "p_email text, p_company text, p_use_case text" || return 2
  require_signature submit_agent_report "p_agent_id uuid, p_command_id uuid, p_kind text, p_lease_hash text, p_client_key text, p_message text, p_progress integer, p_step jsonb, p_source text, p_failure_class text, p_occurred_at timestamp with time zone, p_lease_until timestamp with time zone, p_external_run_id text, p_runtime text, p_phase text" || return 2

  apply_file "tests/pg/grants.sql" "$ROOT/tests/pg/grants.sql" || { say "negative control did not run"; return 2; }
  apply_file "tests/pg/assertions.sql" "$ROOT/tests/pg/assertions.sql" || { say "negative control did not run"; return 2; }
  apply_file "tests/pg/regression-extra.sql" "$ROOT/tests/pg/regression-extra.sql" || { say "negative control did not run"; return 2; }
  apply_file "tests/pg/execution-ownership.sql" "$ROOT/tests/pg/execution-ownership.sql" || { say "negative control did not run"; return 2; }
  if [ -n "$extra" ]; then
    apply_file "$extra" "$extra" || { say "negative control did not run"; return 2; }
  fi

  local files=("$ROOT/tests/pg/assertions.sql" "$ROOT/tests/pg/regression-extra.sql" "$ROOT/tests/pg/execution-ownership.sql")
  if [ -n "$extra" ]; then files+=("$extra"); fi
  local expected totals recorded passed failed
  expected="$(distinct_names "${files[@]}")"
  totals="$("${PSQL[@]}" -d "$DB" -At -c "select count(*) || ' ' || count(*) filter (where ok) || ' ' || count(*) filter (where not ok) from public.isolation_results")" || {
    say "negative control did not run"
    return 2
  }
  recorded="${totals%% *}"
  local rest="${totals#* }"
  passed="${rest%% *}"
  failed="${rest#* }"
  say "  assertions: ${passed} passed, ${failed} failed, ${recorded} recorded (distinct checks in SQL: ${expected})"
  if [ "$((passed + failed))" -ne "$recorded" ]; then
    say "  FAIL: passed (${passed}) plus failed (${failed}) is not the recorded total (${recorded})"
    return 1
  fi
  if [ "$recorded" != "$expected" ]; then
    say "  FAIL: ${expected} distinct assertion names in SQL but ${recorded} results recorded"
    return 1
  fi
  if [ "$failed" != "0" ]; then
    "${PSQL[@]}" -d "$DB" -At -c "select '  FAILED ' || name || ' -- ' || detail from public.isolation_results where not ok order by name"
    return 1
  fi
  if [ -z "$extra" ]; then
    if ! AGENTHQ_TEST_HOST=127.0.0.1 AGENTHQ_TEST_PORT="$PORT" AGENTHQ_TEST_USER=agenthq_test AGENTHQ_TEST_DB="$DB" AGENTHQ_TEST_PSQL="$PSQL_BIN" \
      bash "$ROOT/tests/pg/concurrency.sh"; then
      say "  execution-ownership concurrency test failed"
      return 1
    fi
  fi
  return 0
}

if [ "$MODE" = "--self-test" ]; then
  say "Negative control: one deliberate assertion failure must be the only failure."
  set +e
  run_battery "$ROOT/tests/pg/negative-control.sql"
  code=$?
  set -e
  if [ "$code" -eq 2 ]; then
    say "negative control did not run"
    exit 1
  fi
  if [ "$code" -eq 0 ]; then
    fail "negative control reported success while a deliberate failure was included"
  fi
  names="$("${PSQL[@]}" -d "$DB" -At -c "select name from public.isolation_results where not ok order by name")" || {
    say "negative control did not run"
    exit 1
  }
  if [ "$names" != "negative_control_intentional_failure" ]; then
    say "negative control did not observe only the deliberate failure"
    say "failed assertions:"
    say "$names"
    exit 1
  fi
  say "Negative control passed: the only failure was negative_control_intentional_failure."
  exit 0
fi

if [ -n "$MODE" ]; then
  fail "unknown mode $MODE"
fi

set +e
run_battery
code=$?
set -e
if [ "$code" -eq 0 ]; then
  say "PASS: all PostgreSQL isolation checks passed."
  exit 0
fi
say "FAIL: PostgreSQL isolation battery failed." >&2
exit 1
