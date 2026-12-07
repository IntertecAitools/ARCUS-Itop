#!/usr/bin/env bash
# Local test of deploy/uninstall.sh (INS-10) with a throwaway compose project:
# one MySQL service with a named volume, a marker row, and a backups folder.
#
#   bash deploy/test-uninstall-reinstall.sh
#
#  1. install, write a marker row, put a file in the backups folder;
#  2. uninstall (default): volume and backups kept; reinstall: marker there;
#  3. --remove-backups without --remove-data: refused;
#  4. --remove-data with the wrong name typed: refused, data still there;
#  5. --remove-data with the install name: volume gone, backups kept;
#     reinstall: empty database;
#  6. --remove-data --remove-backups: backups folder gone too.
# Needs Docker with compose. Cleans up after itself. Exit 0 = all passed.
set -uo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
IMAGE=${MYSQL_IMAGE:-public.ecr.aws/docker/library/mysql:8.4.13}
PROJECT=arcus-uninstall-test-$$
WORK=$(mktemp -d)
COMPOSE=$WORK/docker-compose.yml
BACKUPS=$WORK/backups
mkdir -p "$BACKUPS"
cat > "$COMPOSE" <<YAML
name: $PROJECT
services:
  db:
    image: $IMAGE
    environment:
      MYSQL_ROOT_PASSWORD: test-root-pw
      MYSQL_DATABASE: app
    volumes:
      - db-data:/var/lib/mysql
    healthcheck:
      test: ["CMD-SHELL", "mysql -h127.0.0.1 -uroot -ptest-root-pw -e 'SELECT 1' >/dev/null 2>&1"]
      interval: 3s
      timeout: 5s
      retries: 100
      start_period: 120s
volumes:
  db-data:
YAML

pass=0 fail=0
ok()  { pass=$((pass + 1)); echo "  PASS  $*"; }
bad() { fail=$((fail + 1)); echo "  FAIL  $*"; }
dc() { docker compose -p "$PROJECT" -f "$COMPOSE" "$@"; }
cleanup() { dc down -v --remove-orphans >/dev/null 2>&1; rm -rf "$WORK"; }
trap cleanup EXIT
uninstall() { bash "$HERE/uninstall.sh" --project "$PROJECT" --compose-file "$COMPOSE" --backup-dir "$BACKUPS" --archive-dir "$WORK/none" "$@"; }
sqlq() { dc exec -T db mysql -uroot -ptest-root-pw -N -B -e "$1" 2>/dev/null | tr -d '\r'; }
volume_exists() { docker volume inspect "${PROJECT}_db-data" >/dev/null 2>&1; }
install() { dc up -d --wait >/dev/null 2>&1; }

echo "test-uninstall-reinstall: project $PROJECT, image $IMAGE, started $(date -u +%FT%TZ)"

install && ok "install: database healthy" || bad "install: database never healthy"
sqlq "CREATE TABLE app.marker (v VARCHAR(40)); INSERT INTO app.marker VALUES ('survives-uninstall');"
echo "a backup" > "$BACKUPS/20261204T020000Z.txt"
[ "$(sqlq 'SELECT v FROM app.marker')" = survives-uninstall ] && ok "marker row written" || bad "marker row not written"

# 2. Default uninstall keeps data and backups.
uninstall > "$WORK/out1" 2>&1 && ok "uninstall (default) exit 0" || bad "uninstall (default) failed: $(tail -3 "$WORK/out1")"
[ -z "$(dc ps -q 2>/dev/null)" ] && ok "containers removed" || bad "containers still there"
volume_exists && ok "volume kept after default uninstall" || bad "volume deleted by default uninstall"
[ -f "$BACKUPS/20261204T020000Z.txt" ] && ok "backups kept after default uninstall" || bad "backups deleted by default uninstall"
install && [ "$(sqlq 'SELECT v FROM app.marker')" = survives-uninstall ] && ok "reinstall: marker row survived" || bad "reinstall: marker row lost"

# 3. --remove-backups alone is refused.
uninstall --remove-backups > "$WORK/out2" 2>&1; code=$?
[ "$code" = 2 ] && [ -f "$BACKUPS/20261204T020000Z.txt" ] && ok "--remove-backups without --remove-data refused (exit 2)" || bad "--remove-backups alone was not refused (exit $code)"

# 4. Wrong name: nothing removed.
echo "not-the-name" | uninstall --remove-data > "$WORK/out3" 2>&1; code=$?
[ "$code" = 1 ] && volume_exists && ok "--remove-data with the wrong name refused, volume kept" || bad "--remove-data with the wrong name: exit $code"
[ "$(sqlq 'SELECT v FROM app.marker')" = survives-uninstall ] && ok "data intact after the refused removal" || bad "data changed after the refused removal"

# 5. Right name: volume gone, backups kept, reinstall is empty.
echo "$PROJECT" | uninstall --remove-data > "$WORK/out4" 2>&1 && ok "--remove-data confirmed: exit 0" || bad "--remove-data failed: $(tail -3 "$WORK/out4")"
volume_exists && bad "volume still there after --remove-data" || ok "volume deleted by --remove-data"
[ -f "$BACKUPS/20261204T020000Z.txt" ] && ok "backups kept by --remove-data" || bad "backups deleted without --remove-backups"
install && [ "$(sqlq "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='app'")" = 0 ] \
  && ok "reinstall after --remove-data: empty database (marker gone)" || bad "reinstall after --remove-data: marker still there"

# 6. Data and backups.
echo "$PROJECT" | uninstall --remove-data --remove-backups > "$WORK/out5" 2>&1 && ok "--remove-data --remove-backups: exit 0" || bad "--remove-data --remove-backups failed"
[ ! -d "$BACKUPS" ] && ok "backups folder deleted by --remove-backups" || bad "backups folder still there"

echo "test-uninstall-reinstall: $pass passed, $fail failed ($(date -u +%FT%TZ))"
[ "$fail" = 0 ]
