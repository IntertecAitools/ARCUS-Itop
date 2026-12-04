#!/usr/bin/env bash
# Turns the server's monitoring jobs on or off (deploy.sh calls it on every
# deploy, with the pipeline's MONITORING_ENABLED):
#   install.sh on  <REGION> <PROJECT> <BACKUP_BUCKET> [WEB_PORT]
#   install.sh off
# On: the three scripts in /usr/local/bin, their settings in
# /etc/arcus-monitoring.env, and /etc/cron.d/arcus-monitoring. Off: all three
# removed. The nightly copy to S3 (/etc/cron.d/arcus-backup-s3) is not touched.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
CRON=/etc/cron.d/arcus-monitoring
ENVF=/etc/arcus-monitoring.env

case "${1:-}" in
    on)
        REGION=$2 PROJECT=$3 BACKUP_BUCKET=$4
        install -m 0755 "$HERE/arcus-metrics.sh" /usr/local/bin/arcus-metrics
        install -m 0755 "$HERE/arcus-backup-check.sh" /usr/local/bin/arcus-backup-check
        printf 'REGION=%s\nPROJECT=%s\nBACKUP_BUCKET=%s\n' "$REGION" "$PROJECT" "$BACKUP_BUCKET" > "$ENVF.tmp"
        chmod 644 "$ENVF.tmp" && mv "$ENVF.tmp" "$ENVF"
        cat > "$CRON.tmp" <<'CRONTAB'
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
# Capacity readings every minute, backup state every hour (CloudWatch alarms),
# SLO readings every minute (HA-10, docs/operations/slo.md).
* * * * * root /usr/local/bin/arcus-metrics >/dev/null 2>&1
* * * * * root /usr/local/bin/arcus-slo >/dev/null 2>&1
5 * * * * root /usr/local/bin/arcus-backup-check >/dev/null 2>&1
CRONTAB
        chmod 644 "$CRON.tmp" && mv "$CRON.tmp" "$CRON"
        echo "monitoring: on"
        ;;
    off)
        rm -f "$CRON" "$ENVF" /usr/local/bin/arcus-metrics /usr/local/bin/arcus-backup-check /usr/local/bin/arcus-slo
        echo "monitoring: off"
        ;;
    *)
        echo "usage: install.sh on <REGION> <PROJECT> <BACKUP_BUCKET> [WEB_PORT] | off" >&2
        exit 2
        ;;
esac
