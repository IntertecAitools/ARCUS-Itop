#!/bin/bash
# The backup container's main process: runs backup.sh once a day at
# BACKUP_TIME (HH:MM, the container's clock, UTC unless TZ is set), and, with
# BINLOG_SHIPPING=on, binlog-ship.sh every BINLOG_SHIP_INTERVAL_MINUTES
# (default 5: the point-in-time restore's data-loss window).
# `docker compose ... run --rm backup backup` takes one now;
# `... run --rm backup restore <stamp>` restores one;
# `... run --rm backup binlog-ship` ships the binary logs now;
# `... run --rm backup pitr "<YYYY-MM-DD HH:MM>"` restores to a minute (UTC).
set -u

case "${1:-loop}" in
    backup)      exec /scripts/backup.sh ;;
    restore)     shift; exec /scripts/restore.sh "$@" ;;
    binlog-ship) exec /scripts/binlog-ship.sh ;;
    pitr)        shift; exec /scripts/pitr.sh "$@" ;;
    loop)        ;;
    *)           exec "$@" ;;
esac

AT=${BACKUP_TIME:-02:00}
echo "backup: daily at $AT ($(date +%Z)), keeping ${BACKUP_RETENTION_DAYS:-${BACKUP_KEEP_DAYS:-35}} days and ${BACKUP_MONTHLY_RETENTION_MONTHS:-12} monthly copies"
SHIP=0
case "${BINLOG_SHIPPING:-off}" in on|true|1) SHIP=1 ;; esac
EVERY=$(( ${BINLOG_SHIP_INTERVAL_MINUTES:-5} * 60 ))
[ "$EVERY" -ge 60 ] || EVERY=60
if [ "$SHIP" = 1 ]; then
    echo "backup: binary logs shipped every $((EVERY / 60)) min, kept ${BINLOG_RETENTION_DAYS:-7} days"
fi
last=""
next_ship=0
while :; do
    if [ "$(date +%H:%M)" = "$AT" ] && [ "$last" != "$(date +%F)" ]; then
        last=$(date +%F)
        /scripts/backup.sh || echo "backup: FAILED (exit $?)" >&2
    fi
    if [ "$SHIP" = 1 ] && [ "$(date +%s)" -ge "$next_ship" ]; then
        next_ship=$(( $(date +%s) + EVERY ))
        /scripts/binlog-ship.sh || echo "binlog-ship: FAILED (exit $?)" >&2
    fi
    sleep 20
done
