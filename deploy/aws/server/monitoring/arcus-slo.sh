#!/usr/bin/env bash
# Internal SLO readings (readiness HA-10, docs/operations/slo.md), every
# minute from cron (install.sh), into the namespace Arcus/SLO:
#   Availability     100 when the whole chain answered (nginx, BFF, and the
#                    BFF signed in to the system of record), else 0; its
#                    average over a period is the availability in percent.
#   ProbeLatencyMs   how long that check took.
#   Requests, Errors5xx, Within1sPercent, Within3sPercent, LatencyP95Ms,
#   LatencyP99Ms     real API traffic in the last complete minute, from the
#                    BFF's /health/slo (read inside its container).
# Settings: /etc/arcus-monitoring.env (REGION, PROJECT, WEB_PORT).
#   arcus-slo.sh            reads and sends
#   arcus-slo.sh --print    reads and prints, sends nothing (for checking)
set -uo pipefail

# shellcheck source=/dev/null
[ -f /etc/arcus-monitoring.env ] && . /etc/arcus-monitoring.env
PROJECT=${PROJECT:-arcus-servicedesk}
REGION=${REGION:-us-east-1}
WEB_PORT=${WEB_PORT:-8088}

bff_container() {
    docker ps -q --filter label=com.docker.compose.service=bff --filter status=running | head -n 1
}

# A monotonic clock (seconds since boot), so a clock step during the probe
# (NTP) cannot give a negative or inflated latency; the wall clock elsewhere.
now_ms() {
    local up
    if read -r up _ </proc/uptime 2>/dev/null; then
        echo $(( 10#${up%.*} * 1000 + 10#${up#*.} * 10 ))
    else
        date +%s%3N
    fi
}

# 1) Availability: the page through nginx, then the BFF's upstream check
# (which signs in as the service account), both within 10 seconds.
start=$(now_ms)
up=0
cid=$(bff_container)
if curl -fsS -m 10 -o /dev/null "http://127.0.0.1:$WEB_PORT/healthz" &&
    [ -n "$cid" ] && docker exec "$cid" wget -q -T 10 -O /dev/null http://127.0.0.1:4000/health/upstream; then
    up=100
fi
probe_ms=$(( $(now_ms) - start ))
[ "$probe_ms" -ge 0 ] || probe_ms=0

# 2) Real traffic, last complete minute.
declare -A s=()
if [ -n "$cid" ]; then
    while read -r key value; do
        [ -n "$key" ] && s[$key]=$value
    done < <(docker exec "$cid" wget -q -T 5 -O - "http://127.0.0.1:4000/health/slo?minutes=1&format=lines" 2>/dev/null)
fi

pct() { awk -v v="$1" 'BEGIN { printf "%.2f", v * 100 }'; }

data=()
add() { [ -n "$2" ] && data+=("MetricName=$1,Value=$2,Unit=$3,Dimensions=[{Name=Server,Value=$PROJECT}]"); }
add Availability "$up" Percent
add ProbeLatencyMs "$probe_ms" Milliseconds
if [ -n "${s[requests]:-}" ]; then
    add Requests "${s[requests]}" Count
    add Errors5xx "${s[errors5xx]}" Count
    # Response-time figures only for a minute that had traffic.
    if [ "${s[timed]:-0}" -gt 0 ]; then
        add Within1sPercent "$(pct "${s[within1s]}")" Percent
        add Within3sPercent "$(pct "${s[within3s]}")" Percent
        add LatencyP95Ms "${s[p95Ms]}" Milliseconds
        add LatencyP99Ms "${s[p99Ms]}" Milliseconds
    fi
fi

if [ "${1:-}" = --print ]; then
    printf '%s\n' "${data[@]}"
    exit 0
fi
aws cloudwatch put-metric-data --region "$REGION" --namespace Arcus/SLO --metric-data "${data[@]}"
