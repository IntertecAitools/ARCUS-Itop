#!/usr/bin/env bash
# Tests arcus-preflight.sh against a stub kubectl (no cluster needed):
#   bash deploy/preflight/test.sh
# Scenario "good": a supported cluster that passes. Scenario "bad": old version
# (still reachable), too few small nodes, no default storage class, no metrics API.
set -uo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

cat > "$WORK/kubectl" <<'STUB'
#!/usr/bin/env bash
# Stub: answers the calls arcus-preflight.sh makes, by $SCENARIO.
args="$*"
case "$args" in
    "version -o json")
        if [ "$SCENARIO" = good ]; then minor=36; else minor=28; fi
        printf '{"clientVersion":{"major":"1","minor":"36"},"serverVersion":{"major":"1","minor":"%s","gitVersion":"v1.%s.2"}}\n' "$minor" "$minor" ;;
    "get nodes -o jsonpath="*)
        if [ "$SCENARIO" = good ]; then
            printf 'n1|4|16303932Ki|zone-a|True|\nn2|4|16303932Ki|zone-b|True|\nn3|3900m|15Gi||True|\nn4|8|32Gi|zone-a|False|\n'
        else
            printf 'n1|2|8Gi||True|\nn2|2|8Gi||True|true\n'
        fi ;;
    "get namespace arcus") [ "$SCENARIO" = good ] ;;
    "auth can-i create "*) echo yes ;;
    "get storageclass -o jsonpath="*)
        if [ "$SCENARIO" = good ]; then printf 'managed-csi disk.csi.azure.com true\nazurefile-csi file.csi.azure.com \n'
        else printf 'slow kubernetes.io/no-provisioner \n'; fi ;;
    "get volumesnapshotclass") [ "$SCENARIO" = good ] ;;
    "get volumesnapshotclass -o name") [ "$SCENARIO" = good ] && echo volumesnapshotclass/csi ;;
    "get apiservice v1beta1.metrics.k8s.io -o jsonpath="*) [ "$SCENARIO" = good ] && printf True ;;
    "get ingressclass -o jsonpath="*) [ "$SCENARIO" = good ] && printf nginx ;;
    "api-resources --api-group=route.openshift.io") ;;
    "get --raw /version -v=8") echo "I1204 Response Headers: Date: $(date -u '+%a, %d %b %Y %H:%M:%S GMT')" ;;
    "config current-context") echo stub ;;
    *) echo "stub kubectl: unexpected: $args" >&2; exit 1 ;;
esac
STUB
chmod +x "$WORK/kubectl"

fail=0
check() { # description, condition result
    if [ "$2" -eq 0 ]; then echo "ok   - $1"; else echo "FAIL - $1"; fail=1; fi
}

out=$(SCENARIO=good KUBECTL="$WORK/kubectl" bash "$HERE/arcus-preflight.sh" --profile standard --report "$WORK/r.md" 2>&1); rc=$?
check "good: exit 0" "$rc"
grep -q '^PASS  k8s-version .*v1.36.2 (supported)' <<< "$out"; check "good: version supported" $?
grep -q '^PASS  node-count .*3 schedulable Ready' <<< "$out"; check "good: 3 ready nodes (not-ready one ignored)" $?
grep -q '^PASS  node-size .*3 node' <<< "$out"; check "good: node size (3900m / 15Gi within tolerance)" $?
grep -q '^PASS  storage-class .*managed-csi' <<< "$out"; check "good: default storage class" $?
grep -q '^PASS  metrics-api' <<< "$out"; check "good: metrics API" $?
grep -q '^PASS  clock-skew' <<< "$out"; check "good: clock skew" $?
grep -q '^| PASS | k8s-version |' "$WORK/r.md"; check "good: markdown report written" $?

out=$(SCENARIO=good KUBECTL="$WORK/kubectl" bash "$HERE/arcus-preflight.sh" --profile ha --rwx-storage-class azurefile-csi 2>&1); rc=$?
grep -q '^FAIL  node-size' <<< "$out"; check "ha: 4-vCPU nodes too small for ha" $?
grep -q '^PASS  rwx-storage .*file.csi.azure.com' <<< "$out"; check "ha: Azure Files offers RWX" $?
grep -q '^WARN  zones .*2 zones' <<< "$out"; check "ha: two zones is a warning" $?
check "ha: exit 1" "$(( rc == 1 ? 0 : 1 ))"

out=$(SCENARIO=bad KUBECTL="$WORK/kubectl" bash "$HERE/arcus-preflight.sh" --profile standard 2>&1); rc=$?
check "bad: exit 1" "$(( rc == 1 ? 0 : 1 ))"
grep -q '^FAIL  k8s-version .*older than' <<< "$out"; check "bad: version too old" $?
grep -q '^FAIL  node-count .*1 schedulable' <<< "$out"; check "bad: cordoned node not counted" $?
grep -q '^FAIL  storage-class .*no default' <<< "$out"; check "bad: no default storage class" $?
grep -q '^FAIL  metrics-api' <<< "$out"; check "bad: no metrics API" $?
grep -q '^FAIL  ingress-class' <<< "$out"; check "bad: no ingress class" $?
grep -q '^WARN  namespace' <<< "$out"; check "bad: missing namespace is a warning" $?

out=$(KUBECTL="$WORK/missing-kubectl" bash "$HERE/arcus-preflight.sh" 2>&1); rc=$?
ok=1; grep -q '^FAIL  kubectl .*not found' <<< "$out" && [ "$rc" -eq 1 ] && ok=0
check "no kubectl: fails cleanly" "$ok"

bash "$HERE/arcus-preflight.sh" --profile huge >/dev/null 2>&1; rc=$?
check "bad usage: exit 2" "$(( rc == 2 ? 0 : 1 ))"

exit "$fail"
