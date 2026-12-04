#!/usr/bin/env bash
# SEC-04: the customer SBOM package for one release. Takes the SBOMs the build
# wrote (security/scan-image.sh for each image, security/sbom-source.sh for the
# backend and frontend) and makes the file customers receive:
#
#   arcus-<version>-sbom.tar.gz
#     README.txt              what each file is, how to check it
#     manifest.json           release, date, every file with its SHA-256
#     images/arcus-web.cdx.json, images/arcus-bff.cdx.json, images/arcus-engine.cdx.json
#     source/backend.cdx.json, source/frontend.cdx.json
#   arcus-<version>-sbom.tar.gz.sha256
#
# Customer-facing names only: the engine image is "arcus-engine" in the package.
#
#   bash security/package-sbom.sh <version> [reports dir] [out dir]
set -euo pipefail

VERSION=${1:?usage: package-sbom.sh <version> [reports dir] [out dir]}
REPORTS=${2:-security-reports}
OUT=${3:-$REPORTS}
NAME="arcus-$VERSION-sbom"
DATE=$(date -u +%F)

[ -d "$REPORTS/sbom" ] || { echo "No SBOMs in $REPORTS/sbom: run security/scan-image.sh and security/sbom-source.sh first." >&2; exit 1; }

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/$NAME/images" "$WORK/$NAME/source"

found=0
for pair in arcus-web:arcus-web arcus-bff:arcus-bff arcus-itop:arcus-engine; do
  from=${pair%%:*}
  to=${pair##*:}
  if [ -f "$REPORTS/sbom/$from.cdx.json" ]; then
    cp "$REPORTS/sbom/$from.cdx.json" "$WORK/$NAME/images/$to.cdx.json"
    found=$((found + 1))
  fi
done
for app in backend frontend; do
  if [ -f "$REPORTS/sbom/$app.cdx.json" ]; then
    cp "$REPORTS/sbom/$app.cdx.json" "$WORK/$NAME/source/$app.cdx.json"
    found=$((found + 1))
  fi
done
[ "$found" -gt 0 ] || { echo "No SBOM files found in $REPORTS/sbom." >&2; exit 1; }

# Every SBOM must be CycloneDX JSON: a broken file is not sent to a customer.
for f in "$WORK/$NAME"/images/*.json "$WORK/$NAME"/source/*.json; do
  [ -f "$f" ] || continue
  node -e 'const d=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); if(d.bomFormat!=="CycloneDX") process.exit(1)' "$f" \
    || { echo "Not a CycloneDX SBOM: $f" >&2; exit 1; }
done

cat > "$WORK/$NAME/README.txt" <<EOF
Arcus Service Desk $VERSION: software bill of materials (SBOM)
Produced $DATE by the release build. Format: CycloneDX 1.x JSON.

images/  one SBOM per container image of the release: the operating system
         packages and every library inside it.
           arcus-web     the web application (static files and web server)
           arcus-bff     the application server
           arcus-engine  the service management engine
source/  the application's own dependencies, from its lock files.

manifest.json lists every file with its SHA-256. To check the package:
  sha256sum -c $NAME.tar.gz.sha256
and each file against manifest.json.

Questions: your support contact, or security@ as in the security policy.
EOF

(
  cd "$WORK/$NAME"
  node - "$VERSION" "$DATE" <<'JS'
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const [version, date] = process.argv.slice(2);
const files = [];
for (const dir of ["images", "source"]) {
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []) {
    const p = path.join(dir, f);
    const doc = JSON.parse(fs.readFileSync(p, "utf8"));
    files.push({
      path: p.split(path.sep).join("/"),
      sha256: crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex"),
      format: `CycloneDX ${doc.specVersion ?? ""}`.trim(),
      components: Array.isArray(doc.components) ? doc.components.length : 0,
    });
  }
}
fs.writeFileSync("manifest.json", JSON.stringify({ product: "Arcus Service Desk", version, produced: date, files }, null, 2) + "\n");
JS
)

mkdir -p "$OUT"
tar -czf "$OUT/$NAME.tar.gz" -C "$WORK" "$NAME"
(cd "$OUT" && sha256sum "$NAME.tar.gz" > "$NAME.tar.gz.sha256")
echo "SBOM package: $OUT/$NAME.tar.gz ($found SBOMs)"
