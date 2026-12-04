#!/usr/bin/env bash
# Uninstalls the platform from a server (INS-10). Data and backups are KEPT
# unless asked otherwise: docs/deployment.md, "Uninstalling".
#
#   uninstall.sh [--project arcus] [--compose-file docker/docker-compose.prod.yml]
#                [--env-file docker/prod.env] [--remove-data [--remove-backups]]
#
#   (default)         stops and removes the containers and networks
#                     (`docker compose down`). The named volumes (the
#                     database, the engine's files) and the backup folders
#                     stay: reinstalling with the same settings brings
#                     everything back.
#   --remove-data     also deletes the volumes (`down -v`): every record is
#                     gone. Asks you to type the install name (the compose
#                     project name) to confirm; nothing else is accepted.
#   --remove-backups  with --remove-data only: also deletes BACKUP_DIR and
#                     BACKUP_ARCHIVE_DIR (from --env-file, or --backup-dir /
#                     --archive-dir). Without it, backups are never touched.
#
# The confirmation is read from the terminal (or stdin when there is none),
# so a script must pipe the name in on purpose. Exit 0 when done.
set -Eeuo pipefail

HERE=$(cd "$(dirname "$0")/.." && pwd)
PROJECT=${COMPOSE_PROJECT_NAME:-arcus}
COMPOSE=$HERE/docker/docker-compose.prod.yml
ENV_FILE="" BACKUP_DIR_ARG="" ARCHIVE_DIR_ARG=""
REMOVE_DATA=0 REMOVE_BACKUPS=0
while [ $# -gt 0 ]; do
  case "$1" in
    --project) PROJECT=$2; shift 2 ;;
    --compose-file) COMPOSE=$2; shift 2 ;;
    --env-file) ENV_FILE=$2; shift 2 ;;
    --backup-dir) BACKUP_DIR_ARG=$2; shift 2 ;;
    --archive-dir) ARCHIVE_DIR_ARG=$2; shift 2 ;;
    --remove-data) REMOVE_DATA=1; shift ;;
    --remove-backups) REMOVE_BACKUPS=1; shift ;;
    -h|--help) sed -n '2,24p' "$0"; exit 0 ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done
[ -f "$COMPOSE" ] || { echo "no compose file $COMPOSE" >&2; exit 2; }
if [ "$REMOVE_BACKUPS" = 1 ] && [ "$REMOVE_DATA" = 0 ]; then
  echo "--remove-backups is only accepted together with --remove-data" >&2
  exit 2
fi

log() { echo "[uninstall $(date -u +%H:%M:%S)] $*"; }
args=(-p "$PROJECT" -f "$COMPOSE")
[ -z "$ENV_FILE" ] || args+=(--env-file "$ENV_FILE")
dc() { docker compose "${args[@]}" "$@"; }

# A value from the env file (KEY=value or KEY='value'), resolved against the
# compose file's folder like compose does.
env_path() { # key default
  local v=""
  if [ -n "$ENV_FILE" ] && [ -f "$ENV_FILE" ]; then
    v=$(sed -n "s/^$1=//p" "$ENV_FILE" | tail -1 | sed "s/^'\(.*\)'\$/\1/; s/^\"\(.*\)\"\$/\1/")
  fi
  v=${v:-$2}
  [ -n "$v" ] || return 0
  case "$v" in /*) echo "$v" ;; *) echo "$(cd "$(dirname "$COMPOSE")" && pwd)/$v" ;; esac
}

if [ "$REMOVE_DATA" = 0 ]; then
  log "removing the containers of '$PROJECT'; volumes and backups are kept"
  dc down --remove-orphans
  log "done. Data kept in the volumes: $(docker volume ls -q --filter "label=com.docker.compose.project=$PROJECT" | tr '\n' ' ')"
  log "reinstall with the same settings and \`up -d\` to get everything back"
  exit 0
fi

echo "This deletes every record of '$PROJECT' (its database and files volumes)."
[ "$REMOVE_BACKUPS" = 0 ] && echo "Backups are kept." || echo "It ALSO deletes the backups: nothing can be restored afterwards."
printf "Type the install name (%s) to confirm: " "$PROJECT"
if [ -t 0 ]; then read -r answer; else read -r answer || answer=""; fi
echo
if [ "$answer" != "$PROJECT" ]; then
  log "not confirmed ('$answer' is not '$PROJECT'): nothing removed"
  exit 1
fi

log "removing the containers and volumes of '$PROJECT'"
dc down -v --remove-orphans
if [ "$REMOVE_BACKUPS" = 1 ]; then
  for d in "${BACKUP_DIR_ARG:-$(env_path BACKUP_DIR ../backups)}" "${ARCHIVE_DIR_ARG:-$(env_path BACKUP_ARCHIVE_DIR ../backups-archive)}"; do
    if [ -n "$d" ] && [ -d "$d" ]; then
      log "removing backups in $d"
      rm -rf "${d:?}"
    fi
  done
else
  log "backups kept (BACKUP_DIR, BACKUP_ARCHIVE_DIR)"
fi
log "done"
