#!/usr/bin/env bash
# Sends the deploy to the server (SSM Run Command) and waits for it.
# Needs APP_TAG, ITOP_TAG (from the Build stage) and INSTANCE_ID,
# ARTIFACT_BUCKET, IMAGE_BASE, PARAM_PATH, BACKUP_BUCKET, DEPLOY_LOG_GROUP
# (the CodeBuild project's environment), and IMAGE_SIGNING_KEY when image
# signing is on (the server then refuses unsigned images), and
# MONITORING_ENABLED (on / off, default off). For a non-production stack
# (nonprod.tf) also ARCUS_STACK=staging|demo, with that server's INSTANCE_ID,
# PARAM_PATH=/<project>/<stack> and BACKUP_BUCKET=none. Also usable by
# hand for a rollback:
#   APP_TAG=<older tag> ITOP_TAG=<its itop tag> ... bash run-deploy.sh
set -euo pipefail

: "${APP_TAG:?}" "${ITOP_TAG:?}" "${INSTANCE_ID:?}" "${ARTIFACT_BUCKET:?}" "${IMAGE_BASE:?}"
: "${PARAM_PATH:?}" "${BACKUP_BUCKET:?}" "${DEPLOY_LOG_GROUP:?}"
REGION="${AWS_REGION:-${AWS_DEFAULT_REGION:-us-east-1}}"
SIGNING_KEY="${IMAGE_SIGNING_KEY:-}"
MONITORING="${MONITORING_ENABLED:-off}"
STACK="${ARCUS_STACK:-}"
ROOT=/opt/arcus${STACK:+-$STACK}

# What runs on the server: fetch this release's bundle, run its deploy.sh.
# SSM runs this with /bin/sh (dash): POSIX only here; deploy.sh is bash.
read -r -d '' SCRIPT <<EOF || true
set -eu
REL=$ROOT/releases/$APP_TAG
mkdir -p "\$REL"
aws s3 cp "s3://$ARTIFACT_BUCKET/bundles/$APP_TAG.tgz" /tmp/arcus-bundle.tgz --region $REGION --only-show-errors
tar -xzf /tmp/arcus-bundle.tgz -C "\$REL"
rm -f /tmp/arcus-bundle.tgz
export ARCUS_ROOT=$ROOT ARCUS_STACK=$STACK
exec bash "\$REL/deploy/aws/server/deploy.sh" "$APP_TAG" "$ITOP_TAG" "$IMAGE_BASE" "$PARAM_PATH" "$REGION" "$BACKUP_BUCKET" "$SIGNING_KEY" "$MONITORING"
EOF

# Staging and demo share a server that is stopped every evening to save money
# (nonprod.tf): start it and wait until it takes commands. Starting a running
# server changes nothing. Production is never started from here.
if [ -n "$STACK" ]; then
  echo "Making sure the $STACK server $INSTANCE_ID is running"
  aws ec2 start-instances --region "$REGION" --instance-ids "$INSTANCE_ID" \
    --query 'StartingInstances[0].[PreviousState.Name,CurrentState.Name]' --output text ||
    echo "Could not start it (is ec2:StartInstances in the CodeBuild role? release-stages.tf); trying the deploy anyway"
  PING=""
  for _ in $(seq 1 "${START_TRIES:-40}"); do
    PING=$(aws ssm describe-instance-information --region "$REGION" --filters "Key=InstanceIds,Values=$INSTANCE_ID" \
      --query 'InstanceInformationList[0].PingStatus' --output text 2>/dev/null || true)
    [ "$PING" = Online ] && break
    sleep "${START_WAIT_S:-10}"
  done
  if [ "$PING" != Online ]; then
    echo "The $STACK server $INSTANCE_ID is not reachable (${PING:-no answer}): start it in EC2, then retry this stage" >&2
    exit 1
  fi
fi

jq -n --arg c "$SCRIPT" '{commands: [$c], executionTimeout: ["5400"]}' > /tmp/ssm-params.json

echo "Deploying app $APP_TAG, iTop $ITOP_TAG to $INSTANCE_ID"
CMD_ID=$(aws ssm send-command \
  --region "$REGION" \
  --instance-ids "$INSTANCE_ID" \
  --document-name AWS-RunShellScript \
  --comment "deploy $APP_TAG" \
  --timeout-seconds 600 \
  --parameters file:///tmp/ssm-params.json \
  --cloud-watch-output-config "CloudWatchOutputEnabled=true,CloudWatchLogGroupName=$DEPLOY_LOG_GROUP" \
  --query Command.CommandId --output text)
echo "SSM command $CMD_ID (log group $DEPLOY_LOG_GROUP, stream $CMD_ID/$INSTANCE_ID/...)"

STATUS=Pending
while :; do
  sleep 15
  STATUS=$(aws ssm get-command-invocation --region "$REGION" --command-id "$CMD_ID" --instance-id "$INSTANCE_ID" \
    --query Status --output text 2>/dev/null || echo Pending)
  case "$STATUS" in
    Pending|InProgress|Delayed) echo "  ... $STATUS" ;;
    *) break ;;
  esac
done

aws ssm get-command-invocation --region "$REGION" --command-id "$CMD_ID" --instance-id "$INSTANCE_ID" \
  --query StandardOutputContent --output text | tail -n 80
ERR=$(aws ssm get-command-invocation --region "$REGION" --command-id "$CMD_ID" --instance-id "$INSTANCE_ID" \
  --query StandardErrorContent --output text | tail -n 40)
[ -n "$ERR" ] && [ "$ERR" != "None" ] && { echo "--- stderr"; echo "$ERR"; }

echo "Deploy finished: $STATUS"
[ "$STATUS" = Success ]
