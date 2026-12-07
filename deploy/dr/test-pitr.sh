#!/usr/bin/env bash
# Self-contained local test of point-in-time restore (BKP-01) and of the
# backup retention (BKP-11), with throwaway MySQL containers:
#
#   bash deploy/dr/test-pitr.sh
#
#  1. a "source" MySQL started with the production flags (binlog ROW, server
#     id, 8-day expiry) and the production init scripts (docker/mysql-init,
#     BINLOG_SHIPPING=on);
#  2. data, then a full backup with docker/backup/backup.sh (coordinates
#     recorded, monthly copy made);
#  3. changes at T1, the minute boundary M, changes at T2 (T1 < M <= T2);
#  4. docker/backup/binlog-ship.sh copies the binary logs; a second backup
#     (after T2) checks one monthly copy per month and the pruning;
#  5. docker/backup/pitr.sh, in the pitr-tools image, restores into a FRESH
#     MySQL to the minute M: T1's changes present, T2's absent, in both
#     databases.
# Everything runs in containers on a private network and named volumes,
# removed at the end. Needs Docker and network access to repo.mysql.com (the
# pitr-tools image build). Exit 0 = all checks passed.
set -uo pipefail
export MSYS_NO_PATHCONV=1   # Git Bash on Windows: leave container paths alone

HERE=$(cd "$(dirname "$0")/../.." && pwd)
IMAGE=${MYSQL_IMAGE:-public.ecr.aws/docker/library/mysql:8.4.13}
TOOLS=arcus-pitr-tools:test
ID=pitrtest$$
NET=$ID-net
ROOTPW=root-$ID ITOPPW=itop-$ID SESSPW=sess-$ID
hostpath() { (cd "$1" && (pwd -W 2>/dev/null || pwd)); }
SCRIPTS=$(hostpath "$HERE/docker/backup")
INIT=$(hostpath "$HERE/docker/mysql-init")

pass=0 fail=0
ok()  { pass=$((pass + 1)); echo "  PASS  $*"; }
bad() { fail=$((fail + 1)); echo "  FAIL  $*"; }
step() { echo "[test-pitr $(date -u +%H:%M:%S)] $*"; }
cleanup() {
  docker rm -f "$ID-src" "$ID-dst" >/dev/null 2>&1
  docker volume rm "$ID-srcdata" "$ID-dstdata" "$ID-backups" "$ID-archive" "$ID-itop" >/dev/null 2>&1
  docker network rm "$NET" >/dev/null 2>&1
}
trap cleanup EXIT

start_mysql() { # name volume
  docker run -d --name "$1" --network "$NET" -v "$2:/var/lib/mysql" -v "$INIT:/docker-entrypoint-initdb.d:ro" \
    -e MYSQL_ROOT_PASSWORD="$ROOTPW" -e ITOP_DB_PASSWORD="$ITOPPW" -e SESSION_DB_PASSWORD="$SESSPW" \
    -e BINLOG_SHIPPING=on "$IMAGE" \
    --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci \
    --server-id=1 --log-bin=binlog --binlog-format=ROW --binlog-expire-logs-seconds=691200 >/dev/null
  for _ in $(seq 1 120); do
    docker exec "$1" mysql -h127.0.0.1 -uroot -p"$ROOTPW" -e 'SELECT 1' >/dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}
q() { docker exec "$1" mysql -h127.0.0.1 -uroot -p"$ROOTPW" -N -B -e "$2" 2>/dev/null | tr -d '\r'; }
# The backup service as production runs it: the MySQL image, the scripts
# read-only, the backups and archive folders, the source's data volume
# read-only for binlog shipping.
backup_run() { # command
  docker run --rm --network "$NET" -v "$SCRIPTS:/scripts:ro" -v "$ID-backups:/backups" -v "$ID-archive:/archive" \
    -v "$ID-srcdata:/mysql-data:ro" -v "$ID-itop:/itop" \
    -e ITOP_DB_HOST="$ID-src" -e ITOP_DB_PASSWORD="$ITOPPW" -e SESSION_DB_HOST="$ID-src" -e SESSION_DB_PASSWORD="$SESSPW" \
    -e BINLOG_SHIPPING=on --entrypoint bash "$IMAGE" -c "mkdir -p /itop/conf /itop/data /itop/env-production; $1"
}

echo "test-pitr: image $IMAGE, started $(date -u +%FT%TZ)"
docker network create "$NET" >/dev/null

step "building the pitr-tools image"
if docker build -q -f "$SCRIPTS/pitr-tools.Dockerfile" --build-arg MYSQL_IMAGE="$IMAGE" -t "$TOOLS" "$SCRIPTS" >/dev/null; then
  ok "pitr-tools image built: $(docker run --rm --entrypoint mysqlbinlog "$TOOLS" --version)"
else
  bad "pitr-tools image did not build"; exit 1
fi

step "source MySQL with the production binlog flags"
start_mysql "$ID-src" "$ID-srcdata" && ok "source MySQL up" || { bad "source MySQL never answered"; exit 1; }
read -r fmt logbin sid expire < <(q "$ID-src" "SELECT @@binlog_format, @@log_bin, @@server_id, @@binlog_expire_logs_seconds")
[ "$fmt" = ROW ] && [ "$logbin" = 1 ] && [ "$sid" = 1 ] && [ "$expire" -ge 691200 ] \
  && ok "binlog on, ROW, server_id 1, expiry ${expire}s (>= 8 days)" || bad "binlog settings: $fmt $logbin $sid $expire"
grep -q 'RELOAD, REPLICATION CLIENT' <<<"$(q "$ID-src" "SHOW GRANTS FOR 'itop'@'%'")" \
  && ok "02-backup-privileges.sh granted RELOAD, REPLICATION CLIENT to itop" || bad "itop lacks RELOAD, REPLICATION CLIENT"

q "$ID-src" "CREATE TABLE itop.ticket (id INT AUTO_INCREMENT PRIMARY KEY, title VARCHAR(40), status VARCHAR(20));
  INSERT INTO itop.ticket (title, status) VALUES ('baseline-1','new'), ('baseline-2','new');
  CREATE TABLE arcus_bff.setting (k VARCHAR(40) PRIMARY KEY);
  INSERT INTO arcus_bff.setting VALUES ('sess-base');"

step "full backup (backup.sh)"
out=$(backup_run /scripts/backup.sh 2>&1); echo "$out" | sed 's/^/    | /'
STAMP1=$(echo "$out" | sed -n 's/^backup \([0-9TZ]*\): done.*/\1/p' | head -1)
[ -n "$STAMP1" ] && ok "backup $STAMP1 written" || bad "backup.sh did not finish"
pos=$(backup_run "cat /backups/$STAMP1/binlog-position.txt" 2>/dev/null)
[ "$(echo "$pos" | grep -cE '^(itop|arcus_bff) binlog\.[0-9]+ [0-9]+ ')" = 2 ] && ok "binlog coordinates recorded for both databases" || bad "binlog-position.txt: $pos"
backup_run "test -d /archive/monthly/$STAMP1" && ok "monthly copy made (first backup of the month)" || bad "no monthly copy"
backup_run "gunzip -c /backups/$STAMP1/itop.sql.gz | head -n 80 | grep -q 'CHANGE REPLICATION SOURCE TO'" && ok "dump carries --source-data coordinates" || bad "dump has no coordinates"

step "changes at T1"
q "$ID-src" "INSERT INTO itop.ticket (title, status) VALUES ('row-T1','new'); UPDATE itop.ticket SET status='changed-T1' WHERE title='baseline-1'; INSERT INTO arcus_bff.setting VALUES ('sess-T1');"
T1=$(docker exec "$ID-src" date -u +%s)
M=$(( (T1 / 60 + 1) * 60 ))
TARGET=$(date -u -d "@$M" '+%F %H:%M' 2>/dev/null || docker exec "$ID-src" date -u -d "@$M" '+%F %H:%M')
step "T1 at $(docker exec "$ID-src" date -u -d "@$T1" +%T); target minute $TARGET; waiting for it to pass (source clock)"
until [ "$(docker exec "$ID-src" date -u +%s)" -ge $((M + 2)) ]; do sleep 1; done
step "changes at T2"
q "$ID-src" "INSERT INTO itop.ticket (title, status) VALUES ('row-T2','new'); DELETE FROM itop.ticket WHERE title='baseline-2'; INSERT INTO arcus_bff.setting VALUES ('sess-T2');"
T2=$(docker exec "$ID-src" date -u +%s)
[ "$T1" -lt "$M" ] && [ "$M" -le "$T2" ] && ok "T1 $(date -u -d "@$T1" +%T 2>/dev/null) < target $(date -u -d "@$M" +%T 2>/dev/null) <= T2 $(date -u -d "@$T2" +%T 2>/dev/null)" || bad "timing: $T1 $M $T2"

step "binlog shipping (binlog-ship.sh)"
uuid=$(q "$ID-src" "SELECT @@server_uuid")
backup_run "mkdir -p /archive/binlog/$uuid && touch -d '10 days ago' /archive/binlog/$uuid/binlog.000000"
out=$(backup_run /scripts/binlog-ship.sh 2>&1); echo "$out" | sed 's/^/    | /'
grep -q "removed 1 older than 7 days" <<<"$out" && ok "binlog older than BINLOG_RETENTION_DAYS pruned" || bad "old binlog not pruned"
shipped=$(backup_run "ls /archive/binlog/$uuid" 2>/dev/null | tr -d '\r' | tr '\n' ' ')
[ -n "$shipped" ] && ok "binlogs shipped: $shipped" || bad "nothing shipped"
out=$(backup_run /scripts/binlog-ship.sh 2>&1)
grep -q "copied 1," <<<"$out" && ok "second run copies only the newly closed binlog" || bad "second run: $out"

step "second backup after T2: one monthly copy per month, old monthly copies pruned"
backup_run "mkdir -p /archive/monthly/20240101T020000Z"
out=$(backup_run /scripts/backup.sh 2>&1); echo "$out" | sed 's/^/    | /'
n=$(backup_run "ls -1 /archive/monthly" 2>/dev/null | tr -d '\r' | grep -c '^20')
[ "$n" = 1 ] && ok "one monthly copy this month; 20240101 copy removed (older than 12 months)" || bad "monthly folders: $(backup_run 'ls /archive/monthly')"

step "point-in-time restore into a FRESH MySQL to $TARGET UTC"
start_mysql "$ID-dst" "$ID-dstdata" && ok "fresh target MySQL up" || { bad "target MySQL never answered"; exit 1; }
pitr() {
  docker run --rm --network "$NET" -v "$SCRIPTS:/scripts:ro" -v "$ID-backups:/backups:ro" -v "$ID-archive:/archive:ro" \
    -e PITR_DB_HOST="$ID-dst" -e PITR_DB_PASSWORD="$ROOTPW" --entrypoint /scripts/pitr.sh "$TOOLS" "$@"
}
S1=$(date -u -d "$(echo "$STAMP1" | sed -E 's/(....)(..)(..)T(..)(..)(..)Z/\1-\2-\3 \4:\5:\6/')" +%s)
early=$(date -u -d "@$((S1 - 120))" '+%F %H:%M')
pitr "$early" --no-files >/dev/null 2>&1 && bad "restore to before the first backup was accepted" || ok "restore to before the first backup refused ($early)"
out=$(pitr "$TARGET" --no-files 2>&1); code=$?; echo "$out" | sed 's/^/    | /'
[ "$code" = 0 ] && ok "pitr.sh exit 0" || bad "pitr.sh exit $code"
grep -q "base backup /backups/$STAMP1" <<<"$out" && ok "base = the backup before the target ($STAMP1), not the later one" || bad "wrong base backup"

has() { [ "$(q "$ID-dst" "$1")" = "$2" ]; }
has "SELECT COUNT(*) FROM itop.ticket WHERE title='row-T1'" 1 && ok "T1 insert present" || bad "T1 insert missing"
has "SELECT status FROM itop.ticket WHERE title='baseline-1'" changed-T1 && ok "T1 update present" || bad "T1 update missing"
has "SELECT COUNT(*) FROM itop.ticket WHERE title='row-T2'" 0 && ok "T2 insert absent" || bad "T2 insert present"
has "SELECT COUNT(*) FROM itop.ticket WHERE title='baseline-2'" 1 && ok "T2 delete not applied (row still there)" || bad "T2 delete applied"
has "SELECT COUNT(*) FROM arcus_bff.setting WHERE k='sess-T1'" 1 && ok "sessions database: T1 row present" || bad "sessions database: T1 row missing"
has "SELECT COUNT(*) FROM arcus_bff.setting WHERE k='sess-T2'" 0 && ok "sessions database: T2 row absent" || bad "sessions database: T2 row present"
echo "  restored itop.ticket: $(q "$ID-dst" "SELECT GROUP_CONCAT(CONCAT(title,'=',status) ORDER BY id) FROM itop.ticket")"

echo "test-pitr: $pass passed, $fail failed ($(date -u +%FT%TZ))"
[ "$fail" = 0 ]
