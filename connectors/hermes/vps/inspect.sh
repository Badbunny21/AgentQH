#!/usr/bin/env bash
# AgentHQ: read-only inspection of a server that already runs Hermes.
#
# Run this ON THE SERVER (the Hostinger VPS), as the user that runs Hermes:
#
#   bash inspect.sh
#
# It changes nothing. It does not install, restart, write, or open anything, and
# it never contacts Telegram. It prints facts AgentHQ needs to connect one
# existing Hermes agent: how Hermes is installed, whether its private API server
# is on, which address it listens on, and whether this server can reach AgentHQ.
#
# It does not print secrets. Keys and tokens are reported as set/empty and a
# length. Paste the whole output back into the chat.

set -u
AGENT_HQ_STAGING_URL="${AGENT_HQ_STAGING_URL:-https://bdznqwdmwvbablnunhap.supabase.co/functions/v1}"
API_PORT_DEFAULT=8642

have() { command -v "$1" >/dev/null 2>&1; }
section() { printf '\n== %s ==\n' "$1"; }

# Reads an env file on stdin. Prints only the listed settings. Secrets become set/empty + length.
report_env() {
  awk '
    /^[ \t]*#/ || !/=/ { next }
    {
      key = $0; sub(/=.*/, "", key); sub(/^[ \t]*(export[ \t]+)?/, "", key); sub(/[ \t]+$/, "", key)
      val = substr($0, index($0, "=") + 1); gsub(/^[ \t"\047]+|[ \t"\047]+$/, "", val)
      if (key ~ /^API_SERVER_(ENABLED|HOST|PORT)$/) { printf "    %s=%s\n", key, val; seen[key] = 1 }
      else if (key == "API_SERVER_KEY") { printf "    API_SERVER_KEY=<%s, %d chars>\n", (length(val) ? "set" : "empty"), length(val); seen[key] = 1 }
      else if (key ~ /^TELEGRAM_(BOT_TOKEN|WEBHOOK_URL)$/) { printf "    %s=<%s>\n", key, (length(val) ? "set" : "empty") }
    }
    END {
      if (!seen["API_SERVER_ENABLED"]) print "    API_SERVER_ENABLED=<not in this file>"
      if (!seen["API_SERVER_KEY"]) print "    API_SERVER_KEY=<not in this file>"
    }'
}

# Reads an env file on stdin and prints the value of one key. Used only to make a local request.
env_value() {
  awk -v want="$1" '
    /^[ \t]*#/ || !/=/ { next }
    {
      key = $0; sub(/=.*/, "", key); sub(/^[ \t]*(export[ \t]+)?/, "", key); sub(/[ \t]+$/, "", key)
      if (key == want) { val = substr($0, index($0, "=") + 1); gsub(/^[ \t"\047]+|[ \t"\047]+$/, "", val); print val; exit }
    }'
}

echo "AgentHQ Hermes inspection (read-only)"
echo "time_utc=$(date -u +%Y-%m-%dT%H:%M:%SZ)"

section "system"
echo "os=$( (. /etc/os-release 2>/dev/null && echo "$PRETTY_NAME") || uname -sr)"
echo "arch=$(uname -m)"
echo "user=$(id -un) uid=$(id -u)"
have nproc && echo "cpus=$(nproc)"
have free && free -m | awk 'NR==2 { printf "memory_mb total=%s available=%s\n", $2, $7 }'

section "hermes on the host"
if have hermes; then
  echo "hermes_path=$(command -v hermes)"
  echo "hermes_version=$(hermes --version 2>&1 | head -n 1)"
else
  echo "hermes command: not on PATH for this user"
fi
HERMES_DIR="${HERMES_HOME:-$HOME/.hermes}"
if [ -d "$HERMES_DIR" ]; then
  echo "hermes_home=$HERMES_DIR"
  [ -f "$HERMES_DIR/config.yaml" ] && echo "config.yaml: present" || echo "config.yaml: absent"
  if [ -d "$HERMES_DIR/profiles" ]; then
    echo "profiles: $(find "$HERMES_DIR/profiles" -mindepth 1 -maxdepth 1 -type d -exec basename {} \; 2>/dev/null | sort | tr '\n' ' ')"
  else
    echo "profiles: none (single default profile)"
  fi
  if [ -r "$HERMES_DIR/.env" ]; then
    echo ".env settings in $HERMES_DIR/.env:"
    report_env < "$HERMES_DIR/.env"
  else
    echo ".env: not readable at $HERMES_DIR/.env"
  fi
  if [ -r "$HERMES_DIR/config.yaml" ]; then
    if grep -qE '^[[:space:]]*api_server[[:space:]]*:' "$HERMES_DIR/config.yaml"; then
      echo "config.yaml has an api_server block (host/port/enabled lines only):"
      awk '/^[ \t]*api_server[ \t]*:/ { on = 1; indent = match($0, /[^ ]/); print "    " $0; next }
           on { cur = match($0, /[^ ]/); if (cur <= indent && $0 !~ /^[ \t]*$/) { on = 0; next }
                if ($0 ~ /(host|port|enabled)[ \t]*:/) print "    " $0 }' "$HERMES_DIR/config.yaml"
    else
      echo "config.yaml: no api_server block"
    fi
  fi
else
  echo "hermes_home: $HERMES_DIR does not exist for this user"
fi

section "how hermes is running"
if have systemctl; then
  systemctl list-units --type=service --all --no-legend 2>/dev/null | grep -i hermes | awk '{ print "system unit: " $1, $3, $4 }'
  systemctl --user list-units --type=service --all --no-legend 2>/dev/null | grep -i hermes | awk '{ print "user unit:   " $1, $3, $4 }'
fi
# Process names only. Arguments are not printed because they can contain tokens.
ps -eo pid=,user=,etime=,comm= 2>/dev/null | grep -i hermes | grep -v inspect | awk '{ print "process: pid=" $1, "user=" $2, "uptime=" $3, "name=" $4 }'
if have pm2; then pm2 jlist 2>/dev/null | grep -oE '"name":"[^"]*hermes[^"]*"' | sed 's/^/pm2: /'; fi
if have docker; then
  docker ps --format '{{.Names}}\t{{.Image}}\t{{.Status}}' 2>/dev/null | grep -i hermes | while IFS="$(printf '\t')" read -r name image status; do
    echo "docker container: name=$name image=$image status=$status"
    echo "  published ports: $(docker port "$name" 2>/dev/null | tr '\n' ';')"
    echo "  version: $(docker exec "$name" hermes --version 2>&1 | head -n 1)"
    echo "  container environment (selected names only):"
    docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$name" 2>/dev/null | report_env
    for candidate in /root/.hermes/.env /home/hermes/.hermes/.env /data/.env /opt/data/.env; do
      if docker exec "$name" test -r "$candidate" 2>/dev/null; then
        echo "  .env inside the container at $candidate:"
        docker exec "$name" cat "$candidate" 2>/dev/null | report_env
      fi
    done
  done
else
  echo "docker: not installed"
fi

section "api server listener"
PORT="$API_PORT_DEFAULT"
if [ -r "$HERMES_DIR/.env" ]; then
  configured="$(env_value API_SERVER_PORT < "$HERMES_DIR/.env")"
  [ -n "$configured" ] && PORT="$configured"
fi
echo "expected_port=$PORT"
if have ss; then
  listeners="$(ss -ltn 2>/dev/null | awk -v p=":$PORT" '$4 ~ p"$" { print $4 }')"
  if [ -n "$listeners" ]; then
    for address in $listeners; do
      case "$address" in
        127.0.0.1:*|\[::1\]:*) echo "listening=$address (loopback only: private)";;
        *) echo "listening=$address (NOT loopback: reachable from other machines unless a firewall blocks it)";;
      esac
    done
  else
    echo "listening=nothing is listening on port $PORT"
  fi
else
  echo "ss: not available"
fi
if have curl; then
  health="$(curl -s -m 5 "http://127.0.0.1:$PORT/health" 2>/dev/null)"
  echo "GET /health -> ${health:-no response}"
  api_key=""
  [ -r "$HERMES_DIR/.env" ] && api_key="$(env_value API_SERVER_KEY < "$HERMES_DIR/.env")"
  if [ -n "$health" ] && [ -n "$api_key" ]; then
    capabilities="$(curl -s -m 8 -H "Authorization: Bearer $api_key" "http://127.0.0.1:$PORT/v1/capabilities" 2>/dev/null)"
    if have python3; then
      printf '%s' "$capabilities" | python3 -c '
import json, sys
try:
    data = json.load(sys.stdin)
except Exception:
    print("GET /v1/capabilities -> not JSON (wrong key or server error)"); sys.exit(0)
features = data.get("features") or {}
print("GET /v1/capabilities ->", json.dumps({
    "platform": data.get("platform"),
    "run_submission": features.get("run_submission"),
    "runs_idempotency": features.get("runs_idempotency"),
    "run_stop": features.get("run_stop"),
    "error": data.get("error"),
}))'
    else
      echo "GET /v1/capabilities -> $(printf '%s' "$capabilities" | head -c 600)"
    fi
  elif [ -n "$health" ]; then
    echo "GET /v1/capabilities -> skipped (no API_SERVER_KEY readable by this user; that is fine)"
  fi
  unset api_key
fi
if have ufw; then
  ufw_state="$(ufw status 2>/dev/null | head -n 1)"
  echo "ufw: ${ufw_state:-status needs root}"
  ufw status 2>/dev/null | grep -E "(^| )$PORT(/| |$)" | sed 's/^/ufw rule: /'
fi

section "what the connector needs"
if have node; then echo "node=$(node --version)"; else echo "node: not installed"; fi
have npm && echo "npm=$(npm --version)"
have git && echo "git=$(git --version | awk '{ print $3 }')"
if have curl; then
  code="$(curl -s -o /dev/null -m 10 -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "$AGENT_HQ_STAGING_URL/agent-commands-poll" 2>/dev/null)"
  case "$code" in
    401) echo "outbound https to AgentHQ staging: reachable (HTTP 401 without a key, as expected)";;
    000) echo "outbound https to AgentHQ staging: NOT reachable (no response)";;
    *)   echo "outbound https to AgentHQ staging: unexpected HTTP $code";;
  esac
else
  echo "curl: not installed"
fi

echo
echo "End of inspection. Nothing was changed."
