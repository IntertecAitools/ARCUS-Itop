#!/usr/bin/env bash
# status.mjs on the server (OPS-06). Node is in the BFF image, not on the host:
# without a local node, this runs it in a throwaway container of the running
# BFF's image, with no network and only the status folder mounted.
#   sudo arcus-status incident inc-1 --title "Email delayed" --impact minor --message "Looking into it."
# STATUS_DIR: the folder the BFF reads (deploy.sh: /opt/arcus/status).
set -euo pipefail
HERE=$(cd "$(dirname "$(readlink -f "$0")")" && pwd)
DIR=${STATUS_DIR:-${ARCUS_ROOT:-/opt/arcus}/status}
mkdir -p "$DIR"
if command -v node >/dev/null 2>&1; then
    exec node "$HERE/status.mjs" --file "$DIR/status.json" "$@"
fi
BFF=$(docker ps -q --filter label=com.docker.compose.service=bff --filter status=running | head -n 1)
[ -n "$BFF" ] || { echo "no node here and no running BFF container to borrow it from" >&2; exit 1; }
IMAGE=$(docker inspect --format '{{.Config.Image}}' "$BFF")
exec docker run --rm -i --network none --user "$(id -u):$(id -g)" --entrypoint node \
    -v "$DIR:/srv/status" -v "$HERE/status.mjs:/opt/status.mjs:ro" \
    "$IMAGE" /opt/status.mjs --file /srv/status/status.json "$@"
