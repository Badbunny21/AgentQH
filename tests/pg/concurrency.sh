#!/usr/bin/env bash
# Two-session races against submit_agent_report. Uses the disposable cluster
# started by tests/pg/run.sh. It does not read PGHOST or PGDATABASE.
set -uo pipefail

: "${AGENTHQ_TEST_HOST:?}" "${AGENTHQ_TEST_PORT:?}" "${AGENTHQ_TEST_USER:?}" "${AGENTHQ_TEST_DB:?}" "${AGENTHQ_TEST_PSQL:?}"
if [ "$AGENTHQ_TEST_HOST" != "127.0.0.1" ]; then
  echo "FAIL: concurrency test refused host $AGENTHQ_TEST_HOST" >&2
  exit 1
fi

PSQL=("$AGENTHQ_TEST_PSQL" -h "$AGENTHQ_TEST_HOST" -p "$AGENTHQ_TEST_PORT" -U "$AGENTHQ_TEST_USER" -d "$AGENTHQ_TEST_DB" -X -q -v ON_ERROR_STOP=1)
say() { printf '%s\n' "$*"; }

"${PSQL[@]}" <<'SQL'
insert into auth.users (id, email) values ('11111111-1111-4111-8111-111111111191', 'race@example.com')
on conflict (id) do nothing;
insert into public.agents (id, user_id, name) values
  ('22222222-2222-4222-8222-222222222291', '11111111-1111-4111-8111-111111111191', 'Race agent')
on conflict (id) do nothing;
insert into public.agent_commands (id, user_id, agent_id, command, status, lease_token_hash, lease_expires_at)
values
  ('33333333-3333-4333-8333-333333333391', '11111111-1111-4111-8111-111111111191', '22222222-2222-4222-8222-222222222291',
   'Race assignment', 'in_progress', encode(sha256(convert_to('race-token-a', 'UTF8')), 'hex'), clock_timestamp() + interval '5 minutes'),
  ('33333333-3333-4333-8333-333333333392', '11111111-1111-4111-8111-111111111191', '22222222-2222-4222-8222-222222222291',
   'Race assignment B', 'in_progress', encode(sha256(convert_to('race-token-b', 'UTF8')), 'hex'), clock_timestamp() + interval '5 minutes')
on conflict (id) do nothing;
SQL

LOCK_FILE="$(mktemp)"
RELEASE_FILE="$(mktemp)"
rm -f "$LOCK_FILE" "$RELEASE_FILE"
HOLDER_OUT="$(mktemp)"
WAITER_OUT="$(mktemp)"

"${PSQL[@]}" >"$HOLDER_OUT" 2>&1 <<EOF &
select set_config('request.jwt.claim.role', 'service_role', false);
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
begin;
select id from public.agent_commands where id = '33333333-3333-4333-8333-333333333391' for update;
\! touch "$LOCK_FILE"
\! while [ ! -f "$RELEASE_FILE" ]; do sleep 0.05; done
update public.agent_commands
set lease_token_hash = encode(sha256(convert_to('race-token-b', 'UTF8')), 'hex'),
    status = 'claimed',
    lease_expires_at = clock_timestamp() + interval '5 minutes'
where id = '33333333-3333-4333-8333-333333333391';
commit;
EOF
HOLDER_PID=$!

for _ in $(seq 1 100); do
  [ -f "$LOCK_FILE" ] && break
  sleep 0.05
done
if [ ! -f "$LOCK_FILE" ]; then
  say "FAIL: lock holder did not acquire the assignment"
  cat "$HOLDER_OUT" >&2
  kill "$HOLDER_PID" >/dev/null 2>&1 || true
  exit 1
fi

"${PSQL[@]}" -At >"$WAITER_OUT" 2>&1 <<'SQL' &
select public.submit_agent_report(
  '22222222-2222-4222-8222-222222222291',
  '33333333-3333-4333-8333-333333333391',
  'result',
  encode(sha256(convert_to('race-token-a', 'UTF8')), 'hex'),
  'race-result',
  'stale result',
  null, null, 'runtime_reported', null, null, null, null, 'hermes', null
)::text;
SQL
WAITER_PID=$!
sleep 0.4
touch "$RELEASE_FILE"
wait "$HOLDER_PID" || { say "FAIL: lock holder exited nonzero"; cat "$HOLDER_OUT" >&2; exit 1; }
wait "$WAITER_PID" || { say "FAIL: waiting report exited nonzero"; cat "$WAITER_OUT" >&2; exit 1; }

RESULT="$("${PSQL[@]}" -At <<'SQL'
select case
  when (select lease_token_hash from public.agent_commands where id = '33333333-3333-4333-8333-333333333391')
       is distinct from encode(sha256(convert_to('race-token-b', 'UTF8')), 'hex') then 'hash'
  when exists (select 1 from public.agent_reports where client_key = 'race-result') then 'report'
  when (select result from public.agent_commands where id = '33333333-3333-4333-8333-333333333391') is not null then 'result'
  else 'ok'
end;
SQL
)"
if [ "$RESULT" != "ok" ]; then
  say "FAIL: stale owner changed the assignment ($RESULT)"
  say "waiter: $(cat "$WAITER_OUT")"
  exit 1
fi
if ! grep -q 'lease_held' "$WAITER_OUT"; then
  say "FAIL: waiting report did not return lease_held"
  say "waiter: $(cat "$WAITER_OUT")"
  exit 1
fi

# Same client key, two commands, at the same time.
OUT_A="$(mktemp)"
OUT_B="$(mktemp)"
"${PSQL[@]}" -At >"$OUT_A" <<'SQL' &
select public.submit_agent_report(
  '22222222-2222-4222-8222-222222222291', '33333333-3333-4333-8333-333333333391',
  'progress', encode(sha256(convert_to('race-token-b', 'UTF8')), 'hex'),
  'shared-key', 'A', 10, null, 'connector_observed', null, null, null, null, null, null
)::text;
SQL
PID_A=$!
"${PSQL[@]}" -At >"$OUT_B" <<'SQL' &
select public.submit_agent_report(
  '22222222-2222-4222-8222-222222222291', '33333333-3333-4333-8333-333333333392',
  'progress', encode(sha256(convert_to('race-token-b', 'UTF8')), 'hex'),
  'shared-key', 'B', 10, null, 'connector_observed', null, null, null, null, null, null
)::text;
SQL
PID_B=$!
wait "$PID_A" || true
wait "$PID_B" || true
OK_COUNT="$(grep -E -c '"ok"[[:space:]]*:[[:space:]]*true' "$OUT_A" "$OUT_B" | awk -F: '{s+=$NF} END {print s+0}')"
CONFLICT_COUNT="$(grep -c 'client_key_conflict' "$OUT_A" "$OUT_B" | awk -F: '{s+=$NF} END {print s+0}')"
ROW_COUNT="$("${PSQL[@]}" -At -c "select count(*) from public.agent_reports where client_key = 'shared-key'")"
if [ "$OK_COUNT" != "1" ] || [ "$CONFLICT_COUNT" != "1" ] || [ "$ROW_COUNT" != "1" ]; then
  say "FAIL: duplicate client key was not consistent (ok=$OK_COUNT conflict=$CONFLICT_COUNT rows=$ROW_COUNT)"
  say "A: $(cat "$OUT_A")"
  say "B: $(cat "$OUT_B")"
  exit 1
fi

say "PASS: stale owner could not write, and one client key bound to one command"
rm -f "$LOCK_FILE" "$RELEASE_FILE" "$HOLDER_OUT" "$WAITER_OUT" "$OUT_A" "$OUT_B"
exit 0
