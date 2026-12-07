# SEC-04: gives a customer the SBOM package of a release. The AWS build writes
# arcus-<tag>-sbom.tar.gz (and its .sha256) next to every production release;
# this prints a download link valid for 7 days (at most, an S3 limit) and the
# checksum to send with it. Nothing is made public; the link expires.
#
#   .\deploy\aws\scripts\share-sbom.ps1                 # the release running in production
#   .\deploy\aws\scripts\share-sbom.ps1 -Tag 1a2b3c4d   # another release
#
# Record what was sent in the customer's ticket (docs/delivery/sbom-delivery.md).
param(
  [string] $Tag,
  [int] $Days = 7,
  [string] $Project = 'arcus-servicedesk',
  [string] $Region = 'us-east-1'
)
$ErrorActionPreference = 'Stop'
if ($Days -lt 1 -or $Days -gt 7) { throw 'A link lasts 1 to 7 days.' }

$account = aws sts get-caller-identity --query Account --output text
$bucket = "$Project-pipeline-$account"
if (-not $Tag) {
  # The release production runs: the newest succeeded pipeline run; its tag is
  # the commit's first 12 characters (buildspec-build.yml, APP_TAG).
  $commit = aws codepipeline list-pipeline-executions --region $Region --pipeline-name "$Project-prod" `
    --query "pipelineExecutionSummaries[?status=='Succeeded'] | [0].sourceRevisions[0].revisionId" --output text
  if (-not $commit -or $commit -eq 'None') { throw 'Could not tell which release runs in production: pass -Tag.' }
  $Tag = $commit.Substring(0, 12)
}

$key = "bundles/$Tag/security/arcus-$Tag-sbom.tar.gz"
aws s3api head-object --region $Region --bucket $bucket --key $key | Out-Null
if ($LASTEXITCODE -ne 0) { throw "No SBOM package for $Tag (s3://$bucket/$key): releases before SEC-04 have the separate SBOM files only." }

$url = aws s3 presign "s3://$bucket/$key" --region $Region --expires-in ($Days * 86400)
$sum = aws s3 cp "s3://$bucket/$key.sha256" - --region $Region
Write-Host "SBOM package for release $Tag (link valid $Days days):"
Write-Host $url
Write-Host "SHA-256: $sum"
