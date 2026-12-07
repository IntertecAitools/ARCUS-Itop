#!/usr/bin/env bash
# ARC-14: check a bundle arrived whole before using it (run inside the bundle folder).
# If the bundle came with a signature (SHA256SUMS.sig + the vendor's public key),
# verify it first:  cosign verify-blob --key arcus-release.pub --signature SHA256SUMS.sig SHA256SUMS
#               or: gpg --verify SHA256SUMS.asc SHA256SUMS
set -euo pipefail
cd "$(dirname "$0")"
sha256sum --check --strict SHA256SUMS
echo "bundle intact: $(wc -l < SHA256SUMS) files"
