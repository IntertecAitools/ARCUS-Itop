#!/usr/bin/env bash
# ARC-14: an offline UPDATE bundle: the same as bundle-images.sh, plus the upgrade
# steps and (optionally) a signature, for moving an air-gapped site from one
# release to the next.
#
#   deploy/airgap/make-update-bundle.sh --from 1.3.0 --to 1.4.0 [--registry ...] [--sign cosign.key]
#
# The site then runs, inside the unpacked bundle:
#   ./verify-bundle.sh                       # checksums (and the signature, see the script)
#   ./mirror-images.sh --registry <site registry>/
#   helm upgrade arcus chart/arcus-<to>.tgz -n arcus --reuse-values --set web.image.tag=<to> ...
# Upgrades are zero-downtime when the release follows the expand/contract rule
# (docs/operations/zero-downtime-upgrades.md); UPGRADE.md in the bundle says if a
# release is not.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
from="" to="" sign="" pass=()
while [ $# -gt 0 ]; do
  case "$1" in
    --from) from=$2; shift 2 ;;
    --to) to=$2; shift 2 ;;
    --sign) sign=$2; shift 2 ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) pass+=("$1"); shift ;;
  esac
done
[ -n "$from" ] && [ -n "$to" ] || { echo "--from and --to are required" >&2; exit 2; }
out="dist/airgap"
for ((i = 0; i < ${#pass[@]}; i++)); do [ "${pass[$i]}" = "--out" ] && out=${pass[$((i + 1))]}; done
"$here/bundle-images.sh" --version "$to" "${pass[@]}"
dest="$out/arcus-$to-airgap"
cat > "$dest/UPGRADE.md" <<MD
# Upgrade $from -> $to (offline)

1. \`./verify-bundle.sh\`
2. Back up: \`kubectl -n arcus create job --from=cronjob/arcus-backup pre-upgrade-$to\` and wait for it.
3. \`./mirror-images.sh --registry <your registry>/\`
4. \`helm upgrade arcus chart/arcus-${to#v}.tgz -n arcus --reuse-values --set web.image.tag=$to --set bff.image.tag=$to --set engine.image.tag=$to --wait --timeout 30m\`
5. \`helm test arcus -n arcus\`

Rollback: \`helm rollback arcus -n arcus\` works while the release only added
database columns/tables (expand step). Release notes say when a release removes
any (contract step); then restore the step-2 backup instead.
MD
# Re-sum with UPGRADE.md included.
( cd "$dest" && find . -type f ! -name SHA256SUMS ! -name 'SHA256SUMS.*' ! -name MANIFEST.json | sort | xargs sha256sum > SHA256SUMS )
if [ -n "$sign" ]; then
  cosign sign-blob --yes --key "$sign" --output-signature "$dest/SHA256SUMS.sig" "$dest/SHA256SUMS"
fi
tar -C "$out" -cf "$out/arcus-$from-to-$to-update.tar" "arcus-$to-airgap"
echo "update bundle: $out/arcus-$from-to-$to-update.tar"
