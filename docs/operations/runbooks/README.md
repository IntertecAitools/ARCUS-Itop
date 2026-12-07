# Operations runbooks (OPS-04)

One place to find the procedure for each routine or emergency operation on
the SaaS platform (AWS) and on deployed installations. Each runbook says who
may run it, what to check first, the steps, how to know it worked, and how to
back out.

| Operation | Runbook | Notes |
|---|---|---|
| Scale up or out | [scale.md](scale.md) | Server size and disk (AWS); replicas and autoscaling (Kubernetes) |
| Failover to the standby region | [../disaster-recovery.md §5](../disaster-recovery.md) | Warm standby; RPO 1 h, RTO 4 h (standard tier) |
| DR invocation | [../disaster-recovery.md §5](../disaster-recovery.md), [../ransomware-recovery.md](../ransomware-recovery.md) | Who decides, the call tree, the steps |
| Restore a backup | [deploy/aws/README.md, "Restoring a backup"](../../../deploy/aws/README.md), [../backup-immutable.md](../backup-immutable.md) | Kubernetes: [docs/deployment/kubernetes.md, "Backups and restore"](../../deployment/kubernetes.md) |
| Certificate renewal | [certificate-renewal.md](certificate-renewal.md) | CloudFront, origin TLS, Kubernetes ingress, deployed sites |
| Key and secret rotation | [key-rotation.md](key-rotation.md) | Session secret, passwords, tokens, signing keys |
| Tenant onboarding | [docs/licensing-go-live.md §1](../../licensing-go-live.md) (licence desk: *create a new customer with its licence*), [docs/product/05-api.md §2.19](../../product/05-api.md) | Branding and domain: [docs/product/02-design.md, "Tenant branding"](../../product/02-design.md) |
| Tenant offboarding | [../contract-end.md](../contract-end.md) | Export, the deletion certificate, what is kept |
| Licence re-issue | [docs/licensing-go-live.md §4–§8](../../licensing-go-live.md) | **Re-issue** on the Licences page |
| Incident handling | [../incident-process.md](../incident-process.md) | Severity, who is called, communication |
| DDoS or traffic flood | [docs/security/ddos-response-plan.md](../../security/ddos-response-plan.md) | WAF modes, escalation to AWS |
| Server access (just in time) | [docs/policies/SEC-20-server-access.md](../../policies/SEC-20-server-access.md) | Approval by a second person, recorded sessions |
| Release, staging, canary, rollback | [../release-pipeline.md](../release-pipeline.md) | |
| Infrastructure drift | [../drift-detection.md](../drift-detection.md) | |

**Before any production change:** announce it on the status page if visitors
could notice ([../maintenance-windows.md](../maintenance-windows.md)), note it
in the change ticket, and keep the change in Terraform or the pipeline: a
change made by hand in the AWS console is reported by the drift check the
next morning.
