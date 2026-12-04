#!/bin/bash
# One backup into /backups/<UTC stamp>/:
#   itop.sql.gz       iTop's database (every ticket, CI, account, attachment)
#   arcus_bff.sql.gz  the BFF's sessions database (losing it only signs people out)
#   itop-files.tar.gz iTop's conf/ (config-itop.php: DB and SMTP passwords,
#                     the encryption key), data/ and env-production/ (the
#                     compiled data model, so a restore needs no setup run)
#   binlog-position.txt  with BINLOG_SHIPPING=on (or BACKUP_SOURCE_DATA=on):
#                     where in the binary log each dump stands, the start
#                     point of a point-in-time restore (pitr.sh, BKP-01)
#
# Retention (BKP-11): daily folders are kept BACKUP_RETENTION_DAYS (default
# 35; BACKUP_KEEP_DAYS is the older name and still read). The first backup of
# each month is also copied to /archive/monthly/<stamp>/ and kept
# BACKUP_MONTHLY_RETENTION_MONTHS (default 12; 0 = no monthly copies).
# /archive is BACKUP_ARCHIVE_DIR on the host (docker-compose.prod.yml).
# docs/deployment.md, "Backups".
set -euo pipefail

STAMP=$(date -u +%Y%m%dT%H%M%SZ)
DEST=/backups/$STAMP
TMP=$DEST.partial
ARCHIVE=${BACKUP_ARCHIVE:-/archive}
umask 077
mkdir -p "$TMP"

# Binlog coordinates in the dumps (mysqldump --source-data=2 writes them as a
# comment). Needs RELOAD and REPLICATION CLIENT for the dump user
# (docs/operations/disaster-recovery.md, "Restore to a minute"); on by
# default only when binlog shipping is on.
case "${BACKUP_SOURCE_DATA:-${BINLOG_SHIPPING:-off}}" in
    on|true|1) SOURCE_DATA=1 ;;
    *)         SOURCE_DATA=0 ;;
esac

dump() { # host port user password database file [extra mysqldump options]
    local host=$1 port=$2 user=$3 pass=$4 db=$5 file=$6
    shift 6
    MYSQL_PWD=$pass mysqldump -h "$host" -P "$port" -u "$user" \
        --single-transaction --quick --routines --triggers --events --hex-blob \
        --no-tablespaces --set-gtid-purged=OFF --default-character-set=utf8mb4 \
        "$@" "$db" | gzip > "$TMP/$file"
}

# Dump one database; with SOURCE_DATA, record its binlog coordinates too. A
# dump that cannot take coordinates (missing privilege) is retried without:
# the daily backup matters more than the point-in-time chain, and the
# warning says the chain has a gap.
dump_db() { # host port user password database file
    if [ "$SOURCE_DATA" = 1 ]; then
        local snap
        snap=$(date -u +%FT%TZ)
        if dump "$@" --source-data=2; then
            local coords uuid
            coords=$(gunzip -c "$TMP/$6" | head -n 80 \
                | sed -n "s/^-- CHANGE \(REPLICATION SOURCE\|MASTER\) TO \(SOURCE\|MASTER\)_LOG_FILE='\([^']*\)', \(SOURCE\|MASTER\)_LOG_POS=\([0-9]*\);.*/\3 \5/p" | head -1 || true)
            uuid=$(MYSQL_PWD=$4 mysql -h "$1" -P "$2" -u "$3" -N -B -e 'SELECT @@server_uuid' 2>/dev/null || true)
            if [ -n "$coords" ]; then
                # database binlog-file position server-uuid snapshot-time dump-file
                echo "$5 ${coords% *} ${coords#* } ${uuid:-unknown} $snap $6" >> "$TMP/binlog-position.txt"
                echo "backup $STAMP: $5 at binlog ${coords% *}:${coords#* } (server ${uuid:-unknown})"
                return 0
            fi
            echo "backup $STAMP: WARNING: no binlog coordinates in the $5 dump (is log_bin on?)" >&2
            return 0
        fi
        echo "backup $STAMP: WARNING: dump of $5 with binlog coordinates failed (grant RELOAD, REPLICATION CLIENT ON *.* to $3); retrying without. Point-in-time restore from this backup is not possible." >&2
    fi
    dump "$@"
}

echo "backup $STAMP: iTop database ${ITOP_DB_NAME:-itop}"
dump_db "${ITOP_DB_HOST:-db}" "${ITOP_DB_PORT:-3306}" "${ITOP_DB_USER:-itop}" "$ITOP_DB_PASSWORD" "${ITOP_DB_NAME:-itop}" itop.sql.gz
echo "backup $STAMP: sessions database ${SESSION_DB_NAME:-arcus_bff}"
dump_db "${SESSION_DB_HOST:-db}" "${SESSION_DB_PORT:-3306}" "${SESSION_DB_USER:-arcus_bff}" "$SESSION_DB_PASSWORD" "${SESSION_DB_NAME:-arcus_bff}" arcus_bff.sql.gz

echo "backup $STAMP: iTop files (conf, data, env-production)"
# Caches are rebuilt on demand; iTop's own backups (data/backups) are not ours.
tar -C /itop --numeric-owner --exclude='./data/cache-*' --exclude='./data/backups' \
    -czf "$TMP/itop-files.tar.gz" ./conf ./data ./env-production

mv "$TMP" "$DEST"
echo "backup $STAMP: done, $(du -sh "$DEST" | cut -f1) in $DEST"

KEEP=${BACKUP_RETENTION_DAYS:-${BACKUP_KEEP_DAYS:-35}}
find /backups -mindepth 1 -maxdepth 1 -type d -name '20*' -mtime +"$KEEP" -print -exec rm -rf {} + \
    | sed 's/^/backup: removed old /'
find /backups -mindepth 1 -maxdepth 1 -type d -name '*.partial' -mmin +360 -exec rm -rf {} +

# --- Monthly copy (BKP-11): the first backup of each calendar month (UTC).
MONTHS=${BACKUP_MONTHLY_RETENTION_MONTHS:-12}
if [ "$MONTHS" -gt 0 ] 2>/dev/null; then
    if [ -d "$ARCHIVE" ]; then
        MONTHLY=$ARCHIVE/monthly
        mkdir -p "$MONTHLY"
        THIS_MONTH=${STAMP:0:6}
        if [ -z "$(find "$MONTHLY" -mindepth 1 -maxdepth 1 -type d -name "${THIS_MONTH}*" ! -name '*.partial')" ]; then
            cp -a "$DEST" "$MONTHLY/$STAMP.partial"
            mv "$MONTHLY/$STAMP.partial" "$MONTHLY/$STAMP"
            echo "backup $STAMP: monthly copy kept in $MONTHLY/$STAMP for $MONTHS months"
        fi
        # Keep the copies of the last MONTHS months (and this one).
        CUTOFF=$(date -u -d "$(date -u +%Y-%m-01) -$MONTHS months" +%Y%m)
        for d in "$MONTHLY"/20*; do
            [ -d "$d" ] || continue
            name=${d##*/}
            if [ "${name:0:6}" -lt "$CUTOFF" ] 2>/dev/null; then
                rm -rf "$d"
                echo "backup: removed old monthly $d"
            fi
        done
        find "$MONTHLY" -mindepth 1 -maxdepth 1 -type d -name '*.partial' -mmin +360 -exec rm -rf {} +
    else
        echo "backup $STAMP: no $ARCHIVE folder (BACKUP_ARCHIVE_DIR not mounted): no monthly copy" >&2
    fi
fi
