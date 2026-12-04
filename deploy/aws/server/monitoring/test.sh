#!/usr/bin/env bash
# Tests for the server's monitoring jobs, with aws and docker replaced by
# stubs (no AWS, no containers needed). CI runs it; locally: bash test.sh
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
fail=0
check() { # name expected-regex actual
    if grep -Eq -- "$2" <<<"$3"; then echo "ok   $1"; else echo "FAIL $1"; echo "     expected /$2/ in:"; printf '     %s\n' "$3"; fail=1; fi
}

mkdir -p "$T/bin"
# aws stub: records put-metric-data, answers "s3 ls" from $S3_LS.
cat > "$T/bin/aws" <<'STUB'
#!/usr/bin/env bash
if [ "$1 $2" = "s3 ls" ]; then printf '%s' "${S3_LS:-}"; exit 0; fi
echo "aws $*" >> "$AWS_LOG"
STUB
# docker stub: a db container answering 30 of 150 connections, a bff container
# answering the health checks (UPSTREAM_EXIT, SLO_LINES), a backup
# container whose log has one failure.
cat > "$T/bin/docker" <<'STUB'
#!/usr/bin/env bash
case "$1" in
  ps)   case "$*" in *service=db*) echo dbid ;; *service=backup*) echo backupid ;; *service=bff*) [ -z "${NO_BFF:-}" ] && echo bffid ;; esac ;;
  exec) case "$*" in
          *health/upstream*) exit "${UPSTREAM_EXIT:-0}" ;;
          *health/slo*) printf '%s' "${SLO_LINES:-}" ;;
          *) printf '30\t150\n' ;;
        esac ;;
  logs) echo "backup 20261203T020000Z: iTop database itop"; echo "backup: FAILED (exit 2)" ;;
esac
STUB
# curl stub: the nginx health check, failing when CURL_EXIT is set.
cat > "$T/bin/curl" <<'STUB'
#!/usr/bin/env bash
exit "${CURL_EXIT:-0}"
STUB
chmod +x "$T/bin/aws" "$T/bin/docker" "$T/bin/curl"
export PATH="$T/bin:$PATH" AWS_LOG="$T/aws.log"

# --- arcus-metrics
cat > "$T/meminfo" <<'MEM'
MemTotal:        8000000 kB
MemFree:          500000 kB
MemAvailable:    2000000 kB
MEM
out=$(MEMINFO="$T/meminfo" PROJECT=p1 bash "$HERE/arcus-metrics.sh" --print)
check "memory is (total - available) / total" 'MetricName=MemoryUsedPercent,Value=75.0,Unit=Percent,Dimensions=\[\{Name=Server,Value=p1\}\]' "$out"
check "disk percent is a number" 'MetricName=DiskUsedPercent,Value=[0-9]+,' "$out"
check "db connections 30 of 150 = 20%" 'MetricName=DbConnectionsPercent,Value=20.0,' "$out"
: > "$AWS_LOG"
MEMINFO="$T/meminfo" REGION=me-central-1 bash "$HERE/arcus-metrics.sh"
check "sends to Arcus/Server in the region" 'cloudwatch put-metric-data --region me-central-1 --namespace Arcus/Server' "$(cat "$AWS_LOG")"

# --- arcus-backup-check
B="$T/backups"
mkdir -p "$B/20261201T020000Z" "$B/20261202T020000Z" "$B/20261203T020000Z.partial"
for f in itop.sql.gz arcus_bff.sql.gz itop-files.tar.gz; do echo x > "$B/20261201T020000Z/$f"; echo x > "$B/20261202T020000Z/$f"; done
NOW=$(date -u -d 2026-12-03T05:00:00Z +%s)
S3='                           PRE 20261201T020000Z/
                           PRE 20261202T020000Z/
'
out=$(BACKUP_DIR="$B" NOW=$NOW S3_LS="$S3" BACKUP_BUCKET=bk PROJECT=p1 bash "$HERE/arcus-backup-check.sh" --print)
check "newest complete local backup, .partial ignored" 'newest local: 20261202T020000Z, newest in S3: 20261202T020000Z' "$out"
check "age 27 hours" 'MetricName=BackupAgeHours,Value=27.0,' "$out"
check "copy age 27 hours" 'MetricName=BackupCopyAgeHours,Value=27.0,' "$out"
check "one failure line counted" 'MetricName=BackupFailures,Value=1,' "$out"

: > "$B/20261202T020000Z/itop.sql.gz"   # empty dump: that backup is not complete
out=$(BACKUP_DIR="$B" NOW=$NOW S3_LS="" PROJECT=p1 bash "$HERE/arcus-backup-check.sh" --print)
check "an empty file makes the backup incomplete" 'newest local: 20261201T020000Z' "$out"
check "no S3 bucket configured: very old" 'MetricName=BackupCopyAgeHours,Value=9999,' "$out"

out=$(BACKUP_DIR="$T/none" NOW=$NOW PROJECT=p1 bash "$HERE/arcus-backup-check.sh" --print)
check "no backups at all: very old" 'MetricName=BackupAgeHours,Value=9999,' "$out"

: > "$AWS_LOG"
BACKUP_DIR="$B" NOW=$NOW bash "$HERE/arcus-backup-check.sh"
check "sends to Arcus/Backup" 'cloudwatch put-metric-data --region us-east-1 --namespace Arcus/Backup' "$(cat "$AWS_LOG")"

# --- arcus-slo
SLO='minutes 1
requests 120
errors5xx 2
successRatio 0.9833
timed 118
p50Ms 80
p95Ms 640
p99Ms 2100
within1s 0.9661
within3s 1
'
out=$(SLO_LINES="$SLO" PROJECT=p1 bash "$HERE/arcus-slo.sh" --print)
check "chain up: availability 100" 'MetricName=Availability,Value=100,Unit=Percent,Dimensions=\[\{Name=Server,Value=p1\}\]' "$out"
check "probe latency in ms" 'MetricName=ProbeLatencyMs,Value=[0-9]+,Unit=Milliseconds' "$out"
check "requests of the last minute" 'MetricName=Requests,Value=120,Unit=Count' "$out"
check "5xx of the last minute" 'MetricName=Errors5xx,Value=2,Unit=Count' "$out"
check "share within 1 s as a percent" 'MetricName=Within1sPercent,Value=96.61,Unit=Percent' "$out"
check "share within 3 s as a percent" 'MetricName=Within3sPercent,Value=100.00,Unit=Percent' "$out"
check "p95 and p99" 'MetricName=LatencyP95Ms,Value=640,.*' "$out"
check "p99" 'MetricName=LatencyP99Ms,Value=2100,' "$out"
out=$(UPSTREAM_EXIT=1 SLO_LINES="$SLO" bash "$HERE/arcus-slo.sh" --print)
check "system of record unreachable: availability 0" 'MetricName=Availability,Value=0,' "$out"
out=$(CURL_EXIT=7 SLO_LINES="$SLO" bash "$HERE/arcus-slo.sh" --print)
check "nginx down: availability 0" 'MetricName=Availability,Value=0,' "$out"
out=$(NO_BFF=1 bash "$HERE/arcus-slo.sh" --print)
check "no BFF container: availability 0" 'MetricName=Availability,Value=0,' "$out"
if grep -q Requests <<<"$out"; then echo "FAIL no BFF: no traffic figures expected"; fail=1; else echo "ok   no BFF: no traffic figures"; fi
QUIET='requests 0
errors5xx 0
timed 0
p95Ms 0
'
out=$(SLO_LINES="$QUIET" bash "$HERE/arcus-slo.sh" --print)
if grep -q LatencyP95Ms <<<"$out"; then echo "FAIL quiet minute: no latency expected"; fail=1; else echo "ok   quiet minute: requests only, no latency"; fi
: > "$AWS_LOG"
SLO_LINES="$SLO" REGION=me-central-1 bash "$HERE/arcus-slo.sh"
check "sends to Arcus/SLO" 'cloudwatch put-metric-data --region me-central-1 --namespace Arcus/SLO' "$(cat "$AWS_LOG")"

[ $fail = 0 ] && echo "all monitoring tests passed"
exit $fail
