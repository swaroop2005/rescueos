# Architecture and decisions

[Demo](https://rescueos.swaroopchandraponnada999.workers.dev) · [Discovery](discovery.md) · [How to verify it](verification.md) · [Deployment](deployment.md)

**Design question** — When the customer corrects “morning” to “evening” and the TMS drops its reply, which instruction did the courier actually receive? The product keeps the proposal, the customer's confirmation, the durable operation and the verified TMS event connected. The inbox exposes that chain in **View evidence**.

## One service for two channels

The public Cloudflare Worker serves a React workspace, a separate mobile chat route and a Hono API. Both the private chat link and the evaluator message endpoint enter [the same turn coordinator](../server/service.ts). Judges bring their own sandbox key. No visitor needs an AI account, MCP client or database credentials.

```mermaid
flowchart TD
  E[Sandbox NDR feed] -->|Page of up to 50| I[Intake]
  C[Minute cron] --> I
  C --> R[Silence and write recovery]
  V[Evaluator start] -->|Specific AWB and key| I
  I --> P[(PostgreSQL via Hyperdrive)]
  J[Evaluator message] --> S[Turn coordinator]
  B[Private web chat] <--> S
  D[Rescue inbox] -->|Take over or release| P
  S <-->|Claim and commit| P
  S -->|Allowlisted words and context| M[Private MCP service]
  M --> G[Gemma]
  M --> Q[Qwen fallback]
  S -->|Validate PIN| T[Sandbox TMS]
  P --> A[Durable operation]
  R --> A
  A -->|Read, write, read back| T
  T -->|Evidence| P
  P -->|Scoped views| D
```

The [scheduler](../server/scheduler.ts) alternates between the open-feed cursor and the last known page. This handles appended reports while revisiting earlier pages as closed NDRs shift the boundaries. The pilot selected polling because the kickoff warned that webhooks can be lost. A page is a bounded unit of work. Replaying it is safe. A slow sweep or outage can miss the outreach target, so measure the delay from the courier timestamp.

The demo tenant is the only one polled. [Evaluator intake](../server/db/intake.ts) reads just the requested AWB under the supplied credential. An invalid key cannot fall back to the demo. Repeated starts reuse the opening. An evaluator ID is a bearer capability, never a public desk ID.

## What decides a turn

1. Bind the sender to a tenant and case. STOP takes priority over takeover, processing and stale browser versions. Deduplicate browser submissions by nonce. The evaluation contract supplies only text, so each message is a new turn. Send them in order.
2. [Claim](../server/db/conversations.ts) the next version, store the protected inbound message, and remove the reminder deadline. Release database locks before network work. A person taking over invalidates a late model result.
3. [Interpret](../server/agent/engine.ts) the customer's current request. The courier reason determines the opening, never the final disposition. Amend a draft when the customer changes their mind. Keep independent goals in order. An explicit rejection of a proposal removes its authority.
4. Extract sensitive address data locally. Check the six-digit PIN with the TMS. A valid-looking number can still be unserviceable. Validate an absolute date in Asia/Kolkata, today through day three, skipping Sundays. Ask again on ambiguity. Recheck the date at dispatch.
5. Render a localised review in English, Hinglish, Hindi or Tamil. Require confirmation for each shipment change. One message can request an address correction, prepaid link and redelivery. That needs three reviews and three approvals. A prepaid request leaves payment pending.
6. Commit the response only if the lease and version still match. A confirmed action is stored atomically with the state change and approval reference. A handoff, STOP or failed verification can prevent a stale success message even when a receipt must still be kept.

An unanswered chat gets one reminder, then moves to the desk. The default deadlines are 30 and 60 minutes from the opening. They are configurable pilot choices. Updating a policy also adjusts waiting chats, preserving any reminder already sent. Each tick handles up to 60 due cases, prioritising evaluator cases. A burst can delay both events. A late reminder always precedes the handoff. An operator can reply, close manually or hand control back. A confirmed final booking, return or conflicting new report requires manual review.

The location parser separates a shipping label from delivery instructions, so “Sun Street” cannot by itself choose Sunday. When the customer reports prior payment, receipt of the goods or a wrong recipient, [the coordinator](../server/agent/reconciliation.ts) clears pending approval and alerts the desk. The operator gets a [short next step](../shared/review.ts) based on the recorded claim. These claims do not verify the shipment.

## What the models can do

[The internal MCP client](../server/agent/mcp.ts) negotiates a Streamable HTTP connection over a private [Worker service binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/). The [MCP server](../mcp/index.ts) exposes one tool, `interpret_delivery`, with no public route, database binding or TMS credential. [Gemma on Workers AI and Qwen on Groq](../mcp/models.ts) receive approved words, a language, the current task and, when available, a compact summary of the last question. The app does not forward the chat history. A date can travel as an offset from 0 to 3.

```mermaid
flowchart TD
  C[Customer turn] --> P{Private or high priority?}
  P -->|STOP or safety| S[Local safety response]
  P -->|Address or explicit answer| L[Local handling]
  P -->|Eligible language| I[Private model interpretation]
  I -->|Typed suggestion| V[Validate with the current case]
  I -->|Error or uncertainty| F[Local reading or clarification]
  F --> V
  L --> V
  V -->|Question| A[Answer from the case]
  V -->|New preference| R[Show a review]
  R -->|Next message| C
  V -->|Valid approval of current review| O[Save operation for dispatch]
```

**Follow one exchange in the code**

1. “Sorry, which order is this?” passes the local privacy and safety checks. [listen](../server/agent/interpretation.ts) asks the model to identify the purpose of the message. A suggested `order_info` makes [answer](../server/agent/answers.ts) insert the brand and last four tracking characters from this case. The model never supplies those facts.
2. The customer gives an eligible day. [previousQuestion](../server/agent/dialogue.ts) can now describe the missing slot and relative day. For “once my shift ends”, the model can propose evening with a quote from the approved words. This is a guess about availability. [checkReading](../server/agent/planner.ts) checks for a real clue, negation, conflicting times or days and explicit corrections. The customer sees the full suggested visit.
3. “Is that already booked?” calls for a status answer. The earlier proposal loses its approval authority. A later “actually after lunch” keeps the date and proposes afternoon. Only an explicit confirmation of the current review can start a write. [The browser check](../tests/browser/desk.spec.ts) also tests a stray “yes” after a question.
4. On a friendly brand, a greeting, thanks or identity request may include a model-phrased availability question if the customer still needs to pick both a day and a time. [The question filter](../shared/question.ts) checks the language, words, length and form twice, in the private service and again in the application. An invalid suggestion falls back to a local question. Prices, promises, instructions, dates, identity and receipts use controlled wording.

The [input and result types](../shared/interpret.ts) limit what can cross the boundary. STOP, requests for a person, recognised private inputs, address collection, financial safeguards and explicit approvals remain local. An unsupported, unclear or contradictory suggestion can cause a clarification. Unfamiliar phrasing and words removed by the privacy filter can still reduce comprehension. The [paired tests](../evaluation/dialogue.ts) compare local and assisted decisions for the same conversation state.

Automatic interpretation gives Gemma 2.8 seconds when a backup is available. If it takes longer, the private service requests cancellation, ignores any late reply and tries Qwen with the same filtered input for up to 2.5 seconds. The public service allows 6.5 seconds for the whole MCP exchange. A model outage can lead to a follow-up question. It cannot authorise a change.

### Following a customer’s correction

Suppose it is Saturday 26 December in India. “Thursday afternoon?” falls outside the allowed window. RescueOS keeps the time and offers Saturday, Monday or Tuesday. “32nd December?” fails the calendar check. “29 afternoon?” selects Tuesday 29 December for review.

1. [The date reader](../server/agent/time.ts) uses the current task to distinguish a day from a house number. It matches short days against the four calendar dates, including when the month changes. Conflicting dates require clarification.
2. For that short request, [the coordinator](../server/agent/engine.ts) can send `words: "day afternoon"` and `dayOffset: 3` through the private service. The original number and shipment record stay out of the prompt. Unrelated numbers and addresses bypass inference.
3. A clear time from the customer wins. For “after work” the model may suggest a window for review. If that hint is missing, uncertain or inconsistent with the chosen day, the assistant asks for a time. Common wording such as “after lunch” also works locally.
4. The customer sees the full day and time. Only a separate approval of the current proposal can create a scheduling operation. A correction replaces the proposal. The server rechecks the date on approval.

[Calendar tests](../tests/calendar.test.ts) cover this exchange, negations, exact hours and calendar boundaries. [MCP tests](../tests/mcp.test.ts) inspect the provider input through the real tool protocol with simulated inference.

## What survives a lost response

```mermaid
sequenceDiagram
  participant C as Customer
  participant W as Worker
  participant P as Postgres
  participant T as TMS
  C->>W: Change morning to evening
  W-->>C: Review exact date and evening
  C->>W: Confirm
  W->>P: Commit approval plus operation K
  W->>P: Lease K
  W->>T: Check current shipment
  W->>P: Recheck control and consent
  W->>T: POST using Idempotency-Key K
  T--xW: Accepted, response lost
  W->>T: GET shipment and timeline
  alt Expected state and event
    W->>P: Attach verification receipt to K
    W-->>C: Confirm evening if still allowed
  else No proof and retryable
    W->>P: Keep K for reconciliation
  else Conflicting state
    W->>P: Block and route to operator
  end
```

- **During an outage**, a second plain confirmation leaves a pending operation alone. A correction routes the case to a person, and the dispatch guard checks ownership again. A blocked action prevents handback to the assistant. The status panel and **Unverified writes** queue apply the same viewer permissions. Opt-outs continue to suppress local messages even if the remote change is delayed.
- **Before writing**, the [client](../server/tms/client.ts) checks the shipment for a conflicting disposition. A fresh request matching an existing change goes to review. STOP bypasses this preliminary read. The [dispatch guard](../server/db/actions.ts) checks consent, owner, policy, lease, date and prior final actions before sending.
- **On uncertainty**, re-read the AWB. A retry uses the persisted UUID and the same payload. Reads use bounded exponential backoff and jitter. A database-backed rolling window coordinates up to 30 requests per minute per key, with a lower background ceiling of 20. A 429 pauses all replicas for that key according to Retry-After.
- **After a crash**, the next scheduler can reclaim an expired operation lease and read the TMS before resending. Unfinished operations use bounded retries. A prolonged failure becomes visible as blocked. The sandbox's idempotency guarantee is essential. No transaction spans Postgres and the TMS, and local cancellation cannot recall a POST already accepted by the courier.

## Data and trust boundaries

The [migrations](../migrations) use a private schema and a restricted runtime role. The tenant key is a keyed digest of the sandbox credential. A shipment has many NDRs and at most one live conversation. Duplicate reports generate no extra opening. Older scans remain in the shipment timeline. A newer scan during an active case pauses the old instruction. A fresh failure after closure can start a new case. History includes only attempts the viewer may access. The chat reads up to 150 recent messages.

[Authenticated encryption](../server/privacy.ts) protects evaluator keys, message bodies, state and action payloads. Contact suppression uses a tenant-specific keyed digest. The database retains operational fields including the AWB, city, brand, reason, amount in paise and timestamps. Public demo names are aliases. Use synthetic data only. This pilot has no enterprise identity provider or production retention agreement.

The inbox keeps unsent operator text in memory, keyed by conversation. Switching tabs inside the desk never assigns a draft to a different shipment. It discards drafts when the inbox unmounts. Both chat and operator sends include a random message ID. After a lost response, retrying the same draft reuses that ID. The [operator update](../server/db/ops.ts) checks for an existing message in the versioned update itself so an acknowledged replay cannot add a second timeline entry.

A guest's first interaction reserves a case. Chat invitations use a single-use fragment exchanged for a scoped session. Guests cannot change brand policies or browse evaluator cases. APIs disable response caching. Application logs omit request bodies, model inputs, raw TMS errors and secrets. Both sides of the private binding check the [vocabulary](../shared/vocabulary.ts). The application skips inference on recognised address or sensitive content. A controlled vocabulary reduces exposure but cannot prove anonymity for arbitrary prose.

STOP records suppression for the tenant and contact, cancels further contact on other open cases and queues an opt-out write. The sample pack asks for one acknowledgement. RescueOS returns it synchronously on the initiating request, then stays silent, even on repeated STOP. The Stop messages control stays available during a slow request. The server checks chat access before accepting STOP, even if a shared network has exhausted its normal message allowance. Local suppression remains effective while an unavailable TMS write is retried.

See the [design references](references.md) and [verification matrix](verification.md) for the evidence and limits of these choices.
