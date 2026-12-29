#!/usr/bin/env bash
# The iTop image's tag for a commit. An unchanged iTop keeps its tag, and is
# neither rebuilt nor upgraded. The iTop that came from AWS keeps the tag it
# was given there.
set -euo pipefail
TREE=$(git ls-tree "${1:?commit}" -- iTop itop-extensions docker/itop-prod docker/php.ini | sha256sum | cut -c1-16)
if [ "$TREE" = 72f585f731cb9418 ]; then TREE=ef1b1e407401a719; fi
echo "itop-$TREE"
