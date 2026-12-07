#!/usr/bin/env bash
# HA-06 database failover.
#   MODE=operator  MySQL InnoDB Cluster (deploy/helm/ha/mysql-innodbcluster-values.yaml):
#                  deletes the PRIMARY pod; the operator promotes a secondary.
#                  Pass: outage at most MAX_OUTAGE_S (default 30 s), no app restarts.
#   MODE=bundled   the chart's single MySQL pod (not HA): deletes it and measures
#                  the outage, to show the app reconnects by itself (allowed 180 s).
#   MODE=managed   prints the cloud command (RDS Multi-AZ / Azure Flexible Server);
#                  run it yourself, then press Enter. Never run against production
#                  without a change ticket.
. "$(dirname "$0")/lib.sh"
MODE=${MODE:-bundled}
DB_NS=${DB_NS:-$NS}
before=$(restarts); probe_start
case "$MODE" in
  operator)
    p=$(kubectl -n "$DB_NS" get pods -l mysql.oracle.com/cluster-role=PRIMARY -o jsonpath='{.items[0].metadata.name}')
    log "deleting primary $p"; kubectl -n "$DB_NS" delete pod "$p" --wait=false >/dev/null
    sleep 120; max=${MAX_OUTAGE_S:-30} ;;
  bundled)
    log "deleting the bundled database pod"; $K delete pod "$RELEASE-database-0" --wait=false >/dev/null
    sleep 30; $K wait pod "$RELEASE-database-0" --for=condition=Ready --timeout=300s >/dev/null; sleep 30
    max=${MAX_OUTAGE_S:-180} ;;
  managed)
    log "Run ONE of these, then press Enter when the instance reports available:"
    log "  aws rds reboot-db-instance --db-instance-identifier <id> --force-failover"
    log "  az mysql flexible-server restart -g <rg> -n <server> --failover Forced"
    read -r _; sleep 30; max=${MAX_OUTAGE_S:-120} ;;
  *) log "MODE must be operator, bundled or managed"; exit 2 ;;
esac
probe_stop "database failover ($MODE)" "$max" "$before"
