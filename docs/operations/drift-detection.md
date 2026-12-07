# Infrastructure drift detection (ARC-08)

Production on AWS is built from Terraform (`deploy/aws/terraform`). A change
made by hand in the AWS console makes the real infrastructure differ from the
code ("drift"): the next `terraform apply` would undo it, or fail. The drift
check finds such changes the next working morning.

## What runs

`.github/workflows/drift.yml`, Monday to Friday at 03:30 UTC (07:30 GST), and
on demand (*Actions → Terraform drift → Run workflow*):

1. Signs in to AWS with GitHub's OIDC token as the role
   `<project>-terraform-drift` (`deploy/aws/terraform/drift.tf`). No AWS keys
   are stored in GitHub.
2. Loads production's `terraform.tfvars` from the encrypted SSM parameter
   `/arcus-servicedesk/terraform/tfvars` (the file is not in Git).
3. Runs `terraform plan -detailed-exitcode -lock=false` (it never takes the
   state lock and never applies).
4. Result: **no drift** (exit 0, the run is green), **drift** (exit 2, the run
   fails: GitHub e-mails the repository's watchers; the plan's changes are in
   the run summary and the `terraform-drift-<run id>` artifact), or **the plan failed**.

The role can read everything (AWS `ReadOnlyAccess`), read the state bucket,
and decrypt settings through SSM. An explicit deny blocks writes to S3, IAM,
EC2, SSM and session starts, so the job cannot change production even if the
workflow were altered.

## Turning it on (once)

1. In your `terraform.tfvars`: `drift_check_enabled = true`. If the account
   already has a GitHub OIDC provider (shared account: check *IAM → Identity
   providers* for `token.actions.githubusercontent.com`), also set
   `github_oidc_provider_arn` to its ARN: an account can have only one per issuer.
2. `terraform plan`: expect the role, its two policies and (if no provider
   existed) the provider. Review, then `terraform apply`.
3. Save the values the check needs: `.\deploy\aws\scripts\save-tfvars.ps1`.
4. Repository *Settings → Secrets and variables → Actions → Variables*:
   `TF_DRIFT_ROLE_ARN` = the `drift_role_arn` output.
5. Run the workflow by hand once; it should report **no drift**.

Until step 4 the workflow only notes that it is not configured, and succeeds.

## Every apply

After every `terraform apply` that changed `terraform.tfvars`, run
`save-tfvars.ps1` again (or `save-tfvars.ps1 -Check` to see whether it is
needed). Otherwise the next morning's check reports the difference as drift.

## When drift is found

1. Open the failed run: the summary lists each resource and attribute.
2. Find out who changed it and why (CloudTrail, *Event history*, filtered by
   the resource).
3. Either **keep it**: write the change into Terraform, plan (it should now
   show no change), commit; or **undo it**: `terraform apply` puts back what
   the code says (review the plan first).
4. Note the decision in the change ticket. A drift that nobody can explain is
   a security event: [incident-process.md](incident-process.md).

## Limits

- Only what Terraform manages is checked. Application settings in SSM
  (`set-setting.ps1`) and resources other teams own in the shared account are
  outside it.
- Non-production stacks (`nonprod_enabled`) are in the same state and checked too.
