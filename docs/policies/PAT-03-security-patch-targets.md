# PAT-03: Security patch targets

**Status: DRAFT — needs approval by the Security lead (Product to confirm the
customer-facing summary in §6).**

*Internal; §6 is the customer-facing summary.* Version 0.1, 2026-12-03. Builds
on the scanning already in place (`security/README.md`: SEC-02, SEC-03,
SEC-04).

---

## 1. Scope

Every component Intertec ships or runs for Arcus:
* our code (frontend, BFF, engine extensions);
* third-party libraries (npm, composer);
* the ITSM engine;
* container base images and their OS packages (Node/Alpine, nginx/Alpine,
  PHP/Debian, MySQL);
* the hosting infrastructure Intertec operates (AWS and Azure resources, VM
  operating systems).

## 2. Severity

Severity is the **CVSS v3.1/v4.0 base score** from the advisory (NVD, GitHub
Advisory, vendor), adjusted by the Security lead for how Arcus actually uses
the component:

| Severity | CVSS | Raise one level if | Lower one level if |
|---|---|---|---|
| **Critical** | 9.0–10.0 | Listed in CISA KEV or exploited in the wild | The code path is unreachable in Arcus (record the reason) |
| **High** | 7.0–8.9 | Reachable without authentication from the internet | Requires an admin account, or a component not exposed |
| **Medium** | 4.0–6.9 | — | — |
| **Low** | 0.1–3.9 | — | — |

## 3. Targets

The clock starts at **disclosure**: the earliest of a public advisory, a
vendor notice, our scanner reporting it, or a private report to Intertec.

| Severity | SaaS and Intertec-operated: fix deployed to production | Deployed customers: fixed release published, and customers told |
|---|---|---|
| **Critical, actively exploited** | **72 hours** (mitigation such as a WAF rule or turning a feature off within **24 hours** if a fix is not ready) | **72 hours** (advisory with the mitigation within 24 hours) |
| **Critical** | **7 days** | **7 days** |
| **High** | **30 days** | **30 days** |
| **Medium** | **90 days** | Next scheduled release, at most **90 days** |
| **Low** | **180 days**, or the next release that touches the component | Next scheduled release |

"Fix" means a patched version, a configuration change that removes the
exposure, or removing the component. A **mitigation** (for example turning a
feature off) stops the clock only when the Security lead records that it fully
removes the risk. Otherwise the clock keeps running.

**Upstream has no fix yet:** record it, apply mitigations, and track it daily
(Critical) or weekly (High). The target restarts on the day the upstream fix
is released, minus the days already used.

## 4. Process: disclosure to fix

| Step | What | Who | Record |
|---|---|---|---|
| 1. Intake | Sources: the build's scans (every PR and push to `main`, and every AWS build); a **monthly scheduled rebuild and rescan** of the three images from fresh base-image packages (`.github/workflows/image-rebuild.yml`, 2nd of each month, records kept 400 days; PAT-04); a weekly rescan of the images in production *[still to add]*; vendor advisories (engine upstream, Node, PHP, nginx, MySQL, AWS and Azure bulletins); `security@` mailbox for researchers | On-call engineer | Issue in the security tracker, label `vuln`, with CVE, component, version, CVSS, source and **disclosure date** |
| 2. Triage (Critical within 24 h; High within 3 working days) | Confirm it applies; set the Arcus severity (§2); assign an owner; set the **due date** from §3 | Security lead | Severity, due date, owner |
| 3. Fix | Upgrade, patch or mitigate; normal PR with tests; the pipeline's scans must pass | Engineering | PR linked to the issue |
| 4. Release | SaaS: pipeline release with approval (`deploy/aws/README.md`). IRAOPS: approval "ReleaseToIRAOPS". Deployed customers: release notes with a security section | Cloud Operations | Release tag, date deployed |
| 5. Notify | Deployed customers: security advisory for Critical and High. SaaS customers: only if their data may have been exposed (then DPP-13 applies) | Support lead | Advisory sent, date |
| 6. Close | Verify the fix in production (rescan), close the issue | Security lead | **Time to fix = closed minus disclosure** |

**Accepting a risk instead of fixing** follows `security/README.md`
("Accepting a risk"). It needs the product owner's approval and an expiry: at
most 30 days for a vulnerable library. An acceptance past the §3 target needs
the Security lead's written approval.

## 5. Measuring it

Monthly report from the tracker: open vulnerabilities by severity and age; the
percentage fixed within target (goal: **95% within target**, **100% for
Critical**); and the list of breaches with reasons. Reviewed in the monthly
operations review.

## 6. Customer-facing summary (for LEG-05 and the website)

> Intertec monitors the software in Arcus for security vulnerabilities
> continuously and fixes them within these target times from public
> disclosure: **critical, 7 days** (72 hours if actively exploited);
> **high, 30 days**; **medium, 90 days**; **low, 180 days**. For customers
> who run Arcus themselves, we publish a fixed release and a security advisory
> within the same times.

## 7. Known issues to close before approval

1. **The engine is built from an upstream development branch** (`3.4.0-dev`,
   `iTop/core/config.class.inc.php`; `security/README.md` says it moved to
   upstream develop of 2026-11-19). Upstream's security fixes are released
   for supported versions. Confirm how we will receive and apply them. The
   preferred approach is to move to a released engine version.
2. **No scheduled rescan of running images.** A vulnerability disclosed after
   the last build is found only at the next code change. Add a weekly
   scheduled scan of the production image tags.
3. **No `security@` address or vulnerability disclosure page** (a
   `security.txt`). Add both.
4. Infrastructure findings accepted until 2027-02-23 (no WAF, unrestricted
   outbound traffic, and so on: `security/README.md`) must be tracked against
   these targets.
