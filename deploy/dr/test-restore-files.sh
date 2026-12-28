#!/usr/bin/env bash
# The backup service must be able to put iTop's files back with their owner:
# runs docker/backup/restore.sh's tar step with exactly the capabilities
# docker/docker-compose.prod.yml gives that service. Needs Docker; touches
# nothing but its own throwaway container.
set -euo pipefail
cd "$(dirname "$0")/../.."
# The required settings, with stand-in values: only the capabilities are read.
export ITOP_USER=x ITOP_PASSWORD=x SESSION_DB_PASSWORD=x ARCUS_ENV_FILE=/dev/null ITOP_ENV_FILE=/dev/null
CAPS=$(docker compose -f docker/docker-compose.prod.yml --env-file docker/prod.env.example config --format json --no-env-resolution |
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const b=JSON.parse(s).services.backup;if(!(b.cap_drop||[]).includes("ALL"))process.exit(1);console.log(b.cap_add.map(c=>"--cap-add "+c).join(" "))})')
CAPS=${CAPS_OVERRIDE:-$CAPS}
grep -q -- "--numeric-owner -xpzf" docker/backup/restore.sh || { echo "FAIL: restore.sh changed: update this test"; exit 1; }
# shellcheck disable=SC2086 # one argument per capability
docker run --rm --network none --cap-drop ALL $CAPS --security-opt no-new-privileges:true --entrypoint bash \
  "${MYSQL_IMAGE:-mysql:8.4.13}" -ec '
    umask 022; mkdir -p /tmp/itop
    printf x > /tmp/one; tar -C /tmp --owner=33 --group=33 --mode=0440 -czf /tmp/f.tgz one
    tar -C /tmp/itop --numeric-owner -xpzf /tmp/f.tgz
    [ "$(stat -c %u:%g:%a /tmp/itop/one)" = 33:33:440 ]' ||
  { echo "FAIL: the backup service cannot restore iTop files with their owner"; exit 1; }
echo "restore of file ownership: ok ($CAPS)"
