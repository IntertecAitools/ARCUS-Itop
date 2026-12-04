#!/usr/bin/env bash
# Arcus Service Desk: pre-flight checks before installing on Kubernetes.
# docs/deployment/preflight.md explains every check and what to do when it fails.
#
#   deploy/preflight/arcus-preflight.sh --profile standard --namespace arcus \
#     --host helpdesk.example.com --db-host mysql.example.internal --report preflight.md
#
# Read-only, except --in-cluster, which starts one short-lived pod in the namespace
# (deleted at the end) to test DNS, database and mail reachability and the clock
# from inside the cluster.
#
# Exit status: 0 when nothing FAILed (WARN and SKIP allowed), 1 otherwise, 2 on bad usage.
set -uo pipefail

PROFILE=standard
NAMESPACE=arcus
HOST=""
DB_HOST=""
DB_PORT=3306
SMTP_HOST=""
SMTP_PORT=587
STORAGE_CLASS=""
RWX_STORAGE_CLASS=""
TLS_SECRET=""
OBJECT_LOCK_S3=""
OBJECT_LOCK_AZURE=""
IN_CLUSTER=false
POD_IMAGE=busybox:1.37
REPORT=""
MAX_SKEW=5
KUBECTL=${KUBECTL:-kubectl}
# Supported Kubernetes minors (docs/deployment/platform-matrix.md): current and previous.
SUPPORTED_MINORS=${ARCUS_SUPPORTED_MINORS:-"37 36"}
# The oldest minor the chart renders for (Chart.yaml kubeVersion).
FLOOR_MINOR=30

usage() {
    sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'
    cat <<'EOF'
Options:
  --profile eval|standard|ha   sizing to check against (default standard)
  --namespace NAME             namespace Arcus will use (default arcus)
  --host NAME                  the public host name (DNS and TLS checks)
  --tls-secret NAME            kubernetes.io/tls Secret in the namespace to check
  --db-host NAME [--db-port N] an external MySQL to reach (default port 3306)
  --smtp-host NAME [--smtp-port N]  the mail relay to reach (default port 587)
  --storage-class NAME         storage class for the volumes (default: the cluster default)
  --rwx-storage-class NAME     ReadWriteMany class for the engine (profile ha)
  --object-lock-s3 BUCKET      S3 bucket for immutable backups (needs the aws CLI)
  --object-lock-azure ACCOUNT/CONTAINER  Azure container (needs the az CLI)
  --in-cluster                 also test from a pod inside the cluster
  --pod-image IMAGE            image for --in-cluster (default busybox:1.37; mirror it when air-gapped)
  --max-clock-skew SECONDS     allowed clock difference (default 5)
  --report FILE                also write the report as Markdown
EOF
}

while [ $# -gt 0 ]; do
    case "$1" in
        --profile) PROFILE=$2; shift ;;
        --namespace|-n) NAMESPACE=$2; shift ;;
        --host) HOST=$2; shift ;;
        --tls-secret) TLS_SECRET=$2; shift ;;
        --db-host) DB_HOST=$2; shift ;;
        --db-port) DB_PORT=$2; shift ;;
        --smtp-host) SMTP_HOST=$2; shift ;;
        --smtp-port) SMTP_PORT=$2; shift ;;
        --storage-class) STORAGE_CLASS=$2; shift ;;
        --rwx-storage-class) RWX_STORAGE_CLASS=$2; shift ;;
        --object-lock-s3) OBJECT_LOCK_S3=$2; shift ;;
        --object-lock-azure) OBJECT_LOCK_AZURE=$2; shift ;;
        --in-cluster) IN_CLUSTER=true ;;
        --pod-image) POD_IMAGE=$2; shift ;;
        --max-clock-skew) MAX_SKEW=$2; shift ;;
        --report) REPORT=$2; shift ;;
        -h|--help) usage; exit 0 ;;
        *) echo "unknown option: $1" >&2; usage >&2; exit 2 ;;
    esac
    shift
done

# Sizing per profile: nodes, vCPU and GiB per node (docs/deployment/platform-matrix.md).
case "$PROFILE" in
    eval)     MIN_NODES=1; MIN_CPU=2; MIN_MEM_GIB=8 ;;
    standard) MIN_NODES=3; MIN_CPU=4; MIN_MEM_GIB=16 ;;
    ha)       MIN_NODES=3; MIN_CPU=8; MIN_MEM_GIB=32 ;;
    *) echo "unknown profile: $PROFILE (eval, standard, ha)" >&2; exit 2 ;;
esac

RESULTS=()
FAILS=0; WARNS=0; PASSES=0; SKIPS=0
record() { # status check detail
    RESULTS+=("$1|$2|$3")
    case "$1" in
        PASS) PASSES=$((PASSES + 1)) ;;
        WARN) WARNS=$((WARNS + 1)) ;;
        FAIL) FAILS=$((FAILS + 1)) ;;
        SKIP) SKIPS=$((SKIPS + 1)) ;;
    esac
    printf '%-4s  %-22s %s\n' "$1" "$2" "$3"
}
have() { command -v "$1" >/dev/null 2>&1; }

# Memory quantity -> MiB; CPU quantity -> millicores.
to_mib() {
    local q=$1
    case "$q" in
        *Ki) echo $(( ${q%Ki} / 1024 )) ;;
        *Mi) echo $(( ${q%Mi} )) ;;
        *Gi) echo $(( ${q%Gi} * 1024 )) ;;
        *Ti) echo $(( ${q%Ti} * 1024 * 1024 )) ;;
        *k)  echo $(( ${q%k} * 1000 / 1048576 )) ;;
        *M)  echo $(( ${q%M} * 1000000 / 1048576 )) ;;
        *G)  echo $(( ${q%G} * 1000000000 / 1048576 )) ;;
        *)   echo $(( q / 1048576 )) ;;
    esac
}
to_milli() {
    local q=$1
    case "$q" in
        *m) echo "${q%m}" ;;
        *)  echo $(( q * 1000 )) ;;
    esac
}

echo "Arcus pre-flight: profile $PROFILE, namespace $NAMESPACE, $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo

# --- 1. Cluster access and Kubernetes version -----------------------------------
CLUSTER_OK=false
if ! have "$KUBECTL"; then
    record FAIL kubectl "not found on PATH"
elif ! version_json=$("$KUBECTL" version -o json 2>/dev/null) || ! printf '%s' "$version_json" | grep -q serverVersion; then
    record FAIL cluster-access "kubectl cannot reach the cluster (check KUBECONFIG and the context)"
else
    CLUSTER_OK=true
    minor=$(printf '%s' "$version_json" | tr -d ' \n' | sed -n 's/.*"serverVersion":{[^}]*"minor":"\([0-9]*\)[^"]*".*/\1/p')
    git_version=$(printf '%s' "$version_json" | tr -d ' \n' | sed -n 's/.*"serverVersion":{[^}]*"gitVersion":"\([^"]*\)".*/\1/p')
    if [ -z "$minor" ]; then
        record WARN k8s-version "could not read the server version"
    elif [[ " $SUPPORTED_MINORS " == *" $minor "* ]]; then
        record PASS k8s-version "$git_version (supported)"
    elif [ "$minor" -ge "$FLOOR_MINOR" ]; then
        record WARN k8s-version "$git_version works but is not a supported minor (supported: 1.${SUPPORTED_MINORS// /, 1.})"
    else
        record FAIL k8s-version "$git_version is older than 1.$FLOOR_MINOR"
    fi
fi


if $CLUSTER_OK; then
    # --- 2. Nodes: count and size -----------------------------------------------
    nodes=$("$KUBECTL" get nodes -o jsonpath='{range .items[*]}{.metadata.name}|{.status.allocatable.cpu}|{.status.allocatable.memory}|{.metadata.labels.topology\.kubernetes\.io/zone}|{.status.conditions[?(@.type=="Ready")].status}|{.spec.unschedulable}{"\n"}{end}' 2>/dev/null)
    ready=0; big=0; small_list=""; zones=""
    while IFS='|' read -r name cpu mem zone ok unsched; do
        [ -z "$name" ] && continue
        [ "$ok" = "True" ] || continue
        [ "$unsched" = "true" ] && continue
        ready=$((ready + 1))
        [ -n "$zone" ] && [[ " $zones " != *" $zone "* ]] && zones="$zones $zone"
        if [ "$(to_milli "$cpu")" -ge $((MIN_CPU * 1000 - 300)) ] && [ "$(to_mib "$mem")" -ge $((MIN_MEM_GIB * 1024 * 85 / 100)) ]; then
            big=$((big + 1))
        else
            small_list="$small_list $name($cpu cpu, $mem)"
        fi
    done <<< "$nodes"
    if [ "$ready" -lt "$MIN_NODES" ]; then
        record FAIL node-count "$ready schedulable Ready node(s); profile $PROFILE needs $MIN_NODES"
    else
        record PASS node-count "$ready schedulable Ready node(s) (need $MIN_NODES)"
    fi
    if [ "$big" -ge "$MIN_NODES" ]; then
        record PASS node-size "$big node(s) with at least ${MIN_CPU} vCPU / ${MIN_MEM_GIB} GiB allocatable"
    else
        record FAIL node-size "only $big node(s) meet ${MIN_CPU} vCPU / ${MIN_MEM_GIB} GiB; too small:${small_list:- none}"
    fi
    if [ "$PROFILE" = ha ]; then
        nzones=$(echo "$zones" | wc -w | tr -d ' ')
        if [ "$nzones" -ge 3 ]; then record PASS zones "$nzones zones:$zones"
        elif [ "$nzones" -ge 2 ]; then record WARN zones "$nzones zones:$zones (3 recommended)"
        else record WARN zones "nodes are not spread over zones (topology.kubernetes.io/zone)"; fi
    fi

    # --- 3. Namespace and rights ------------------------------------------------
    if "$KUBECTL" get namespace "$NAMESPACE" >/dev/null 2>&1; then
        record PASS namespace "$NAMESPACE exists"
    else
        record WARN namespace "$NAMESPACE does not exist yet (helm --create-namespace makes it)"
    fi
    missing=""
    for res in deployments statefulsets services secrets configmaps persistentvolumeclaims cronjobs horizontalpodautoscalers poddisruptionbudgets networkpolicies ingresses; do
        [ "$("$KUBECTL" auth can-i create "$res" -n "$NAMESPACE" 2>/dev/null)" = yes ] || missing="$missing $res"
    done
    if [ -z "$missing" ]; then record PASS rights "can create every resource the chart makes"
    else record FAIL rights "cannot create:$missing in $NAMESPACE"; fi

    # --- 4. Storage -------------------------------------------------------------
    classes=$("$KUBECTL" get storageclass -o jsonpath='{range .items[*]}{.metadata.name} {.provisioner} {.metadata.annotations.storageclass\.kubernetes\.io/is-default-class}{"\n"}{end}' 2>/dev/null)
    if [ -n "$STORAGE_CLASS" ]; then
        if grep -q "^$STORAGE_CLASS " <<< "$classes"; then record PASS storage-class "$STORAGE_CLASS exists"
        else record FAIL storage-class "$STORAGE_CLASS not found"; fi
    else
        default=$(awk '$3=="true"{print $1}' <<< "$classes" | head -1)
        if [ -n "$default" ]; then record PASS storage-class "default class: $default"
        else record FAIL storage-class "no default storage class; pass --storage-class and set global.storageClass"; fi
    fi
    if [ "$PROFILE" = ha ]; then
        if [ -z "$RWX_STORAGE_CLASS" ]; then
            record FAIL rwx-storage "profile ha needs a ReadWriteMany class: pass --rwx-storage-class"
        else
            prov=$(awk -v c="$RWX_STORAGE_CLASS" '$1==c{print $2}' <<< "$classes")
            case "$prov" in
                "") record FAIL rwx-storage "$RWX_STORAGE_CLASS not found" ;;
                *file.csi.azure.com*|*efs.csi.aws.com*|*nfs*|*cephfs*|*filestore*|*longhorn*|*netapp*|*trident*|*portworx*|*vsphere*|*nutanix*)
                    record PASS rwx-storage "$RWX_STORAGE_CLASS ($prov) offers ReadWriteMany" ;;
                *) record WARN rwx-storage "$RWX_STORAGE_CLASS ($prov): cannot tell if it offers ReadWriteMany; test a RWX claim" ;;
            esac
        fi
    fi
    if "$KUBECTL" get volumesnapshotclass >/dev/null 2>&1 && [ -n "$("$KUBECTL" get volumesnapshotclass -o name 2>/dev/null)" ]; then
        record PASS snapshots "VolumeSnapshotClass available"
    else
        record WARN snapshots "no VolumeSnapshotClass: volume snapshots unavailable (dumps still work)"
    fi

    # --- 5. Autoscaling and traffic -------------------------------------------------
    if [ "$("$KUBECTL" get apiservice v1beta1.metrics.k8s.io -o jsonpath='{.status.conditions[?(@.type=="Available")].status}' 2>/dev/null)" = True ]; then
        record PASS metrics-api "metrics API available (autoscaling works)"
    else
        record FAIL metrics-api "metrics API missing: install metrics-server or the HPAs never scale"
    fi
    ingress_classes=$("$KUBECTL" get ingressclass -o jsonpath='{.items[*].metadata.name}' 2>/dev/null)
    if [ -n "$ingress_classes" ]; then
        record PASS ingress-class "$ingress_classes"
    elif "$KUBECTL" api-resources --api-group=route.openshift.io 2>/dev/null | grep -q routes; then
        record PASS ingress-class "OpenShift routes (set route.enabled=true)"
    else
        record FAIL ingress-class "no IngressClass: install an ingress controller"
    fi

    # --- 6. TLS secret in the cluster -------------------------------------------------
    if [ -n "$TLS_SECRET" ]; then
        crt=$("$KUBECTL" get secret "$TLS_SECRET" -n "$NAMESPACE" -o jsonpath='{.data.tls\.crt}' 2>/dev/null)
        if [ -z "$crt" ]; then
            record FAIL tls-secret "$TLS_SECRET not found in $NAMESPACE (or not kubernetes.io/tls)"
        elif ! have openssl; then
            record SKIP tls-secret "openssl not installed"
        else
            pem=$(printf '%s' "$crt" | base64 -d 2>/dev/null)
            if ! printf '%s' "$pem" | openssl x509 -noout -checkend 0 >/dev/null 2>&1; then
                record FAIL tls-secret "$TLS_SECRET certificate has expired or cannot be read"
            elif ! printf '%s' "$pem" | openssl x509 -noout -checkend $((30 * 86400)) >/dev/null 2>&1; then
                record WARN tls-secret "$TLS_SECRET certificate expires within 30 days"
            elif [ -n "$HOST" ] && ! printf '%s' "$pem" | openssl x509 -noout -checkhost "$HOST" 2>/dev/null | grep -q "does match"; then
                record FAIL tls-secret "$TLS_SECRET certificate does not cover $HOST"
            else
                record PASS tls-secret "$TLS_SECRET valid for 30+ days${HOST:+, covers $HOST}"
            fi
        fi
    fi
else
    record SKIP cluster-checks "skipped: no cluster access"
fi

# --- 7. DNS and TLS of the public host, from here ----------------------------------------
resolve() {
    if have getent; then getent hosts "$1" | awk '{print $1; exit}'
    elif have nslookup; then nslookup "$1" 2>/dev/null | awk '/^Address/ && !/#/{print $2}' | tail -1
    fi
}
if [ -n "$HOST" ]; then
    ip=$(resolve "$HOST")
    if [ -n "$ip" ]; then record PASS dns "$HOST -> $ip"
    else record FAIL dns "$HOST does not resolve"; fi
    if ! have openssl; then
        record SKIP tls-endpoint "openssl not installed"
    elif [ -z "$ip" ]; then
        record SKIP tls-endpoint "no address for $HOST"
    else
        pem=$(echo | timeout 10 openssl s_client -connect "$HOST:443" -servername "$HOST" 2>/dev/null | openssl x509 2>/dev/null)
        if [ -z "$pem" ]; then
            record WARN tls-endpoint "nothing answers TLS on $HOST:443 yet (fine before the ingress exists)"
        elif ! printf '%s' "$pem" | openssl x509 -noout -checkend $((30 * 86400)) >/dev/null 2>&1; then
            record WARN tls-endpoint "$HOST:443 certificate expires within 30 days (or has expired)"
        else
            record PASS tls-endpoint "$HOST:443 presents a certificate valid for 30+ days"
        fi
    fi
else
    record SKIP dns "no --host given"
fi

tcp_check() { # host port -> 0 when it connects within 5 s
    if have nc; then nc -z -w 5 "$1" "$2" >/dev/null 2>&1
    else timeout 5 bash -c "exec 3<>/dev/tcp/$1/$2" >/dev/null 2>&1; fi
}
if [ -n "$DB_HOST" ]; then
    if tcp_check "$DB_HOST" "$DB_PORT"; then record PASS db-reachable "$DB_HOST:$DB_PORT answers (from here)"
    else record WARN db-reachable "$DB_HOST:$DB_PORT does not answer from here (use --in-cluster to test from the cluster)"; fi
else
    record SKIP db-reachable "bundled database (no --db-host)"
fi

# --- 8. Object lock (immutable backups) ------------------------------------------------------
if [ -n "$OBJECT_LOCK_S3" ]; then
    if ! have aws; then
        record SKIP object-lock "aws CLI not installed"
    else
        mode=$(aws s3api get-object-lock-configuration --bucket "$OBJECT_LOCK_S3" --query 'ObjectLockConfiguration.ObjectLockEnabled' --output text 2>/dev/null)
        if [ "$mode" = Enabled ]; then record PASS object-lock "s3://$OBJECT_LOCK_S3 has object lock"
        else record FAIL object-lock "s3://$OBJECT_LOCK_S3 has no object lock (it can only be turned on at bucket creation or by AWS support)"; fi
    fi
elif [ -n "$OBJECT_LOCK_AZURE" ]; then
    if ! have az; then
        record SKIP object-lock "az CLI not installed"
    else
        account=${OBJECT_LOCK_AZURE%%/*}; container=${OBJECT_LOCK_AZURE#*/}
        state=$(az storage container immutability-policy show --account-name "$account" --container-name "$container" --query state -o tsv 2>/dev/null)
        if [ -n "$state" ]; then record PASS object-lock "$OBJECT_LOCK_AZURE immutability policy: $state"
        else record FAIL object-lock "$OBJECT_LOCK_AZURE has no immutability policy"; fi
    fi
else
    record SKIP object-lock "no backup bucket given (--object-lock-s3 / --object-lock-azure)"
fi

# --- 9. Clocks (NTP) ---------------------------------------------------------------------------
if have timedatectl; then
    if [ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null)" = yes ]; then record PASS ntp-local "this machine's clock is NTP-synchronised"
    else record WARN ntp-local "this machine's clock is not NTP-synchronised"; fi
fi
if $CLUSTER_OK; then
    api_date=$("$KUBECTL" get --raw /version -v=8 2>&1 | sed -n 's/.*Date: \(.*GMT\).*/\1/p' | head -1)
    if [ -n "$api_date" ] && api_s=$(date -u -d "$api_date" +%s 2>/dev/null); then
        skew=$(( $(date -u +%s) - api_s )); skew=${skew#-}
        if [ "$skew" -le "$MAX_SKEW" ]; then record PASS clock-skew "API server and this machine differ by ${skew}s"
        else record FAIL clock-skew "API server and this machine differ by ${skew}s (max $MAX_SKEW): check NTP on the nodes"; fi
    else
        record SKIP clock-skew "could not read the API server's clock"
    fi
fi

# --- 10. From inside the cluster ----------------------------------------------------------------
if $IN_CLUSTER && $CLUSTER_OK; then
    pod=arcus-preflight-$$
    script='echo "clock $(date -u +%s)";'
    script="$script"' if nslookup kubernetes.default.svc >/dev/null 2>&1; then echo "dns-cluster ok"; else echo "dns-cluster fail"; fi;'
    [ -n "$HOST" ] && script="$script"' if nslookup '"$HOST"' >/dev/null 2>&1; then echo "dns-public ok"; else echo "dns-public fail"; fi;'
    [ -n "$DB_HOST" ] && script="$script"' if nc -z -w 5 '"$DB_HOST $DB_PORT"'; then echo "db ok"; else echo "db fail"; fi;'
    [ -n "$SMTP_HOST" ] && script="$script"' if nc -z -w 5 '"$SMTP_HOST $SMTP_PORT"'; then echo "smtp ok"; else echo "smtp fail"; fi;'
    overrides='{"spec":{"automountServiceAccountToken":false,"securityContext":{"runAsNonRoot":true,"runAsUser":65534,"seccompProfile":{"type":"RuntimeDefault"}},"containers":[{"name":"'$pod'","image":"'$POD_IMAGE'","command":["sh","-c","'"${script//\"/\\\"}"'"],"securityContext":{"allowPrivilegeEscalation":false,"capabilities":{"drop":["ALL"]}},"resources":{"requests":{"cpu":"10m","memory":"16Mi"},"limits":{"cpu":"100m","memory":"32Mi"}}}]}}'
    out=$("$KUBECTL" run "$pod" -n "$NAMESPACE" --rm -i --restart=Never --quiet --image="$POD_IMAGE" --overrides="$overrides" --pod-running-timeout=2m 2>&1)
    now=$(date -u +%s)
    if ! grep -q '^clock ' <<< "$out"; then
        record FAIL in-cluster "test pod did not run: $(head -2 <<< "$out" | tr '\n' ' ')"
    else
        pod_s=$(awk '/^clock /{print $2}' <<< "$out")
        skew=$(( now - pod_s )); skew=${skew#-}
        # The pod's answer arrives a few seconds after it read its clock.
        if [ "$skew" -le $((MAX_SKEW + 10)) ]; then record PASS node-clock "a node's clock is within ${skew}s of this machine"
        else record FAIL node-clock "a node's clock is ${skew}s off: check NTP on the nodes"; fi
        while read -r check result; do
            ok=false; [ "$result" = ok ] && ok=true
            case "$check" in
                dns-cluster) if $ok; then record PASS dns-cluster "cluster DNS resolves services"; else record FAIL dns-cluster "cluster DNS does not resolve kubernetes.default"; fi ;;
                dns-public) if $ok; then record PASS dns-in-cluster "$HOST resolves inside the cluster"; else record WARN dns-in-cluster "$HOST does not resolve inside the cluster"; fi ;;
                db) if $ok; then record PASS db-in-cluster "$DB_HOST:$DB_PORT answers from a pod"; else record FAIL db-in-cluster "$DB_HOST:$DB_PORT does not answer from a pod (firewall, security group, private endpoint?)"; fi ;;
                smtp) if $ok; then record PASS smtp-port "$SMTP_HOST:$SMTP_PORT answers from a pod"; else record FAIL smtp-port "$SMTP_HOST:$SMTP_PORT does not answer from a pod (egress blocked?)"; fi ;;
            esac
        done <<< "$(grep -E '^(dns-cluster|dns-public|db|smtp) ' <<< "$out")"
    fi
elif [ -n "$SMTP_HOST" ]; then
    if tcp_check "$SMTP_HOST" "$SMTP_PORT"; then record PASS smtp-port "$SMTP_HOST:$SMTP_PORT answers (from here)"
    else record WARN smtp-port "$SMTP_HOST:$SMTP_PORT does not answer from here (use --in-cluster)"; fi
fi

# --- Summary ---------------------------------------------------------------------------------------
echo
verdict=PASS
[ "$FAILS" -gt 0 ] && verdict=FAIL
echo "Result: $verdict ($PASSES pass, $WARNS warn, $FAILS fail, $SKIPS skipped)"

if [ -n "$REPORT" ]; then
    {
        echo "# Arcus pre-flight report"
        echo
        echo "- Date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
        echo "- Profile: $PROFILE; namespace: $NAMESPACE"
        echo "- Context: $("$KUBECTL" config current-context 2>/dev/null || echo unknown)"
        echo "- **Result: $verdict** ($PASSES pass, $WARNS warn, $FAILS fail, $SKIPS skipped)"
        echo
        echo "| Status | Check | Detail |"
        echo "|---|---|---|"
        for r in "${RESULTS[@]}"; do
            IFS='|' read -r s c d <<< "$r"
            echo "| $s | $c | ${d//|/\\|} |"
        done
    } > "$REPORT"
    echo "Report written to $REPORT"
fi

[ "$FAILS" -eq 0 ]
