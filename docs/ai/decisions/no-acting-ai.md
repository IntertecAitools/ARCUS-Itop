# Decision: no AI acts on records (AI-04)

Date: 2026-12-04. Status: accepted.

## Context

AI-04 asks for a per-tenant approval framework for AI actions: before an AI
feature changes anything, a person approves it, with per-tenant rules.

## Decision

The product has no AI that acts. AI features only **draft** (today: the
root-cause analysis draft on problems). A person reads the draft, edits it,
and saves it with their own rights; the save is an ordinary user action,
audited as such. Because nothing is executed on the AI's say-so, there is
nothing for an approval framework to approve — the person saving the draft
*is* the approval, every time.

## How it is enforced

A design decision alone can drift, so code enforces it:

- All AI work runs inside `runAiReadOnly` (`backend/src/core/request-context.ts`).
- While it is bound, the tenant-scoped engine client
  (`backend/src/platform/tenancy/scoped-client.ts`) refuses every verb that
  is not a read, and every script except a read-only export, with
  "An AI feature tried to change a record. AI only drafts; a person saves."
- The model is given no tools (the AI audit entry records `tools: []`).
- Tests (`backend/test/ai-security.test.ts`, the prompt-injection evaluation
  set) check that a write attempted as AI work is refused and that injected
  instructions cannot make the draft call tools.

## When this changes

Any feature that lets AI change a record, send a message or call a tool
must first replace this decision with an approval framework: per-tenant
policy of which actions need approval, an approval queue, the approver
recorded in the audit trail, and a kill switch per tenant. Removing the
guard above without that is not allowed.
