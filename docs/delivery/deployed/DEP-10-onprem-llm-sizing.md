# DEP-10: On-premises AI (LLM) server sizing guide

**Status: DRAFT — needs approval by Product and the Engineering lead.**
**Not sellable yet:** Arcus cannot use an on-premises model until the product
change in §5 is built and the quality test in §6 has passed. Hardware figures
are planning estimates from public specifications, not measurements on Arcus.
Model names are examples at the time of writing and must be re-checked
before each proposal. Prices are placeholders.

*Customer-facing (§1–4) once approved; §5–7 are internal.* Version 0.1,
2026-12-04.

---

## 1. Why an on-premises AI server

Arcus Service Desk's AI drafting sends ticket text to a large language model
(LLM) and shows the user a draft to review (AI data statement, AI-08). By
default that model is a cloud AI service. Customers whose policy forbids
sending ticket text outside their network can run the model on their own
GPU server instead. Nothing then leaves their data centre.

**The trade-off:** open-weight models that run on one server write drafts
that are good but generally less thorough than the largest cloud models, and
the customer buys and runs GPU hardware. The quality test in §6 is run on the
customer's own sample before they commit.

## 2. What the AI workload is

Today Arcus has one AI feature: **"Draft with AI"** on a problem record,
pressed by a problem manager. One press is one request:

| | Typical | Upper bound |
|---|---|---|
| Text sent (the problem, its linked incidents, changes and CIs, shortened) | 5,000–15,000 tokens | about 30,000 tokens |
| Text written back (a structured draft) | 1,000–3,000 tokens | 16,000 tokens (the limit Arcus sets) |
| Drafts at the same moment | 1–2 | as many problem managers as press at once |

So the load is **low volume, long prompts, and a person waiting for the
answer.** What decides the hardware is mostly **memory** (to hold the model
and a long prompt) and **speed per request** (so the person is not waiting
minutes), not throughput. The licence's monthly AI allowance (LIC-16 §3) is a
cap, not an expected load.

**Speed matters because of time limits.** The application waits up to
180 seconds for the model, and the bundled web server up to 120 seconds
(`frontend/nginx/default.conf.template`). A model writing 3,000 tokens at
30 tokens per second needs 100 seconds. The tiers below aim for **at least
40 tokens per second per request** at the expected concurrency.

Future AI features (summaries, reply suggestions, classification) would add
shorter, more frequent requests. The Medium and Large tiers have headroom for
that; the Small tier does not.

## 3. Hardware tiers

One GPU server per tier, plus the usual Arcus servers (DEP-01). The AI server
is separate from the application server.

| | **AI-S (pilot / Small)** | **AI-M (Medium)** | **AI-L (Large)** |
|---|---|---|---|
| Arcus tier | Small, or a pilot of any tier | Medium | Large, or several Arcus installations sharing one AI server |
| Concurrent drafts (design) | 2 | 4 | 8–16 |
| GPU memory (total) | 48 GB | 96–160 GB | 320–640 GB |
| GPU options *(examples)* | 1 × NVIDIA L40S 48 GB; or 1 × RTX PRO 6000 Blackwell 96 GB (more headroom) | 2 × L40S 48 GB; or 1 × RTX PRO 6000 Blackwell 96 GB; or 1 × H100 80 GB / 2 × H100; or 1 × H200 141 GB | 4 × H100 80 GB (NVLink); or 4 × H200 141 GB; or equivalent AMD Instinct (MI300X class) with a supported serving stack |
| Model class it can run well | 20–32 billion parameters, 8-bit; or a mixture-of-experts model of similar active size | up to 70 billion parameters at 8-bit; or about 120 billion mixture-of-experts at 4-bit | 70 billion parameters at full speed with many requests; or 200+ billion mixture-of-experts |
| Example open-weight models *(re-check before each proposal)* | Qwen3-32B; gpt-oss-20b; Mistral Small 24B | Llama 3.3 70B; Qwen3-32B with headroom; gpt-oss-120b | Qwen3-235B-A22B; Llama 3.3 70B at higher concurrency; gpt-oss-120b at high concurrency |
| CPU / RAM / disk | 16 cores, 128 GB, 1 TB NVMe | 32 cores, 256 GB, 2 TB NVMe | 64 cores, 512 GB–1 TB, 4 TB NVMe |
| Power (GPU server, typical peak) | about 0.8–1 kW | about 1.5–2 kW | about 5–10 kW (data-centre rack power and cooling to confirm) |
| Network to the Arcus server | 1 Gbit/s, same data centre | 10 Gbit/s | 10 Gbit/s |
| Redundancy | None (AI drafting is optional: if the AI server is down, Arcus works, the AI button reports an error) | Optional second server | Recommended: two servers, or N+1 GPUs |

Memory rule of thumb used above: the model's weights take about 1 GB per
billion parameters at 8-bit (0.5 GB at 4-bit), plus 20–40 % for the working
memory of long prompts (the KV cache) at the concurrency shown.

**Arabic.** If users write tickets in Arabic, choose a model with strong
Arabic in the quality test (§6). Larger models are usually noticeably better
in Arabic.

### Software on the AI server

* A supported Linux (as DEP-01 A3), the GPU vendor's driver and container
  toolkit.
* A model server with an **OpenAI-compatible API** and **JSON-schema
  (structured) output**: for example vLLM or SGLang (open source), or a
  vendor's packaged inference server.
* The model weights, delivered as files (they are tens to hundreds of GB);
  for sites without internet access, in the offline bundle (PAT-09 §4).
* TLS on the API, and an API key, so only the Arcus server can call it.

## 4. Who does what

| Task | Customer | Intertec |
|---|---|---|
| Buy, rack, power and cool the GPU server | ✓ | sizing advice |
| OS, GPU driver, firmware patching | ✓ (or Intertec under PAT-11 model B) | |
| Install the model server and the model | | ✓ (set-up service) |
| Quality test on the customer's sample (§6) | provides the sample, judges the results | ✓ runs it |
| Connect Arcus to it, test, document | | ✓ |
| Model upgrades (new model versions) | approves | ✓ tests and installs (managed operations add-on `ARC-MO-AI`) |

**Prices (placeholders):** AI server set-up `ARC-SVC-AI-SET` TBD (about
`<3–5>` days); quality test `ARC-SVC-AI-EVAL` TBD (about `<2>` days);
operations `ARC-MO-AI` TBD per month (DEP-03 §4.3). Hardware is bought by the
customer from their own supplier. *[Finance: do we also want to resell
hardware? Not assumed here.]*

---

## 5. Internal: the product change needed first

Arcus's AI setting accepts only `anthropic` (the Claude API) or `bedrock`
(Amazon Bedrock): `RCA_AI_PROVIDER` in `backend/src/config/env.ts`; the model
calls in `backend/src/modules/problems/rca-ai.ts`. To sell this guide:

1. **A third provider**, for example `RCA_AI_PROVIDER=openai-compatible` with
   `RCA_AI_BASE_URL`, `RCA_AI_API_KEY`, `RCA_AI_MODEL`, implementing the
   existing `RcaModel` interface. The current calls use adaptive thinking and
   a JSON schema for the answer (`output_config.format`); the new provider
   must use the model server's structured-output option instead, and drop
   thinking or map it to the model's own reasoning switch.
2. **Timeouts:** keep the draft inside 120 seconds on the bundled web server,
   or raise the web server's limit for the AI route only; the customer's
   load balancer must allow 180 seconds (DEP-01 C3).
3. **Data statement:** AI-08 must get a "your own AI server" column: nothing
   leaves the customer's network; redaction still applies.
4. **Model licences:** each model's licence must allow commercial use by the
   customer (for example some community licences have conditions; Apache-2.0
   models have none). Legal to check the models listed in §3 before naming
   them in a proposal.

## 6. Internal: quality test before a customer commits

1. Take 20–30 of the customer's closed problems with their linked incidents
   (in the customer's environment; nothing leaves it).
2. Generate drafts with the candidate model on a rented or loaned GPU of the
   tier proposed, and with the default cloud model for comparison where the
   customer allows it.
3. The customer's problem managers rate each draft blind (useful / partly /
   not useful). Record the time per draft.
4. Proceed if at least 70 % are rated useful or partly useful and the time per
   draft is under 90 seconds. *[Product to confirm the bar.]*

## 7. Internal: open questions

1. Will Intertec certify a short list of models (and test each release
   against them), or support "any OpenAI-compatible model" on a best-effort
   basis? Recommendation: a short certified list.
2. Should one AI server serve several customers' installations (a partner's
   hosted offer)? Then tenant separation and logging on the model server
   matter.
3. GPU prices move fast: Sales should get a current quote from the
   customer's hardware supplier for each proposal rather than use a list.
