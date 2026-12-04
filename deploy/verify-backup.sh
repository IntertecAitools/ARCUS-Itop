#!/usr/bin/env bash
# Checks one backup folder made by docker/backup/backup.sh (INS-09), the same
# checks deploy/dr/restore-clean.sh makes before a restore:
#   itop.sql.gz        complete gzip, and the dump ends with "Dump completed"
#   arcus_bff.sql.gz   complete gzip (when present)
#   itop-files.tar.gz  complete gzip and a readable tar listing
#
#   verify-backup.sh <backup folder>            e.g. /opt/arcus/backups/20261204T020000Z
#   verify-backup.sh --newest <backups dir> [--newer-than <file>]
#
# --newest picks the newest complete folder (20*Z); --newer-than refuses a
# folder older than the given file (deploy.sh: the backup it just took, not
# last night's). Exit 0 when every check passes, 1 otherwise.
set -uo pipefail

DIR="" NEWER=""
case "${1:-}" in
  --newest)
    BASE=${2:?backups directory}; shift 2
    if [ "${1:-}" = --newer-than ]; then NEWER=${2:?file}; fi
    DIR=$(ls -1d "$BASE"/20*Z 2>/dev/null | sort | tail -1)
    [ -n "$DIR" ] || { echo "verify-backup: no backup folder in $BASE" >&2; exit 1; }
    if [ -n "$NEWER" ] && [ ! "$DIR" -nt "$NEWER" ]; then
      echo "verify-backup: newest backup $DIR is older than this run: the backup did not write a new folder" >&2
      exit 1
    fi
    ;;
  ""|-h|--help) sed -n '2,15p' "$0"; exit 2 ;;
  *) DIR=$1 ;;
esac

fail() { echo "verify-backup: FAIL $DIR: $*" >&2; exit 1; }
[ -d "$DIR" ] || fail "not a folder"
for f in itop.sql.gz itop-files.tar.gz; do
  [ -s "$DIR/$f" ] || fail "$f missing or empty"
done
gzip -t "$DIR/itop.sql.gz" 2>/dev/null || fail "itop.sql.gz is not a complete gzip file"
grep -q "Dump completed" <<<"$(gunzip -c "$DIR/itop.sql.gz" | tail -c 200)" || fail "itop.sql.gz does not end with 'Dump completed': truncated"
if [ -f "$DIR/arcus_bff.sql.gz" ]; then
  gzip -t "$DIR/arcus_bff.sql.gz" 2>/dev/null || fail "arcus_bff.sql.gz is not a complete gzip file"
fi
tar -tzf "$DIR/itop-files.tar.gz" > /dev/null 2>&1 || fail "itop-files.tar.gz cannot be listed"
echo "verify-backup: OK $DIR ($(du -sh "$DIR" | cut -f1))"
