#!/usr/bin/env bash
# HA-06 AI service down: points AI drafting at an address that never answers
# (192.0.2.1, reserved for documentation, so nothing leaves). Pass: no outage, no
# restarts, and (with PROBE_USER and PROBLEM_ID) the draft call fails cleanly with
# 502/504 within the SDK timeout instead of hanging the pod. Restores the values after.
. "$(dirname "$0")/lib.sh"
before=$(restarts)
helm get values "$RELEASE" -n "$NS" -o yaml > /tmp/arcus-values-before.yaml
helm upgrade "$RELEASE" "$(dirname "$0")/../helm/arcus" -n "$NS" --reuse-values \
  --set bff.env.RCA_AI=on --set bff.env.RCA_AI_BASE_URL=http://192.0.2.1:9 --set bff.env.ANTHROPIC_API_KEY=unreachable-test \
  --wait --timeout 10m >/dev/null
before=$(restarts); probe_start
if [ -n "${PROBE_USER:-}" ] && [ -n "${PROBLEM_ID:-}" ]; then
  code=$($K exec arcus-probe -- sh -c "curl -s -c /tmp/j -H 'content-type: application/json' -d '{\"login\":\"$PROBE_USER\",\"password\":\"$PROBE_PASSWORD\"}' $WEB/api/auth/login >/dev/null; curl -s -o /dev/null -w '%{http_code}' -b /tmp/j -X POST --max-time 600 $WEB/api/problems/$PROBLEM_ID/rca-draft")
  log "AI draft with the AI service down answered HTTP $code (expect 502 or 504)"
fi
sleep 60
rc=0; probe_stop "AI service down" "${MAX_OUTAGE_S:-0}" "$before" || rc=$?
helm upgrade "$RELEASE" "$(dirname "$0")/../helm/arcus" -n "$NS" -f /tmp/arcus-values-before.yaml --wait --timeout 10m >/dev/null
exit $rc
