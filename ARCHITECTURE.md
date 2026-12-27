# RescueOS architecture

If the customer switches from morning to evening and the courier’s reply gets lost, what should the operator do? Start with the last approved time. RescueOS stores the conversation, approval and courier receipt separately so the desk can check all three before anyone tries again.

[Live desk](https://rescueos.swaroopchandraponnada999.workers.dev) · [Setup and test access](README.md) · [Detailed request sequence](docs/architecture.md) · [Verification](docs/verification.md)

## Runtime

```mermaid
flowchart TD
  J[Judge client] -->|Shipment and sandbox key| W[Public Cloudflare Worker]
  C[Customer chat] <--> W
  D[Operations desk] <--> W
  B[Private brand test] -->|Draft and example issue| W
  S[Minute schedule] -->|Poll, remind and reconcile| W
  W <-->|Reports, changes and shipment timeline| T[Selected transport sandbox]
  W <-->|Hyperdrive| P[(Supabase PostgreSQL)]
  W -->|Allowed terms and context| M[Private MCP Worker]
  W -->|Validated task and style codes| M
  M -->|Primary| G[Gemma on Workers AI]
  M -->|Fallback| Q[Qwen on Groq]
```

The public Worker serves the React app and Hono API. [Intake](server/db/intake.ts) uses a dedicated demo key for the operator desk. The [two evaluation endpoints](README.md#judge-contract) accept a separate tenant and use the same [turn coordinator](server/service.ts) as customer chat. The dashboard cannot browse evaluator shipments. Demo and evaluation tenant IDs depend on both the key and the pinned sandbox origin. Migration 004 leaves old tenants outside the active host so a scheduled retry cannot replay an old approval against a new sandbox.

[Judge routing](server/db/sandbox.ts) supports both official servers. The first check uses a constant PIN so a server that rejects the key never receives the tracking number during automatic detection. A portal key may reach both servers. A caller can choose just one using [the optional header](README.md#judge-contract). A saved conversation, its verification reads and all retries stay on its original server. Timeouts and missing shipments cannot change that choice.

[Private brand tests](server/db/trials.ts) each get an expiring workspace, one synthetic shipment and a copy of the draft. The server checks the browser session on every read, message and timer jump. These tests share a dedicated sandbox key and request limit. The dashboard totals, saved policies and evaluator routes cannot target them. [How isolation works](docs/architecture.md#private-brand-tests).

1. **Receive a failure.** The [scheduler](server/scheduler.ts) pages through reports and opens a conversation once per eligible failure. The evaluator can start from a single tracking number. Duplicate reports reuse the existing case.
2. **Interpret the reply.** Local rules handle consent, STOP and sensitive fields. For eligible messages, [listen](server/agent/interpretation.ts) sends approved words and a summary of the last question over private MCP. The [planner](server/agent/planner.ts) checks the model’s interpretation against the customer’s explicit choices and the options they saw. The models have no database credentials or shipment tools.
3. **Validate and confirm.** The [agent](server/agent/engine.ts) checks brand policy, serviceability and eligible dates in India time. A correction replaces the proposal. A late approval for an older version cannot approve the replacement. STOP suppresses contact immediately.
4. **Write the reply.** The [writer](server/agent/writer.ts) can ask the second MCP tool for a short sentence and an optional acknowledgement. Its [brief](shared/reply.ts) holds the task, language, tone and conversational cue. The [guard](shared/reply-guard.ts) checks each word, the topic and any required placeholder. The program inserts the current case's facts after validation. A timeout or unsafe draft leaves the complete local reply intact.
5. **Apply and verify.** PostgreSQL commits an approved action before dispatch. The [TMS client](server/tms/client.ts) sends the action ID as the idempotency key. It checks the shipment fields and timeline after a lost response. A matching booking ends retries. Persistent uncertainty sends the original request to an operator.

## Data model

```mermaid
erDiagram
  TENANTS ||--o{ SHIPMENTS : owns
  TENANTS ||--o{ BRAND_POLICIES : configures
  SHIPMENTS ||--o{ NDR_EVENTS : receives
  NDR_EVENTS ||--o| CONVERSATIONS : opens
  CONVERSATIONS ||--o{ RELATED_REPORTS : groups
  NDR_EVENTS ||--o| RELATED_REPORTS : links
  CONVERSATIONS ||--o{ MESSAGES : records
  MESSAGES ||--o{ ACTIONS : approves
  CONVERSATIONS ||--o{ TIMELINE_EVENTS : explains
  CONVERSATIONS ||--o{ AI_USAGE : measures
```

| Record | Key decision |
|---|---|
| Shipment and report | A tracking number is unique within a tenant. An external report ID deduplicates intake. A later scan can join an existing thread. |
| Conversation and messages | A version check protects the current proposal and human takeover. Message source IDs deduplicate retries. The server encrypts state and message bodies. |
| Action and timeline | Each action refers to the approving message. A unique constraint covers tenant, conversation, proposal version and action kind. Evidence stores the verified event and count. |
| Contact and access | Contact suppression uses a tenant-scoped digest. One-time chat invitations become scoped sessions. The scheduler expires evaluator credentials. |

The [migrations](migrations) also define the scheduler lease, request windows and benchmark results. [Database tests](tests/flow.integration.ts) exercise tenant separation, duplicate starts, response loss and a STOP during dispatch.

## Trade-offs

| Choice | Benefit and cost |
|---|---|
| Poll the TMS | No public webhook registration is required. A report can wait for the next page, especially under the 30-request-per-minute limit. |
| Use PostgreSQL for pending work | Consent and its operation commit together. A crashed worker can resume using the same operation ID. Polling and verification use additional database queries. |
| Restrict model input and authority | Separate calls interpret a turn and phrase the permitted response. Each has a small input and no shipment access. Some phrases lose context and require clarification or a human. |
| Count verified actions | A delayed write can leave the case pending. The desk avoids claiming a saved appointment from a chat reply alone. A booking still does not prove final delivery. |
| Separate rehearsal from judging | A local clone has 100 fictional shipments and a simulated TMS. The live URL uses hosted services and depends on their availability. |

See [deployment and rollback](docs/deployment.md) for secret placement, free quotas and recovery. The [discovery note](docs/discovery.md) defines scope and what to measure after a real rollout.
