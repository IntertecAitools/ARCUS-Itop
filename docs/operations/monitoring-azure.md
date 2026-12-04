# Monitoring for IRAOPS (Azure): what it would need

> **Status: NOT BUILT** — notes for readiness items BKP-06, HA-13, OPS-02 and
> OPS-07 on the second installation. The AWS (Intertec) version is in
> `deploy/aws/terraform/monitoring.tf`, described in `deploy/aws/README.md`,
> "Monitoring and alerts".

What IRAOPS has today (`deploy/azure/terraform`): one VM, a Front Door
profile, a backup storage account, a Recovery Services vault with daily VM
backups, one action group (`azurerm_monitor_action_group.notify`, email) and
one alert (the VM's availability).

| Item | AWS (built) | Azure equivalent (to build) | Rough cost / month |
|---|---|---|---|
| **HA-13** CPU | EC2 `CPUUtilization` alarms 70 / 85 % | `azurerm_monitor_metric_alert` on the VM's `Percentage CPU` (platform metric, free to read) | 2 alerts ≈ USD 0.20 |
| **HA-13** memory, disk | `arcus-metrics` job → CloudWatch | the same job sending to **Azure Monitor custom metrics** (REST, with the VM's managed identity and the *Monitoring Metrics Publisher* role), or the VM's `Available Memory Bytes` platform metric + the Azure Monitor Agent for disk | ≈ USD 1–2 |
| **HA-13** MySQL connections | same job | same job, custom metric | included above |
| **BKP-06** backup missed / failed | `arcus-backup-check` → CloudWatch alarms | same job → custom metrics → metric alerts; plus the vault's built-in **Azure Backup alerts** for the VM backups (free) routed to the action group | ≈ USD 0.50 |
| **BKP-06** daily report | Lambda reading S3 | an **Azure Function** (consumption plan) or a **Logic App** listing the `daily` container and the vault's jobs, emailing the action group's addresses | < USD 1 |
| **OPS-02** synthetic checks | Lambda every 5 min | **Application Insights standard availability test** (page, every 5 min, from 2–3 regions; the sign-in flow needs a small Function like the Lambda, sharing `deploy/aws/ops-checks/checks.mjs`) | ≈ USD 5–8 (standard tests are billed per run) |
| **OPS-07** certificates | ACM `DaysToExpiry` alarms (with a domain) | Front Door **managed certificates renew themselves**; with a custom domain on Front Door, a Key Vault certificate needs a Key Vault *near expiry* event → action group | ≈ free |
| **HA-10** internal SLOs | `arcus-slo` job → `Arcus/SLO`, dashboard + two burn alarms (`slo.tf`) | the same job → custom metrics; an Azure Monitor **workbook** for the dashboard; two metric alerts | ≈ USD 2–3 |

Total roughly **USD 7–12 a month**. The server scripts in
`deploy/aws/server/monitoring/` are written so the readings are separate
from the sending (`--print`); an Azure sender is a small change. The
release agent on the IRAOPS VM (`deploy/azure/server/deploy.sh`) would
install them the way the AWS deploy does.

Before building: decide whether IRAOPS is the demo environment for now
(then lighter monitoring is enough) or a production
(`docs/operations/environments.md`, section 4).
