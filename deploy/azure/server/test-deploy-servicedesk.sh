#!/usr/bin/env bash
# Tests deploy-servicedesk.sh with stubbed docker, curl and azcopy (no
# network, no containers): a good release, an unhealthy one that must go back
# with its old settings, a bad backup that must change nothing. Needs jq, flock.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d)
trap 'rm -rf "${T:?}"' EXIT
fail() { echo "FAIL: $*" >&2; cat "$T/out" >&2; exit 1; }
OLD=aaaaaaaaaaaa NEW=bbbbbbbbbbbb ITOP=itop-0123456789abcdef
mkdir -p "$T/bin" "$T/root"/{state,shared,backups} "$T/root/releases/$OLD" "$T/root/releases/$NEW/deploy"/{azure/server,smoke}
cp "$HERE/deploy-servicedesk.sh" "$T/root/releases/$NEW/deploy/azure/server/"
printf '#!/bin/bash\nexit "${BAD_BACKUP:-0}"\n' > "$T/root/releases/$NEW/deploy/verify-backup.sh"
printf '#!/bin/bash\necho smoke ok\n' > "$T/root/releases/$NEW/deploy/smoke/post-deploy-smoke.sh"
cat > "$T/bin/docker" <<'S'
#!/bin/bash
echo "$ARCUS_VERSION $ARCUS_REGISTRY $*" >> "$CALLS"
case "$*" in
  *Config.Image*) echo "${RUNNING_IMAGE:-}" ;;
  inspect*) echo "$HEALTH" ;;
  login*) cat > /dev/null ;;
  *" ps -q "*) echo id ;;
esac
S
cat > "$T/bin/curl" <<'S'
#!/bin/bash
case "$*" in
  *oauth2/token*) echo '{"access_token":"t"}' ;;
  *oauth2/exchange*) echo '{"refresh_token":"r"}' ;;
  *secrets\?*) echo '{"value":[{"id":"https://v/secrets/prod--APP-NAME","attributes":{"enabled":true}},{"id":"https://v/secrets/itop--TZ","attributes":{"enabled":true}},{"id":"https://v/secrets/held--X","attributes":{"enabled":true}}]}' ;;
  *) echo '{"value":"new"}' ;;
esac
S
printf '#!/bin/bash\n' > "$T/bin/azcopy"
chmod +x "$T/bin"/*
export PATH="$T/bin:$PATH" CALLS="$T/calls" ARCUS_ROOT="$T/root" WAIT_S=0
reset() {
  : > "$CALLS"; touch "$T/root/state/installed"
  echo $OLD > "$T/root/state/app_tag"; echo $ITOP > "$T/root/state/itop_tag"
  printf 'KEY_VAULT=v\nBACKUP_ACCOUNT=b\n' > "$T/root/state/azure.env"
  echo "APP_NAME='old'" > "$T/root/shared/prod.env"; echo "TZ='old'" > "$T/root/shared/itop.env"
}
run() { reset; bash "$T/root/releases/$NEW/deploy/azure/server/deploy-servicedesk.sh" $NEW $ITOP reg.azurecr.io > "$T/out" 2>&1; }

HEALTH=healthy run || fail "a good release failed"
[ "$(cat "$T/root/state/app_tag")" = $NEW ] || fail "the new release was not recorded"
[ "$(cat "$T/root/shared/prod.env")" = "APP_NAME='new'" ] || fail "the settings were not written"
grep -q "^$OLD .*run --rm backup backup" "$CALLS" || fail "no backup of the running release"

if HEALTH=unhealthy run; then fail "an unhealthy release passed"; fi
grep -q "^$OLD reg.azurecr.io/servicedesk/ .*up -d" <<< "$(tail -n 1 "$CALLS")" || fail "the previous release was not started again"
[ "$(cat "$T/root/state/app_tag")" = $OLD ] || fail "a failed release was recorded"
[ "$(cat "$T/root/shared/prod.env")" = "APP_NAME='old'" ] || fail "the old settings were not put back"

if BAD_BACKUP=1 HEALTH=healthy run; then fail "a bad backup passed"; fi
if grep -qE " up -d| pull" "$CALLS"; then fail "a bad backup still changed something"; fi

# IRAOPS, coming from AWS: its names, and back to the images it ran before.
echo "PRODUCT_NAME='IRAOPS'" > "$T/root/releases/$NEW/deploy/azure/server/names.env"
other() { reset; echo "$1" > "$T/root/state/azure.env"; bash "$T/root/releases/$NEW/deploy/azure/server/deploy-servicedesk.sh" $NEW $ITOP reg.azurecr.io > "$T/out" 2>&1; }
HEALTH=healthy other KEY_VAULT=iraops-kv || fail "IRAOPS: a good release failed"
[ "$(cat "$T/root/shared/prod.env")" = "PRODUCT_NAME='IRAOPS'"$'\n'"APP_NAME='new'" ] || fail "IRAOPS: the names were not written"
if RUNNING_IMAGE=aws.example/x/arcus-bff:$OLD HEALTH=unhealthy other KEY_VAULT=iraops-kv; then fail "IRAOPS: an unhealthy release passed"; fi
grep -q "^$OLD aws.example/x/ .*up -d" <<< "$(tail -n 1 "$CALLS")" || fail "IRAOPS: did not go back to the images it ran"

# The test site: no vault, so its settings stay.
HEALTH=healthy other "" || fail "test site: a good release failed"
[ "$(cat "$T/root/shared/prod.env")" = "APP_NAME='old'" ] || fail "test site: the settings changed"

reset
if bash "$HERE/deploy-servicedesk.sh" 'x;id' $ITOP reg.azurecr.io > "$T/out" 2>&1; then fail "a bad tag was accepted"; fi
echo "deploy-servicedesk: all tests passed"
