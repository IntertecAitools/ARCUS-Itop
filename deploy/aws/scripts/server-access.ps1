# Just-in-time access to the production server (SEC-20,
# deploy/aws/terraform/jit-access.tf). Procedure: docs/policies/SEC-20-server-access.md.
#
# Approver (a second person, never the requester):
#   .\deploy\aws\scripts\server-access.ps1 -Grant -Requester jane.doe -Ticket INC-1234 -Hours 2 -Reason "disk full on /var"
#   .\deploy\aws\scripts\server-access.ps1 -Revoke -Requester jane.doe -Ticket INC-1234
#   .\deploy\aws\scripts\server-access.ps1 -Cleanup          # removes expired grants
#   .\deploy\aws\scripts\server-access.ps1 -Report -Days 90  # quarterly access review
# Requester (with an MFA device on their IAM user):
#   .\deploy\aws\scripts\server-access.ps1 -Connect -Ticket INC-1234
#
# -Requester is an IAM user name, or a full IAM user/role ARN. Grants are inline
# policies named arcus-jit-<ticket> that allow the JIT role for that ticket only
# and stop working at the expiry time even if nobody removes them. Every grant,
# revoke and session is in CloudTrail; -Report reads them back.
[CmdletBinding(DefaultParameterSetName = 'Connect')]
param(
  [Parameter(ParameterSetName = 'Grant', Mandatory)] [switch] $Grant,
  [Parameter(ParameterSetName = 'Revoke', Mandatory)] [switch] $Revoke,
  [Parameter(ParameterSetName = 'Cleanup', Mandatory)] [switch] $Cleanup,
  [Parameter(ParameterSetName = 'Report', Mandatory)] [switch] $Report,
  [Parameter(ParameterSetName = 'Connect')] [switch] $Connect,

  [Parameter(ParameterSetName = 'Grant', Mandatory)]
  [Parameter(ParameterSetName = 'Revoke', Mandatory)]
  [string] $Requester,

  [Parameter(ParameterSetName = 'Grant', Mandatory)]
  [Parameter(ParameterSetName = 'Revoke', Mandatory)]
  [Parameter(ParameterSetName = 'Connect', Mandatory)]
  [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9-]{1,31}$')] [string] $Ticket,

  [Parameter(ParameterSetName = 'Grant')] [ValidateRange(1, 8)] [int] $Hours = 2,
  [Parameter(ParameterSetName = 'Grant', Mandatory)] [ValidateLength(5, 200)] [string] $Reason,
  [Parameter(ParameterSetName = 'Connect')] [ValidateRange(15, 60)] [int] $Minutes = 60,
  [Parameter(ParameterSetName = 'Connect')] [string] $MfaSerial,
  [Parameter(ParameterSetName = 'Report')] [ValidateRange(1, 90)] [int] $Days = 90,

  [string] $Project = 'arcus-servicedesk',
  [string] $Region = 'us-east-1'
)
$ErrorActionPreference = 'Stop'
$prefix = 'arcus-jit-'

function Invoke-Aws {
  $out = & aws @args --region $Region --output json 2>&1
  if ($LASTEXITCODE -ne 0) { throw "aws $($args[0]) $($args[1]) failed: $out" }
  if ($out) { return ($out | Out-String | ConvertFrom-Json) }
}

$me = Invoke-Aws sts get-caller-identity
$account = $me.Account
$roleArn = "arn:aws:iam::${account}:role/$Project-server-jit"

function Get-Eligible {
  $role = Invoke-Aws iam get-role --role-name "$Project-server-jit"
  $doc = $role.Role.AssumeRolePolicyDocument
  if ($doc -is [string]) { $doc = [Uri]::UnescapeDataString($doc) | ConvertFrom-Json }
  return @($doc.Statement | ForEach-Object { $_.Condition.ArnLike.'aws:PrincipalArn' } | Where-Object { $_ })
}

function Resolve-Principal([string] $who) {
  if ($who -match '^arn:aws:iam::\d{12}:(user|role)/(?:.*/)?([\w+=,.@-]+)$') {
    return @{ Arn = $who; Kind = $Matches[1]; Name = $Matches[2] }
  }
  $u = Invoke-Aws iam get-user --user-name $who
  return @{ Arn = $u.User.Arn; Kind = 'user'; Name = $u.User.UserName }
}

# The caller as an IAM user/role ARN (an assumed-role session maps to its role).
function Get-CallerPrincipal {
  if ($me.Arn -match '^arn:aws:sts::(\d{12}):assumed-role/([^/]+)/') { return "arn:aws:iam::$($Matches[1]):role/$($Matches[2])" }
  return $me.Arn
}

function Get-Grants($p) {
  $names = if ($p.Kind -eq 'user') { (Invoke-Aws iam list-user-policies --user-name $p.Name).PolicyNames }
           else { (Invoke-Aws iam list-role-policies --role-name $p.Name).PolicyNames }
  foreach ($n in @($names | Where-Object { $_ -like "$prefix*" })) {
    $doc = if ($p.Kind -eq 'user') { (Invoke-Aws iam get-user-policy --user-name $p.Name --policy-name $n).PolicyDocument }
           else { (Invoke-Aws iam get-role-policy --role-name $p.Name --policy-name $n).PolicyDocument }
    if ($doc -is [string]) { $doc = [Uri]::UnescapeDataString($doc) | ConvertFrom-Json }
    $until = [DateTime]::Parse($doc.Statement[0].Condition.DateLessThan.'aws:CurrentTime').ToUniversalTime()
    [pscustomobject]@{ Principal = $p.Arn; Policy = $n; Until = $until; Expired = $until -lt [DateTime]::UtcNow }
  }
}

function Remove-Grant($p, [string] $policy) {
  if ($p.Kind -eq 'user') { & aws iam delete-user-policy --user-name $p.Name --policy-name $policy --region $Region }
  else { & aws iam delete-role-policy --role-name $p.Name --policy-name $policy --region $Region }
  if ($LASTEXITCODE -ne 0) { throw "could not remove $policy from $($p.Arn)" }
}

switch ($PSCmdlet.ParameterSetName) {
  'Grant' {
    $p = Resolve-Principal $Requester
    $caller = Get-CallerPrincipal
    if ($caller -eq $p.Arn) { throw 'You cannot approve your own access: a second person runs -Grant.' }
    $eligible = Get-Eligible
    if (-not ($eligible | Where-Object { $p.Arn -like $_ })) {
      throw "$($p.Arn) is not eligible (server_jit_principals in Terraform). Eligible: $($eligible -join ', ')"
    }
    $until = [DateTime]::UtcNow.AddHours($Hours).ToString('yyyy-MM-ddTHH:mm:ssZ')
    $policy = @{
      Version   = '2012-10-17'
      Statement = @(@{
          Sid       = 'ServerAccess'
          Effect    = 'Allow'
          Action    = @('sts:AssumeRole', 'sts:TagSession')
          Resource  = $roleArn
          Condition = @{
            DateLessThan = @{ 'aws:CurrentTime' = $until }
            StringEquals = @{ 'aws:RequestTag/ApprovedTicket' = $Ticket }
          }
        })
    } | ConvertTo-Json -Depth 6
    $file = New-TemporaryFile
    try {
      [IO.File]::WriteAllText($file.FullName, $policy)
      $name = "$prefix$Ticket"
      if ($p.Kind -eq 'user') { & aws iam put-user-policy --user-name $p.Name --policy-name $name --policy-document "file://$($file.FullName)" --region $Region }
      else { & aws iam put-role-policy --role-name $p.Name --policy-name $name --policy-document "file://$($file.FullName)" --region $Region }
      if ($LASTEXITCODE -ne 0) { throw 'grant failed' }
    } finally { Remove-Item $file -Force }
    Write-Host "Granted: $($p.Arn) may open recorded sessions for $Ticket until $until UTC."
    Write-Host "Approved by $caller. Reason: $Reason"
    Write-Host "Record this in the ticket. The requester connects with: server-access.ps1 -Connect -Ticket $Ticket"
  }

  'Revoke' {
    $p = Resolve-Principal $Requester
    Remove-Grant $p "$prefix$Ticket"
    Write-Host "Revoked $prefix$Ticket from $($p.Arn). Sessions already open end within their idle timeout (20 min) or at the session limit."
  }

  'Cleanup' {
    $removed = 0
    foreach ($e in Get-Eligible) {
      if ($e -match '\*') { Write-Warning "skipping pattern $e (list the people one by one to clean them up)"; continue }
      $p = Resolve-Principal $e
      foreach ($g in @(Get-Grants $p | Where-Object Expired)) {
        Remove-Grant $p $g.Policy
        Write-Host "removed expired $($g.Policy) from $($g.Principal) (ended $($g.Until.ToString('u')))"
        $removed++
      }
    }
    Write-Host "$removed expired grant(s) removed."
  }

  'Report' {
    $start = [DateTime]::UtcNow.AddDays(-$Days).ToString('yyyy-MM-ddTHH:mm:ssZ')
    Write-Host "Server access, last $Days days (CloudTrail; quarterly review: docs/policies/SEC-20-server-access.md)"
    $rows = foreach ($ev in 'PutUserPolicy', 'PutRolePolicy', 'DeleteUserPolicy', 'DeleteRolePolicy', 'StartSession') {
      $r = Invoke-Aws cloudtrail lookup-events --start-time $start --lookup-attributes "AttributeKey=EventName,AttributeValue=$ev" --max-results 50
      foreach ($e in $r.Events) {
        $d = $e.CloudTrailEvent | ConvertFrom-Json
        $rp = $d.requestParameters
        if ($ev -like '*Policy' -and "$($rp.policyName)" -notlike "$prefix*") { continue }
        if ($ev -eq 'StartSession' -and "$($d.userIdentity.arn)" -notlike "*:assumed-role/$Project-server-jit/*") { continue }
        [pscustomobject]@{
          When   = $e.EventTime
          Event  = $ev
          By     = $d.userIdentity.arn
          For    = if ($rp.userName) { $rp.userName } elseif ($rp.roleName) { $rp.roleName } else { $rp.target }
          Detail = if ($rp.policyName) { $rp.policyName } else { $d.responseElements.sessionId }
        }
      }
    }
    $rows | Sort-Object When | Format-Table -AutoSize
    Write-Host "Current grants:"
    foreach ($e in Get-Eligible) { if ($e -notmatch '\*') { Get-Grants (Resolve-Principal $e) | Format-Table -AutoSize } }
    Write-Host "Recordings: CloudWatch Logs group /$Project/server-sessions (one stream per session id)."
  }

  'Connect' {
    if (-not (Get-Command session-manager-plugin -ErrorAction SilentlyContinue)) {
      throw 'Install the AWS Session Manager plugin first: https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-install-plugin.html'
    }
    if (-not $MfaSerial) {
      if ($me.Arn -notmatch ':user/(?:.*/)?([^/]+)$') { throw 'Pass -MfaSerial (your MFA device ARN).' }
      $mfa = Invoke-Aws iam list-mfa-devices --user-name $Matches[1]
      $MfaSerial = @($mfa.MFADevices)[0].SerialNumber
      if (-not $MfaSerial) { throw 'Your IAM user has no MFA device: SEC-20 access needs one.' }
    }
    $code = Read-Host "MFA code"
    $who = ($me.Arn -split '/')[-1] -replace '[^\w+=,.@-]', ''
    $sessionName = "$who-$Ticket"
    if ($sessionName.Length -gt 64) { $sessionName = $sessionName.Substring($sessionName.Length - 64) }
    $c = Invoke-Aws sts assume-role --role-arn $roleArn --role-session-name $sessionName `
      --tags "Key=ApprovedTicket,Value=$Ticket" --serial-number $MfaSerial --token-code $code `
      --duration-seconds ($Minutes * 60)
    $saved = @{ id = $env:AWS_ACCESS_KEY_ID; key = $env:AWS_SECRET_ACCESS_KEY; tok = $env:AWS_SESSION_TOKEN }
    try {
      $env:AWS_ACCESS_KEY_ID = $c.Credentials.AccessKeyId
      $env:AWS_SECRET_ACCESS_KEY = $c.Credentials.SecretAccessKey
      $env:AWS_SESSION_TOKEN = $c.Credentials.SessionToken
      $inst = Invoke-Aws ec2 describe-instances --filters "Name=tag:Name,Values=$Project-server" 'Name=instance-state-name,Values=running'
      $id = @($inst.Reservations.Instances)[0].InstanceId
      if (-not $id) { throw "no running $Project-server instance" }
      Write-Host "Recorded session on $id for $Ticket (everything typed and shown is kept). Type 'exit' to end."
      & aws ssm start-session --target $id --document-name "$Project-SessionRecorded" --region $Region
    } finally {
      $env:AWS_ACCESS_KEY_ID = $saved.id; $env:AWS_SECRET_ACCESS_KEY = $saved.key; $env:AWS_SESSION_TOKEN = $saved.tok
    }
  }
}
