#!/usr/bin/env bash
# Monthly capacity and cost review, per tenant (readiness OPS-08).
# Reads the month's figures from the bundled MySQL (counts and sizes only,
# never record content), splits the month's hosting cost across tenants, and
# writes the review as Markdown from capacity-review-template.md. A person
# then fills in the findings and actions (docs/operations/capacity-review.md).
#
#   sudo arcus-capacity-report.sh --month 2026-11 --cost 412.50 [--currency USD] [--out FILE]
#
# --cost is the month's bill for this installation, read from the provider's
# billing page: the script calls no billing API (those are charged per call).
# Without --cost the cost columns stay empty.
#
# Cost split: COST_WEIGHT_TICKETS (default 50), COST_WEIGHT_USERS (25) and
# COST_WEIGHT_STORAGE (25) percent of the bill, each by the tenant's share of
# new tickets, enabled accounts and attachment storage.
#
# Settings from the environment: ITOP_DB_NAME (itop), SESSION_DB_NAME
# (arcus_bff), ARCUS_STACK (arcus, the compose project).
set -uo pipefail

HERE=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)
TEMPLATE="$HERE/capacity-review-template.md"
MONTH=$(date -u -d "$(date -u +%Y-%m-01) -1 month" +%Y-%m 2>/dev/null || date -u +%Y-%m)
COST=""
CURRENCY=USD
OUT=""
ITOP_DB=${ITOP_DB_NAME:-itop}
BFF_DB=${SESSION_DB_NAME:-arcus_bff}
PROJECT=${ARCUS_STACK:-arcus}
W_TICKETS=${COST_WEIGHT_TICKETS:-50}
W_USERS=${COST_WEIGHT_USERS:-25}
W_STORAGE=${COST_WEIGHT_STORAGE:-25}

while [ $# -gt 0 ]; do
    case "$1" in
        --month) MONTH=$2; shift 2 ;;
        --cost) COST=$2; shift 2 ;;
        --currency) CURRENCY=$2; shift 2 ;;
        --out) OUT=$2; shift 2 ;;
        -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
        *) echo "unknown option: $1" >&2; exit 2 ;;
    esac
done

[[ "$MONTH" =~ ^[0-9]{4}-(0[1-9]|1[0-2])$ ]] || { echo "--month must be YYYY-MM" >&2; exit 2; }
[ -z "$COST" ] || [[ "$COST" =~ ^[0-9]+(\.[0-9]+)?$ ]] || { echo "--cost must be a number" >&2; exit 2; }
[ $((W_TICKETS + W_USERS + W_STORAGE)) -eq 100 ] || { echo "the three COST_WEIGHT_* must add up to 100" >&2; exit 2; }
[[ "$ITOP_DB$BFF_DB" =~ ^[A-Za-z0-9_]+$ ]] || { echo "database names: letters, digits and _ only" >&2; exit 2; }
FROM="$MONTH-01"
TO=$(date -u -d "$FROM +1 month" +%F)

DB=$(docker ps -q --filter "label=com.docker.compose.project=$PROJECT" --filter label=com.docker.compose.service=db --filter status=running | head -n 1)
[ -n "$DB" ] || { echo "the bundled database (service db) is not running" >&2; exit 1; }

# One query, tab-separated, no header, inside the db container with its own
# root password (never on this host's command line).
sql() {
    # shellcheck disable=SC2016 # expanded inside the container, on purpose
    docker exec -i "$DB" sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -N -B' <<<"$1"
}

# Per organisation: new tickets this month, open tickets now, enabled
# accounts and active contacts now, attachment bytes now.
ORGS=$(sql "
SELECT o.id, REPLACE(REPLACE(o.name, '\t', ' '), '|', '/'),
  (SELECT COUNT(*) FROM $ITOP_DB.ticket t WHERE t.org_id = o.id AND t.start_date >= '$FROM' AND t.start_date < '$TO'),
  (SELECT COUNT(*) FROM $ITOP_DB.ticket t WHERE t.org_id = o.id AND t.operational_status <> 'closed'),
  (SELECT COUNT(*) FROM $ITOP_DB.priv_user u JOIN $ITOP_DB.contact c ON c.id = u.contactid WHERE c.org_id = o.id AND u.status = 'enabled'),
  (SELECT COUNT(*) FROM $ITOP_DB.contact c WHERE c.org_id = o.id AND c.status = 'active'),
  (SELECT COALESCE(SUM(LENGTH(a.contents_data)), 0) FROM $ITOP_DB.attachment a WHERE a.item_org_id = o.id)
FROM $ITOP_DB.organization o ORDER BY o.id;") || { echo "could not read the figures from $ITOP_DB" >&2; exit 1; }

# Which organisations belong to which tenant (none with tenancy off or a
# tenants file: each organisation is then its own line).
TENANTS=$(sql "SELECT o.org_id, t.id, REPLACE(t.name, '|', '/') FROM $BFF_DB.bff_tenant_orgs o JOIN $BFF_DB.bff_tenants t ON t.id = o.tenant_id;" 2>/dev/null) || TENANTS=""

# The whole installation: database sizes and the server.
DBSIZE=$(sql "SELECT table_schema, ROUND(SUM(data_length + index_length) / 1048576) FROM information_schema.tables WHERE table_schema IN ('$ITOP_DB', '$BFF_DB') GROUP BY table_schema;") || DBSIZE=""
DISK=$(df -h --output=size,used,pcent / 2>/dev/null | tail -n 1 | awk '{print $2 " of " $1 " (" $3 ")"}')
MEM=$(free -m 2>/dev/null | awk '/^Mem:/ {printf "%d MB of %d MB in use", $3, $2}')

TABLE_AND_TOTALS=$(
    awk -F'\t' -v cost="$COST" -v cur="$CURRENCY" -v wt="$W_TICKETS" -v wu="$W_USERS" -v ws="$W_STORAGE" '
    FNR == NR { if ($1 != "") { tid[$1] = $2; tname[$2] = $3 } ; next }
    $1 != "" {
        key = ($1 in tid) ? tid[$1] : "org-" $1
        if (!(key in label)) { label[key] = ($1 in tid) ? tname[tid[$1]] : $2 " (no tenant)"; order[++n] = key }
        orgs[key]++; nt[key] += $3; open_[key] += $4; us[key] += $5; ct[key] += $6; by[key] += $7
        NT += $3; OPEN += $4; US += $5; CT += $6; BY += $7
    }
    function share(part, total) { return total > 0 ? part / total : 0 }
    function mb(b) { return sprintf("%.1f", b / 1048576) }
    END {
        print "| Tenant | Organisations | New tickets | Open tickets | Accounts | Contacts | Attachments (MB) | Share of load | Cost (" cur ") |"
        print "|---|---:|---:|---:|---:|---:|---:|---:|---:|"
        for (i = 1; i <= n; i++) {
            k = order[i]
            s = (wt * share(nt[k], NT) + wu * share(us[k], US) + ws * share(by[k], BY)) / 100
            c = cost == "" ? "" : sprintf("%.2f", s * cost)
            printf "| %s | %d | %d | %d | %d | %d | %s | %.1f %% | %s |\n", label[k], orgs[k], nt[k], open_[k], us[k], ct[k], mb(by[k]), s * 100, c
        }
        printf "| **Total** | %d | %d | %d | %d | %d | %s | 100 %% | %s |\n", n ? norgs() : 0, NT, OPEN, US, CT, mb(BY), cost == "" ? "" : sprintf("%.2f", cost)
    }
    function norgs(   t, j) { t = 0; for (j = 1; j <= n; j++) t += orgs[order[j]]; return t }
    ' <(printf '%s\n' "$TENANTS") <(printf '%s\n' "$ORGS")
)

DB_LINES=$(awk -F'\t' 'NF >= 2 { printf "- Database `%s`: %s MB\n", $1, $2 }' <<<"$DBSIZE")

GENERATED=$(date -u +%FT%TZ)
SERVER=$(hostname -s 2>/dev/null || hostname)
WEIGHTS="$W_TICKETS % new tickets, $W_USERS % accounts, $W_STORAGE % attachment storage"

render() {
    local line
    while IFS= read -r line || [ -n "$line" ]; do
        case "$line" in
            *'{{TABLE}}'*) printf '%s\n' "$TABLE_AND_TOTALS" ;;
            *'{{DATABASES}}'*) printf '%s\n' "${DB_LINES:-- Database sizes: not available}" ;;
            *)
                line=${line//'{{MONTH}}'/$MONTH}
                line=${line//'{{GENERATED}}'/$GENERATED}
                line=${line//'{{HOST}}'/$SERVER}
                line=${line//'{{COST}}'/${COST:-not given}}
                line=${line//'{{CURRENCY}}'/$CURRENCY}
                line=${line//'{{WEIGHTS}}'/$WEIGHTS}
                line=${line//'{{DISK}}'/${DISK:-not available}}
                line=${line//'{{MEMORY}}'/${MEM:-not available}}
                printf '%s\n' "$line"
                ;;
        esac
    done < "$TEMPLATE"
}

if [ -n "$OUT" ]; then
    render > "$OUT"
    echo "$OUT"
else
    render
fi
