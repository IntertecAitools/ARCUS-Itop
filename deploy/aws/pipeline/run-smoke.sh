#!/usr/bin/env bash
# PAT-05: the smoke test after a deploy (staging, each canary wave,
# production), through the public address as a user reaches it:
#   1. the web app's page loads (200, HTML)
#   2. the API answers: /api/auth/options and /api/status (200, JSON)
#   3. the answers come back within SMOKE_MAX_MS (default 3000)
#   4. the engine is reachable behind the API: /api/status is not reporting
#      a major outage of the service desk itself
# Retries for up to SMOKE_WAIT_S (default 180) while the new containers start.
# Exit 0 = pass, 1 = fail (the pipeline stops the release there).
#   SMOKE_URL=https://staging.example bash deploy/aws/pipeline/run-smoke.sh
set -uo pipefail

URL=${SMOKE_URL:?SMOKE_URL is required}
URL=${URL%/}
MAX_MS=${SMOKE_MAX_MS:-3000}
WAIT_S=${SMOKE_WAIT_S:-180}
CURL=${CURL:-curl}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# check <name> <path> <want content type> -> 0/1, prints one line
check() {
    local name=$1 path=$2 want=$3 out code type ms
    out=$("$CURL" -s -o "$TMP/body" -w '%{http_code} %{content_type} %{time_total}' -m 20 "$URL$path" 2>/dev/null) || out="000 - 0"
    read -r code type ms <<<"$out"
    ms=$(awk -v t="$ms" 'BEGIN { printf "%d", t * 1000 }')
    if [ "$code" != 200 ] || [[ "$type" != *"$want"* ]]; then
        echo "FAIL $name: $path answered $code ($type)"
        return 1
    fi
    if [ "$ms" -gt "$MAX_MS" ]; then
        echo "FAIL $name: $path took ${ms} ms (limit $MAX_MS)"
        return 1
    fi
    echo "ok   $name: $path $code in ${ms} ms"
}

run_once() {
    local bad=0
    check "web app" / text/html || bad=1
    check "sign-in options" /api/auth/options application/json || bad=1
    check "status" /api/status application/json || bad=1
    if [ "$bad" = 0 ] && grep -qiE '"(overall|status)" *: *"major' "$TMP/body"; then
        echo "FAIL status: the status page reports a major outage"
        bad=1
    fi
    return $bad
}

echo "Smoke test of $URL${EXPECT_TAG:+ (release $EXPECT_TAG)}"
deadline=$(( $(date +%s) + WAIT_S ))
attempt=1
while :; do
    if run_once; then
        echo "PASS (attempt $attempt)"
        exit 0
    fi
    if [ "$(date +%s)" -ge "$deadline" ]; then
        echo "Smoke test FAILED after $attempt attempts: roll back with run-deploy.sh and the previous tags (deploy/aws/README.md)."
        exit 1
    fi
    attempt=$((attempt + 1))
    sleep "${SMOKE_RETRY_S:-15}"
done
