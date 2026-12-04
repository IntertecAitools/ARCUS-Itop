#!/bin/bash
# Binary-log shipping for point-in-time restore (BKP-01). Run by loop.sh every
# BINLOG_SHIP_INTERVAL_MINUTES (default 5) when BINLOG_SHIPPING=on; by hand:
#   docker compose ... run --rm backup binlog-ship
#
#  1. FLUSH BINARY LOGS: closes the binlog being written, so everything up to
#     now is in a closed file (the interval is the restore's data-loss
#     window, the RPO);
#  2. copies every closed binlog not yet copied from the bundled MySQL's data
#     volume (mounted read-only at BINLOG_SOURCE_DIR, default /mysql-data)
#     into /archive/binlog/<server uuid>/ (BACKUP_ARCHIVE_DIR on the host);
#  3. deletes copies older than BINLOG_RETENTION_DAYS (default 7: a file is
#     removed once 8 full days old, so every minute of the last 7 days can be
#     reached from the daily dump before it).
# The host copies /archive/binlog to S3 (deploy/aws/server/deploy.sh installs
# that job when the server has a backups bucket).
#
# The bundled MySQL only: an external MySQL has its own point-in-time
# restore (Amazon RDS, Azure Database for MySQL); use that.
#
# Account: BINLOG_DB_USER / BINLOG_DB_PASSWORD (default the iTop database
# account) needs RELOAD and REPLICATION CLIENT ON *.*.
# docker/mysql-init/02-backup-privileges.sh grants them on a new install;
# docs/operations/disaster-recovery.md, "Restore to a minute", has the SQL
# for an existing one.
set -euo pipefail

case "${BINLOG_SHIPPING:-off}" in
    on|true|1) ;;
    *) echo "binlog-ship: BINLOG_SHIPPING is off; nothing to do"; exit 0 ;;
esac

HOST=${BINLOG_DB_HOST:-${ITOP_DB_HOST:-db}}
PORT=${BINLOG_DB_PORT:-${ITOP_DB_PORT:-3306}}
USER=${BINLOG_DB_USER:-${ITOP_DB_USER:-itop}}
export MYSQL_PWD=${BINLOG_DB_PASSWORD:-${ITOP_DB_PASSWORD:?set BINLOG_DB_PASSWORD or ITOP_DB_PASSWORD}}
SRC=${BINLOG_SOURCE_DIR:-/mysql-data}
ARCHIVE=${BACKUP_ARCHIVE:-/archive}
KEEP=${BINLOG_RETENTION_DAYS:-7}
umask 077

[ -d "$ARCHIVE" ] || { echo "binlog-ship: no $ARCHIVE folder (BACKUP_ARCHIVE_DIR not mounted)" >&2; exit 1; }

sql() { mysql -h "$HOST" -P "$PORT" -u "$USER" -N -B -e "$1"; }

[ "$(sql 'SELECT @@log_bin')" = 1 ] || { echo "binlog-ship: binary logging is off on $HOST" >&2; exit 1; }
UUID=$(sql 'SELECT @@server_uuid')
BASE=$(sql 'SELECT @@log_bin_basename')
[ -r "$SRC/$(basename "$BASE").index" ] || {
    echo "binlog-ship: $SRC does not hold $HOST's binary logs ($(basename "$BASE").index); mount the bundled MySQL's data volume there (docker-compose.prod.yml)" >&2
    exit 1
}
DEST=$ARCHIVE/binlog/$UUID
mkdir -p "$DEST"

sql 'FLUSH BINARY LOGS'
# Log_name File_size [Encrypted]; the last line is the file now being written.
mapfile -t LOGS < <(sql 'SHOW BINARY LOGS' | awk '{print $1 " " $2}')
[ "${#LOGS[@]}" -ge 2 ] || { echo "binlog-ship: no closed binlog yet"; exit 0; }

shipped=0
for entry in "${LOGS[@]:0:${#LOGS[@]}-1}"; do
    name=${entry% *} size=${entry#* }
    if [ -f "$DEST/$name" ] && [ "$(stat -c %s "$DEST/$name")" = "$size" ]; then
        continue
    fi
    if [ ! -r "$SRC/$name" ]; then
        echo "binlog-ship: $name is listed but not readable in $SRC" >&2
        continue
    fi
    # Closed files never change: copy (keeping the time it was closed, which
    # the retention reads), check the size, then rename into place.
    cp -p "$SRC/$name" "$DEST/.$name.partial"
    if [ "$(stat -c %s "$DEST/.$name.partial")" = "$size" ]; then
        mv "$DEST/.$name.partial" "$DEST/$name"
        shipped=$((shipped + 1))
    else
        rm -f "$DEST/.$name.partial"
        echo "binlog-ship: $name copied with the wrong size; will retry" >&2
    fi
done

pruned=$(find "$ARCHIVE/binlog" -mindepth 2 -maxdepth 2 -type f -name 'binlog.*' -mtime +"$KEEP" -print -delete | wc -l)
find "$ARCHIVE/binlog" -mindepth 2 -maxdepth 2 -type f -name '.*.partial' -mmin +60 -delete 2>/dev/null || true
echo "binlog-ship: $(date -u +%FT%TZ) server $UUID: copied $shipped, removed $pruned older than $KEEP days, newest closed ${LOGS[${#LOGS[@]}-2]% *}"
