#!/bin/sh
# Init container of the engine pod (runs as www-data on the engine image).
# 1. Waits for the database.
# 2. Takes a lock on the shared volume, so engine replicas on a ReadWriteMany volume
#    never run the setup at the same time.
# 3. Runs itop-setup: first install on an empty volume, configuration only
#    otherwise, and --upgrade when the image tag differs from the one recorded at
#    the last successful start (ARCUS_AUTO_UPGRADE=true).
set -eu

ROOT=/var/www/html
CONF=$ROOT/conf/production/config-itop.php
MARK=$ROOT/data/arcus-image.version
LOCK=$ROOT/data/.arcus-setup.lock

host=${ITOP_DB_HOST:-db}
port=${ITOP_DB_PORT:-3306}
echo "engine-setup: waiting for the database at $host:$port"
i=0
until MYSQL_PWD="$ITOP_DB_PASSWORD" mariadb-admin ping -h "$host" -P "$port" -u "${ITOP_DB_USER:-itop}" --connect-timeout=5 --silent >/dev/null 2>&1; do
    i=$((i + 1))
    if [ "$i" -ge 120 ]; then
        echo "engine-setup: the database did not answer in 10 minutes" >&2
        exit 1
    fi
    sleep 5
done

# mkdir is atomic: whoever creates the directory holds the lock. A lock older
# than 30 minutes belongs to a pod that died mid-setup.
waited=0
until mkdir "$LOCK" 2>/dev/null; do
    if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +30 2>/dev/null)" ]; then
        echo "engine-setup: removing a stale lock" >&2
        rmdir "$LOCK" 2>/dev/null || true
        continue
    fi
    [ "$waited" -eq 0 ] && echo "engine-setup: another pod is running the setup; waiting"
    waited=1
    sleep 10
done
trap 'rmdir "$LOCK" 2>/dev/null || true' EXIT

want=${ARCUS_IMAGE_VERSION:-unknown}
have=$(cat "$MARK" 2>/dev/null || true)
if [ -f "$CONF" ] && [ "${ARCUS_AUTO_UPGRADE:-true}" = "true" ] && [ "$have" != "$want" ]; then
    echo "engine-setup: image changed (${have:-none} -> $want): upgrading the data model"
    itop-setup --upgrade
else
    itop-setup
fi
echo "$want" > "$MARK"
echo "engine-setup: done ($want)"
