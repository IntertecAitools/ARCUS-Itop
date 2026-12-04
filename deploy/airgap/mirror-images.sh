#!/usr/bin/env bash
# ARC-14: inside the air-gapped site, load the bundle's images and push them to the
# site's own registry (Harbor, Quay, Nexus, ACR/ECR in an isolated VPC...).
#
#   ./verify-bundle.sh && ./mirror-images.sh --registry registry.corp.example/arcus/
#
# Then install with: --set global.imageRegistry=registry.corp.example/arcus/
#   --set database.image.useGlobalRegistry=true --set backup.image.useGlobalRegistry=true
# (values-airgap.yaml sets both). Image names keep their path below the registry
# prefix, e.g. arcus-bff:1.4.0 -> registry.corp.example/arcus/arcus-bff:1.4.0 and
# mysql:8.4.13 -> registry.corp.example/arcus/mysql:8.4.13.
#
# With skopeo instead of docker: skopeo copy docker-archive:images/<file>.tar docker://<target>
set -euo pipefail
cd "$(dirname "$0")"
registry=""
while [ $# -gt 0 ]; do
  case "$1" in
    --registry) registry=$2; shift 2 ;;
    -h|--help) sed -n '2,13p' "$0"; exit 0 ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done
[ -n "$registry" ] || { echo "--registry is required, with a trailing slash" >&2; exit 2; }
case "$registry" in */) ;; *) registry="$registry/" ;; esac
while read -r img; do
  [ -n "$img" ] || continue
  file="images/$(echo "$img" | tr '/:@' '___').tar"
  docker load -i "$file" >/dev/null
  # Drop any registry host the source name had (docker.io/, registry.example.com/arcus/...).
  short=${img##*/}
  target="$registry$short"
  docker tag "$img" "$target"
  docker push "$target" >/dev/null
  echo "pushed $target"
done < images.txt
