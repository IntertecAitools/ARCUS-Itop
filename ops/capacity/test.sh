#!/usr/bin/env bash
# Tests for the monthly capacity report, with docker, df and free replaced by
# stubs (no database needed). CI runs it; locally: bash test.sh
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
fail=0
has() { # name fixed-text actual
    if grep -Fq -- "$2" <<<"$3"; then echo "ok   $1"; else echo "FAIL $1: expected '$2' in:"; printf '     %s\n' "$3"; fail=1; fi
}

mkdir -p "$T/bin"
# Three organisations: 1 and 2 belong to tenant acme, 3 has no tenant.
# Columns: id, name, new tickets, open, accounts, contacts, attachment bytes.
cat > "$T/bin/docker" <<'STUB'
#!/usr/bin/env bash
case "$1" in
  ps) echo dbid ;;
  exec)
    sql=$(cat)
    echo "$sql" >> "$SQL_LOG"
    case "$sql" in
      *bff_tenant_orgs*) [ -n "${NO_TENANTS:-}" ] && { echo "ERROR 1146: table doesn't exist" >&2; exit 1; }
                         printf '1\tacme\tAcme Group\n2\tacme\tAcme Group\n' ;;
      *information_schema*) printf 'itop\t812\narcus_bff\t14\n' ;;
      *organization*) printf '1\tAcme HQ\t60\t12\t40\t55\t104857600\n2\tAcme Labs\t20\t3\t10\t12\t0\n3\tGlobex\t20\t5\t50\t60\t104857600\n' ;;
    esac ;;
esac
STUB
cat > "$T/bin/df" <<'STUB'
#!/usr/bin/env bash
echo " Size  Used Use%"; echo "  50G   21G  42%"
STUB
cat > "$T/bin/free" <<'STUB'
#!/usr/bin/env bash
echo "              total        used        free"; echo "Mem:           7800        5100         900"
STUB
chmod +x "$T/bin/docker" "$T/bin/df" "$T/bin/free"
export PATH="$T/bin:$PATH" SQL_LOG="$T/sql.log"

out=$(bash "$HERE/arcus-capacity-report.sh" --month 2026-11 --cost 400)
has "title names the month" '# Capacity and cost review: 2026-11' "$out"
# acme: tickets 80/100, accounts 50/100, storage 100/200 MB
#   share = 0.5*0.8 + 0.25*0.5 + 0.25*0.5 = 0.65 -> 260.00 of 400
has "tenant line adds its organisations" '| Acme Group | 2 | 80 | 15 | 50 | 67 | 100.0 | 65.0 % | 260.00 |' "$out"
# Globex: 0.5*0.2 + 0.25*0.5 + 0.25*0.5 = 0.35 -> 140.00
has "organisation without a tenant on its own line" '| Globex (no tenant) | 1 | 20 | 5 | 50 | 60 | 100.0 | 35.0 % | 140.00 |' "$out"
has "totals" '| **Total** | 3 | 100 | 20 | 100 | 127 | 200.0 | 100 % | 400.00 |' "$out"
has "cost basis explained" '50 % new tickets, 25 % accounts, 25 % attachment storage.' "$out"
has "database sizes" "- Database \`itop\`: 812 MB" "$out"
has "disk" 'Server disk: 21G of 50G (42%)' "$out"
has "memory" 'Server memory: 5100 MB of 7800 MB in use' "$out"
has "reviewer sections kept" '## Findings — *to fill in*' "$out"
has "month window in the query" "t.start_date >= '2026-11-01' AND t.start_date < '2026-12-01'" "$(cat "$SQL_LOG")"

out=$(NO_TENANTS=1 bash "$HERE/arcus-capacity-report.sh" --month 2026-12)
has "tenancy off: one line per organisation" '| Acme HQ (no tenant) | 1 | 60 | 12 | 40 | 55 | 100.0 |' "$out"
has "no cost given: cost column empty" '| 100 % |  |' "$out"
has "December rolls into January" "t.start_date < '2027-01-01'" "$(cat "$SQL_LOG")"

COST_WEIGHT_TICKETS=100 COST_WEIGHT_USERS=0 COST_WEIGHT_STORAGE=0 bash "$HERE/arcus-capacity-report.sh" --month 2026-11 --cost 100 --out "$T/r.md" >/dev/null
has "weights from the environment, written to a file" '| Acme Group | 2 | 80 | 15 | 50 | 67 | 100.0 | 80.0 % | 80.00 |' "$(cat "$T/r.md")"

for bad in "--month 2026-13" "--month 26-11" "--cost abc"; do
    # shellcheck disable=SC2086 # split on purpose
    if bash "$HERE/arcus-capacity-report.sh" $bad >/dev/null 2>&1; then echo "FAIL $bad accepted"; fail=1; else echo "ok   refuses $bad"; fi
done
if COST_WEIGHT_TICKETS=60 bash "$HERE/arcus-capacity-report.sh" >/dev/null 2>&1; then echo "FAIL weights not adding to 100 accepted"; fail=1; else echo "ok   refuses weights not adding to 100"; fi

[ $fail = 0 ] && echo "all capacity report tests passed"
exit $fail
