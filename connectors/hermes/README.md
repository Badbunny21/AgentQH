# Agent HQ Hermes connector

This process runs beside Hermes. It polls Agent HQ with an agent key, submits assignments to the Hermes API server on localhost (or another private address), and reports execution events back. It does not open Hermes to the internet, and it does not call Telegram.

The official API used here is the Hermes API server runs interface:

- `POST /v1/runs` with `Idempotency-Key`
- `GET /v1/runs/{run_id}`
- `POST /v1/runs/{run_id}/stop` (returns `stopping`, which is not confirmation)

Documented listener: `http://127.0.0.1:8642`. Enable it in the Hermes environment with `API_SERVER_ENABLED=true` and an `API_SERVER_KEY`, then start `hermes gateway`. Leave `API_SERVER_HOST` at its default, `127.0.0.1`. Checked against the Hermes API server guide and the v0.23.4 source on 25 November 2026. `POST /v1/runs` accepts `input`, `session_id`, and `Idempotency-Key`. In that source, an identical retry returns the original `run_id` with `Idempotency-Replayed: true` when the idempotency store is durable, and a different payload returns 409 `idempotency_key_conflict`. `POST /v1/runs/{id}/stop` returns `stopping`, and the run later settles as `cancelled`. The connector does not replay a lost submit unless the running gateway's `GET /v1/capabilities` reports `features.runs_idempotency.supported` and `durable` as true. No Hermes binary was available in this workspace, and the Hostinger process has not been probed. The connector does not choose the development emulator unless `AGENTHQ_RUNTIME_MODE=emulator` is set. An unreachable Hermes process stops startup.

## Setup

1. In the desktop app, register an agent and issue a connection key. The key is shown once. It starts with `ahq_`.
2. Copy `connectors/hermes/.env.example` to `connectors/hermes/.env`.
3. Set `AGENT_HQ_URL` to `https://YOUR_PROJECT.supabase.co/functions/v1`.
4. Set `AGENT_HQ_ANON_KEY` to the same public anon key the mobile app uses. Do not put the service-role key here.
5. Set `AGENT_KEY` to the key from step 1.
6. Set `AGENTHQ_RUNTIME_MODE=emulator` until a real gateway is running. The connector prints `development emulator` on every acceptance and result. Switching to a live runtime means `AGENTHQ_RUNTIME_MODE=hermes` plus both `HERMES_BASE_URL` and `HERMES_API_KEY`; missing settings or an unreachable gateway stop startup. There is no automatic fallback between modes.

From the repository root:

```text
npm run connector:hermes
```

`npm run connector:hermes -- --once` performs a single poll.

Run one connector per agent key. The poll returns open assignments so a restarted connector can resume. Two connectors with the same key can both see that list.

## What a result means

Emulator text always starts with `Development emulator`. That is not a live agent.

A live proof requires `HERMES_BASE_URL` and `HERMES_API_KEY`, a Hermes gateway that accepts `POST /v1/runs`, and an assignment whose result appears in Agent HQ without the emulator prefix. Token counts from Hermes are stored as reported numbers. Agent HQ does not turn them into money.

## Cancellation

If you stop an assignment in Agent HQ, the row becomes `cancelled` immediately. That means Agent HQ recorded the stop. It does not mean Hermes has stopped.

On its next poll the connector requests `POST /v1/runs/{id}/stop` when it still has the Hermes run id. Hermes answers `stopping`. That answer is not confirmation. The connector keeps reading the run and, only after Hermes reports `cancelled`, writes a `cancel_confirmed` event. The assignment stays `cancelled`. A stop that never reaches `cancelled` stays unconfirmed.

The connector claims each assignment with a lease. A second process with the same key can see open rows, but it does not start them unless it holds the lease. If a submit is interrupted and no Hermes run id was stored, the connector does not start a second run. It repeats the same idempotency key once only after the live gateway reports a durable idempotency store. Otherwise the assignment is marked `unknown_outcome` and is not submitted again. A second lost response is also left for review.

## Existing Hostinger gateway

Start with the read-only inspection. On the server, as the user that runs Hermes:

```text
curl -fsSL https://raw.githubusercontent.com/Badbunny21/AgentQH/feature/agent-hq-v2/connectors/hermes/vps/inspect.sh -o inspect.sh
less inspect.sh        # read it first
bash inspect.sh
```

`connectors/hermes/vps/inspect.sh` changes nothing. It reports how Hermes is installed (host, systemd, Docker), its version, whether the API server is enabled, which address port 8642 is bound to, whether Node is present, and whether the server can reach the AgentHQ staging functions. Keys and tokens are printed as set/empty and a length. It was exercised on macOS against a fake Hermes home and a fake API. Its Linux-only branches (`ss`, `systemctl`, `docker`) have not run on the real server yet.

The staging project `bdznqwdmwvbablnunhap` has the migrations and the five agent functions (28 November 2026). Use `AGENT_HQ_URL=https://bdznqwdmwvbablnunhap.supabase.co/functions/v1` for the first connection.

Hermes stays where it is. Do not install a second copy on a laptop, and do not recreate the running container or process. The connector is a separate Node process on that same machine. It calls `http://127.0.0.1:8642` and makes outbound HTTPS calls to Agent HQ. It does not open a public port, and it does not call Telegram.

Before changing the gateway environment:

1. Read the version with `hermes --version`. The connector's idempotency check matches the v0.23.4 runs API. An older build can accept an `Idempotency-Key` header and still start another run.
2. Keep `API_SERVER_HOST` at `127.0.0.1`. Set `API_SERVER_ENABLED=true` and a local `API_SERVER_KEY` only in `~/.hermes/.env`. Do not print that file.
3. If Docker publishes `8642` on `0.0.0.0`, the API is reachable from the internet even when the process binds loopback inside the container. Closing it properly means publishing `127.0.0.1:8642:8642` with the same data volume. Do that only after the volume path is confirmed. Do not change Telegram tokens, webhook URLs, profiles, memory, tools, or cron while doing it.
4. Point `AGENT_HQ_URL` at a staging project that already has `20261125160000_execution_reliability.sql` applied and the five agent functions deployed. Do not point the first connector at production.
5. Issue one `ahq_` key for one existing agent. Put it in `connectors/hermes/.env` on the server, with `HERMES_BASE_URL=http://127.0.0.1:8642` and `HERMES_API_KEY` set to the same value as `API_SERVER_KEY`.
6. Start `npm run connector:hermes` from the repository root on that server. The log must say whether Hermes reported a durable idempotency store. If it did not, lost submits are not retried.
7. Create one read-only research assignment. A live result does not start with `Development emulator`.

`session_id` is `agenthq-{commandId}`. The v0.23.4 API refuses to attach that id to a Telegram, CLI, or desktop session. The connector also does not call `/api/jobs`, so scheduled tasks are left alone. Tools already enabled on the Hermes profile can still run, so the first assignment should not ask for a message to be sent.

## Existing Hostinger deployment

Hermes is already running on Hostinger. Do not install a second copy, and do not run `hermes setup` again. The connector is a separate Node process on that same machine. It calls `http://127.0.0.1:8642` and makes outbound HTTPS calls to Agent HQ. It does not receive Telegram updates and it does not set webhooks.

The API server is off unless `API_SERVER_ENABLED=true`. Its default bind is `127.0.0.1`, port `8642`, with `Authorization: Bearer` set to `API_SERVER_KEY`. Leave `API_SERVER_HOST` at `127.0.0.1`. Do not set it to `0.0.0.0`. Do not publish port 8642 on a public interface. The official Docker example uses `-p 8642:8642`, which is public; an existing container that was started that way should be closed at the firewall, or recreated only with `-p 127.0.0.1:8642:8642` and the same data volume. Recreating is a restart. This repository does not do it.

`session_id` for an assignment is `agenthq-{commandId}`. Hermes refuses to attach that call to a Telegram, CLI, or desktop session. Scheduled jobs, memory files, and the Telegram bot stay in the existing Hermes profile. A tool inside that profile can still send a message if the model chooses it, so the first assignment should be read-only and the profile's messaging tools should be confirmed before the run.

Before any of that, read `GET /v1/capabilities` on the VPS and keep the bearer token on the machine. The connector allows one same-key replay only when `features.runs_idempotency.supported` and `durable` are both true. Hermes v0.23.4 source has that store, with 24-hour retention. An older process, or a store that failed to open, must not be treated as idempotent.

No SSH host for this VPS is configured on this Mac, so none of the steps above have been run against Hostinger. As of 28 November 2026 the connector has run against the hosted staging project only in development-emulator mode (`tests/staging/run.sh emulator`).

## Deployment

The edge functions in this branch add `open` and `cancellations` to the poll response and redact report text. Production keeps the previous behavior until those functions are deployed. Do not deploy them from this connector.
