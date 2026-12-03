#!/usr/bin/env bash
# Capacity readings for the CloudWatch alarms (readiness HA-13), every minute
# from cron (install.sh): memory, root disk and MySQL connections, each as a
# percentage, into the namespace Arcus/Server. CPU comes from EC2 itself.
# Settings: /etc/arcus-monitoring.env (REGION, PROJECT).
#   arcus-metrics.sh            reads and sends
#   arcus-metrics.sh --print    reads and prints, sends nothing (for checking)
set -uo pipefail

# shellcheck source=/dev/null
[ -f /etc/arcus-monitoring.env ] && . /etc/arcus-monitoring.env
PROJECT=${PROJECT:-arcus-servicedesk}
REGION=${REGION:-us-east-1}
MEMINFO=${MEMINFO:-/proc/meminfo}

# (MemTotal - MemAvailable) / MemTotal: what the kernel could not free.
memory_percent() {
    awk '/^MemTotal:/ {t=$2} /^MemAvailable:/ {a=$2}
         END { if (t > 0) printf "%.1f", (t - a) * 100 / t }' "$MEMINFO"
}

disk_percent() {
    df --output=pcent / | tail -n 1 | tr -dc '0-9'
}

# Threads_connected / max_connections in the bundled MySQL, asked inside the
# db container with its own root password (never on this host's command line).
# Prints nothing when the bundled database is not running (external MySQL).
db_connections_percent() {
    local cid out
    cid=$(docker ps -q --filter label=com.docker.compose.service=db --filter status=running | head -n 1)
    [ -n "$cid" ] || return 0
    # shellcheck disable=SC2016 # expanded inside the container, on purpose
    out=$(docker exec "$cid" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -N -B -e "SELECT (SELECT VARIABLE_VALUE FROM performance_schema.global_status WHERE VARIABLE_NAME = '\''Threads_connected'\''), @@max_connections"' 2>/dev/null) || return 0
    awk '{ if ($2 > 0) printf "%.1f", $1 * 100 / $2 }' <<<"$out"
}

mem=$(memory_percent)
disk=$(disk_percent)
db=$(db_connections_percent)

data=()
add() { [ -n "$2" ] && data+=("MetricName=$1,Value=$2,Unit=Percent,Dimensions=[{Name=Server,Value=$PROJECT}]"); }
add MemoryUsedPercent "$mem"
add DiskUsedPercent "$disk"
add DbConnectionsPercent "$db"

if [ "${1:-}" = --print ]; then
    printf '%s\n' "${data[@]}"
    exit 0
fi
[ ${#data[@]} -gt 0 ] || exit 0
aws cloudwatch put-metric-data --region "$REGION" --namespace Arcus/Server --metric-data "${data[@]}"
