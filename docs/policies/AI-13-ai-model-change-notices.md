# AI model change notices (AI-13)

> **Status: DRAFT**, owner Product, approvers Product and Security lead.
> Audience: customers. Code: `backend/src/platform/ai-notices/`. Linked
> to the AI evaluation method (AI-09, `docs/ai/evaluation.md`, PR #93,
> not merged yet) and the AI data statement (AI-08).

## The commitment

When the AI model behind a feature of the service desk changes (today:
the draft root-cause analysis), customers are told **at least 30 days
before** the new model answers, and can see **how it was evaluated**.

- **Notice**: an in-product notice for every tenant's administrators
  (`GET /api/ai/model-notices`), and an email to the contacts the
  customer gave us for service notices.
- **What the notice says**: the feature, the old and new model, why, the
  date it takes effect, and the evaluation's headline scores (accuracy on
  our test sets, the date it was run).
- **Only models that passed** our evaluation bar (AI-09) are announced.
- **Emergencies**: when a provider withdraws a model, or for a security
  fix, the notice may be shorter. The reason is recorded and shown.
- **Records**: every change keeps its full evaluation results file, for
  audit, for as long as the service runs.
- **No silent switch**: the running model is compared with the register
  at every check. A model that differs from what was announced, or runs
  before its date, shows as **out of policy** to the operator.

A customer that does not want the new model may switch the AI feature off
for its tenant before the date (AI features are optional).

## How the operator announces a change

1. Run the evaluation (AI-09) on the candidate model. It writes a results
   file in `backend/eval/results/`.
2. If it meets the bar, announce: `POST /api/platform/ai-model-changes`
   with the feature, old and new model, a reason customers will read, the
   date (30 days or more ahead), the results file and `passed: true`, and
   the contacts to email.
3. On the date, set the new model (`RCA_AI_MODEL`) and deploy. Not before:
   the check flags it.
4. A change may be withdrawn before its date
   (`POST /api/platform/ai-model-changes/:id/withdraw`); after it, announce
   a change back instead.

`AI_MODEL_NOTICE_DAYS` sets the minimum notice (30 by default). The
`ai_model_notices` flag (on by default) shows notices to a tenant.

## Tested

`backend/test/ai-notices.test.ts`: summary of a results file, the 30-day
rule and emergency path, refusal of a failed evaluation, results kept,
customer view without raw results, the out-of-policy check, withdrawal,
and the routes' permissions. **Not tested**: real email delivery.
