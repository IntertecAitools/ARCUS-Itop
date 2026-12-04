#!/usr/bin/env bash
# Point-in-time restore of the platform's databases to a minute (BKP-01):
# the last full backup before the target time, then the shipped binary logs
# replayed up to it. docs/operations/disaster-recovery.md, "Restore to a
# minute", is the procedure around it (who decides, telling customers).
#
#   pitr-restore.sh --target "2026-12-04 10:32" [--release <dir>] [--env-dir <dir>]
#                   [--project arcus] [--dry-run] [--yes]
#
#   --target   UTC, to the minute (or second). Every change committed before
#              it is kept; everything from it on is lost.
#   --release  the release folder running now (default: /opt/arcus/releases/
#              <state/app_tag>, or the repository this script is in)
#   --env-dir  holds prod.env and itop.env (default /opt/arcus/shared, or
#              <release>/docker)
#   --dry-run  picks the backup and checks the binlog chain; changes nothing
#   --yes      no "type RESTORE" question (for a drill script)
#
# Needs BINLOG_SHIPPING=on since before the base backup was taken, the
# bundled MySQL, and the MySQL root password in itop.env
# (MYSQL_ROOT_PASSWORD). Images: as for any compose command on the server
# (ARCUS_REGISTRY, ARCUS_VERSION, ARCUS_ITOP_VERSION; read from
# /opt/arcus/state when there).
#
# Steps: build the pitr-tools image (the backup image plus mysqlbinlog,
# docker/backup/pitr-tools.Dockerfile); stop itop, itop-cron, bff and web;
# run docker/backup/pitr.sh in the backup service with that image; start
# everything; take a fresh backup. Tested by deploy/dr/test-pitr.sh.
set -Eeuo pipefail

ROOT=${ARCUS_ROOT:-/opt/arcus}
TARGET="" REL="" ENV_DIR="" PROJECT=${COMPOSE_PROJECT_NAME:-arcus} DRY=0 YES=0
while [ $# -gt 0 ]; do
  case "$1" in
    --target) TARGET=$2; shift 2 ;;
    --release) REL=$2; shift 2 ;;
    --env-dir) ENV_DIR=$2; shift 2 ;;
    --project) PROJECT=$2; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    --yes) YES=1; shift ;;
    -h|--help) sed -n '2,30p' "$0"; exit 0 ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done
[ -n "$TARGET" ] || { echo "--target \"YYYY-MM-DD HH:MM\" (UTC) is required (--help)" >&2; exit 2; }

if [ -z "$REL" ]; then
  if [ -f "$ROOT/state/app_tag" ]; then REL=$ROOT/releases/$(cat "$ROOT/state/app_tag")
  else REL=$(cd "$(dirname "$0")/../.." && pwd); fi
fi
if [ -z "$ENV_DIR" ]; then
  if [ -f "$ROOT/shared/prod.env" ]; then ENV_DIR=$ROOT/shared; else ENV_DIR=$REL/docker; fi
fi
[ -f "$REL/docker/docker-compose.prod.yml" ] || { echo "$REL has no docker/docker-compose.prod.yml" >&2; exit 2; }
for f in prod.env itop.env; do [ -s "$ENV_DIR/$f" ] || { echo "$ENV_DIR/$f is missing" >&2; exit 2; }; done
if [ -f "$ROOT/state/app_tag" ]; then
  export ARCUS_VERSION=${ARCUS_VERSION:-$(cat "$ROOT/state/app_tag")}
  export ARCUS_ITOP_VERSION=${ARCUS_ITOP_VERSION:-$(cat "$ROOT/state/itop_tag" 2>/dev/null || echo "$ARCUS_VERSION")}
  export BACKUP_ARCHIVE_DIR=${BACKUP_ARCHIVE_DIR:-$ROOT/backups-archive}
fi
export COMPOSE_PROJECT_NAME=$PROJECT ARCUS_ENV_FILE=$ENV_DIR/prod.env ITOP_ENV_FILE=$ENV_DIR/itop.env

log() { echo "[pitr $(date -u +%H:%M:%S)] $*"; }
envval() { sed -n "s/^$1=//p" "$2" | tail -1 | sed "s/^'\(.*\)'\$/\1/; s/^\"\(.*\)\"\$/\1/"; }

MYSQL_IMAGE=$(envval MYSQL_IMAGE "$ENV_DIR/prod.env")
MYSQL_IMAGE=${MYSQL_IMAGE:-mysql:8.4.13}
TOOLS=arcus-pitr-tools:${MYSQL_IMAGE##*:}
PITR_DB_PASSWORD=$(envval MYSQL_ROOT_PASSWORD "$ENV_DIR/itop.env")
[ -n "$PITR_DB_PASSWORD" ] || { echo "MYSQL_ROOT_PASSWORD is not in $ENV_DIR/itop.env" >&2; exit 2; }
export PITR_DB_PASSWORD

OVERRIDE=$(mktemp)
trap 'rm -f "$OVERRIDE"' EXIT
printf 'services:\n  backup:\n    image: %s\n' "$TOOLS" > "$OVERRIDE"
dc() { docker compose -f "$REL/docker/docker-compose.prod.yml" --env-file "$ENV_DIR/prod.env" "$@"; }
dct() { dc -f "$OVERRIDE" "$@"; }

if ! docker image inspect "$TOOLS" >/dev/null 2>&1; then
  log "building $TOOLS (adds mysqlbinlog to $MYSQL_IMAGE)"
  docker build -q -f "$REL/docker/backup/pitr-tools.Dockerfile" --build-arg MYSQL_IMAGE="$MYSQL_IMAGE" -t "$TOOLS" "$REL/docker/backup" >/dev/null
fi

log "shipping the newest binary logs first (the last minutes before now)"
dc run --rm --no-deps backup binlog-ship || log "WARNING: binlog shipping failed; restoring from what is already shipped"
log "checking: target $TARGET UTC"
dct run --rm --no-deps -e PITR_DB_PASSWORD backup pitr "$TARGET" --dry-run
[ "$DRY" = 1 ] && { log "dry run: nothing changed"; exit 0; }

if [ "$YES" = 0 ]; then
  printf "This replaces the databases of '%s' with their state at %s UTC. Type RESTORE: " "$PROJECT" "$TARGET"
  read -r answer
  [ "$answer" = RESTORE ] || { log "not confirmed: nothing changed"; exit 1; }
fi

T0=$(date +%s)
log "stopping itop, itop-cron, bff and web (nobody writes during the restore)"
dc stop itop itop-cron bff web
log "restoring"
dct run --rm --no-deps -e PITR_DB_PASSWORD backup pitr "$TARGET"
log "starting everything"
dc up -d --no-build
log "fresh backup of the restored state (new binlog chain starts here)"
dc run --rm backup backup || log "WARNING: the fresh backup failed; take one by hand"
log "done in $(( $(date +%s) - T0 )) s; run deploy/smoke/post-deploy-smoke.sh and check a record changed just before $TARGET"
