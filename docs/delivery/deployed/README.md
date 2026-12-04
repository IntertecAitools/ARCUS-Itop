# Deployed (on-premises) delivery pack

What we send, agree and sign with a customer who runs Arcus Service Desk in
their own data centre or their own cloud account ("deployed"), and what we
sell them on top: managed operations, disaster recovery, an on-premises AI
server.

**Every document here is a DRAFT.** None may go to a customer until its
owner has approved it. Prices are placeholders (`TBD`) for Finance; legal
texts are outlines for Legal and are not legal advice.

**Naming rule.** Customer-facing documents name the product **Arcus Service
Desk** and call the component underneath "the service-management engine"
(or "the engine"). They never name the upstream product.

Facts about how the software installs and runs were read from the repository
on 2026-12-04 (`main` at `4cf86b5a`): `docs/deployment.md`,
`docs/performance-targets.md`, `docs/product/03-architecture.md`,
`backend/src/config/env.ts`. Each document says where a statement comes from
when it matters.

| ID | Document | Audience | Approver(s) |
|---|---|---|---|
| DEP-01 / DEP-02 | [Infrastructure readiness checklist and sign-off](DEP-01-02-infrastructure-readiness.md) | Customer | Delivery lead, Cloud Operations lead |
| DEP-03 / DEP-04 | [Managed operations: scope and pricing model](DEP-03-04-managed-operations.md) | Customer (§1–3), Internal (§4–5) | Operations lead, Finance, Product |
| DEP-05 / DPP-12 | [Remote access agreement and test checklist](DEP-05-remote-access.md) | Customer | Security lead, Legal, Data Protection Officer |
| DEP-06 | [Monthly customer health report template](DEP-06-health-report-template.md) | Customer | Operations lead |
| DEP-08 | [Disaster recovery options and pricing worksheet](DEP-08-dr-options-worksheet.md) | Customer (§1–3), Internal (§4) | Cloud Operations lead, Finance |
| DEP-09 | [Operational acceptance at go-live](DEP-09-operational-acceptance.md) | Customer | Delivery lead, Support lead |
| DEP-10 | [On-premises AI (LLM) server sizing guide](DEP-10-onprem-llm-sizing.md) | Customer, with internal notes | Product, Engineering lead |
| PAT-09 / PAT-11 | [Patching procedure and OS patching responsibility matrix](PAT-09-11-patching.md) | Customer | Security lead, Operations lead |
| LEG-07 | [Source-code escrow option (outline)](LEG-07-source-code-escrow.md) | Internal, for Legal | Legal, Product, Finance |

The partner pack (reseller agreement, partner support model) is in
[`docs/partners/`](../../partners/README.md).

## How the pack is used in a deal

| When | Document | Outcome |
|---|---|---|
| Proposal | DEP-03/04, DEP-08, DEP-10, LEG-07 | Customer chooses managed operations (or not), a DR option, an AI option, and escrow (or not) |
| Contract signature | DEP-01/02 | Checklist sent the same day; customer signs it off before installation starts |
| Before installation | DEP-05 | Remote access agreed, set up and tested |
| Go-live | DEP-09 (with IMP-06 cutover runbook) | Operational acceptance signed |
| Every month | DEP-06 | Health report (managed operations customers) |
| Every release | PAT-09/11 | Patching through the customer's change process |

## Findings that need a decision

These are facts about the product today that the pack has to work around.
Each is repeated in the document it affects.

1. **One application server only.** The platform runs on one host with
   Docker Compose. Running two application servers behind a load balancer is
   not supported yet (rate limits are in memory; the mail-intake and
   auto-close jobs would run twice: `docs/product/03-architecture.md`,
   "Horizontal scaling"). The Large tier in `docs/performance-targets.md`
   assumes two application servers, so the Large tier and any "active-active"
   DR option cannot be sold until that work is done.
2. **Kubernetes is not a supported install yet.** A Helm chart is being built
   in a separate stream. Until it is released, DEP-01 asks for virtual
   machines and lists Kubernetes as "after the Helm release".
3. **There is no offline release bundle.** The build pipeline pushes images
   to Intertec's registry and a release bundle (compose file and scripts) to
   S3 (`docs/product/08-setup.md`, "Build"). A customer with no internet
   access needs a signed bundle with the images saved as files. PAT-09 §4
   describes it; the pipeline step to make it is still to build.
4. **AI drafting cannot use an on-premises model yet.** The AI setting
   accepts only the Anthropic API or Amazon Bedrock
   (`RCA_AI_PROVIDER` in `backend/src/config/env.ts`). DEP-10 sizes the
   hardware, but a provider for a local, OpenAI-compatible model server must
   be built before it can be sold.
5. **Sizes above Small are not load-tested yet.** The Small/Medium/Large
   server sizes come from `docs/performance-targets.md`, whose load tests are
   defined but not all run. DEP-01 marks the sizes as "subject to the
   performance test results".
