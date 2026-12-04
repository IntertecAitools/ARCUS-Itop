#!/bin/bash
# Point-in-time restore to a minute (BKP-01): the newest backup taken before
# the target time, then the shipped binary logs replayed up to that time.
# Run by deploy/dr/pitr-restore.sh in the pitr-tools image (the backup image
# plus mysqlbinlog); docs/operations/disaster-recovery.md, "Restore to a minute".
#
#   pitr.sh "<YYYY-MM-DD HH:MM[:SS]>" [--databases itop,arcus_bff] [--no-files] [--dry-run]
#
# The target is UTC. Every change committed BEFORE it is restored; nothing at
# or after it (mysqlbinlog --stop-datetime). The databases are dropped and
# reloaded: stop iTop, its cron and the BFF first.
#
# Reads /backups/<stamp>/ and /archive/monthly/<stamp>/ (binlog-position.txt
# says where each dump stands in the binary log) and
# /archive/binlog/<server uuid>/binlog.NNNNNN (binlog-ship.sh).
# Account: PITR_DB_USER (default root) / PITR_DB_PASSWORD on PITR_DB_HOST
# (default ITOP_DB_HOST): replaying row events needs an administrator.
set -euo pipefail
export TZ=UTC

TARGET="" DBS="" FILES=auto DRY=0
while [ $# -gt 0 ]; do
    case "$1" in
        --databases) DBS=${2//,/ }; shift 2 ;;
        --no-files) FILES=0; shift ;;
        --dry-run) DRY=1; shift ;;
        -h|--help) sed -n '2,18p' "$0"; exit 0 ;;
        -*) echo "pitr: unknown option $1" >&2; exit 2 ;;
        *) TARGET=$1; shift ;;
    esac
done
[ -n "$TARGET" ] || { echo "usage: pitr \"YYYY-MM-DD HH:MM\" (UTC); --help" >&2; exit 2; }
T_EPOCH=$(date -u -d "$TARGET" +%s 2>/dev/null) || { echo "pitr: cannot read the time '$TARGET'" >&2; exit 2; }
T_ISO=$(date -u -d "@$T_EPOCH" +%FT%TZ)
T_SQL=$(date -u -d "@$T_EPOCH" '+%F %T')
[ "$T_EPOCH" -le "$(date -u +%s)" ] || { echo "pitr: $T_ISO is in the future" >&2; exit 2; }
command -v mysqlbinlog >/dev/null || { echo "pitr: mysqlbinlog is missing: run this in the pitr-tools image (deploy/dr/pitr-restore.sh)" >&2; exit 1; }

HOST=${PITR_DB_HOST:-${ITOP_DB_HOST:-db}}
PORT=${PITR_DB_PORT:-${ITOP_DB_PORT:-3306}}
USER=${PITR_DB_USER:-root}
export MYSQL_PWD=${PITR_DB_PASSWORD:?set PITR_DB_PASSWORD (the MySQL administrator password)}
ARCHIVE=${BACKUP_ARCHIVE:-/archive}
DBS=${DBS:-${ITOP_DB_NAME:-itop} ${SESSION_DB_NAME:-arcus_bff}}

log() { echo "pitr: $*"; }

# --- 1. The base backup: the newest whose snapshot is at or before the target
# and that has coordinates for every database asked for.
BASE="" BASE_SNAP=0
for dir in /backups/20*Z "$ARCHIVE"/monthly/20*Z; do
    pos=$dir/binlog-position.txt
    [ -f "$pos" ] || continue
    complete=1 snap=0
    for db in $DBS; do
        line=$(awk -v d="$db" '$1 == d' "$pos" | tail -1)
        [ -n "$line" ] || { complete=0; break; }
        s=$(date -u -d "$(echo "$line" | awk '{print $5}')" +%s)
        [ "$s" -gt "$snap" ] && snap=$s
    done
    [ "$complete" = 1 ] && [ "$snap" -le "$T_EPOCH" ] && [ "$snap" -gt "$BASE_SNAP" ] && { BASE=$dir; BASE_SNAP=$snap; }
done
[ -n "$BASE" ] || { echo "pitr: no backup with binlog coordinates taken before $T_ISO (needs BINLOG_SHIPPING=on when it was taken)" >&2; exit 1; }
log "target $T_ISO; base backup $BASE (snapshot $(date -u -d "@$BASE_SNAP" +%FT%TZ))"

# --- 2. For each database: its binlog chain from the dump's position on.
declare -A START_FILE START_POS CHAIN DUMP
for db in $DBS; do
    read -r _ file pos uuid _ dumpfile < <(awk -v d="$db" '$1 == d' "$BASE/binlog-position.txt" | tail -1)
    dir=$ARCHIVE/binlog/$uuid
    [ -f "$dir/$file" ] || { echo "pitr: $db: $file (server $uuid) is not in $dir: the binlog chain starts too late" >&2; exit 1; }
    chain=""
    prev=""
    for path in "$dir"/binlog.[0-9]*; do
        f=${path##*/}
        [[ "$f" =~ ^binlog\.[0-9]+$ ]] || continue
        [[ "$f" < "$file" ]] && continue
        n=$((10#${f#binlog.}))
        if [ -n "$prev" ] && [ "$n" != $((prev + 1)) ]; then
            echo "pitr: $db: binlog $(printf 'binlog.%06d' $((prev + 1))) is missing in $dir: cannot replay past it" >&2
            exit 1
        fi
        prev=$n
        chain="$chain $dir/$f"
    done
    newest=${chain##* }
    shipped=$(stat -c %Y "$newest")
    if [ "$shipped" -lt "$T_EPOCH" ]; then
        log "WARNING: $db: the newest shipped binlog ends about $(date -u -d "@$shipped" +%FT%TZ), before the target; changes after that were not shipped and cannot be restored"
    fi
    START_FILE[$db]=$file START_POS[$db]=$pos CHAIN[$db]=$chain DUMP[$db]=${dumpfile:-}
    [ -n "${DUMP[$db]}" ] || DUMP[$db]=$([ "$db" = "${ITOP_DB_NAME:-itop}" ] && echo itop.sql.gz || echo arcus_bff.sql.gz)
    [ -s "$BASE/${DUMP[$db]}" ] || { echo "pitr: $BASE/${DUMP[$db]} is missing" >&2; exit 1; }
    gzip -t "$BASE/${DUMP[$db]}"
    log "$db: dump ${DUMP[$db]} at $file:$pos, then $(echo "$chain" | wc -w) binlog file(s) up to ${newest##*/}"
done

if [ "$DRY" = 1 ]; then log "dry run: nothing changed"; exit 0; fi

# --- 3. Restore each dump, then replay its binlogs up to the target.
for db in $DBS; do
    log "$db: loading the dump"
    mysql -h "$HOST" -P "$PORT" -u "$USER" -e \
        "DROP DATABASE IF EXISTS \`$db\`; CREATE DATABASE \`$db\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
    gunzip -c "$BASE/${DUMP[$db]}" | mysql -h "$HOST" -P "$PORT" -u "$USER" --default-character-set=utf8mb4 "$db"
    log "$db: replaying binlogs from ${START_FILE[$db]}:${START_POS[$db]} to before $T_SQL UTC"
    # shellcheck disable=SC2086  # CHAIN is a list of file names
    mysqlbinlog --skip-gtids --database="$db" --start-position="${START_POS[$db]}" \
        --stop-datetime="$T_SQL" ${CHAIN[$db]} \
        | mysql -h "$HOST" -P "$PORT" -u "$USER" --default-character-set=utf8mb4 --binary-mode
done

# --- 4. iTop's files from the same backup (they change only on upgrades).
if [ "$FILES" != 0 ] && [ -d /itop/conf ] && [ -f "$BASE/itop-files.tar.gz" ]; then
    log "iTop files from $BASE"
    for d in conf data env-production; do
        find "/itop/$d" -mindepth 1 -delete
    done
    tar -C /itop --numeric-owner -xpzf "$BASE/itop-files.tar.gz"
fi

log "done: databases ($DBS) restored to $T_ISO. Start everything again, then take a fresh backup."
