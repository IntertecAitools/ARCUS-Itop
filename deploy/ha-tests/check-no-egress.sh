#!/usr/bin/env bash
# ARC-14 runtime proof: from inside a BFF pod and an engine pod, try to open a
# connection to the internet. With networkPolicy.egress.restrict=true
# (values-airgap.yaml) every attempt must fail; the release's own services must
# still answer. TARGET defaults to 1.1.1.1:443 (only a TCP connect is attempted).
. "$(dirname "$0")/lib.sh"
TARGET=${TARGET:-1.1.1.1:443}
host=${TARGET%:*} port=${TARGET##*:}
fail=0
bff=$(pods bff | head -1); engine=$(pods engine | head -1)
reached=$($K exec "$bff" -- node -e "const s=require('net').connect($port,'$host');s.setTimeout(5000);s.on('connect',()=>{console.log('CONNECTED');process.exit(0)});s.on('timeout',()=>process.exit(1));s.on('error',()=>process.exit(1))" 2>/dev/null || true)
if [ "$reached" = CONNECTED ]; then
  log "FAIL: bff pod reached $TARGET"; fail=1; else log "ok: bff pod cannot reach $TARGET"; fi
if $K exec "$engine" -c engine -- curl -s -o /dev/null --max-time 5 "https://$host:$port/" 2>/dev/null; then
  log "FAIL: engine pod reached $TARGET"; fail=1; else log "ok: engine pod cannot reach $TARGET"; fi
if $K exec "$bff" -- node -e "fetch('http://$RELEASE-engine:80/webservices/rest.php').then(r=>{console.log(r.status);process.exit(0)},()=>process.exit(1))" >/dev/null 2>&1; then
  log "ok: bff still reaches the engine"; else log "FAIL: bff cannot reach the engine"; fail=1; fi
[ -f "$RESULTS" ] || printf '| When (UTC) | Test | Calls | Failed | Longest outage (s) | Allowed (s) | Restarts | Result |\n|---|---|---|---|---|---|---|---|\n' > "$RESULTS"
printf '| %s | no egress to %s | - | - | - | - | - | %s |\n' "$(date -u +%Y-%m-%dT%H:%MZ)" "$TARGET" "$([ $fail = 0 ] && echo PASS || echo FAIL)" >> "$RESULTS"
exit $fail
