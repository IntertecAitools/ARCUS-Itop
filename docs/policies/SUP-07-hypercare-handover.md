# SUP-07: Hypercare (4 weeks) and handover to support

**Status: DRAFT — needs approval by the Support lead and the Delivery
(implementation) lead.** Product to confirm whether hypercare is included in
onboarding or sold separately (LIC-16 `ARC-SVC-HYP`).

*Customer-facing (sections 1–5); section 6 is an internal checklist.*
Version 0.1, 2026-12-03.

---

## 1. What hypercare is

Hypercare is the **4 weeks right after go-live**, when the implementation team
stays closely involved. They fix early problems fast, adjust the configuration
while users learn the system, and then hand the customer over to normal
support (SUP-01) with everything documented.

| | Hypercare (weeks 1–4) | Normal support (from week 5) |
|---|---|---|
| Who answers | The implementation team (delivery lead plus consultant), with the support team shadowing | The support team |
| Hours | Business hours plus **on-call for S1** during week 1 | Per the support tier |
| Response to S1 / S2 | 30 minutes / 2 hours | Per SUP-01 §4 |
| Configuration changes | Small adjustments included (forms, categories, SLAs, notifications, roles) up to [x] hours | Professional services, or done by the customer's admin |
| Meetings | Daily stand-up in week 1; twice weekly in weeks 2–4 | Quarterly review (Premium) |

## 2. Entry criteria (start of hypercare = go-live)

Hypercare starts only when all of these are true:
- [ ] The production licence is installed and its edition and limits are
      correct; the EULA or Terms are accepted in the product
- [ ] Users, organisations and teams are loaded; staff can sign in (with
      SSO and MFA if used)
- [ ] Email notifications and, if used, email-to-ticket work end to end
- [ ] Service catalogue, request forms, SLAs and approval rules are
      configured and signed off by the customer
- [ ] Data migration is complete and the customer has checked samples
- [ ] Backup is running and one restore has been tested (deployed: by the
      customer, with our runbook)
- [ ] The customer's administrators are trained; end-user guides are
      published
- [ ] A support contract is in place, and the customer knows the named
      contacts and how to raise a ticket
- [ ] The go-live decision is recorded, with both sponsors' names

## 3. Week by week

| Week | Focus | Exit check for the week |
|---|---|---|
| **1: Stabilise** | Daily stand-up; triage every issue raised; on-call for S1; watch sign-in failures, email intake, SLA timers and error logs every day | No open S1; S2s have workarounds |
| **2: Adjust** | Tune forms, categories, assignment rules and notifications from real usage; top-up training for agents | Configuration change list agreed and mostly done |
| **3: Transfer** | The support team leads ticket handling, with implementation shadowing; the knowledge transfer session (§4); customer admins practise the routine tasks | Support team has handled tickets alone for 3 days |
| **4: Hand over** | Close or transfer every open item; handover meeting; customer sign-off | Exit criteria (§5) met |

Hypercare may be **extended by up to 2 weeks** (once) if the exit criteria are
not met because of an Intertec issue. A delay caused by the customer is
handled as a change request.

## 4. Handover pack

Delivered to the support team **and** the customer's administrators in week 3,
and kept in the customer's record in Intertec's service desk:

1. **Solution summary**: edition, deployment, installation or tenant id,
   licence id and order reference, integrations (SSO, mail, imports and
   synchronisation), AI on or off.
2. **Configuration record**: service catalogue, request forms, SLAs and
   working hours, approval rules, teams and dispatch rules, notification
   rules, custom fields. Exported where the product allows.
3. **Contacts**: customer sponsor, administrators, named support contacts and
   escalation path (both sides).
4. **Known issues and workarounds**, and open change requests with owners.
5. **Runbooks** (deployed): upgrade, backup and restore, licence renewal,
   certificate renewal, log locations.
6. **Data protection**: the DPA in force, hosting region, sub-processors,
   who at the customer handles data-subject requests. Intertec's support
   access removed or reduced to the support DPA's terms.
7. **Hypercare report**: tickets raised by severity, response times, changes
   made, adoption figures (active agents, tickets per week, portal use).

## 5. Exit criteria (end of hypercare)

- [ ] No open S1 or S2 issues caused by the implementation
- [ ] Every S3/S4 issue is either closed or transferred to support with an
      owner and a date
- [ ] Handover pack delivered and walked through in the handover meeting
- [ ] The support team has handled the customer's tickets alone for at least
      one week
- [ ] Implementation-team access is removed; any remaining Intertec access is
      named, limited, and covered by the support DPA
- [ ] The customer signs the **hypercare acceptance** (below), or 5 business
      days pass after the handover meeting without written objection listing
      unmet exit criteria

**Hypercare acceptance**
> [Customer] confirms that hypercare for Arcus [order reference] has ended
> on [date], that the handover pack has been received, and that support
> continues under the [Standard / Premium] support policy.
> Signed: ____ (Customer sponsor)  ____ (Intertec delivery lead)

## 6. Internal checklist (Intertec)

- [ ] Customer record created in our service desk: organisation, contacts,
      contract and support tier, SLA
- [ ] Handover pack attached to the customer record
- [ ] Support team briefed in a 1-hour knowledge transfer session (recorded)
- [ ] Monitoring and alerting for this tenant or installation in place
      (SaaS: covered by platform monitoring)
- [ ] Licence expiry date in the renewal calendar (Finance and account
      manager)
- [ ] Hypercare report filed; lessons learned added to the delivery playbook
- [ ] Temporary accounts, VPNs and credentials used during implementation
      removed or rotated
