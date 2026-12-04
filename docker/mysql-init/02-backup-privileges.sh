#!/bin/bash
# Runs once, when the bundled MySQL starts on an empty volume, after
# 01-databases.sh. With BINLOG_SHIPPING=on in itop.env (point-in-time
# restore, BKP-01), gives the two database accounts (iTop's and the
# sessions database's) the two global rights the backup job then needs:
#   RELOAD             FLUSH BINARY LOGS (binlog-ship.sh), and the short
#                      FLUSH TABLES WITH READ LOCK of mysqldump --source-data
#   REPLICATION CLIENT SHOW BINARY LOGS, SHOW BINARY LOG STATUS
# Neither lets it read another database. An existing install runs the same
# GRANT by hand (docs/operations/disaster-recovery.md, "Restore to a minute").
# The image runs a non-executable *.sh with `source`: no `exit` and no `set`
# here, so this file cannot end the entrypoint early.

case "${BINLOG_SHIPPING:-off}" in
    on|true|1)
        q() { printf "%s" "${1//\'/\'\'}"; }
        mysql --protocol=socket -uroot -p"$MYSQL_ROOT_PASSWORD" <<SQL
GRANT RELOAD, REPLICATION CLIENT ON *.* TO '$(q "${ITOP_DB_USER:-itop}")'@'%';
GRANT RELOAD, REPLICATION CLIENT ON *.* TO '$(q "${SESSION_DB_USER:-arcus_bff}")'@'%';
FLUSH PRIVILEGES;
SQL
        echo "02-backup-privileges: RELOAD, REPLICATION CLIENT granted to ${ITOP_DB_USER:-itop} and ${SESSION_DB_USER:-arcus_bff}"
        ;;
    *)
        echo "02-backup-privileges: BINLOG_SHIPPING is off; nothing granted"
        ;;
esac
