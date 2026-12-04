#!/usr/bin/env bash
# HA-07 / ARC-13: a rolling upgrade under load. Starts the prober and (when
# LOAD_PASSWORD is set and perf accounts exist, see backend/scripts/load/) the load
# test through a port-forward to the web Service, then rolls every Deployment by
# upgrading the release (NEW_TAG, or the same tag with a changed pod annotation).
# Pass: prober outage 0 s (MAX_OUTAGE_S), load-test error rate under 0.1 %.
#
#   NEW_TAG=1.4.1 LOAD_PASSWORD=... ./rolling-upgrade.sh
. "$(dirname "$0")/lib.sh"
here=$(cd "$(dirname "$0")" && pwd)
out=${OUT:-$here/rolling-upgrade-$(date -u +%Y%m%dT%H%M)}
mkdir -p "$out"
before=$(restarts); probe_start
load_pid=""
if [ -n "${LOAD_PASSWORD:-}" ]; then
  $K port-forward "svc/$RELEASE-web" 18080:80 >/dev/null 2>&1 & pf=$!
  sleep 3
  node "$here/../../backend/scripts/load/load-test.mjs" http://127.0.0.1:18080 --tier small --duration "${LOAD_DURATION:-12m}" \
    --ramp 1m --warmup 1m --out "$out/load" > "$out/load.log" 2>&1 & load_pid=$!
  sleep 150   # ramp + warm-up before the upgrade
fi
# Without NEW_TAG only web and bff roll (the stateless tier); with it the engine
# rolls too, which is zero-downtime only on ReadWriteMany with 2+ engine pods.
now=$(date +%s)
set_args=(--set-string "web.podAnnotations.arcus/rolled-at=$now" --set-string "bff.podAnnotations.arcus/rolled-at=$now")
if [ -n "${NEW_TAG:-}" ]; then set_args+=(--set web.image.tag="$NEW_TAG" --set bff.image.tag="$NEW_TAG" --set engine.image.tag="$NEW_TAG"); fi
log "upgrading (${NEW_TAG:-same images, new pod annotation})"
start=$(date +%s)
helm upgrade "$RELEASE" "$here/../helm/arcus" -n "$NS" --reuse-values "${set_args[@]}" --wait --timeout 30m >/dev/null
log "upgrade done in $(( $(date +%s) - start )) s"
sleep 60
[ -n "$load_pid" ] && { wait "$load_pid" || true; kill "${pf:-}" 2>/dev/null || true; log "load report: $out/load/summary.md"; }
probe_stop "rolling upgrade under load (${NEW_TAG:-annotation})" "${MAX_OUTAGE_S:-0}" "$before" yes
