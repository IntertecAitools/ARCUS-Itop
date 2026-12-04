#!/usr/bin/env bash
# Rotation test (SEC-08 / DPP-07), run locally against a throwaway MySQL
# container: the same statements the production rotation uses
# (docs/operations/secret-rotation.md).
#
#   bash ops/rotation/rotate-local.sh
#
#  1. a database account with password A signs in;
#  2. ALTER USER ... IDENTIFIED BY B RETAIN CURRENT PASSWORD: both A and B
#     work (the window in which the settings change and the services restart);
#  3. ALTER USER ... DISCARD OLD PASSWORD: A is refused, B works;
#  4. the MySQL root password rotated the same way, old refused;
#  5. SESSION_SECRET: a value sealed under the old secret does not open under
#     the new one, and new values do (backend/src/platform/auth/seal.ts, via
#     ops/rotation/session-secret-check.ts; skipped without backend/node_modules).
# Cleans up after itself. Exit 0 = all checks passed.
set -uo pipefail
export MSYS_NO_PATHCONV=1

HERE=$(cd "$(dirname "$0")/../.." && pwd)
IMAGE=${MYSQL_IMAGE:-public.ecr.aws/docker/library/mysql:8.4.13}
C=rotation-test-$$
ROOT_A=$(openssl rand -hex 24) ROOT_B=$(openssl rand -hex 24)
PW_A=$(openssl rand -hex 24) PW_B=$(openssl rand -hex 24)

pass=0 fail=0
ok()  { pass=$((pass + 1)); echo "  PASS  $*"; }
bad() { fail=$((fail + 1)); echo "  FAIL  $*"; }
trap 'docker rm -f "$C" >/dev/null 2>&1' EXIT
# Sign in over TCP as user with password; exit status says whether it worked.
login() { docker exec -e MYSQL_PWD="$2" "$C" mysql -h127.0.0.1 -u"$1" -N -B -e 'SELECT CURRENT_USER()' >/dev/null 2>&1; }
asroot() { docker exec -e MYSQL_PWD="$1" "$C" mysql -h127.0.0.1 -uroot -N -B -e "$2"; }

echo "rotate-local: image $IMAGE, started $(date -u +%FT%TZ)"
docker run -d --name "$C" -e MYSQL_ROOT_PASSWORD="$ROOT_A" "$IMAGE" >/dev/null
for _ in $(seq 1 120); do login root "$ROOT_A" && break; sleep 2; done
login root "$ROOT_A" && ok "MySQL up, root signs in" || { bad "MySQL never answered"; exit 1; }

asroot "$ROOT_A" "CREATE DATABASE app; CREATE USER 'app'@'%' IDENTIFIED BY '$PW_A'; GRANT ALL ON app.* TO 'app'@'%';"
login app "$PW_A" && ok "account 'app' signs in with password A" || bad "password A refused before rotation"

asroot "$ROOT_A" "ALTER USER 'app'@'%' IDENTIFIED BY '$PW_B' RETAIN CURRENT PASSWORD;"
login app "$PW_A" && login app "$PW_B" && ok "RETAIN CURRENT PASSWORD: A and B both work (switch-over window)" || bad "dual-password window broken"

asroot "$ROOT_A" "ALTER USER 'app'@'%' DISCARD OLD PASSWORD;"
login app "$PW_A" && bad "old password A still accepted after DISCARD" || ok "DISCARD OLD PASSWORD: A refused"
login app "$PW_B" && ok "new password B works" || bad "new password B refused"

asroot "$ROOT_A" "ALTER USER 'root'@'%' IDENTIFIED BY '$ROOT_B'; ALTER USER 'root'@'localhost' IDENTIFIED BY '$ROOT_B';" 2>/dev/null
login root "$ROOT_A" && bad "old root password still accepted" || ok "root rotated: old password refused"
login root "$ROOT_B" && ok "root signs in with the new password" || bad "new root password refused"

TSX=$HERE/backend/node_modules/.bin/tsx
if [ -x "$TSX" ] || [ -f "$TSX" ]; then
  if out=$("$TSX" "$HERE/ops/rotation/session-secret-check.ts" 2>&1); then
    echo "$out" | sed 's/^/    | /'; ok "SESSION_SECRET rotation check"
  else
    echo "$out" | sed 's/^/    | /'; bad "SESSION_SECRET rotation check"
  fi
else
  echo "  SKIP  SESSION_SECRET check (no backend/node_modules; run npm ci in backend/)"
fi

echo "rotate-local: $pass passed, $fail failed ($(date -u +%FT%TZ))"
[ "$fail" = 0 ]
