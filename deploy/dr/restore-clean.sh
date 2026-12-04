#!/usr/bin/env bash
# Rebuilds the platform on a CLEAN server from one backup: the ransomware
# recovery (docs/operations/ransomware-recovery.md), the disaster-recovery
# failover (docs/operations/disaster-recovery.md), and the quarterly restore
# drill all run this same script, so the drill proves the real thing.
#
#   restore-clean.sh --release <dir> --env-dir <dir> --bucket <bucket> [--prefix daily/]
#                    [--backup <stamp>] [--region <r>] [--root /opt/arcus-restore]
#                    [--project arcus-restore] [--web-port 8098] [--keep-running]
#
#   --release   a checkout (or release bundle) of the version that made the
#               backup: needs docker/docker-compose.prod.yml and docker/backup/
#   --env-dir   holds prod.env and itop.env (from SSM, or the sealed copy:
#               docs/operations/ransomware-recovery.md, "Settings")
#   --bucket    where the backups are: the immutable vault for a ransomware
#               recovery, the replica bucket in the DR region for a failover
#   --backup    the backup folder to restore (e.g. 20261203T020000Z); default
#               the newest complete one in the bucket
#
# Images: ARCUS_REGISTRY / ARCUS_VERSION / ARCUS_ITOP_VERSION as for a deploy
# (deploy/aws/README.md, "Restoring a backup"); without ARCUS_REGISTRY the
# images are built from --release.
#
# What it does, timing each step (the measured RTO), and reporting the
# backup's age (the measured RPO):
#   1. picks and downloads the backup, checks every file (gzip, tar) before
#      anything is started;
#   2. starts MySQL alone, restores both databases and the files into fresh
#      volumes of a separate compose project (never the running platform's);
#   3. starts everything, waits for health, signs in to the system of record
#      through the BFF (/health/upstream);
#   4. prints a report; with --keep-running leaves it up (a real recovery),
#      else takes the drill down and deletes its volumes.
#
# Needs: docker with compose, aws CLI (S3 read on the bucket), curl, gzip, tar.
set -Eeuo pipefail

RELEASE="" ENV_DIR="" BUCKET="" PREFIX="daily/" STAMP="" REGION="${AWS_REGION:-us-east-1}"
ROOT=/opt/arcus-restore PROJECT=arcus-restore WEB_PORT=8098 KEEP=0
while [ $# -gt 0 ]; do
  case "$1" in
    --release) RELEASE=$2; shift 2 ;;
    --env-dir) ENV_DIR=$2; shift 2 ;;
    --bucket) BUCKET=$2; shift 2 ;;
    --prefix) PREFIX=$2; shift 2 ;;
    --backup) STAMP=$2; shift 2 ;;
    --region) REGION=$2; shift 2 ;;
    --root) ROOT=$2; shift 2 ;;
    --project) PROJECT=$2; shift 2 ;;
    --web-port) WEB_PORT=$2; shift 2 ;;
    --keep-running) KEEP=1; shift ;;
    -h|--help) sed -n '2,40p' "$0"; exit 0 ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done
[ -n "$RELEASE" ] && [ -n "$ENV_DIR" ] && [ -n "$BUCKET" ] || { echo "--release, --env-dir and --bucket are required (--help)" >&2; exit 2; }
[ -f "$RELEASE/docker/docker-compose.prod.yml" ] || { echo "$RELEASE has no docker/docker-compose.prod.yml" >&2; exit 2; }
for f in prod.env itop.env; do [ -s "$ENV_DIR/$f" ] || { echo "$ENV_DIR/$f is missing" >&2; exit 2; }; done

T0=$(date +%s)
step() { echo "[restore +$(( $(date +%s) - T0 ))s] $*"; }

# A separate project, data folder and port: a drill on the production server
# never touches production's containers or volumes.
export COMPOSE_PROJECT_NAME=$PROJECT
export ARCUS_ENV_FILE=$ENV_DIR/prod.env ITOP_ENV_FILE=$ENV_DIR/itop.env
export BACKUP_DIR=$ROOT/backups WEB_PORT
mkdir -p "$BACKUP_DIR"
chmod 700 "$ROOT" "$BACKUP_DIR"
dc() { docker compose -f "$RELEASE/docker/docker-compose.prod.yml" --env-file "$ENV_DIR/prod.env" "$@"; }

# --- 1. Pick, download and check the backup.
if [ -z "$STAMP" ]; then
  STAMP=$(aws s3 ls "s3://$BUCKET/$PREFIX" --region "$REGION" | awk '$1 == "PRE" {print $2}' | tr -d / \
    | grep -E '^[0-9]{8}T[0-9]{6}Z$' | sort | tail -1)
  [ -n "$STAMP" ] || { echo "no backups under s3://$BUCKET/$PREFIX" >&2; exit 1; }
fi
step "backup $STAMP from s3://$BUCKET/$PREFIX"
aws s3 sync "s3://$BUCKET/$PREFIX$STAMP/" "$BACKUP_DIR/$STAMP/" --region "$REGION" --only-show-errors
for f in itop.sql.gz itop-files.tar.gz; do
  [ -s "$BACKUP_DIR/$STAMP/$f" ] || { echo "backup $STAMP lacks $f: incomplete, pick another (--backup)" >&2; exit 1; }
done
gzip -t "$BACKUP_DIR/$STAMP/itop.sql.gz"
[ ! -f "$BACKUP_DIR/$STAMP/arcus_bff.sql.gz" ] || gzip -t "$BACKUP_DIR/$STAMP/arcus_bff.sql.gz"
tar -tzf "$BACKUP_DIR/$STAMP/itop-files.tar.gz" > /dev/null
# A dump cut short has no completion line.
gunzip -c "$BACKUP_DIR/$STAMP/itop.sql.gz" | tail -c 200 | grep -q "Dump completed" \
  || { echo "itop.sql.gz does not end with 'Dump completed': truncated" >&2; exit 1; }
BACKUP_EPOCH=$(date -u -d "$(echo "$STAMP" | sed -E 's/(....)(..)(..)T(..)(..)(..)Z/\1-\2-\3 \4:\5:\6/')" +%s)
step "backup checked: $(du -sh "$BACKUP_DIR/$STAMP" | cut -f1)"

# --- 2. Database first, then restore into the fresh volumes.
if [ -z "${ARCUS_REGISTRY:-}" ]; then
  step "building images from $RELEASE"
  dc build --quiet
fi
dc up -d db
for _ in $(seq 1 60); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' "$(dc ps -q db)" 2>/dev/null)" = healthy ] && break
  sleep 5
done
step "restoring"
dc run --rm backup restore "$STAMP"

# --- 3. Everything up, healthy, and signed in to the system of record.
dc up -d --no-build
for _ in $(seq 1 90); do
  curl -fsS -o /dev/null "http://127.0.0.1:$WEB_PORT/healthz" 2>/dev/null && break
  sleep 5
done
curl -fsS "http://127.0.0.1:$WEB_PORT/healthz" > /dev/null || { echo "web never became healthy: dc logs" >&2; exit 1; }
# web's own health check signs in to the system of record through the BFF
# (nginx -> bff -> /health/upstream): wait for it.
for _ in $(seq 1 60); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' "$(dc ps -q web)" 2>/dev/null)" = healthy ] && break
  sleep 5
done
[ "$(docker inspect -f '{{.State.Health.Status}}' "$(dc ps -q web)")" = healthy ]   || { echo "the BFF cannot sign in to the restored records: dc logs bff; check ITOP_USER/ITOP_PASSWORD in prod.env" >&2; exit 1; }

DONE=$(date +%s)
cat <<REPORT
=== restore report ===
backup          $STAMP (s3://$BUCKET/$PREFIX)
data loss (RPO) $(( (T0 - BACKUP_EPOCH) / 60 )) minutes between the backup and the start of this restore
time (RTO part) $(( (DONE - T0) / 60 )) min $(( (DONE - T0) % 60 )) s from start to healthy (excludes building the server and DNS)
project         $PROJECT on port $WEB_PORT
REPORT

# --- 4. A drill cleans up; a recovery stays up.
if [ "$KEEP" = 0 ]; then
  step "drill: taking it down and deleting its volumes"
  dc down -v --remove-orphans
  rm -rf "${BACKUP_DIR:?}/$STAMP"
else
  step "left running: point the proxy / DNS at port $WEB_PORT (runbook)"
fi
