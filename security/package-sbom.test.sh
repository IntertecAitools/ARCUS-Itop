#!/usr/bin/env bash
# Tests security/package-sbom.sh with made-up SBOMs (no scanner needed).
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }

mkdir -p "$T/reports/sbom"
for n in arcus-web arcus-bff arcus-itop backend frontend; do
  printf '{"bomFormat":"CycloneDX","specVersion":"1.6","components":[{"name":"a"},{"name":"b"}]}' > "$T/reports/sbom/$n.cdx.json"
done

bash "$ROOT/security/package-sbom.sh" 1.2.3 "$T/reports" "$T/out" >/dev/null
[ -f "$T/out/arcus-1.2.3-sbom.tar.gz" ] || fail "no package"
(cd "$T/out" && sha256sum -c --quiet arcus-1.2.3-sbom.tar.gz.sha256) || fail "checksum does not match"
mkdir "$T/x" && tar -xzf "$T/out/arcus-1.2.3-sbom.tar.gz" -C "$T/x"
P="$T/x/arcus-1.2.3-sbom"
[ -f "$P/images/arcus-engine.cdx.json" ] || fail "engine image SBOM not renamed"
[ ! -e "$P/images/arcus-itop.cdx.json" ] || fail "internal image name in the package"
! grep -rqi itop "$P/README.txt" "$P/manifest.json" || fail "internal name in README or manifest"
[ "$(cd "$P" && node -p "require('./manifest.json').files.length")" = 5 ] || fail "manifest does not list 5 files"
(cd "$P" && node -e '
const m=require("./manifest.json"),c=require("crypto"),fs=require("fs");
for (const f of m.files) if (c.createHash("sha256").update(fs.readFileSync(f.path)).digest("hex")!==f.sha256) process.exit(1);') || fail "manifest hashes"

# A file that is not CycloneDX is refused.
echo '{"hello":1}' > "$T/reports/sbom/frontend.cdx.json"
if bash "$ROOT/security/package-sbom.sh" 1.2.4 "$T/reports" "$T/out2" >/dev/null 2>&1; then fail "accepted a broken SBOM"; fi
# No SBOMs at all is refused.
if bash "$ROOT/security/package-sbom.sh" 1.2.5 "$T/none" "$T/out3" >/dev/null 2>&1; then fail "accepted no SBOMs"; fi
echo "package-sbom: all tests passed"
