# SUP-01: Support policy

**Status: DRAFT — needs approval by the Support lead and Product (Legal to
review before it is referenced in contracts).** Hours, targets and channels
are proposals to be confirmed against actual staffing.

*Customer-facing once approved.* Version 0.1, 2026-12-03.

---

## 1. What support covers

Support helps your named administrators and agents with:
* faults in the Arcus service or software (something does not work as
  documented);
* questions about how to use and configure Arcus;
* restoring service after an incident;
* for deployed installations, installing, upgrading and troubleshooting the
  software on supported platforms.

**Not covered** (available as paid professional services): custom
development; data migration and bulk clean-up; configuration work done for
you; training beyond the documentation; problems caused by your own
infrastructure, network or identity provider; and unsupported versions or
modified installations.

## 2. Tiers

| | **Standard** | **Premium** |
|---|---|---|
| Included with | Essentials and Professional | **Enterprise** (included); add-on `ARC-AO-PSUP` for Essentials and Professional |
| Support hours | Sunday–Thursday, 08:00–18:00 Gulf Standard Time (GST), excluding UAE public holidays *[confirm the working week: Mon–Fri is also common]* | **24×7 for Severity 1**; business hours as Standard, extended to 08:00–20:00 GST, for other severities |
| Channels | Support portal, email | Support portal, email, **phone hotline for Severity 1** |
| Named support contacts (who may raise tickets) | 3 | 8 |
| Customer success / service review | — | Quarterly review meeting |
| Named technical account manager | — | Yes |
| Languages | English, Arabic | English, Arabic |

The support portal is Intertec's own Arcus service desk. *[Support lead: give
the URL and email address.]*

## 3. Severity levels

You set the severity when you raise a ticket. Intertec may change it, with a
reason, if the impact is different.

| Severity | Definition | Examples |
|---|---|---|
| **S1 Critical** | The service is down, or a core function is unusable for all or most users, with no workaround; or there is a security incident | Nobody can sign in; tickets cannot be created; data appears to be exposed |
| **S2 High** | A core function is seriously degraded or unusable for a group of users; a workaround may exist but is hard | Email-to-ticket stopped; SLA timers wrong; SSO failing for one department |
| **S3 Medium** | A non-core function is not working, or a core function has a problem with a reasonable workaround | A report shows wrong totals; an export fails for one class |
| **S4 Low** | A question, a minor cosmetic issue, or a feature request | How do I set up a request form? A label is misaligned |

## 4. Response targets

The time from when Intertec receives the ticket (in support hours, unless 24×7
applies) to the **first response by a support engineer** (not an automatic
acknowledgement), and then the update interval.

| Severity | Standard: first response | Standard: updates | Premium: first response | Premium: updates |
|---|---|---|---|---|
| S1 | 2 business hours | every 4 business hours | **30 minutes, 24×7** | every hour, 24×7 |
| S2 | 4 business hours | daily | 2 hours (extended hours) | every 4 hours |
| S3 | 1 business day | every 3 business days | 4 business hours | every 2 business days |
| S4 | 2 business days | as needed | 1 business day | as needed |

These are response targets, not resolution times. For S1 and S2, Intertec
works on the issue continuously within the applicable hours until it is
resolved or a workaround is in place.

**S1 tickets must be raised by phone (Premium) or through the portal marked
S1, not by email only.** An email-only S1 starts the clock when an engineer
picks it up.

## 5. Your responsibilities

* Raise tickets through the named contacts, with enough detail to reproduce:
  steps, time, user, error message and screenshots.
* Be available to work with Intertec, especially on S1 and S2. If you are not
  available, Intertec may lower the severity.
* For deployed installations: give remote access when needed (under the
  support DPA), keep a supported version, and keep backups.

## 6. Escalation

| Level | Who | When |
|---|---|---|
| 1 | Support engineer (ticket owner) | Normal handling |
| 2 | Support team lead | Target missed, or you are not satisfied with progress |
| 3 | Support lead / head of operations | S1 not restored within 4 hours, or level 2 unresolved |
| 4 | Account executive / management | Repeated problems or a commercial dispute |

Ask for escalation in the ticket or by phone. *[Support lead: escalation
contacts.]*

## 7. Supported versions (deployed)

Intertec supports the current release and the previous [two] minor releases.
Security fixes follow the patch targets in the Service Commitments Schedule
(LEG-05 §3.2). Customers on older versions must upgrade before Intertec
investigates a fault, unless the fault blocks the upgrade.

## 8. Measuring and reporting

Intertec measures its response times against §4 every month. Premium customers
receive the figures in their quarterly review. Standard customers can ask for
them.
