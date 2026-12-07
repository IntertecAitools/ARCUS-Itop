#!/usr/bin/env bash
# Post-install / post-deploy smoke test (INS-07). The last step of
# deploy/aws/server/deploy.sh and of the install in docs/deployment.md.
# Read-only: it creates nothing and signs nobody in.
#
#   post-deploy-smoke.sh [--url http://127.0.0.1:8088] [--bff-container <id>] [--log <file>]
#
# Checks, each with a PASS/FAIL line:
#   1. web: GET /healthz answers 200 "ok" (nginx serves);
#   2. the single-page app: GET / is HTML with the app's root element, and
#      /config.js carries the installation's names;
#   3. the API through nginx: /api/auth/options and /api/status answer
#      without a 5xx (nginx -> BFF works; a 502/503/504 means the BFF is down);
#   4. with --bff-container: inside the BFF, /health (process and schema) and
#      /health/upstream (the BFF signs in to the engine) answer "ok".
# backend/scripts/smoke.ts is the deeper, developer-side check (it needs the
# source tree and tsx, which the production image does not carry).
#
# Exit 0 when every check passes, 1 otherwise. With --log the lines are also
# appended to that file.
set -uo pipefail

URL=http://127.0.0.1:8088 BFF="" LOG="" TRIES=${SMOKE_TRIES:-6}
while [ $# -gt 0 ]; do
  case "$1" in
    --url) URL=${2%/}; shift 2 ;;
    --bff-container) BFF=$2; shift 2 ;;
    --log) LOG=$2; shift 2 ;;
    -h|--help) sed -n '2,22p' "$0"; exit 0 ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done

passed=0 failed=0
say() {
  local line
  line="[smoke $(date -u +%FT%TZ)] $*"
  echo "$line"
  if [ -n "$LOG" ]; then echo "$line" >> "$LOG"; fi
}
check() { # name command...
  local name=$1 out
  shift
  # A few tries: containers that just turned healthy may still be warming up.
  for i in $(seq 1 "$TRIES"); do
    if out=$("$@" 2>&1); then
      passed=$((passed + 1)); say "PASS  $name${out:+ -- $out}"; return 0
    fi
    [ "$i" -lt "$TRIES" ] && sleep 5
  done
  failed=$((failed + 1)); say "FAIL  $name -- ${out:-no answer}"; return 1
}

body() { curl -fsS --max-time 15 "$URL$1"; }
status() { curl -s -o /dev/null --max-time 15 -w '%{http_code}' "$URL$1"; }

healthz() { [ "$(body /healthz)" = ok ] && echo "ok"; }
spa() {
  local html
  html=$(body /) || return 1
  grep -qi '<div id="root"' <<<"$html" || { echo "no root element in /"; return 1; }
  echo "index.html served"
}
config_js() { grep -q '__APP_CONFIG__' <<<"$(body /config.js)" && echo "names present"; }
api_up() { # path
  local code
  code=$(status "$1")
  case "$code" in
    2??|3??|4??) echo "HTTP $code" ;;
    *) echo "HTTP ${code:-none}"; return 1 ;;
  esac
}
in_bff() { # path
  local out
  out=$(docker exec "$BFF" wget -qO- "http://127.0.0.1:4000$1") || { echo "$out"; return 1; }
  grep -q '"status":"ok"' <<<"$out" || { echo "$out"; return 1; }
  echo "status ok"
}

say "smoke test against $URL${BFF:+ (BFF container ${BFF:0:12})}"
check "web /healthz" healthz
check "single-page app /" spa
check "installation names /config.js" config_js
check "API through nginx /api/auth/options" api_up /api/auth/options
check "API through nginx /api/status" api_up /api/status
if [ -n "$BFF" ]; then
  check "BFF /health (process, schema)" in_bff /health
  check "BFF /health/upstream (signs in to the engine)" in_bff /health/upstream
fi
say "result: $passed passed, $failed failed"
[ "$failed" = 0 ]
