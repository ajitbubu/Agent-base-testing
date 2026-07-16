# AI Workspace — Local Usage Guide

How to use the AI Workspace on a local development stack, and how to point it at a real
OpenAI model instead of the seeded deterministic mock.

This is the concrete, local-dev counterpart to [CUSTOMER_AI_CONFIGURATION.md](CUSTOMER_AI_CONFIGURATION.md)
(the policy-level procedure) and [AI_ARCHITECTURE.md](AI_ARCHITECTURE.md) (the design rationale).
Nothing here changes the trust boundary those documents describe.

## What the AI Workspace is for

The workspace is the human-in-the-loop surface for AI-generated API tests. It lives at
**http://localhost:3000/ai** ("AI Workspace" in the nav; the dashboard's *Generate test with AI*
buttons also land here).

Panels, all in [`apps/web/app/ai/page.js`](../apps/web/app/ai/page.js):

| Panel | Purpose |
| --- | --- |
| AI test generation | Free-text prompt to queue a review *candidate* |
| Review queue & comparison | Pending candidates with confidence/risk; source snapshot vs generated test JSON |
| Quality intelligence | Coverage scoring |
| Maintenance & schema impact | Drift and schema-change effects |
| AI provider & policy settings | Read-only view of the active route and policy |
| AI usage, cost & evaluation | Token/cost accounting and evaluation runs |

The governing idea: **AI never publishes a test.** Generation produces a candidate, a human
approves it. This is enforced server-side — the API forces `humanApprovalRequired` and
`automaticExecutionProhibited` on every policy write, so it is not a client-side courtesy.

## Default state: the deterministic mock

Out of the box the workspace works with **no API key and no configuration**. The seed installs a
single `MOCK` provider and a deny-external policy, and the UI labels this honestly as
*"AI mode: Private mock"*.

Be clear about what the mock is: it is **not a small model**, it is string templating and regex
([`apps/api/src/ai-providers.js`](../apps/api/src/ai-providers.js)).

- Generated tests come from fixed templates producing a set 7-case matrix.
- Failure classification is a regex chain (`/dns/` → `DNS_FAILURE`, `/tls|certificate/` → `TLS_FAILURE`, …).
- "Embeddings" are a SHA-256 hash sliced into 16 dimensions.
- The `0.91` confidence score is a hardcoded constant.

**Consequence:** `MockAiProvider.generateStructuredOutput` ignores the rendered system/prompt
entirely and reads only `input.operation`. Typing different things into the generation box
produces identical output. If that looks broken, it is working as designed.

## There is no `OPENAI_API_KEY` setting

> **Documentation bug:** [`GETTING_STARTED.md`](../../GETTING_STARTED.md) instructs you to set
> `AI_PROVIDER` and `OPENAI_API_KEY`. **Neither variable is read anywhere in this codebase.**
> Setting them does nothing. The only AI-related env var actually read is
> `AI_GATEWAY_MAX_RETRIES` (in `apps/controller/src/server.js`).

Credentials are deliberately **not** env config. The API *rejects* a provider payload containing
an inline `apiKey`, `credential`, or `secret`. Keys flow through a `secret://` reference resolved
at invocation time, and every resolution writes a `secretAccessEvent` audit row.
See [ADR-010](ADR-010-secret-reference-only-storage.md).

## Enabling a real OpenAI model

### The six gates

`AiGateway.routes()` ([`apps/api/src/ai-gateway.js`](../apps/api/src/ai-gateway.js)) checks six
independent conditions before routing to a provider. A default seed **fails five of them** for
any external model. All five must be opened, or the request dies with
`No policy-approved healthy AI model route is available`.

| Gate | Seeded default | Needs | Why |
| --- | --- | --- | --- |
| `policy.externalAiEnabled` | `false` | `true` | Blocks all non-local provider types |
| `policy.privateModelOnly` | `true` | `false` | OpenAI is not a private model |
| `policy.requiredRegions` | `["local"]` | add `"us"` | Must contain the provider's region |
| `policy.approvedProviders` / `approvedModels` | mock only | add OpenAI ids | Allowlist |
| `model.metadata.evaluationStatus` | — | `"PASSED"` | Gateway refuses any non-MOCK model without it |
| `external-ai.enabled` feature flag | `false` | `true` | `externalAiEnabled` triggers `assertEnabled()` |

Plan entitlements are a seventh gate, but the seed already satisfies it: `org-demo` is on
`plan-enterprise`, so `ai.enabled` is true with unlimited tokens. On `plan-community`,
`ai.enabled` is `false` and no amount of policy editing will help.

### Step 1 — place the key

The local secret provider resolves a reference from an environment variable whose name is derived
from the URI:

```
AQP_LOCAL_SECRET_ + first 16 hex chars of sha256(<secret uri>), uppercased
```

For the URI `secret://organization/org-demo/openai-api-key` that is
`AQP_LOCAL_SECRET_095231A4D50DCBE6`. Add to `source/.env` (gitignored and untracked):

```bash
AQP_LOCAL_SECRET_095231A4D50DCBE6=sk-proj-your-key-here
```

Recompute the name if you use a different URI:

```bash
node -e "const{createHash}=require('node:crypto');\
const u='secret://organization/org-demo/openai-api-key';\
console.log('AQP_LOCAL_SECRET_'+createHash('sha256').update(u).digest('hex').slice(0,16).toUpperCase())"
```

The provider also has an in-memory map, but values put there **do not survive a restart**. The env
var is the durable path for local dev. The key itself is never written to the database — only the
reference is.

Restart the API afterwards so the process picks up the new variable.

### Step 2 — create the records

Four rows plus one flag. `secretReference` (reference only), `aiProviderConfig`
(`type: "OPENAI"`, `endpoint: "https://api.openai.com/v1"`, `region: "us"`,
`credentialReference` = the URI), `aiModelConfig` (`model: "gpt-4o-mini"`, capabilities including
`structured_output`, `privateModel: false`, `metadata.evaluationStatus: "PASSED"`), the `aiPolicy`
updates from the table above, and the `external-ai.enabled` flag.

**Model choice is constrained by the code, not preference.** The OpenAI adapter sends
`response_format: { type: "json_schema", strict: true }`, so the model must support strict
structured outputs — `gpt-4o-mini`, `gpt-4o` (2024-08-06+), or `gpt-4.1-mini`. An older model
will fail at the provider.

Provider `priority` is descending — the seeded mock is `100`. Give OpenAI a higher value (e.g.
`200`) to prefer it.

> **Fallback caveat:** leaving the mock enabled means a failing OpenAI call can quietly fall back
> to it, and mock output is plausible enough to be mistaken for success. When verifying, confirm
> **which provider actually served the request** — check `usage.inputTokens`/`outputTokens` are
> non-zero and `modelVersion` names a real model. The mock reports zero cost and its constant
> `0.91` confidence. Disable the mock entirely if you want no ambiguity.

### Step 3 — verify

```bash
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:4000/api/ai/providers
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:4000/api/ai/policies
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:4000/api/ai/usage
```

A real call produces a non-zero token count in `/api/ai/usage`. The mock never will.

## Known limitation: the prompt box

The generation form hardcodes its operation:

```js
operation: { method: "GET", path: "/resource" }
```

Your free text is passed as `sourceType: "natural_language"`. The mock discards it outright.
Whether a real model's output meaningfully varies with your prompt depends on the prompt template
(see [PROMPT_MANAGEMENT.md](PROMPT_MANAGEMENT.md)) — do not assume the text is reaching the model
just because a candidate appears.

The review queue is also read-only in the UI: approve/reject/publish are implemented in the API
(`POST /api/ai/reviews/:id/approve` and friends) but not wired to buttons. Drive those with curl.

## Operational gotchas

- **Re-seeding resets everything.** `npm run db:seed` restores the deny-external policy and
  re-enables the mock. Re-apply the OpenAI setup after every seed.
- **This sends data to a third party.** `sendsDataExternally: true` is the point of the
  deny-external default. Fine for a demo; a real decision if any seeded data resembles production.
- **Cost is real.** Quotas and ceilings on `aiPolicy` (`dailyTokenQuota`, `dailyCostCeiling`, …)
  are enforced by the gateway. Set them deliberately — see [AI_COST_MANAGEMENT.md](AI_COST_MANAGEMENT.md).
- **Kill switch.** Flip the `external-ai.enabled` flag to `false` to stop all external AI
  immediately without touching provider config.

## Reverting to the mock

```
policy.externalAiEnabled = false
featureFlag "external-ai.enabled".defaultEnabled = false
aiProviderConfig "ai-provider-openai".enabled = false
```

Then remove `AQP_LOCAL_SECRET_095231A4D50DCBE6` from `.env` and restart. Or just re-seed.

## Troubleshooting

| Symptom | Cause |
| --- | --- |
| `No policy-approved healthy AI model route is available` | One of the six gates is still closed — most often `privateModelOnly` or `requiredRegions` |
| `AI is disabled until an organization policy is configured` | No `aiPolicy` row for the org |
| `Active organization secret reference` (404) | `secretReference` row missing, not `ACTIVE`, or `projectId` is not null |
| `Local secret reference was not found` | Env var absent or misspelled, or the API wasn't restarted after editing `.env` |
| `AI provider returned 401` | Bad key in the env var |
| `AI request was blocked by the prompt and data safety policy` | Input tripped injection/secret detection |
| Output identical every time, zero tokens | Still routing to the mock |
