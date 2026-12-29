#!/usr/bin/env bash
# Deploys one release on an Azure server: Servicedesk production, IRAOPS or the
# test site. Run as root by the release workflows (.github/workflows/
# azure-release.yml and azure-release-other.yml, through a managed run command) from the release's own folder:
#
#   /opt/arcus/releases/<APP_TAG>/deploy/azure/server/deploy-servicedesk.sh <APP_TAG> <ITOP_TAG> <REGISTRY>
#
# Nothing here needs AWS, and there is no password: the server's managed
# identity reads Key Vault, pulls from the registry and writes the backups.
# state/azure.env says which server this is: without KEY_VAULT the settings
# stay as they are on the server, without BACKUP_ACCOUNT the backups stay there
# too (both true for the test site).
#  1. a backup of what runs now, checked, and copied to Azure Storage;
#  2. the images from the registry;
#  3. the settings from Key Vault;
#  4. the new release; iTop is upgraded when its image changed;
#  5. health and the smoke test. A failure in 4 or 5 starts the previous
#     release again; one in 1 to 3 changes nothing.
set -Eeuo pipefail

APP_TAG=${1:-} ITOP_TAG=${2:-} REGISTRY=${3:-}
[[ $APP_TAG =~ ^[0-9a-f]{12}$ && $ITOP_TAG =~ ^itop-[0-9a-f]{16}$ && $REGISTRY =~ ^[a-z0-9]+\.azurecr\.io$ ]] ||
  { echo "usage: deploy-servicedesk.sh <APP_TAG> <ITOP_TAG> <registry>.azurecr.io" >&2; exit 2; }
export HOME=/root
ROOT=${ARCUS_ROOT:-/opt/arcus}
SHARED=$ROOT/shared STATE=$ROOT/state
REL=$(cd "$(dirname "$0")/../../.." && pwd)
KEY_VAULT='' BACKUP_ACCOUNT=''
# shellcheck source=/dev/null
[ ! -f "$STATE/azure.env" ] || . "$STATE/azure.env"
log() { echo "[deploy $(date -u +%H:%M:%S)] $*"; }

# One deploy at a time.
exec 9> "$STATE/deploy.lock"
flock -n 9 || { echo "another deploy is running" >&2; exit 1; }

PREV_APP=$(cat "$STATE/app_tag") PREV_ITOP=$(cat "$STATE/itop_tag")
PREV_REL=$ROOT/releases/$PREV_APP
if [ ! -f "$STATE/installed" ] || [ ! -d "$PREV_REL" ]; then
  echo "no installed release here: restore the data first (deploy/azure/README.md)" >&2
  exit 1
fi

export ARCUS_ENV_FILE=$SHARED/prod.env ITOP_ENV_FILE=$SHARED/itop.env
export STATUS_DIR=$ROOT/status SIEM_DIR=$SHARED/siem BACKUP_DIR=$ROOT/backups BACKUP_ARCHIVE_DIR=$ROOT/backups-archive
mkdir -p "$STATUS_DIR" "$SIEM_DIR" "$BACKUP_ARCHIVE_DIR"
# The running images may come from another registry: the first release from this
# one must still be able to go back to them.
export ARCUS_REGISTRY=$REGISTRY/servicedesk/
dc() { # release folder, app tag, iTop tag, compose arguments
  local rel=$1 app=$2 itop=$3
  shift 3
  ARCUS_VERSION=$app ARCUS_ITOP_VERSION=$itop \
    docker compose -f "$rel/docker/docker-compose.prod.yml" --env-file "$SHARED/prod.env" "$@"
}
new() { dc "$REL" "$APP_TAG" "$ITOP_TAG" "$@"; }
RUNNING=$(docker inspect -f '{{.Config.Image}}' "$(dc "$PREV_REL" "$PREV_APP" "$PREV_ITOP" ps -q bff)" 2> /dev/null || true)
PREV_REGISTRY=$ARCUS_REGISTRY
[[ $RUNNING != */arcus-bff:* ]] || PREV_REGISTRY=${RUNNING%arcus-bff:*}
old() { ARCUS_REGISTRY=$PREV_REGISTRY dc "$PREV_REL" "$PREV_APP" "$@"; } # iTop tag, compose arguments
log "release $APP_TAG (iTop $ITOP_TAG); running now: $PREV_APP (iTop $PREV_ITOP)"

# --- 1. Backup of what runs now.
log "backup before deploying"
touch "$STATE/backup-start"
old "$PREV_ITOP" run --rm backup backup
if ! bash "$REL/deploy/verify-backup.sh" --newest "$ROOT/backups" --newer-than "$STATE/backup-start"; then
  log "FAILED: the backup did not pass its check; nothing was changed"
  exit 1
fi
if [ -n "$BACKUP_ACCOUNT" ]; then
  AZCOPY_AUTO_LOGIN_TYPE=MSI azcopy sync "$ROOT/backups" "https://$BACKUP_ACCOUNT.blob.core.windows.net/daily" \
    --recursive --log-level ERROR > /dev/null
  log "backup copied to $BACKUP_ACCOUNT/daily"
fi

# --- 2. Images.
identity_token() {
  curl -fsS -H Metadata:true --get "http://169.254.169.254/metadata/identity/oauth2/token" \
    --data-urlencode api-version=2018-02-01 --data-urlencode "resource=$1" | jq -r .access_token
}
curl -fsS "https://$REGISTRY/oauth2/exchange" --data-urlencode grant_type=access_token \
  --data-urlencode "service=$REGISTRY" --data-urlencode "access_token=$(identity_token https://management.azure.com/)" |
  jq -r .refresh_token |
  docker login "$REGISTRY" -u 00000000-0000-0000-0000-000000000000 --password-stdin > /dev/null 2>&1
log "pulling images"
new pull --quiet
docker logout "$REGISTRY" > /dev/null

# --- 3. Settings. Secret names are <file>--<NAME with - for _>; "-" stands
# for an empty value. Values go in single quotes, so a quote is refused.
if [ -n "$KEY_VAULT" ]; then
VAULT_TOKEN=$(identity_token https://vault.azure.net)
vault() { curl -fsS -H "Authorization: Bearer $VAULT_TOKEN" "$1"; }
NAMES=""
url="https://$KEY_VAULT.vault.azure.net/secrets?api-version=7.4&maxresults=25"
while [ -n "$url" ]; do
  page=$(vault "$url")
  NAMES+=$(jq -r '.value[] | select(.attributes.enabled) | .id | split("/") | last' <<< "$page")$'\n'
  url=$(jq -r '.nextLink // empty' <<< "$page")
done
render() { # prefix, file: writes <file>.new
  local name key value
  (umask 077 && : > "$2.new")
  # IRAOPS is this product under another name; a setting in the vault wins.
  if [ "$1" = prod ] && [[ $KEY_VAULT == iraops-* ]]; then cat "$REL/deploy/azure/server/names.env" >> "$2.new"; fi
  while read -r name; do
    [[ $name == "$1--"* ]] || continue
    key=$(tr - _ <<< "${name#"$1--"}")
    value=$(vault "https://$KEY_VAULT.vault.azure.net/secrets/$name?api-version=7.4" | jq -r .value)
    [ "$value" != - ] || value=""
    case $value in *"'"* | *$'\n'*) echo "$key: quotes and newlines are not allowed" >&2; exit 1 ;; esac
    printf "%s='%s'\n" "$key" "$value" >> "$2.new"
  done <<< "$NAMES"
  [ -s "$2.new" ] || { echo "no $1--* settings in $KEY_VAULT" >&2; exit 1; }
}
render prod "$SHARED/prod.env"
render itop "$SHARED/itop.env"
else
  for f in prod itop; do cp -p "$SHARED/$f.env" "$SHARED/$f.env.new"; done
fi

# --- 4. The new release; from here a failure goes back to the previous one.
ITOP_RUN_TAG=$PREV_ITOP
rollback() {
  local code=$? f
  trap - ERR
  log "FAILED (exit $code)"
  new ps || true
  new logs --tail 60 bff web || true
  for f in prod itop; do [ ! -f "$SHARED/$f.env.prev" ] || cp -p "$SHARED/$f.env.prev" "$SHARED/$f.env"; done
  # After an iTop upgrade the database belongs to the new iTop: keep it.
  log "going back to $PREV_APP (iTop $ITOP_RUN_TAG)"
  old "$ITOP_RUN_TAG" up -d --no-build --remove-orphans || true
  exit 1
}
trap rollback ERR
for f in prod itop; do
  cp -p "$SHARED/$f.env" "$SHARED/$f.env.prev"
  mv "$SHARED/$f.env.new" "$SHARED/$f.env"
done
log "starting the new release"
new up -d --no-build --remove-orphans

wait_healthy() { # service, tries of 5 s
  local status=missing
  for _ in $(seq 1 "$2"); do
    status=$(docker inspect -f '{{.State.Health.Status}}' "$(new ps -q "$1")" 2> /dev/null || echo missing)
    [ "$status" = healthy ] && return 0
    sleep "${WAIT_S:-5}"
  done
  log "$1 is $status"
  return 1
}
wait_healthy itop 120
if [ "$ITOP_TAG" != "$PREV_ITOP" ]; then
  log "iTop image changed: upgrading iTop"
  # From the first step of an upgrade the old iTop may no longer fit the data.
  ITOP_RUN_TAG=$ITOP_TAG
  new exec -T -u www-data itop itop-setup --upgrade
else
  new exec -T -u www-data itop itop-setup
fi
echo "$ITOP_TAG" > "$STATE/itop_tag"
new restart itop itop-cron

# --- 5. The whole chain answers.
wait_healthy bff 60
wait_healthy web 120
bash "$REL/deploy/smoke/post-deploy-smoke.sh" --bff-container "$(new ps -q bff)" --log "$STATE/smoke.log"

trap - ERR
echo "$APP_TAG" > "$STATE/app_tag"
date -u +%FT%TZ > "$STATE/deployed_at"
# IRAOPS used to take its releases from AWS; from now on they come from here.
[ ! -f /etc/systemd/system/iraops-release.timer ] || systemctl disable --now iraops-release.timer
docker image prune -af --filter until=168h > /dev/null || true
log "DONE: $APP_TAG is live"
