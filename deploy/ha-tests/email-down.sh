#!/usr/bin/env bash
# HA-06 mail relay down: points the engine's and the BFF's mail at 192.0.2.1:587
# (never answers). Pass: no outage, no restarts; notifications wait in the engine's
# queue and go out once the relay is back (check the queue by hand, see the checklist).
. "$(dirname "$0")/lib.sh"
helm get values "$RELEASE" -n "$NS" -o yaml > /tmp/arcus-values-before.yaml
helm upgrade "$RELEASE" "$(dirname "$0")/../helm/arcus" -n "$NS" --reuse-values \
  --set engine.config.smtp.host=192.0.2.1 --set bff.env.SMTP_HOST=192.0.2.1 --set bff.env.SMTP_PORT=587 \
  --wait --timeout 15m >/dev/null
before=$(restarts); probe_start
sleep "${DOWN_S:-180}"
rc=0; probe_stop "mail relay down" "${MAX_OUTAGE_S:-0}" "$before" || rc=$?
helm upgrade "$RELEASE" "$(dirname "$0")/../helm/arcus" -n "$NS" -f /tmp/arcus-values-before.yaml --wait --timeout 15m >/dev/null
exit $rc
