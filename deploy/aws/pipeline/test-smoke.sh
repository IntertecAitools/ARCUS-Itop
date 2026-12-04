#!/usr/bin/env bash
# Tests run-smoke.sh with a stubbed curl (no network).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }

# The stub reads its answers from $T/answers: "<path> <code> <type> <seconds> <body>".
cat > "$T/curl" <<'EOF'
#!/usr/bin/env bash
out="" url=""
while [ $# -gt 0 ]; do
  case $1 in -o) out=$2; shift 2 ;; -w|-m) shift 2 ;; -s) shift ;; *) url=$1; shift ;; esac
done
path=/${url#*://*/}; [ "$path" = "/$url" ] && path=/
line=$(grep -E "^$path " "$ANSWERS" | head -n 1)
read -r _ code type secs body <<<"$line"
printf '%s' "${body:-}" > "$out"
printf '%s %s %s' "${code:-000}" "${type:--}" "${secs:-0}"
EOF
chmod +x "$T/curl"
export CURL="$T/curl" ANSWERS="$T/answers" SMOKE_URL=https://staging.example SMOKE_WAIT_S=0 SMOKE_RETRY_S=0

good() {
  cat > "$T/answers" <<'EOF'
/ 200 text/html 0.2 <html></html>
/api/auth/options 200 application/json 0.1 {}
/api/status 200 application/json 0.3 {"overall":"operational"}
EOF
}

good
bash "$HERE/run-smoke.sh" >/dev/null || fail "a healthy site failed"

good; sed -i 's|^/api/status 200|/api/status 502|' "$T/answers"
if bash "$HERE/run-smoke.sh" >/dev/null; then fail "a 502 passed"; fi

good; sed -i 's|0.3 {"overall"|4.5 {"overall"|' "$T/answers"
if bash "$HERE/run-smoke.sh" >/dev/null; then fail "a slow answer passed"; fi

good; sed -i 's|"operational"|"major_outage"|' "$T/answers"
if bash "$HERE/run-smoke.sh" >/dev/null; then fail "a major outage passed"; fi

good; sed -i 's|^/ 200 text/html|/ 200 application/json|' "$T/answers"
if bash "$HERE/run-smoke.sh" >/dev/null; then fail "a non-HTML front page passed"; fi
# One component down but the service as a whole up: the release goes on.
good; sed -i 's|{"overall":"operational"}|{"overall":"degraded","components":[{"status":"major_outage"}]}|' "$T/answers"
bash "$HERE/run-smoke.sh" >/dev/null || fail "one component's outage stopped the release"
echo "run-smoke: all tests passed"
