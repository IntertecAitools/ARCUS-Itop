#!/usr/bin/env bash
# Creates the 5-node, 3-zone kind cluster and installs Arcus with the HA profile.
# Needs: docker, kind (0.24+, for NetworkPolicy), kubectl, helm, and the three images
# built locally (docker build -t arcus-web:ha-test -f frontend/Dockerfile frontend; the
# same for backend/Dockerfile -> arcus-bff:ha-test and docker/itop-prod -> arcus-itop:ha-test).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
TAG=${TAG:-ha-test}
grep -qx arcus-ha <<< "$(kind get clusters)" || kind create cluster --config "$here/kind-cluster.yaml"
for i in arcus-web arcus-bff arcus-itop; do kind load docker-image --name arcus-ha "$i:$TAG"; done
docker pull -q mysql:8.4.13 && kind load docker-image --name arcus-ha mysql:8.4.13
docker pull -q curlimages/curl:8.17.0 && kind load docker-image --name arcus-ha curlimages/curl:8.17.0
helm upgrade --install arcus "$here/../helm/arcus" -n arcus --create-namespace \
  -f "$here/../helm/arcus/values-ha.yaml" -f "$here/values-kind.yaml" \
  --set web.image.tag="$TAG" --set bff.image.tag="$TAG" --set engine.image.tag="$TAG" \
  --set web.image.pullPolicy=Never --set bff.image.pullPolicy=Never --set engine.image.pullPolicy=Never \
  --wait --timeout 30m
kubectl -n arcus get pods -o wide
