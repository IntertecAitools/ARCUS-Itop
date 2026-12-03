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
# docker stub: a db container answering 30 of 150 connections, a backup
# container whose log has one failure.
cat > "$T/bin/docker" <<'STUB'
#!/usr/bin/env bash
case "$1" in
  ps)   case "$*" in *service=db*) echo dbid ;; *service=backup*) echo backupid ;; esac ;;
  exec) printf '30\t150\n' ;;
  logs) echo "backup 20261203T020000Z: iTop database itop"; echo "backup: FAILED (exit 2)" ;;
esac
STUB
chmod +x "$T/bin/aws" "$T/bin/docker"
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

[ $fail = 0 ] && echo "all monitoring tests passed"
exit $fail
