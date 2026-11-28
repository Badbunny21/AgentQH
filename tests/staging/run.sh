#!/usr/bin/env bash
# Runs the hosted HTTP checks against the AgentHQ staging project.
#
# Keys are read from the Supabase CLI session (`supabase login`) at run time.
# They are held in this process only. They are not printed and not written to disk.
#
# Usage:
#   tests/staging/run.sh              # every check, then delete the synthetic users
#   tests/staging/run.sh http         # deployed functions, hosted auth and row level security
#   tests/staging/run.sh emulator     # the real connector process, in development-emulator mode
#   STAGING_KEEP=1 tests/staging/run.sh http
set -euo pipefail

STAGING_REF="${STAGING_REF:-bdznqwdmwvbablnunhap}"
PRODUCTION_REF="bucmsetslcfmgbqwvilb"

if [ "$STAGING_REF" = "$PRODUCTION_REF" ]; then
  echo "Refusing to run against the production project." >&2
  exit 2
fi

keys_json="$(supabase projects api-keys --project-ref "$STAGING_REF" -o json 2>/dev/null)"

read_key() {
  KEYS_JSON="$keys_json" python3 -c '
import json, os, sys
wanted = sys.argv[1]
for item in json.loads(os.environ["KEYS_JSON"]):
    if item.get("name") == wanted and item.get("type") == "legacy":
        sys.stdout.write(item.get("api_key") or "")
        break
' "$1"
}

STAGING_ANON_KEY="$(read_key anon)"
STAGING_SERVICE_ROLE_KEY="$(read_key service_role)"
unset keys_json

if [ -z "$STAGING_ANON_KEY" ] || [ -z "$STAGING_SERVICE_ROLE_KEY" ]; then
  echo "Could not read the staging API keys. Run 'supabase login' first." >&2
  exit 2
fi

export STAGING_SUPABASE_URL="https://${STAGING_REF}.supabase.co"
export STAGING_ANON_KEY STAGING_SERVICE_ROLE_KEY

cd "$(dirname "$0")/../.."

status=0
case "${1:-all}" in
  http)     node tests/staging/hosted.http.mjs || status=$? ;;
  emulator) node tests/staging/connector.emulator.mjs || status=$? ;;
  all)
    node tests/staging/hosted.http.mjs || status=$?
    echo
    node tests/staging/connector.emulator.mjs || status=$?
    ;;
  *) echo "Unknown check '$1'. Use http, emulator or all." >&2; exit 2 ;;
esac
exit "$status"
