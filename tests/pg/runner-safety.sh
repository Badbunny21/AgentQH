#!/usr/bin/env bash
# Regression checks for the PostgreSQL runner. Destructive cases use a cluster
# this script creates, or they refuse a target before any client starts.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
RUNNER="$ROOT/tests/pg/run.sh"
fail() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }
say() { printf '%s\n' "$*"; }

chmod +x "$RUNNER" "$ROOT/tests/pg/concurrency.sh"

# Remote target: a sentinel binary must not be executed.
SENTINEL="$(mktemp -d)"
cat >"$SENTINEL/psql" <<'EOF'
#!/bin/sh
echo invoked >"$SENTINEL_MARK"
exit 99
EOF
cp "$SENTINEL/psql" "$SENTINEL/initdb"
cp "$SENTINEL/psql" "$SENTINEL/postgres"
chmod +x "$SENTINEL/psql" "$SENTINEL/initdb" "$SENTINEL/postgres"
MARK="$(mktemp)"
SENTINEL_MARK="$MARK" PATH="$SENTINEL:$PATH" PGHOST=192.0.2.1 PGDATABASE=canary_should_survive \
  bash "$RUNNER" >"$SENTINEL/out" 2>&1
code=$?
if [ "$code" -eq 0 ]; then fail "remote PGHOST was accepted"; fi
if [ -s "$MARK" ]; then fail "remote refusal still invoked a database client"; fi
if ! grep -q 'refusing remote database target' "$SENTINEL/out"; then
  say "$(cat "$SENTINEL/out")"
  fail "remote refusal did not say it refused before connecting"
fi
say "PASS: remote target was refused before a client started"

# Inherited database name must survive. The canary lives in a cluster this
# script starts and then stops, so the runner cannot be pointed at it by env.
PG_BIN="${PG_BIN_DIR:-/opt/homebrew/opt/postgresql@16/bin}"
INITDB="$PG_BIN/initdb"
POSTGRES="$PG_BIN/postgres"
PSQL="$PG_BIN/psql"
[ -x "$INITDB" ] || INITDB="$(command -v initdb)"
[ -x "$POSTGRES" ] || POSTGRES="$(command -v postgres)"
[ -x "$PSQL" ] || PSQL="$(command -v psql)"
[ -n "$INITDB" ] && [ -n "$POSTGRES" ] && [ -n "$PSQL" ] || fail "local PostgreSQL binaries are required"

CANARY_DIR="$(mktemp -d)"
export LC_ALL=C
"$INITDB" -D "$CANARY_DIR/data" --username=agenthq_test --auth=trust --no-sync --encoding=UTF8 --locale=C >"$CANARY_DIR/init.log" 2>&1 \
  || fail "canary initdb failed"
CANARY_PORT="$(python3 - <<'PY'
import socket
s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()
PY
)"
"$POSTGRES" -D "$CANARY_DIR/data" -h 127.0.0.1 -p "$CANARY_PORT" -c listen_addresses=127.0.0.1 >"$CANARY_DIR/pg.log" 2>&1 &
for _ in $(seq 1 50); do
  "$PSQL" -h 127.0.0.1 -p "$CANARY_PORT" -U agenthq_test -d postgres -X -q -c 'select 1' >/dev/null 2>&1 && break
  sleep 0.2
done
"$PSQL" -h 127.0.0.1 -p "$CANARY_PORT" -U agenthq_test -d postgres -X -q -v ON_ERROR_STOP=1 \
  -c 'create database canary_should_survive' \
  -c "\\connect canary_should_survive" \
  -c 'create table public.marker(id int); insert into public.marker values (1);' >/dev/null
PG_CTL="${PG_BIN}/pg_ctl"
if [ -x "$PG_CTL" ]; then
  "$PG_CTL" -D "$CANARY_DIR/data" -m fast stop >/dev/null
else
  kill "$(head -1 "$CANARY_DIR/data/postmaster.pid")"
  sleep 0.5
fi

# Runner must ignore the stopped canary's port and name.
PGHOST=127.0.0.1 PGPORT="$CANARY_PORT" PGUSER=agenthq_test PGDATABASE=canary_should_survive \
  bash "$RUNNER" --probe-merge >"$CANARY_DIR/runner.out" 2>&1
probe_code=$?
if [ -x "$PG_CTL" ]; then
  "$POSTGRES" -D "$CANARY_DIR/data" -h 127.0.0.1 -p "$CANARY_PORT" -c listen_addresses=127.0.0.1 >"$CANARY_DIR/pg.log" 2>&1 &
  for _ in $(seq 1 50); do
    "$PSQL" -h 127.0.0.1 -p "$CANARY_PORT" -U agenthq_test -d canary_should_survive -X -q -c 'select 1' >/dev/null 2>&1 && break
    sleep 0.2
  done
fi
MARKER="$("$PSQL" -h 127.0.0.1 -p "$CANARY_PORT" -U agenthq_test -d canary_should_survive -At -c 'select count(*) from public.marker' 2>/dev/null || echo missing)"
if [ -x "$PG_CTL" ]; then "$PG_CTL" -D "$CANARY_DIR/data" -m fast stop >/dev/null 2>&1 || true; fi
if [ "$probe_code" -ne 0 ]; then
  say "$(cat "$CANARY_DIR/runner.out")"
  fail "probe-merge failed while a canary database was named in the environment"
fi
if [ "$MARKER" != "1" ]; then
  fail "canary database was not left intact (marker=$MARKER)"
fi
say "PASS: inherited PGDATABASE was not dropped"

# A corrupt migration must not make --self-test pass.
BROKEN="$(mktemp -d)"
cp "$ROOT"/supabase/migrations/*.sql "$BROKEN/"
printf '\nthis is not valid sql;\n' >>"$BROKEN/$(ls "$BROKEN" | head -1)"
AGENTHQ_PG_MIGRATIONS_DIR="$BROKEN" bash "$RUNNER" --self-test >"$BROKEN/out" 2>&1
broken_code=$?
if [ "$broken_code" -eq 0 ]; then fail "corrupt migration self-test exited 0"; fi
if grep -q 'Negative control passed' "$BROKEN/out"; then fail "corrupt migration printed Negative control passed"; fi
if ! grep -q 'negative control did not run' "$BROKEN/out"; then
  say "$(cat "$BROKEN/out")"
  fail "corrupt migration did not say the negative control did not run"
fi
say "PASS: corrupt migration did not satisfy the negative control"

rm -rf "$SENTINEL" "$CANARY_DIR" "$BROKEN" "$MARK"
say "PASS: runner safety checks passed"
exit 0
