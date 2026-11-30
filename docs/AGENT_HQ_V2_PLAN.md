# Agent HQ 2.0 — technical plan

Audit date: 24 November 2026. Branch: `feature/agent-hq-v2`. Findings below come from the files in this repository, not from the public marketing site.

The public site at `https://agent-qh.vercel.app/` is a separate Vercel deployment. `README.md` states that `website/` currently differs from that deployment. This work does not deploy, and it does not replace `website/app/(marketing)/page.tsx`.

## 1. What is already implemented

The product today is a phone-first Expo application plus a user-scoped Supabase backend.

| Area | Evidence | State |
| --- | --- | --- |
| Mobile app | `App.tsx`, `src/screens/`, `src/navigation/RootNavigator.tsx` | Expo SDK 57, React 19.2, React Native 0.86. Preserved. |
| Auth | `src/contexts/AuthContext.tsx`, `src/screens/AuthScreen.tsx` | Email and password through Supabase Auth. Profile row is created by `handle_new_user` in `supabase/migrations/20260531000000_initial_schema.sql`. |
| Agents | `src/lib/agentsApi.ts`, `public.agents` | User-owned roster: name, role, emblem, gradient, status, origin, bio, avatar. |
| Workspaces | `supabase/migrations/20260531220000_workspaces.sql`, `src/lib/workspacesApi.ts` | A user can group their own agents. One agent belongs to at most one workspace (`workspace_agents_agent_unique`). |
| Mobile task board | `public.tasks`, `src/lib/tasksApi.ts`, `src/lib/taskBoardStatus.ts` | Stored states `open`, `doing`, `review`, `done`, plus `result`, `execution_error`, `executed_at`. These are not the runtime protocol. |
| Activity | `public.activities`, `src/lib/activitiesApi.ts` | Append-only records the app inserts. Types are constrained in `20260531160000_task_execution.sql`. |
| Command / report protocol | `supabase/functions/_shared/commandProtocol.ts`, `agent-key-issue`, `agent-commands-create`, `agent-commands-poll`, `agent-report`, migration `20261005000000_command_report_protocol.sql` | Real queue. Tested against an in-memory emulator in `tests/commandLoop.e2e.test.mjs`. README says it has not been verified with a live external agent. |
| Spend | `src/lib/aiSpendApi.ts`, `src/screens/AiSpendScreen.tsx` | Counts replies and task runs. Cost is always `null`. |
| Billing | `tests/noBilling.test.mjs`, `src/screens/UserProfileScreen.tsx` | The mobile client no longer sells plans. Stripe functions remain in `supabase/functions/stripe-*`. |
| Marketing site | `website/` Next.js 15.5, React 19.1, no Tailwind, no Supabase client | Landing, privacy, CSS tokens copied from the mobile palette in `website/app/globals.css`. |
| Design tokens | `src/constants/theme.ts` | Background `#06070a`, surfaces `#0d0f15` / `#13161f` / `#1c2030`, text `#f5f5f7`, lime `#a3e635`, cyan `#22d3ee`, magenta `#e879f9`, Inter. These override the approximate palette in the product brief. |

Baseline before this branch's code changes: `node --experimental-strip-types --test tests/*.mjs` — 24 tests, 0 failures.

## 2. What is simulated, incomplete, or easy to misread

- There is no Hermes client in the repository. `command -v hermes` on this machine returned nothing. The command loop is emulator-tested only (`README.md`, `tests/commandLoop.e2e.test.mjs`).
- `public.tasks.status` and `public.agent_commands.status` are different state machines. The mobile board must not be presented as live runtime progress. `src/lib/taskBoardStatus.ts` already says so.
- `agents.status` is a stored label. Polling sets it to `online` in `supabase/functions/_shared/restDb.ts` (`touchHeartbeat`). Nothing writes it back to `offline` when the heartbeat expires. Staleness is computed at 10 minutes (`STALE_AFTER_MS` in `commandProtocol.ts`).
- Stopping a command updates `agent_commands.status` to `cancelled` from the client (`src/lib/commandsApi.ts`). That does not prove the runtime stopped. An agent report of kind `stop` maps to `needs_review`, not `cancelled` (`commandProtocol.ts`).
- After a command is closed, later reports return 409 `command_already_closed`. A runtime therefore cannot write a cancellation receipt once the user has already marked the row cancelled.
- A command left in `claimed` is not returned by the next poll. A connector that crashes after the claim used to have no resume feed.
- Telegram import calls `setWebhook` (`supabase/functions/telegram-import/index.ts`, `telegram-connect/index.ts`). That remains a separate, invasive path. The new connector does not call it.
- `website/app/(marketing)/page.tsx` still describes Telegram/Discord import and shows Starter and Pro prices. That is the preserved landing page. It is not the commercial offer of the current mobile app, which removed paid plans.
- There is no organization, membership, department, approval, or cost table.

## 3. What can be reused

- The four command functions are the right foundation for a universal queue: the user creates work with a JWT, the runtime authenticates with `x-agent-key`, only the SHA-256 hash is stored, claims are conditional on `status=pending`, and reports are idempotent through `client_key`.
- Mobile data access patterns in `src/lib/*Api.ts` map directly onto the tables the web app reads.
- Visual tokens in `src/constants/theme.ts` and `website/app/globals.css`.
- `website/` is the right Next.js app. It is already App Router, TypeScript, and port 3001. Adding a second Next app would split deployment for no gain. Authenticated routes live under `/app`. The marketing page stays the `/` route.

## 4. Security findings

Row Level Security is enabled for the user-owned tables. Policies compare `auth.uid()` to `user_id` (or `profiles.id`). That isolates users from each other. It does not isolate organizations, because organizations do not exist. A workspace is not a tenant: `workspaces.user_id` is the owner, and there is no member table.

Edge functions use the service role (`supabase/functions/_shared/restDb.ts`), which bypasses RLS. `agent-key-issue` and `agent-commands-create` check the user JWT and filter by `user_id`. `agent-commands-poll` and `agent-report` check `x-agent-key` and set `verify_jwt = false` in `supabase/config.toml`. That is appropriate for a runtime that has no user session. The anon key is still a public project key; the agent key is the credential.

Issues addressed in this branch, in application code:

- PostgREST filters interpolated raw ids and `client_key` values. A crafted key could change the filter. Values now go through `eqFilter`, which quotes them.
- Report `message` and `step` were stored as submitted. They are now redacted for common token shapes and the step payload is size-capped. This is not a complete secret scanner. The UI renders report text as text.
- CORS allow-headers did not include `x-agent-key` (`supabase/functions/_shared/cors.ts`). Browser preflight would have blocked a future web poller. The connector itself runs server-side.

Issues recorded, not applied to any database:

- The owner update policy on `agent_commands` allows any column change as long as the new status is `cancelled` (`20261005000000_command_report_protocol.sql`). `supabase/migrations/20261124120000_command_owner_update_guard.sql` adds a trigger that lets the service role through and limits authenticated updates to cancelling an open command. It has not been applied. Apply it on a staging project and complete one command through the edge functions before production. If `auth.role()` does not see `service_role` in that project, the trigger fails closed and the queue stops updating.

Not fixed here, on purpose:

- No rate limit on key issue, create, poll, or report.
- No command expiry. Old `pending` rows stay claimable.
- CORS origin remains `*`, matching the existing functions.
- Avatar storage is world-readable (`20260531180000_agent_avatars.sql`).
- `docs/STRIPE_SETUP.md` contains a Supabase project URL. This plan does not repeat it. It is not a service-role key, and it is already committed.
- Cancellation cannot yet be confirmed. See the protocol section.

Agent report `step` is data. The web app does not interpret it as instructions.

## 5. Protocol decisions

The queue stays the source of truth. The web app reads `agent_commands` and `agent_reports` for operational work, and shows `tasks` in a separate section labeled as the mobile task board.

Poll response, backward compatible. Existing connectors only read `commands`.

```json
{
  "commands": [{ "id": "", "command": "", "created_at": "" }],
  "open": [{ "id": "", "command": "", "status": "claimed", "created_at": "" }],
  "cancellations": [{ "id": "" }]
}
```

- `commands`: rows this request moved from `pending` to `claimed`.
- `open`: this agent's `claimed`, `acknowledged`, and `in_progress` rows, so one connector can resume after a crash.
- `cancellations`: commands already stored as `cancelled` and updated in the last 30 minutes.

Run one connector per agent key. Two connectors sharing a key can both see `open` and both try to work. Hermes idempotency keys reduce double creation when both use the command id, but that is not a lock.

`cancelled` in the database means "the user marked it stopped in Agent HQ." The web label is "Stopped in Agent HQ", with that limitation visible. The connector calls Hermes `POST /v1/runs/{id}/stop` when it still has a run id. Hermes answers `{"status":"stopping"}` immediately (`hermes-agent` API server docs). That is a request, not confirmation. The connector does not write a report afterward, because the row is already closed and `agent-report` returns 409. A confirmed-cancel state needs a protocol change that the mobile client and the 409 rule do not support yet. That change waits for an explicit decision.

## 6. Hermes adapter

Official docs checked on 24 November 2026:

- Repository: `https://github.com/NousResearch/hermes-agent`
- API server: `https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server`
- Local listener documented as `http://127.0.0.1:8642`
- Auth: `Authorization: Bearer $API_SERVER_KEY`
- Create: `POST /v1/runs` with `input`, optional `session_id`, and `Idempotency-Key`
- Status: `GET /v1/runs/{run_id}` (`completed`, `failed`, `cancelled`, `interrupted`, `unknown`, `running`, `stopping`)
- Stop: `POST /v1/runs/{run_id}/stop` returns `stopping`
- Events: `GET /v1/runs/{run_id}/events` (SSE). The first connector polls status so it can retry without holding a stream.
- `unknown` after an authority restart is not terminal. This connector does not call `resolve-unknown`, because that acknowledges the lost turn will not finish.

No Hermes binary is installed in this environment, and no API key was provided. The connector runs the development emulator only when `AGENTHQ_RUNTIME_MODE=emulator` is set. It runs Hermes only when `AGENTHQ_RUNTIME_MODE=hermes` and both `HERMES_BASE_URL` and `HERMES_API_KEY` are set. It does not switch modes by guessing. Token counts returned by Hermes are stored as runtime-reported numbers. Cost stays null. Fractional and negative token counts are not stored as measurements.

The connector calls Agent HQ. It does not expose the Hermes port to the internet. The Hermes key stays in the connector environment, never in the Next.js bundle.

Live acceptance is still open: one assignment created in Agent HQ must be completed by a real Hermes process and shown in the web app. That has not happened.

## 7. Web application

`website/` serves both surfaces.

Public, existing landing preserved:

- `/` existing marketing page
- `/privacy` existing policy
- `/preview` new B2B page, labeled as a development preview
- `/pricing` states that no subscription is for sale
- `/login`, `/signup` Supabase email and password, same metadata shape as `AuthContext.signUp`

Authenticated:

- `/app` overview from `agents`, `agent_commands`, `agent_reports`, `tasks`
- `/app/workforce`, `/app/workforce/[agentId]`
- `/app/tasks`, `/app/tasks/[taskId]` (command id, with a fallback for a mobile task id)
- `/app/activity`
- `/app/approvals`
- `/app/clients` (existing workspaces, not client tenants)
- `/app/finances`
- `/app/integrations`
- `/app/settings`
- `/app/departments`, `/app/team`, `/app/controls` are explicit planned pages
- `/app/search`

Authorization is the Supabase session plus existing RLS. Middleware redirects anonymous users away from `/app`. The browser never receives a service-role key. `website/next.config.js` refuses to inline a JWT whose `role` is `service_role`.

The account switcher is not a control. The schema has one user per row. The shell says organization switching is unavailable. Workspace filtering is real and only hides agents linked in `workspace_agents` for the signed-in user.

Empty, failed, and loading states are rendered from query results. Counts are not replaced with zeros when a query fails. There is no fabricated heartbeat, cost, or progress percent.

The page refreshes from Postgres on a timer. Tables are not in a documented realtime publication, so this build does not claim a live stream.

## 8. Organizations (designed, not migrated)

Do not add organization tables until this shape is approved. Proposed additive model, all scoped by `organization_id`, with RLS through membership:

- `organizations`
- `organization_members` with roles `owner`, `administrator`, `manager`, `operator`, `viewer`
- `workspaces.organization_id` (today's user-owned workspaces become the owner's personal organization during a later backfill)
- `departments`
- agent, command, report, activity, and any future cost rows carry `organization_id`

Until that migration exists, the web app must not imply that a workspace is a client security boundary. Agency multi-client isolation is a product goal, not a current guarantee.

## 9. Phase status

Phase 1 and the local parts of Phase 2 and Phase 3 are on this branch. Verified on 24 November 2026:

- `npm test`: 34 passed, 0 failed. That includes the previous 24 tests plus protocol, connector, and dashboard-count tests.
- `npx tsc --noEmit` for the Expo project and for `website/`.
- `npm run build` in `website/` succeeded.
- Browser check of the production server: `/` still shows the existing landing, `/preview` and `/pricing` render the new copy, `/login` validates a short password without calling Supabase, and `/app/workforce` redirects to `/login?next=/app/workforce`.
- The signed-in shell was not opened. No account password was used, so overview, workforce, and tasks were not exercised against a live session.

## 9.1 What this branch does not claim

Not done, and not claimed:

- A real Hermes assignment round-trip
- Applying the owner-update migration, or any other migration, to production
- Organization membership, roles, and cross-tenant RLS tests against Postgres
- Department, team, approval enforcement, priced cost telemetry, billing
- Replacing the deployed landing page

## 10. Local startup

Mobile app, unchanged:

```text
npm ci
npm start
npm test
```

Desktop app:

```text
cd website
npm ci
npm run dev
```

The dev server uses port 3001. `website/next.config.js` reads `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` from the repository `.env` when `NEXT_PUBLIC_` copies are absent. Those are the public project values already used by Expo. Do not put a service-role key, Hermes key, or agent key in either variable.

Production build and types:

```text
cd website
npx tsc --noEmit
npm run build
```

Hermes connector, from the repository root:

```text
cp connectors/hermes/.env.example connectors/hermes/.env
# fill AGENT_HQ_URL, AGENT_HQ_ANON_KEY, AGENT_KEY
# set AGENTHQ_RUNTIME_MODE=emulator for the labeled emulator
# or AGENTHQ_RUNTIME_MODE=hermes with both HERMES_* values set
npm run connector:hermes
```

Setup detail is in `connectors/hermes/README.md`.

## 11. Remaining blockers

1. Hermes is not installed here, and no `API_SERVER_KEY` was provided. The emulator proves the adapter contract only.
2. Edge functions changed in this branch are not deployed. A connector pointed at production still runs the previous poll response until `agent-commands-poll` and `agent-report` are deployed.
3. The owner-update trigger is not applied.
4. Confirmed cancellation needs a protocol change.
5. Organization RLS does not exist, so a cross-organization test cannot be run honestly yet.
6. The preserved homepage still shows prototype prices. Replacing it needs approval.
