#!/usr/bin/env bash
# The diagnostic bundle (readiness OPS-10): one command collects what support
# needs to look into a problem on a server running the Docker compose stack:
# health, container state, recent logs, settings, monitoring and backup state.
# Every text file goes through arcus-mask.sh (passwords, keys, tokens, emails,
# names, addresses masked) before it is written into the bundle, and the
# bundle is checked for anything that still looks like an email or a secret.
#
#   sudo arcus-diag.sh [--out DIR] [--since 24h] [--lines 5000] [--project arcus]
#
# Prints the bundle's path: DIR/arcus-diag-<host>-<UTC time>.tar.gz, readable
# by root only. Nothing is sent anywhere; attach it to the support ticket.
# docs/operations/diagnostic-bundle.md lists what is in it.
set -uo pipefail

HERE=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)
MASK="$HERE/arcus-mask.sh"
OUT=/tmp
SINCE=24h
LINES=5000
PROJECT=${ARCUS_STACK:-arcus}
ROOT=${ARCUS_ROOT:-/opt/arcus}
WEB_PORT=${WEB_PORT:-}

while [ $# -gt 0 ]; do
    case "$1" in
        --out) OUT=$2; shift 2 ;;
        --since) SINCE=$2; shift 2 ;;
        --lines) LINES=$2; shift 2 ;;
        --project) PROJECT=$2; shift 2 ;;
        -h|--help) sed -n '2,14p' "$0"; exit 0 ;;
        *) echo "unknown option: $1" >&2; exit 2 ;;
    esac
done

STAMP=$(date -u +%Y%m%dT%H%M%SZ)
HOST=$(hostname -s 2>/dev/null || hostname)
NAME="arcus-diag-$HOST-$STAMP"
umask 077
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
B="$WORK/$NAME"
mkdir -p "$B/logs" "$B/containers"

# Runs a command, writes its masked output (and any error) under a heading.
section() { # file title command...
    local file=$1 title=$2
    shift 2
    {
        echo "### $title"
        echo "\$ $*"
        "$@" 2>&1 || echo "(exit $?)"
        echo
    } | bash "$MASK" >> "$B/$file"
}

# --- System
section system.txt "Time (UTC)" date -u +%FT%TZ
section system.txt "Host" uname -a
section system.txt "Uptime and load" uptime
section system.txt "Disks" df -h
section system.txt "Memory" free -m
section system.txt "Docker" docker version --format 'client {{.Client.Version}} / server {{.Server.Version}}'
section system.txt "Compose" docker compose version

# --- Containers of the stack
IDS=$(docker ps -a -q --filter "label=com.docker.compose.project=$PROJECT")
section containers.txt "Containers" docker ps -a --filter "label=com.docker.compose.project=$PROJECT" \
    --format 'table {{.Label "com.docker.compose.service"}}\t{{.Image}}\t{{.Status}}\t{{.RunningFor}}'
section containers.txt "Resource use" docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.NetIO}}\t{{.BlockIO}}'

# Settings: names only, values for a short list of harmless ones. Allow-listed
# rather than masked: a setting added later stays hidden until listed here.
SAFE_SETTINGS='^(HOST|PORT|NODE_ENV|LOG_LEVEL|TRUST_PROXY|TZ|ITOP_TIMEZONE|ITOP_REST_VERSION|ITOP_TIMEOUT_MS|ITOP_RETRIES|ITOP_MAX_CONCURRENCY|TRANSFER_TIMEOUT_MS|AUTH_REQUIRED|SESSION_STORE|SESSION_IDLE_MINUTES|SESSION_MAX_HOURS|SESSION_DB_POOL_SIZE|COOKIE_SECURE|MFA_REQUIRED|PASSWORD_SIGN_IN|TENANCY|SELF_REGISTRATION|LICENSING|LICENCE_INSTALLATION|AUTO_CLOSE_CHECK_MINUTES|RETENTION_[A-Z_]+|SIEM_EXPORT|SIEM_TRANSPORT|SIEM_FORMAT|SIEM_FRAMING|STATUS_FILE|MAIL_INTAKE|RCA_AI|ARCUS_VERSION|ARCUS_ITOP_VERSION|MYSQL_DATABASE|COMPOSE_PROFILES|APP_NAME|PLATFORM_NAME|BFF_UPSTREAM)='
for id in $IDS; do
    svc=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' "$id" 2>/dev/null)
    [ -n "$svc" ] || svc=$id
    {
        echo "### $svc"
        docker inspect --format 'image: {{.Config.Image}}
state: {{.State.Status}} (health: {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}), started {{.State.StartedAt}}, restarts {{.RestartCount}}, exit code {{.State.ExitCode}}
mounts:{{range .Mounts}} {{.Destination}}{{if not .RW}}(ro){{end}}{{end}}' "$id" 2>&1
        echo "settings:"
        docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$id" 2>/dev/null |
            while IFS= read -r kv; do
                [ -n "$kv" ] || continue
                key=${kv%%=*}
                if [[ "$kv" =~ $SAFE_SETTINGS ]]; then echo "  $kv"; else echo "  $key=<set>"; fi
            done
        if [ -n "$(docker inspect --format '{{if .State.Health}}x{{end}}' "$id" 2>/dev/null)" ]; then
            echo "last health checks:"
            docker inspect --format '{{range .State.Health.Log}}  {{.End}} exit {{.ExitCode}}: {{.Output}}{{end}}' "$id" 2>/dev/null | tail -n 5
        fi
    } | bash "$MASK" > "$B/containers/$svc.txt"
    docker logs --since "$SINCE" --tail "$LINES" --timestamps "$id" 2>&1 | bash "$MASK" > "$B/logs/$svc.log"
done

# --- Health, from inside (the BFF's health routes are not published)
service_id() { docker ps -q --filter "label=com.docker.compose.project=$PROJECT" --filter "label=com.docker.compose.service=$1" --filter status=running | head -n 1; }
BFF=$(service_id bff)
if [ -z "$WEB_PORT" ] && [ -f "$ROOT/shared/prod.env" ]; then
    WEB_PORT=$(sed -n "s/^WEB_PORT='\{0,1\}\([0-9]*\)'\{0,1\}\$/\1/p" "$ROOT/shared/prod.env")
fi
section health.txt "Web (nginx)" curl -sS -m 10 -o /dev/null -w '%{http_code} in %{time_total}s\n' "http://127.0.0.1:${WEB_PORT:-8088}/healthz"
if [ -n "$BFF" ]; then
    section health.txt "BFF liveness" docker exec "$BFF" wget -q -T 10 -O - http://127.0.0.1:4000/health
    section health.txt "BFF -> system of record" docker exec "$BFF" wget -q -T 15 -O - http://127.0.0.1:4000/health/upstream
    section health.txt "API traffic, last 60 minutes" docker exec "$BFF" wget -q -T 5 -O - "http://127.0.0.1:4000/health/slo?minutes=60"
else
    echo "### BFF: no running container" >> "$B/health.txt"
fi

# The system of record's own error log, inside its container.
ITOP=$(service_id itop)
if [ -n "$ITOP" ]; then
    section engine-error-log.txt "Error log (last $LINES lines)" docker exec "$ITOP" sh -c "tail -n $LINES /var/www/html/log/error.log 2>/dev/null || echo 'no error log'"
fi

# Database: sizes and connection figures, never rows.
DB=$(service_id db)
if [ -n "$DB" ]; then
    # shellcheck disable=SC2016 # expanded inside the container, on purpose
    section database.txt "Status" docker exec "$DB" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -t -e "SHOW GLOBAL STATUS WHERE Variable_name IN (\"Uptime\",\"Threads_connected\",\"Max_used_connections\",\"Slow_queries\",\"Aborted_connects\",\"Innodb_buffer_pool_wait_free\"); SELECT @@version, @@max_connections, @@innodb_buffer_pool_size;"'
    # shellcheck disable=SC2016
    section database.txt "Largest tables" docker exec "$DB" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -t -e "SELECT table_schema, table_name, table_rows, ROUND((data_length + index_length) / 1048576) AS mb FROM information_schema.tables WHERE table_schema NOT IN (\"mysql\",\"sys\",\"performance_schema\",\"information_schema\") ORDER BY data_length + index_length DESC LIMIT 25;"'
fi

# --- Deploy, monitoring and backup state (names and dates, no content)
section deploy.txt "Release" sh -c "cat '$ROOT/state/app_tag' '$ROOT/state/deployed_at' 2>/dev/null || echo 'no deploy state'"
section deploy.txt "Monitoring settings" sh -c "cat /etc/arcus-monitoring.env 2>/dev/null || echo 'monitoring off'"
section deploy.txt "Scheduled jobs" sh -c "ls -l /etc/cron.d/ 2>/dev/null | grep -i arcus || echo none"
section deploy.txt "Backups (newest 10)" sh -c "ls -1t '$ROOT/backups' 2>/dev/null | head -n 10 || echo none"

# --- Manifest and the last check
{
    echo "Diagnostic bundle $NAME"
    echo "Collected $(date -u +%FT%TZ) on $HOST, compose project '$PROJECT', logs since $SINCE (at most $LINES lines per container)."
    echo "Masked: passwords, keys, tokens, cookies, emails, names and logins, phone numbers, IP addresses (a.b.x.x)."
    echo "Settings: names only, except an allow-list of harmless ones."
    echo
    (cd "$B" && find . -type f | sort)
} > "$B/MANIFEST.txt"

# Anything that still looks like an email address or a secret assignment.
LEFT=$(grep -rEn '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|(password|secret|token)[A-Za-z_]*=[^<[:space:]]' "$B" 2>/dev/null | grep -v '<masked>' | head -n 20)
if [ -n "$LEFT" ]; then
    {
        echo
        echo "WARNING: the masking check found lines that may still hold personal data or secrets"
        echo "(file:line only; review them before sending the bundle):"
        cut -d: -f1,2 <<<"$LEFT" | sed "s#$B/##"
    } >> "$B/MANIFEST.txt"
    echo "warning: check MANIFEST.txt before sending: some lines may not be masked" >&2
fi

mkdir -p "$OUT"
tar -czf "$OUT/$NAME.tar.gz" -C "$WORK" "$NAME"
chmod 600 "$OUT/$NAME.tar.gz"
echo "$OUT/$NAME.tar.gz"
