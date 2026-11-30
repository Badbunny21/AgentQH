# Connecting the existing Hermes runtime on Hostinger

Do not start, restart, or change Hermes until this is separately authorized.

AgentHQ talks to Hermes only through the local connector process. The Hermes API must stay on a private address. Do not publish it on the public internet.

## What the connector needs

1. Hermes API server enabled on the Hostinger host (`API_SERVER_ENABLED=true`, `API_SERVER_KEY` set, listener on `127.0.0.1:8642` or another private port).
2. A private path from the machine that runs `connectors/hermes` to that listener. Prefer SSH local forwarding, a VPN, or a Tailscale/WireGuard address. Do not open `8642` to `0.0.0.0`.
3. AgentHQ staging project URL and the public anon key for the connector (`AGENT_HQ_URL`, `AGENT_HQ_ANON_KEY`).
4. An agent key created in AgentHQ for the staging agent (`AGENT_KEY`).
5. Explicit mode: `AGENTHQ_RUNTIME_MODE=hermes`.
6. Hermes settings: `HERMES_BASE_URL` pointing at the private forwarded URL, and `HERMES_API_KEY` matching the Hostinger `API_SERVER_KEY`.

## Recommended private path

On the laptop or bastion that will run the connector:

```bash
ssh -N -L 8642:127.0.0.1:8642 user@your-hostinger-host
```

Then set:

```bash
AGENTHQ_RUNTIME_MODE=hermes
HERMES_BASE_URL=http://127.0.0.1:8642
HERMES_API_KEY=...          # same as API_SERVER_KEY on Hostinger
AGENT_HQ_URL=https://<staging-project>.supabase.co/functions/v1
AGENT_HQ_ANON_KEY=...       # public staging key only
AGENT_KEY=...               # staging agent key
```

A successful Hermes startup line says the runtime is reachable and authenticated. It must not mention the emulator. Optional durable idempotency is reported separately and is not required for reachability.

## Staging registration order

1. Keep the website build on the reviewed staging pin in `website/config/stagingPin.cjs`. Do not replace it with a hash taken from the same build command.
2. Drain old connectors, deploy the new connector first while current edge functions still run, then deploy edge functions and the `submit_agent_report` migration. See `docs/STAGING_RELEASE.md`.
3. Register or select the staging agent in the signed-in app and create a fresh agent key.
4. Start only the new connector with the variables above.
5. Confirm a heartbeat appears for that agent.
6. Create the duplicate-invoice assignment using the text from `buildDuplicateInvoiceAssignmentText()` / the Controls page. Do not paste expected totals into the assignment.
7. Wait for the genuine result, then open the Work Receipt. Controls run from the source register when the receipt is stored.

## Do not

- Change Telegram settings.
- Point the connector at production.
- Put the service-role key in the connector.
- Expose the Hermes port publicly.
- Restart Hermes without authorization.
