# ARC-08: saves production's terraform.tfvars (not in Git: alert addresses and
# which features are on) as an encrypted SSM parameter, so the scheduled drift
# check (.github/workflows/drift.yml) plans with the same values as the last
# apply. Run it after every apply that changed terraform.tfvars.
#
#   .\deploy\aws\scripts\save-tfvars.ps1
#   .\deploy\aws\scripts\save-tfvars.ps1 -Check   # compare, change nothing
param(
  [string] $File = (Join-Path $PSScriptRoot '..\terraform\terraform.tfvars'),
  [string] $Name = '/arcus-servicedesk/terraform/tfvars',
  [string] $Region = 'us-east-1',
  [switch] $Check
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path $File)) { throw "No ${File}: run it from the machine that applies Terraform." }
$local = ([IO.File]::ReadAllText((Resolve-Path $File))).Replace("`r`n", "`n").TrimEnd()
if ($local -match '(?im)^\s*\w*(password|secret|token)\w*\s*=') {
  throw 'terraform.tfvars contains a password, secret or token: those belong in SSM settings (set-setting.ps1), not in tfvars.'
}
if ([Text.Encoding]::UTF8.GetByteCount($local) -gt 4096) { throw 'terraform.tfvars is larger than a standard SSM parameter allows (4 KB).' }

$saved = aws ssm get-parameter --region $Region --name $Name --with-decryption --query Parameter.Value --output text 2>$null
if ($LASTEXITCODE -ne 0) { $saved = $null } else { $saved = ($saved -join "`n").TrimEnd() }

if ($saved -eq $local) { Write-Host "Saved copy is up to date ($Name)."; return }
if ($Check) { Write-Host "The saved copy differs from ${File}: run without -Check to update it."; exit 1 }

$tmp = New-TemporaryFile
try {
  [IO.File]::WriteAllText($tmp.FullName, $local)
  aws ssm put-parameter --region $Region --name $Name --type SecureString --overwrite --value "file://$($tmp.FullName)" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'put-parameter failed' }
} finally { Remove-Item $tmp -Force }
Write-Host "Saved terraform.tfvars to $Name. The next drift check plans with it."
