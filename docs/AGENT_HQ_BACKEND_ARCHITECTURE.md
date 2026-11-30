# AgentHQ backend architecture

Audit date: 25 November 2026. Phase 2 status is section 12. Staging status, 28 November 2026, is section 13. This document describes the backend that is in the repository now. No migration has been applied to the production project `bucmsetslcfmgbqwvilb`, and no edge function has been deployed there from this work. The staging project `bdznqwdmwvbablnunhap` has both. An ephemeral local PostgreSQL 16.4 cluster did apply the migration chain and then was deleted.

The public site and the authenticated workspace UI were left alone. The mobile app still owns its task board. `public.tasks.status` is not the runtime protocol.

## 1. System shape

AgentHQ is one Supabase Postgres database plus a few edge functions. The connector is a process that runs next to an agent runtime. It calls AgentHQ over HTTPS and calls the runtime over a private address. Hermes is the first runtime adapter. The queue is the `agent_commands` table. Supabase Queues, Redis, Kafka, and a separate worker fleet are not part of this design.

```mermaid
flowchart LR
  user[Signed-in user]
  createFn[agent-commands-create]
  keyFn[agent-key-issue]
  pollFn[agent-commands-poll]
  reportFn[agent-report]
  receiptFn[agent-receipt]
  db[(Postgres)]
  connector[Connector]
  hermes[Hermes API on localhost]

  user --> keyFn --> db
  user --> createFn --> db
  user --> receiptFn --> db
  connector --> pollFn --> db
  connector --> reportFn --> db
  connector --> hermes
```

A completed assignment moves through one path:

```mermaid
sequenceDiagram
  participant User
  participant HQ as AgentHQ
  participant Connector
  participant Runtime as Hermes

  User->>HQ: Register agent and issue ahq_ key
  Connector->>HQ: Poll with x-agent-key
  HQ-->>Connector: Heartbeat recorded, lease issued
  User->>HQ: Create assignment
  Connector->>HQ: Claim pending row
  Connector->>Runtime: POST /v1/runs with Idempotency-Key
  Runtime-->>Connector: run_id
  Connector->>HQ: Progress, then result
  HQ-->>User: Work receipt from stored rows
```

The frontend is not on this path. A connector can finish an assignment while the app is closed.

## 2. Audit of what was already here

These findings come from the files in this repository and from the tests run on 25 November 2026. They are not inferred from the marketing site.

| Area | Where | What was true before this change |
| --- | --- | --- |
| Profiles and email auth | `supabase/migrations/20260531000000_initial_schema.sql` | A profile row is created from `auth.users`. RLS is `auth.uid() = id`. |
| Agents | `public.agents` | User-owned roster. `api_key_hash` and `last_heartbeat_at` were added later. |
| Agent keys | `supabase/functions/agent-key-issue/index.ts` | A user JWT rotates a key. Only the SHA-256 hash is stored. The plaintext is returned once. Tested against the in-memory emulator in `tests/commandLoop.e2e.test.mjs`. Not verified against hosted Supabase from this machine. |
| Assignments | `agent-commands-create` | Creates a row for an agent the caller owns. `client_key` returns the original row. |
| Claiming | `agent-commands-poll` | Conditional update from `pending` to `claimed`. A second poll received `open` instead of the same new command. Emulator-tested. The new SQL function uses `FOR UPDATE SKIP LOCKED`, and that function has not been executed on Postgres in this workspace. |
| Reports | `agent-report` | `ack`, `progress`, `result`, `error`, `stop`, `heartbeat`. Closed rows reject later reports with 409. `client_key` deduplicates. Text is redacted. |
| Heartbeats | `touchHeartbeat` | A valid poll writes `last_heartbeat_at` and sets `agents.status` to `online`. Nothing writes it back to `offline`. Staleness is 10 minutes in `isStale`. |
| Cancellation | Owner update policy | The app can set `status` to `cancelled`. That is a local record. `stop` reports become `needs_review`. A closed row rejected a later confirmation. |
| Hermes connector | `connectors/hermes` | Polls AgentHQ, calls `POST /v1/runs`, `GET /v1/runs/{id}`, and `POST /v1/runs/{id}/stop`. Defaults to a labeled emulator. The adapter tests use a fake `fetch`. No live Hermes process has been run from this workspace. |
| Telegram | `supabase/functions/telegram-*` | Unchanged. The connector does not call Telegram and does not require Telegram Premium or Business. |
| Workspaces | `20260531220000_workspaces.sql` | A user groups their own agents. This is not an organization and not a client security boundary. |
| Tasks and spend | `public.tasks`, mobile spend screen | Separate from the runtime queue. Cost was already `null` rather than zero. |
| Owner update guard | `20261124120000_command_owner_update_guard.sql` | Written earlier and still not applied. It now rejects any owner change except `status` to `cancelled` and `updated_at`, including columns added later. |
| Tests before this change | `npm test` on 24 November 2026, recorded in `docs/AGENT_HQ_V2_PLAN.md` | 34 passed. That run was emulator and unit tests, not a live agent. |

What was not in the repository: execution leases, command expiry, a stored work receipt, a cost row that can say "unavailable", organization membership, or a Postgres claim function.

## 3. Reliability choices

The Postgres table stays the queue.

| Need | Mechanism |
| --- | --- |
| Unique assignment id | `agent_commands.id` uuid |
| Create idempotency | Unique `(agent_id, client_key)`. The same key with different text returns 409 `idempotency_conflict`. |
| One claimer | `claim_pending_commands` updates `pending` rows with `FOR UPDATE SKIP LOCKED`. |
| Exclusive work | `lease_token_hash` and `lease_expires_at` (5 minutes). The token is returned once, in the poll response, to the claim, resume, or replay that just received it. Only its SHA-256 is stored. `open` does not include it, and `agent-commands-create` strips the hash from what it returns to the user. |
| Lease renewal | Report kind `lease` with the token. AgentHQ hashes it and compares hashes. A wrong token returns 409 `lease_held`. |
| Crash after claim, before any submit | Expired lease with no `submit_started_at` returns the row to `pending`. |
| Crash after the runtime accepted the run | `external_run_id` is stored. An expired lease is resumed for reading. The connector does not call `POST /v1/runs` again. |
| Submit response lost | For 10 minutes the row waits, because the request may still be open. Then one replay is offered. A runtime that does not document idempotent create must report `unknown_outcome` and must not submit again. Hermes may repeat the same `Idempotency-Key` once. A second lost response becomes `needs_review` and is not queued again. |
| Duplicate events | Unique `(agent_id, client_key)` on reports. A duplicate result does not write a second receipt. |
| Ordering | `assign_agent_report_sequence` takes a transaction advisory lock and assigns `sequence` per assignment. Reporter timestamps are stored separately as `occurred_at` and are not the order. |
| Command expiry | Optional `expires_at`. A pending row past that time becomes `failed` with `failure_class = expired`. Null means no expiry, so old rows are not expired by surprise. |
| Heartbeat expiry | `presenceFromHeartbeat` compares `last_heartbeat_at` with 10 minutes. `agents.status = online` is only a stored label. |
| Read failures | Status reads may be retried. They do not create a new run. After repeated failures the assignment is `unknown_outcome`. |
| External side effects | Unknown outcomes are not retried, except the single Hermes idempotent replay described above. `resolve-unknown` is not called. That endpoint admits the lost turn will not finish. |
| Cancellation | User cancel stays `cancelled`. The connector calls stop, treats `stopping` as unconfirmed, and writes `cancel_confirmed` only after the runtime status is `cancelled`. |

Supabase Queues (pgmq) would add visibility timeouts and archival on top of the same Postgres instance. It would not know whether Hermes had already started work, and the assignment, events, and receipt would still live in `agent_commands`. A second queue would be a second source of truth. The claim function is the visibility timeout. Queues are not introduced.

## 4. Database and migration strategy

New migration: `supabase/migrations/20261125160000_execution_reliability.sql`.

It is additive. Existing `user_id` policies stay. New columns are nullable. Existing commands keep working after the migration because a null lease is treated as expired and a null `expires_at` does not expire the row. Applying it is a manual staging step. This branch does not run it.

New or extended objects:

- `agent_commands`: lease, expiry, submit time, replay time, external run id, runtime, start, completion, cancel confirmation, failure class, optional `organization_id`, optional `client_workspace_id`.
- `agent_reports`: `schema_version`, `source`, `failure_class`, `sequence`, `occurred_at`, `recorded_at`. Kinds now include `lease` and `cancel_confirmed`.
- `claim_pending_commands(agent_id, limit, lease_until)`: service-role only.
- `work_receipts`: one JSON document per assignment.
- `assignment_usage` and `assignment_costs`: a check constraint rejects a measured or estimated cost without an amount, and rejects an unavailable cost that contains an amount. Unavailable usage must not contain token counts.
- `organizations`, `organization_members`, `client_workspaces`.
- `is_org_member(org, roles)`.
- The creating user becomes the organization `owner` through `add_organization_owner`.

Roles are `owner`, `administrator`, `manager`, `operator`, and `viewer`. Membership policies are OR-ed with the existing owner policies, and only when `organization_id` is not null. A viewer can read an organization assignment and cannot insert one. An operator can insert an assignment only as themselves. A member of organization A cannot read organization B through these policies. Personal rows with a null organization stay visible only to their `user_id`. Organization members do not receive `SELECT` on `agents`, because that table holds `api_key_hash`. They can read `organization_agent_directory`, which omits the hash. A client workspace id is accepted only when it belongs to the same organization; `guard_client_workspace_organization` rejects a cross-organization workspace. There is no separate membership list inside one organization, so a member can read every client workspace of that organization.

Cancellation through the user's JWT is still limited to the `user_id` owner. Organization roles do not yet grant cancel. That is deliberate until the role model is applied and tested on staging.

Order of operations on a staging project:

1. Apply `20261124120000_command_owner_update_guard.sql` if it is not already there, then `20261125160000_execution_reliability.sql`.
2. Confirm a service-role claim still updates a command. If the owner trigger blocks the service role, stop and do not apply it to production.
3. Deploy `agent-key-issue`, `agent-commands-create`, `agent-commands-poll`, `agent-report`, and `agent-receipt` only after that.
4. Do not deploy the functions first. They read and write the new columns.

Production data, user accounts, and the existing Supabase project are unchanged until someone does those steps by hand.

## 5. Connector protocol

Protocol version is 1. The poll response adds fields and keeps `commands`, `open`, and `cancellations`.

```json
{
  "protocolVersion": 1,
  "commands": [{ "id": "", "command": "", "created_at": "", "lease_token": "", "external_run_id": null, "submit_started_at": null }],
  "open": [{ "id": "", "command": "", "status": "claimed", "created_at": "", "external_run_id": null, "submit_started_at": null }],
  "resumed": [],
  "replay": [],
  "cancellations": [{ "id": "", "external_run_id": null }]
}
```

- `commands`: rows this request claimed.
- `open`: this agent's open rows, without the lease token.
- `resumed`: expired leases that already have an external run id. Read them.
- `replay`: one chance to repeat an idempotent create. There is still no run id.
- `cancellations`: user-cancelled rows from the last 30 minutes. This list is not confirmation.

Agent authentication remains `x-agent-key`. The anon key is the public Supabase key the mobile app already uses. The service-role key does not go in the connector. Issuing a key again replaces the hash. `{ "revoke": true }` clears it. The previous key then fails authentication.

Report body, version 1:

```json
{
  "schemaVersion": 1,
  "commandId": "",
  "kind": "result",
  "source": "runtime_reported",
  "occurredAt": "2026-11-25T12:00:00.000Z",
  "clientKey": "result:command-id",
  "message": "",
  "failureClass": null,
  "leaseToken": null,
  "step": {}
}
```

`source` is `runtime_reported` or `connector_observed`. Clients cannot label an event `platform_observed`. AgentHQ writes that source itself for expiry, quarantine, and the authenticated poll heartbeat. `step` is stored data. Reasoning-shaped keys are dropped. Secret-shaped values are redacted. The payload is not instructions to the app.

Failure classes: `retryable`, `terminal`, `unknown_outcome`, `expired`, `auth`, `cancelled`. `unknown_outcome` moves an open assignment to `needs_review`, not to `failed`, because failure would claim the action did not happen.

The runtime adapter is `AgentRuntime` in `connectors/hermes/runtime.ts`. A runtime says whether its create call is idempotent. The Hermes adapter starts false. `probeHermesIdempotency` sets it true only after `GET /v1/capabilities` reports `features.runs_idempotency.supported` and `durable`. The v0.23.4 source implements that store, keeps it for 24 hours, returns the original `run_id` with `Idempotency-Replayed: true`, and returns 409 `idempotency_key_conflict` for a different payload. A gateway that does not report `durable: true` does not get a replay.

## 6. Hermes adapter

Official page checked on 25 November 2026: [Hermes API server](https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server).

| Call | Contract used |
| --- | --- |
| Listen | `http://127.0.0.1:8642` after `API_SERVER_ENABLED=true` and `hermes gateway` |
| Auth | `Authorization: Bearer $API_SERVER_KEY` |
| Create | `POST /v1/runs` with `input`, `session_id` `agenthq-{commandId}`, and `Idempotency-Key` set to the assignment id |
| Read | `GET /v1/runs/{run_id}` |
| Stop | `POST /v1/runs/{run_id}/stop`, which returns `stopping` and is not confirmation |
| Not used | `/v1/runs/{id}/events`, `/resolve-unknown`, session routes, and any Telegram route |

`session_id` is created for this assignment. The connector does not attach to a Telegram, CLI, or desktop session. Hermes refuses those with `permission_denied`, and this avoids touching them.

Status handling:

- `completed`: result event. Token counts are copied when Hermes sent numbers. Cost stays unavailable. Output that is not a string is not stored as a fabricated summary.
- `failed` and `interrupted`: terminal error. `interrupted` is not a confirmed cancel.
- `cancelled`: cancellation event. It becomes `cancel_confirmed` only when AgentHQ had already recorded the user cancel.
- `unknown`: `unknown_outcome`. The connector does not acknowledge it.
- `stopping` and other non-terminal statuses: still running.
- `401` and `403`: `auth`, no retry. `429` and `5xx` on create: one same-key replay only when the capabilities probe reported a durable store, then `unknown_outcome`. Without that probe, the first failed submit is already `unknown_outcome`.

No `hermes` binary is on this machine, and none was installed. `connectors/hermes/.env` does not exist. The repository `.env` has no Hermes URL or key. There is no SSH host alias for Hostinger. The connector therefore cannot be pointed at the live gateway from here. It does not start an emulator unless `AGENTHQ_RUNTIME_MODE=emulator` is set. Emulator text starts with `Development emulator`.

Setup, when a gateway exists, is in `connectors/hermes/README.md`. From the repository root, `npm run connector:hermes` polls until stopped. `npm run connector:hermes -- --once` polls once. Set `AGENTHQ_RUNTIME_MODE=emulator` to use the labeled emulator. Set `AGENTHQ_RUNTIME_MODE=hermes` and both Hermes variables to a loopback URL to use Hermes. Empty Hermes variables do not select the emulator. Do not publish that port.

## 7. Execution events

Schema version 1. An event stored in `agent_reports` has:

- `id`, `schema_version`
- `kind` as the event type
- `source`
- `occurred_at` from the reporter, when sent, and `recorded_at` from AgentHQ
- `agent_id`, `command_id`
- `sequence` when the database trigger is installed
- redacted `message`, `progress`, `failure_class`, and `step`

Receipts rebuild the same shape with `eventFromReport`. Runtime-reported events and connector-observed events stay distinct. Platform events are a third source. History is append-only for clients: users have a select policy and no insert or delete policy on reports.

OpenTelemetry GenAI attributes are attached when the server builds an event for a receipt. Names used: `gen_ai.operation.name` (`invoke_agent`), `gen_ai.agent.id`, and, only when a measured value exists, `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.usage.input_tokens`, and `gen_ai.usage.output_tokens`. Prompts, completions, and reasoning are not copied into those attributes. AgentHQ does not export spans or OTLP. The mapping is a naming alignment, not a claim that a trace backend has verified the run.

## 8. Work receipts

`buildWorkReceipt` runs only after a `result` report has been stored and the assignment status is `done`. The row is `work_receipts`, one per assignment. `agent-receipt` returns that stored document to the owning user. If none exists it returns `availability: unavailable` and `receipt: null`. It does not assemble a receipt from guesses.

The document is JSON plus a `text` field for a person. It references the assignment text, requester user id, agent id and name when the name was stored, runtime id when a report included one, external run id when one was stored, request time, start time, completion time, the ordered events, the result text, artifacts only when a report listed them, usage, and cost. The requester's display name is `unavailable`. Missing start time, runtime, artifacts, usage, and cost are `unavailable` or null. They are not filled with zeroes or placeholder names.

Provenance is fixed: `independentlyVerified` is false and `tamperEvident` is false. The note says the events were accepted from an authenticated connector or written by AgentHQ. Human review is `not_requested` unless a `stop` report was stored, in which case it is `pending`. Nothing in this system signs the receipt or stores it outside Postgres.

## 9. Usage and cost

`normalizeUsage` records a token count only when the runtime sent a finite number. A measured zero stays zero. A missing total is null; it is not input plus output. If no count was sent, availability is `unavailable` and every count is null.

`normalizeCost` records an amount only with `measured` or `estimated`, a numeric amount, a three-letter currency, a provider, a pricing source, and a timestamp. Anything else, including a bare `0`, is `unavailable` with a null amount. Hermes usage does not include a price. The connector stores `cost: null`. The receipt then says cost is unavailable. That does not block the result.

## 10. Tests that actually ran

Command: `AGENTS_PG_BIN=.tools/pgsql/bin npm test` on 25 November 2026, Node v22.23.4, from the repository root.

Result: 80 tests, 80 passed, 0 failed, 0 skipped.

PostgreSQL 16.4 ran the isolation test. Docker and `psql` are not installed. Homebrew was not used to install either. The server binaries came from the Zonky embedded PostgreSQL 16.4 archive and were stored under `.tools/pgsql`, which is gitignored. That archive has `postgres` and `initdb` and does not include `psql`, so the test applied the SQL through `postgres --single`. The cluster lived under a temporary directory and was deleted when the test finished. The JavaScript organization predicates in `tenantPolicy.ts` also ran.

What the passing tests executed:

- The real `agent-key-issue`, `agent-commands-create`, `agent-commands-poll`, `agent-report`, and `agent-receipt` handlers against an in-memory PostgREST stand-in.
- Claim, ack, progress, result, receipt, unavailable cost, heartbeat, duplicate report, and closed-command rejection.
- Two overlapping polls claiming one pending row: one claim succeeded.
- Key revocation, a second agent key seeing an empty queue, and a second user receiving 404 for an agent they do not own.
- Expiry before claim, and an unknown submit that was not returned to `pending`.
- Lease rejection for a wrong token, and `cancel_confirmed` after the row was already `cancelled`.
- Hermes request shape, unpriced token counts, no replay when capabilities report a non-durable store, one same-key replay after HTTP 503 only after a durable probe, no submit for an open row this connector does not hold, and no second submit when a resumed run id already exists.
- Stop requested without treating the stop response as confirmation, then `cancel_confirmed` only after the runtime read returned `cancelled`.
- Receipt text that refuses independent verification, and cost normalization that does not turn a missing amount into zero.

What those tests did not execute: hosted Supabase, an HTTP call to PostgREST, a network call to Hermes, or a model response. Row level security did run inside the ephemeral PostgreSQL cluster. It did not run inside `bucmsetslcfmgbqwvilb`.

## 11. First milestone

The milestone asked for one real Hermes assignment from registration through a work receipt.

That live run did not happen. Hermes was not installed on this Mac, on purpose, because the existing agents are on Hostinger. There is no SSH host in `~/.ssh/config`. `supabase projects list` and `supabase orgs list` returned `Forbidden` for the installed CLI 2.75.0, so no staging project was created and the five functions were not deployed. No work receipt exists from this phase. An emulator result, when one is produced, starts with `Development emulator`. None was stored as a receipt here.

## 12. Phase 2 status

### What was executed

- Reviewed the connector, the reliability migration, and the Hermes API server guide fetched on 25 November 2026.
- Read Hermes tag `v0.23.4` (`gateway/platforms/api_server.py`, `api_server_runs.py`, `api_server_run_idempotency.py`). GitHub pull request 88408 was still open. The tag already contains the durable run ledger: identical retries return the original `run_id` with `Idempotency-Replayed: true`, a changed payload returns 409 `idempotency_key_conflict`, and retention is 24 hours. `GET /v1/capabilities` exposes `features.runs_idempotency.supported`, `durable`, and `retention_seconds`. If the store cannot open, `durable` is false and replay would not survive a restart.
- Ran the full migration chain and the tenant script on ephemeral PostgreSQL 16.4. Result is in section 10.
- Changed the connector so a lost submit is replayed only after that capabilities probe succeeds.

### What was not executed

- No statement was sent to `bucmsetslcfmgbqwvilb`.
- No Supabase staging project was created, and no paid plan was purchased.
- `agent-key-issue`, `agent-commands-create`, `agent-commands-poll`, `agent-report`, and `agent-receipt` were not deployed. Their source matches the migrated columns (`lease_token_hash`, `external_run_id`, `submit_started_at`, `replay_offered_at`, `failure_class`, `work_receipts`, `claim_pending_commands`). Deploying them before the migration would fail. That compatibility was not proven over HTTP.
- No Hostinger process was inspected. Version, bind address, idempotency durability, Telegram health, and a real assignment are unknown.
- Connector restart, network loss, duplicate polling, expired leases, duplicate results, unknown outcomes, runtime failure, cancellation, and revoked keys were not run against staging or Hermes. The in-memory suite covers those control paths and labels emulator output. Those passes are not a live run.

### Hermes requirements for the existing VPS

Required release for the connector's idempotent replay: Hermes `v0.23.4` or another build whose capabilities probe reports a durable run store. Do not upgrade, restart, or reinstall the VPS gateway as part of this repository change.

HTTP surface the connector uses:

| Call | Contract |
| --- | --- |
| Listen | `127.0.0.1:8642` after `API_SERVER_ENABLED=true`. `API_SERVER_HOST` stays `127.0.0.1`. |
| Auth | `Authorization: Bearer` with `API_SERVER_KEY`. The key is required even on loopback. |
| Create | `POST /v1/runs` with `input`, `session_id` `agenthq-{commandId}`, and `Idempotency-Key` set to the assignment id. |
| Read | `GET /v1/runs/{run_id}`. `usage` may include token counts. Hermes does not send a price. Cost stays unavailable. |
| Stop | `POST /v1/runs/{run_id}/stop` returns `stopping`. Confirmation is a later status of `cancelled`. |
| Probe | `GET /v1/capabilities`, read before the first replay. |
| Not used | `/v1/runs/{id}/events`, `/resolve-unknown`, `/api/jobs`, session routes, and every Telegram route. |

`session_id` is a new API session. Hermes returns 409 `permission_denied` if a client tries to bind a Telegram, CLI, or desktop session, and this connector does not try. Cron definitions and profile memory files are not written by the connector. A tool already enabled in that profile can still send a message if the model calls it. The first assignment has to be read-only, and the profile's messaging tools have to be checked before it runs.

The connector runs beside Hermes on the VPS. It does not belong on this Mac while the API is bound to the VPS loopback. Docker is appropriate only when Hermes is already in Docker: publish `127.0.0.1:8642:8642` and keep the existing data volume. Do not use the documented `-p 8642:8642`, which listens on every interface. Do not open the port in the Hostinger firewall. Do not change the Telegram webhook.

### Staging and recovery

Create a free Supabase project for staging. Do not point it at `bucmsetslcfmgbqwvilb`. Apply migrations in filename order. The reliability migration is additive: new columns are nullable, old command rows keep their status, and a null `expires_at` does not expire them. New policies are permissive and add organization access only when `organization_id` is set. Personal rows stay on `user_id`.

Apply the migration before deploying the five functions. Then issue a key for one synthetic staging user. Put the staging function URL, the staging anon key, and that agent key in `connectors/hermes/.env` on the VPS. Do not put the service-role key there.

If a staging apply fails before any real assignment is stored, delete that free project and start again. If a later production apply had to be reversed, drop `agents_workspace_org_guard` and `agent_commands_workspace_org_guard`, drop `organization_agent_directory`, drop `assignment_costs`, `assignment_usage`, `work_receipts`, `client_workspaces`, `organization_members`, and `organizations`, drop the columns added by `20261125160000_execution_reliability.sql`, and restore the previous `agent_reports` kind check. Do not run that rollback against production. Production has not received this migration.

Same-organization viewers can read organization commands, reports, and receipts. Command rows no longer hold a lease token. They hold `lease_token_hash`, the SHA-256 of a random 64-hex-character token (244 random bits from the database claim, 256 from a resume or replay), which cannot be turned back into the token. `claim_pending_commands` returns a fixed column list with the token to the service-role caller and does not return the row. This was changed on 28 November 2026, before the migration was applied to any hosted project.

### Acceptance

| Criterion | State |
| --- | --- |
| Migration validated on actual PostgreSQL | Passed, ephemeral 16.4 only |
| Tenant isolation on that database | Passed |
| Staging functions match the schema over HTTP | Not run |
| One real Hermes agent connected | Not run |
| One genuine assignment completed | Not run |
| Execution evidence recorded from that run | Not run |
| Work receipt from that run | Not run |
| Emulator output distinguishable | Yes, in the connector and tests. No receipt was stored. |
| Existing Telegram still working | Not observed |

### Manual steps still required

1. In the Supabase dashboard, create a free staging project. Do not apply `20261125160000_execution_reliability.sql` to `bucmsetslcfmgbqwvilb`.
2. On this Mac, run `supabase login` so `supabase projects list` is no longer `Forbidden`. Send the staging project ref only. Do not paste a service-role key, database password, anon key, agent key, or Hermes key into the chat.
3. On the Hostinger VPS, over SSH you already use, print a redacted check and paste that output. Do not paste `~/.hermes/.env`.

```text
hermes --version
# If Hermes is the container named hermes:
# docker exec hermes hermes --version
# docker port hermes
python3 - <<'PY'
from pathlib import Path
text = Path.home().joinpath('.hermes', '.env').read_text()
wanted = ('API_SERVER_ENABLED', 'API_SERVER_HOST', 'API_SERVER_PORT')
for key in wanted:
    value = next((line.split('=', 1)[1].strip() for line in text.splitlines() if line.startswith(key + '=')), '')
    print(f'{key}={value or "unset"}')
key = 'API_SERVER_KEY'
present = any(line.startswith(key + '=') and line.split('=', 1)[1].strip() for line in text.splitlines())
print(f'{key}_set={present}')
PY
ss -ltnp | awk '/8642/ { print }'
curl -sS -H "Authorization: Bearer $API_SERVER_KEY" http://127.0.0.1:8642/v1/capabilities \
  | python3 -c 'import json,sys; d=json.load(sys.stdin); print({"platform": d.get("platform"), "runs_idempotency": (d.get("features") or {}).get("runs_idempotency"), "run_stop": (d.get("features") or {}).get("run_stop")})'
```

Load `API_SERVER_KEY` inside that shell without printing it. If the API server is not enabled, do not restart the gateway until you accept a short interruption of Telegram. After a restart, confirm a Telegram message still arrives before any Agent HQ assignment.

4. Install Node on the VPS if it is missing. Copy this connector there. Point it at the staging project, with `HERMES_BASE_URL=http://127.0.0.1:8642`. Run one read-only assignment, for example: "Using public sources only, name the current stable PostgreSQL major version. Do not send messages, change files, or schedule jobs." The stored result must not start with `Development emulator`. The receipt is then read with the staging user's `agent-receipt` call.

## 13. Staging status, 28 November 2026

Sections 11 and 12 describe 25 November. This section records what changed and what was executed on 28 November. No Hermes process has been contacted yet. There is still no genuine assignment and no genuine Work Receipt.

### What exists on staging

- Project `agenthq-staging`, ref `bdznqwdmwvbablnunhap`, PostgreSQL 17, same Supabase organization as production. The organization's billing plan was not checked from the CLI.
- All 18 migrations, applied in filename order with `supabase db push`, including `20261016000000_agent_commands_insert_ownership.sql` from `main`.
- `agent-key-issue`, `agent-commands-create`, `agent-commands-poll`, `agent-report`, `agent-receipt`, deployed with `supabase functions deploy --use-api`.
- No user data. The checks below create synthetic users and delete them.

Production `bucmsetslcfmgbqwvilb` received nothing. The local CLI link now points at staging, so `supabase db push` cannot reach production from this checkout unless someone relinks it.

### Defects found only by running against hosted Supabase

| Defect | Effect | Fix |
| --- | --- | --- |
| `eqFilter` wrapped values in double quotes | PostgREST keeps quotes after `eq.`. Every uuid filter returned HTTP 400 and every key-hash lookup matched nothing. The owner could not issue a key and no agent key could authenticate. The in-memory stand-in stripped the quotes, so 80 local tests passed. | Percent-encode the value and do not quote it. The stand-in now compares literally. |
| Lease token stored in plaintext | The owner, an organization member, and the `agent-commands-create` replay could read a live token. | `lease_token_hash` holds SHA-256 only. The claim function returns the token once to the service role. |
| Receipt always said `runtime_reported` | An emulator result, or a result the connector wrote itself, carried the same evidence label as a runtime result. | `provenance.classification` is `runtime_reported`, `connector_observed`, or `development_emulator`. `runtime.emulator` is a boolean. The readable text says "development emulator, not a live agent". |

### Checks executed against staging

`tests/staging/run.sh` reads the staging keys from the Supabase CLI session, holds them in memory, and runs two scripts. They are not part of `npm test`.

- `tests/staging/hosted.http.mjs`: 75 checks, 75 passed. Real HTTPS to the deployed functions and to PostgREST with hosted auth JWTs. Covers rejected credentials (none, anon only, tampered JWT, user JWT as agent key, unknown key), cross-user denial through the functions and directly through PostgREST, the owner-update guard, `claim_pending_commands` denied to anon and authenticated, duplicate polling, four overlapping polls producing one claim, lease hash storage, lease renewal, event order, redaction, duplicate result producing one receipt, receipt access, terminal failure, unknown outcome, cancellation and its confirmation, key rotation, and revocation.
- `tests/staging/connector.emulator.mjs`: 25 checks, 25 passed. Starts the real connector process in emulator mode against staging. Covers the full loop to a stored receipt, the emulator labels on the row and the receipt, a connector stopped after submit and started again (one submit recorded, `needs_review`, no result, no receipt), and a revoked key.

Every record those scripts write is labeled synthetic or emulator. None of it is evidence of agent work.

### Known limits

- A connector killed in the middle of a tick, before it saves its state file, leaves the assignment leased. AgentHQ resumes or releases it only after the five-minute lease expires, and offers the single replay only after a further ten minutes. This was read from the code, not timed on staging.
- Ack, progress, and result reports are authorized by the agent key alone. The lease token is checked only on lease renewal. Two connectors sharing one key can both report on an assignment.
- The connector labels its own runtime. AgentHQ cannot tell a connector that reports `hermes` from a real Hermes process. That is why receipts say "not independently verified".
- The default poll interval is three seconds, about 29,000 function invocations a day per connector. Supabase's free plan was documented at 500,000 invocations a month when last read; that figure was not rechecked today. At that limit the demonstration week fits and a connector left running all month does not.
- `agent_reports` grows by one heartbeat row per agent per minute. Nothing prunes it.
- Staging auth uses the built-in email sender, which is rate-limited and intended for testing.

