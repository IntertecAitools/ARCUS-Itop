#!/usr/bin/env bash
# Tests run-deploy.sh with a stubbed aws (no network): the staging server is
# started first, production never is.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }

cat > "$T/aws" <<'EOS'
#!/usr/bin/env bash
echo "$1 $2" >> "$CALLS"
case "$1 $2" in
  "ec2 start-instances") [ "${DENY_START:-}" = 1 ] && exit 254; echo "stopped pending" ;;
  "ssm describe-instance-information") echo "$FAKE_PING" ;;
  "ssm send-command") echo cmd-1 ;;
  "ssm get-command-invocation") case "$*" in *"--query Status "*) echo Success ;; *) echo None ;; esac ;;
esac
EOS
printf '#!/usr/bin/env bash\nexit 0\n' > "$T/sleep"
chmod +x "$T/aws" "$T/sleep"
export PATH="$T:$PATH" CALLS="$T/calls" START_TRIES=2
export APP_TAG=a ITOP_TAG=i INSTANCE_ID=i-1 ARTIFACT_BUCKET=b IMAGE_BASE=x/ PARAM_PATH=/p BACKUP_BUCKET=none DEPLOY_LOG_GROUP=g
run() { : > "$CALLS"; bash "$HERE/run-deploy.sh" > "$T/out" 2>&1; }

FAKE_PING=Online ARCUS_STACK=staging run || fail "staging deploy failed: $(cat "$T/out")"
[ "$(head -n 1 "$CALLS")" = "ec2 start-instances" ] || fail "staging server not started first"
grep -q "ssm send-command" "$CALLS" || fail "staging deploy not sent"

if FAKE_PING=ConnectionLost ARCUS_STACK=staging run; then fail "an unreachable server passed"; fi
if grep -q "ssm send-command" "$CALLS"; then fail "sent a deploy to an unreachable server"; fi

# Without the permission, a server someone started by hand still gets its deploy.
DENY_START=1 FAKE_PING=Online ARCUS_STACK=staging run || fail "a running server was refused"

FAKE_PING="" run || fail "production deploy failed: $(cat "$T/out")"
if grep -q "ec2 " "$CALLS"; then fail "production deploy touched EC2"; fi
echo "run-deploy: all tests passed"
