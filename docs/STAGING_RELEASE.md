# Staging release and rollback

This is the order for a later, separately approved staging check. Do not run it as part of the local release candidate.

The new connector sends a lease token on command reports. The current server ignores that field except when the report kind is `lease`, so a new connector can keep working while the current server is still deployed. An old connector does not send the token. After the new report function is deployed, that old connector is refused and, in its own code, deletes the local execution record without keeping the result.

## Deploy

1. Drain in-flight assignments. Wait until no connector is holding an unreported result.
2. Stop every old connector process. Confirm none is still running.
3. Deploy the new connector with `AGENTHQ_RUNTIME_MODE` set explicitly. Keep the current edge functions in place while this connector starts. A successful startup line for Hermes says the runtime is reachable and authenticated. It must not mention the emulator unless that mode was requested.
4. Confirm again that no old connector process remains.
5. Apply the database migrations, including `submit_agent_report` and `assignment_controls`. Deploy the edge functions after those migrations. Do not deploy them before the connectors have been replaced.
6. Remove `website/.next`, then build the website with the exact origin `https://bdznqwdmwvbablnunhap.supabase.co` and the public key whose SHA-256 is the digest in `website/config/stagingPin.cjs`. Replace the synthetic local pin with the reviewed staging digest before this build. Do not put the key in the repository.
7. Start the website with `next start` so the build stamp is checked. A copied static bundle, or a host that serves an old `.next` directory without `next start`, does not run that check. Do not publish a stamp whose `pinKind` is `synthetic-local-validation`.

Hosted project checks stay a separate approval. This document does not authorize them.

## Rollback

1. Stop the new connectors. Do not start an older connector against a state file that contains `pendingDelivery`. Quarantine those files and record the pending result, error, stop, or cancellation text for a person to review. An older connector does not understand that field and can read the runtime again.
2. Redeploy the previous edge functions.
3. Start the previous connector only for assignments that have no quarantined pending result.
4. Restore the previous website build only if it was the build that staging was already serving. Do not serve a `.next` directory whose stamp does not match that build.

In-flight results that the new connector already stored locally stay in the quarantined state file. They are not deleted by the rollback and they are not submitted again by an old process.
