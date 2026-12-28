#!/usr/bin/env bash
# Runs deploy-servicedesk.sh on the server and follows it to the end (a
# managed run command: no open port, no key). Needs `az` signed in and
# APP_TAG, ITOP_TAG, RESOURCE_GROUP, SERVER and REGISTRY.
# By hand, with an older APP_TAG and its ITOP_TAG, it goes back to a release.
set -euo pipefail
: "${APP_TAG:?}" "${ITOP_TAG:?}" "${RESOURCE_GROUP:?}" "${SERVER:?}" "${REGISTRY:?}"
[[ $APP_TAG =~ ^[0-9a-f]{12}$ && $ITOP_TAG =~ ^itop-[0-9a-f]{16}$ ]] || { echo "bad release tag" >&2; exit 2; }

read -r -d '' SCRIPT <<EOF || true
set -euo pipefail
export HOME=/root
REL=/opt/arcus/releases/$APP_TAG
IMAGE=$REGISTRY/servicedesk/release:$APP_TAG
mkdir -p "\$REL"
TOKEN=\$(curl -fsS -H Metadata:true "http://169.254.169.254/metadata/identity/oauth2/token?api-version=2018-02-01&resource=https%3A%2F%2Fmanagement.azure.com%2F" | jq -r .access_token)
curl -fsS "https://$REGISTRY/oauth2/exchange" --data-urlencode grant_type=access_token --data-urlencode "service=$REGISTRY" --data-urlencode "access_token=\$TOKEN" |
  jq -r .refresh_token | docker login "$REGISTRY" -u 00000000-0000-0000-0000-000000000000 --password-stdin > /dev/null 2>&1
docker pull -q "\$IMAGE" > /dev/null
C=\$(docker create "\$IMAGE" none)
docker cp "\$C:/bundle.tgz" "\$REL/bundle.tgz"
docker rm "\$C" > /dev/null
tar -xzf "\$REL/bundle.tgz" -C "\$REL" --no-same-owner
bash "\$REL/deploy/azure/server/deploy-servicedesk.sh" "$APP_TAG" "$ITOP_TAG" "$REGISTRY" 2>&1
EOF

read -r ID LOCATION < <(az vm show -g "$RESOURCE_GROUP" -n "$SERVER" --query '[id,location]' -o tsv | tr -d '\r' | tr '\n' ' ') || true
: "${ID:?the server was not found}"
URL="https://management.azure.com$ID/runCommands/release?api-version=2024-07-01"
BODY=$(mktemp)
trap 'rm -f "${BODY:?}"' EXIT
# The run id makes a repeated deploy of the same release run again.
jq -n --arg s "$SCRIPT" --arg l "$LOCATION" --arg r "$(date -u +%s)" \
  '{location: $l, properties: {source: {script: ("#!/bin/bash\n# run " + $r + "\n" + $s)}, asyncExecution: true, timeoutInSeconds: 5400}}' > "$BODY"
START=$(date -u +%FT%T)
az rest --method put --url "$URL" --body "@$BODY" -o none
echo "Deploying $APP_TAG (iTop $ITOP_TAG) on $SERVER"
for _ in $(seq 1 "${TRIES:-560}"); do
  sleep "${WAIT_S:-10}"
  VIEW=$(az rest --method get --url "$URL&\$expand=instanceView" --query properties.instanceView -o json 2> /dev/null || echo '{}')
  RUN=$(jq -r '.executionState // "Pending"' <<< "$VIEW")
  # Until the new run starts, Azure still shows the previous one.
  if [[ $(jq -r '.startTime // ""' <<< "$VIEW") < $START ]]; then RUN=Pending; fi
  case $RUN in
    Succeeded | Failed | TimedOut | Canceled)
      jq -r '.output, .error | select(. != null and . != "")' <<< "$VIEW"
      if [ "$RUN" = Succeeded ] && [ "$(jq -r .exitCode <<< "$VIEW")" = 0 ]; then exit 0; fi
      echo "Deploy: $RUN" >&2
      exit 1
      ;;
  esac
done
echo "The deploy did not end in time: look at $SERVER" >&2
exit 1
