#!/usr/bin/env bash
# Backup monitoring (readiness BKP-06), every hour from cron (install.sh).
# Sends to the namespace Arcus/Backup:
#   BackupAgeHours      hours since the newest complete backup on this server
#                       (a folder 20*Z with all three files, none empty)
#   BackupCopyAgeHours  hours since the newest backup folder in S3
#   BackupFailures      "backup: FAILED" lines the backup container logged in
#                       the last 65 minutes
# A failed backup leaves no new folder, so its age keeps growing; the alarms
# fire at more than 26 hours (missed or failed) and on any failure line.
# Settings: /etc/arcus-monitoring.env (REGION, PROJECT, BACKUP_BUCKET).
#   arcus-backup-check.sh --print   computes and prints, sends nothing
set -uo pipefail

# shellcheck source=/dev/null
[ -f /etc/arcus-monitoring.env ] && . /etc/arcus-monitoring.env
PROJECT=${PROJECT:-arcus-servicedesk}
REGION=${REGION:-us-east-1}
BACKUP_DIR=${BACKUP_DIR:-/opt/arcus/backups}
NOW=${NOW:-$(date -u +%s)}
NONE=9999   # "no backup at all": far above any threshold

# 20261103T020000Z -> seconds since 1970 (UTC).
stamp_epoch() {
    local s=$1
    date -u -d "${s:0:4}-${s:4:2}-${s:6:2}T${s:9:2}:${s:11:2}:${s:13:2}Z" +%s 2>/dev/null
}

hours_since() { # stamp
    local e
    e=$(stamp_epoch "$1") || { echo $NONE; return; }
    awk -v n="$NOW" -v e="$e" 'BEGIN { printf "%.1f", (n - e) / 3600 }'
}

newest_local() {
    local dirs d name i
    dirs=("$BACKUP_DIR"/20*Z)   # sorted oldest first; walk from the newest
    for ((i = ${#dirs[@]} - 1; i >= 0; i--)); do
        d=${dirs[i]} name=${d##*/}
        if [ -s "$d/itop.sql.gz" ] && [ -s "$d/arcus_bff.sql.gz" ] && [ -s "$d/itop-files.tar.gz" ]; then
            echo "$name"
            return
        fi
    done
}

newest_s3() {
    [ -n "${BACKUP_BUCKET:-}" ] || return 0
    aws s3 ls "s3://$BACKUP_BUCKET/daily/" --region "$REGION" 2>/dev/null |
        awk '$1 == "PRE" { sub("/$", "", $2); print $2 }' | grep -E '^20[0-9]{6}T[0-9]{6}Z$' | sort | tail -n 1
}

failures() {
    local cid
    cid=$(docker ps -q --filter label=com.docker.compose.service=backup | head -n 1)
    [ -n "$cid" ] || { echo 0; return; }
    docker logs --since 65m "$cid" 2>&1 | grep -c 'backup: FAILED'
}

local_stamp=$(newest_local)
s3_stamp=$(newest_s3)
age=$NONE; [ -n "$local_stamp" ] && age=$(hours_since "$local_stamp")
copy_age=$NONE; [ -n "$s3_stamp" ] && copy_age=$(hours_since "$s3_stamp")
failed=${FAILURES:-$(failures)}

dim="Dimensions=[{Name=Server,Value=$PROJECT}]"
data=(
    "MetricName=BackupAgeHours,Value=$age,Unit=None,$dim"
    "MetricName=BackupCopyAgeHours,Value=$copy_age,Unit=None,$dim"
    "MetricName=BackupFailures,Value=$failed,Unit=Count,$dim"
)

if [ "${1:-}" = --print ]; then
    echo "newest local: ${local_stamp:-none}, newest in S3: ${s3_stamp:-none}"
    printf '%s\n' "${data[@]}"
    exit 0
fi
aws cloudwatch put-metric-data --region "$REGION" --namespace Arcus/Backup --metric-data "${data[@]}"
