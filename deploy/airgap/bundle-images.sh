#!/usr/bin/env bash
# ARC-14: build an offline bundle (chart + every image + checksums) on a machine
# WITH internet, to carry into an air-gapped site.
#
#   deploy/airgap/bundle-images.sh --version 1.4.0 [--registry registry.example.com/arcus/] [--out dist/airgap]
#       [--values my-values.yaml ...] [--platform linux/amd64]
#
# The image list comes from `helm template` of the chart with the given values (so
# nothing is forgotten), plus the HA/test tooling images in images-extra.txt.
# Output: <out>/arcus-<version>-airgap/{chart/, images/*.tar, images.txt, SHA256SUMS, MANIFEST.json}
# and a .tar of that folder. Sign it with cosign or gpg if your release process does
# (make-update-bundle.sh --sign does).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
chart="$here/../helm/arcus"
version="" registry="" out="dist/airgap" platform="linux/amd64"
values=()
while [ $# -gt 0 ]; do
  case "$1" in
    --version) version=$2; shift 2 ;;
    --registry) registry=$2; shift 2 ;;
    --out) out=$2; shift 2 ;;
    --values) values+=(-f "$2"); shift 2 ;;
    --platform) platform=$2; shift 2 ;;
    --list-only) list_only=1; shift ;;
    -h|--help) sed -n '2,13p' "$0"; exit 0 ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done
[ -n "$version" ] || { echo "--version is required (the image tag / chart appVersion)" >&2; exit 2; }

# Placeholder secrets: only the image names matter here.
render() {
  helm template arcus "$chart" \
    --set publicUrl=https://bundle.invalid \
    --set-string secrets.serviceAccountPassword=Bundle-Only-1x --set secrets.sessionSecret=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx \
    --set secrets.sessionDbPassword=x --set secrets.engineDbPassword=x --set-string secrets.engineAdminPassword=Bundle-Only-1x \
    --set secrets.databaseRootPassword=x \
    --set licence.acceptEula=true --set licence.acceptedBy=bundle-images \
    --set global.imageRegistry="$registry" \
    --set web.image.tag="$version" --set bff.image.tag="$version" --set engine.image.tag="$version" \
    "${values[@]}" </dev/null
}
rendered=$(render)
images=$( {
  echo "$rendered" | sed -n 's/^[[:space:]]*image:[[:space:]]*"\{0,1\}\([^" ]*\)"\{0,1\}[[:space:]]*$/\1/p'
  grep -v '^[[:space:]]*\(#\|$\)' "$here/images-extra.txt" || true
} | sort -u)
if [ -n "${list_only:-}" ]; then echo "$images"; exit 0; fi

name="arcus-$version-airgap"
dest="$out/$name"
rm -rf "$dest"; mkdir -p "$dest/images" "$dest/chart"
echo "$images" > "$dest/images.txt"
helm package "$chart" --version "${version#v}" --app-version "$version" -d "$dest/chart" </dev/null >/dev/null
for img in $images; do
  file="$dest/images/$(echo "$img" | tr '/:@' '___').tar"
  echo "pull+save $img"
  docker pull --platform "$platform" "$img" >/dev/null
  docker save "$img" -o "$file"
done
cp "$here/mirror-images.sh" "$here/verify-bundle.sh" "$dest/"
( cd "$dest" && find . -type f ! -name SHA256SUMS ! -name MANIFEST.json | sort | xargs sha256sum > SHA256SUMS )
cat > "$dest/MANIFEST.json" <<JSON
{
  "product": "Arcus Service Desk",
  "version": "$version",
  "created": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "platform": "$platform",
  "images": $(printf '%s\n' $images | sed 's/.*/"&"/' | paste -sd, | sed 's/^/[/;s/$/]/')
}
JSON
tar -C "$out" -cf "$out/$name.tar" "$name"
echo "bundle: $out/$name.tar ($(du -h "$out/$name.tar" | cut -f1))"
