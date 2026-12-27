# Architecture and decisions

[Demo](https://rescueos.swaroopchandraponnada999.workers.dev) · [Discovery](discovery.md) · [How to verify it](verification.md) · [Deployment](deployment.md)

The customer changes “morning” to “evening”. The courier saves the booking, but the reply never arrives. Open **View evidence** in the inbox to see what the customer approved, what RescueOS sent and what the courier recorded.

## One service for two channels

The public Cloudflare Worker serves a React workspace, a separate mobile chat route and a Hono API. Both the private chat link and the evaluator message endpoint enter [the same turn coordinator](../server/service.ts). Judges bring their own sandbox key. No visitor needs an AI account, MCP client or database credentials.

```mermaid
flowchart TD
  E[Sandbox NDR feed] -->|Page of up to 50| I[Intake]
  C[Minute cron] --> I
  C --> R[Silence and write recovery]
  V[Evaluator start] -->|Specific AWB and key| I
  X[Guest brand test] -->|Private rules and fresh shipment| I
  X -->|Messages| S
  I --> P[(PostgreSQL via Hyperdrive)]
  J[Evaluator message] --> S[Turn coordinator]
  B[Private web chat] <--> S
  D[Rescue inbox] -->|Take over or release| P
  S <-->|Claim and commit| P
  S -->|Allowlisted words and context| M[Private MCP service]
  S -->|Reply task and style codes| M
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

### Which sandbox owns the shipment?

Both published TMS servers issue similar keys but keep separate records. Only the two fixed HTTPS addresses in [the client](../server/tms/client.ts) are allowed. The desk, polling and private brand tests use the replacement server.

1. [Resolve the evaluator key](../server/db/sandbox.ts). Check both origin-specific tenant IDs in PostgreSQL. A matching tenant keeps its saved server. The optional `X-RescueOS-Sandbox: portal` or `X-RescueOS-Sandbox: replacement` header on the first request selects one destination. A conflicting choice fails before a network call.
2. For a new unpinned `tms_` key, request `GET /v1/pincodes/110001` on the replacement server. The PIN is constant. Only a TMS 401 with code `UNAUTHORIZED` permits that same credential check on the portal. **A portal test key can reach both servers.** Other token formats use the replacement by default. A bad PIN response, redirect, timeout, 429, 5xx or missing shipment never causes a switch.
3. Fetch the requested AWB from the selected server. A successful start stores that origin with an encrypted credential and uses its own rate budget. Future messages need only the conversation ID. [Before contacting the TMS](../server/db/case.ts), the server checks that the stored origin and key still match the tenant. The scheduler applies the same scope when retrying a pending approval.

An outage on the replacement can block automatic detection for a new key. If you know which sandbox issued it, start with the matching header. Never submit a production credential.

## What decides a turn

1. Check who sent the message and which case they can access. STOP takes priority even if an operator has taken over or the browser is showing an old version. The browser reuses its message ID on retry. The judge API sends only text, so send those messages one at a time.
2. [Claim the turn](../server/db/conversations.ts), store the encrypted message and clear the reminder deadline. Release the database locks before calling another service. If an operator takes over while the model is working, the late answer gets discarded.
3. [Work out what the customer wants](../server/agent/engine.ts). The courier’s reason tells the assistant how to open the chat. The customer can dispute it, correct a draft or ask for several changes. Rejecting a draft cancels the chance to approve it.
4. Parse addresses locally and check the six-digit PIN with the TMS. A PIN can look valid and still fall outside the delivery area. Convert “tomorrow” to an absolute date in India time. Offer today through the next three days, skipping Sundays. Ask if the date is unclear and check it again just before sending it to the courier.
5. Show the change in English, Hinglish, Hindi or Tamil. If a customer asks to correct an address, switch to prepaid and book a visit, show each change separately and wait for three approvals. The payment stays pending until the customer pays.
6. Save the reply only if this turn still owns the case and the version matches. Save each approved action, its approval reference and the new state in one transaction. Keep the receipt even if a takeover, STOP or failed verification prevents a success message.

If the customer stays silent, the default is one reminder 30 minutes after opening and a handoff at 60 minutes. Brands can change both times. Updating the policy also adjusts waiting chats, without repeating a reminder. Each scheduler run handles up to 60 cases, with evaluator cases first. A large backlog can delay both steps. The reminder always comes first.

An operator can reply, close the case or hand it back. A confirmed final booking, a return or a conflicting report needs a person to review it.

The address parser keeps “Sun Street” on the shipping label so “Sun” doesn’t select Sunday. If someone says they already paid, received the goods or have the wrong number, [the coordinator](../server/agent/reconciliation.ts) cancels the pending approval and alerts the desk. The operator sees [what to check next](../shared/review.ts). The courier record still needs verification.

## What the models can do

[The internal MCP client](../server/agent/mcp.ts) negotiates a Streamable HTTP connection over a private [Worker service binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/). The [MCP server](../mcp/index.ts) exposes two tools, with no public route, database binding or TMS credential. [Gemma on Workers AI and Qwen on Groq](../mcp/models.ts) can serve either tool.

| Tool | Input from the app | Output the app can use |
|---|---|---|
| `interpret_delivery` | Approved vocabulary, language, task and optional summary of the previous question. A date can travel as an offset from 0 to 3. | A structured suggestion about intent, tone, timing or a reference to an earlier choice. |
| `write_reply` | Four enumerated values only. The [schema](../shared/reply.ts) rejects extra fields. | A question or pause message with an optional acknowledgement, subject to [content checks](../shared/reply-guard.ts). |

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
  V -->|Question or proposal| A[Prepare a complete local reply]
  A -->|Eligible sentence| W[Write from four codes]
  W -->|Validated wording| R[Insert facts locally]
  W -->|Error or rejection| B[Use local reply]
  A -->|Protected content| B
  R --> C
  B --> C
  V -->|Valid approval of current review| O[Save operation for dispatch]
```

**Follow one exchange in the code**

1. “Sorry, which order is this?” passes the local privacy and safety checks. [listen](../server/agent/interpretation.ts) asks the model to identify the purpose of the message. A suggested `order_info` makes [answer](../server/agent/answers.ts) insert the brand and last four tracking characters from this case. The model never supplies those facts.
2. The customer gives an eligible day. [previousQuestion](../server/agent/dialogue.ts) can now describe the missing slot and relative day. For “once my shift ends”, the model can propose evening with a quote from the approved words. This is a guess about availability. [checkReading](../server/agent/planner.ts) checks for a real clue, negation, conflicting times or days and explicit corrections. The customer sees the full suggested visit.
3. “Is that already booked?” calls for a status answer. The earlier proposal loses its approval authority. A later “actually after lunch” keeps the date and proposes afternoon. Only an explicit confirmation of the current review can start a write. [The browser check](../tests/browser/desk.spec.ts) also tests a stray “yes” after a question.
4. For the question about the store, the [writer](../server/agent/writer.ts) might send `{"task":"availability","language":"en","tone":"friendly","cue":"apologetic"}`. The [writing prompt](../mcp/writing.ts) can elicit both “No worries at all!” and “Which day and time would suit you?” The application puts the masked identity between them. For a booking review the model can ask “Would [VISIT] suit you for delivery?” The app replaces the single marker with the validated date and time in India. The customer still needs to confirm.

A complete local reply exists before the writer runs. Both the private service and the app validate the draft against the task, [language vocabulary](../shared/reply-vocabulary.ts), script, length, question form and markers. Only checked generic text can enter a warm Worker's ten-minute cache, with at most 192 entries per binding. The cache key is the four codes above. Substitution happens on every use. No final sentence containing a shipment fact enters the cache. After two consecutive provider failures the writer pauses new calls for 15 seconds. The timeline tells the operator whether the wording was generated, reused, rejected or unavailable.

This validation has limits. It can reject perfectly good regional phrasing, and allowed words can still sound awkward. A writer may ask a question but cannot change a proposal, suppress a safety message or write a receipt. The [tests](../tests/writing.test.ts) check both ordinary speech and unsafe or contradictory output. [Database tests](../tests/flow.integration.ts) interrupt in-flight generation with STOP and takeover.

The [input and result types](../shared/interpret.ts) limit what can cross the boundary. STOP, requests for a person, recognised private inputs, address parsing, financial safeguards and explicit approvals remain local. The writer can request a missing address field without seeing any values. An unsupported, unclear or contradictory suggestion can cause a clarification. Unfamiliar phrasing and words removed by the privacy filter can still reduce comprehension. The [paired tests](../evaluation/dialogue.ts) compare local and assisted decisions for the same conversation state.

Automatic interpretation gives Gemma 2.8 seconds when a backup is available. If it takes longer, the private service requests cancellation, ignores any late reply and tries Qwen with the same filtered input for up to 2.5 seconds. The public service allows 6.5 seconds for the whole MCP exchange. A model outage can lead to a follow-up question. It cannot authorise a change. The separate writing step has a 4.4-second outer timeout. It allows 2.6 seconds for Gemma and 1.3 seconds for Qwen. When Groq returns HTTP 429, a warm private Worker respects its retry time for that binding. While the backup is unavailable, Gemma can use up to 5.3 seconds for interpretation and 3.8 for writing. A cold instance has no shared retry timer. A rejected draft uses local wording immediately. The app keeps token counts for returned generations, including rejected ones, and skips a second charge for cache hits. Late calls or an interrupted turn can consume provider quota without appearing in application cost estimates.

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

The [migrations](../migrations) use a private schema and a restricted runtime role. The tenant ID is a keyed digest of the sandbox origin and credential. A shipment has many NDRs and at most one live conversation. Duplicate reports generate no extra opening. Older scans remain in the shipment timeline. A newer scan during an active case pauses the old instruction. A fresh failure after closure can start a new case. History includes only attempts the viewer may access. The chat reads up to 150 recent messages.

[Authenticated encryption](../server/privacy.ts) protects evaluator keys, message bodies, state and action payloads. Contact suppression uses a tenant-specific keyed digest. The database retains operational fields including the AWB, city, brand, reason, amount in paise and timestamps. Public demo names are aliases. Use synthetic data only. This pilot has no enterprise identity provider or production retention agreement.

The inbox keeps unsent operator text in memory, keyed by conversation. Switching tabs inside the desk never assigns a draft to a different shipment. It discards drafts when the inbox unmounts. Both chat and operator sends include a random message ID. After a lost response, retrying the same draft reuses that ID. The [operator update](../server/db/ops.ts) checks for an existing message in the versioned update itself so an acknowledged replay cannot add a second timeline entry.

**Try a rescue** reserves a shared demo case. Chat invitations use a single-use fragment exchanged for a scoped session. Guests can test their own drafts. They cannot save shared policies or browse evaluator cases. APIs disable response caching. Application logs omit request bodies, model inputs, raw TMS errors and secrets. Both sides of the private binding check the [vocabulary](../shared/vocabulary.ts). The application skips inference on recognised address or sensitive content. A controlled vocabulary reduces exposure but cannot prove anonymity for arbitrary prose.

STOP records suppression for the tenant and contact, cancels further contact on other open cases and queues an opt-out write. The sample pack asks for one acknowledgement. RescueOS returns it synchronously on the initiating request, then stays silent, even on repeated STOP. The Stop messages control stays available during a slow request. The server checks chat access before accepting STOP, even if a shared network has exhausted its normal message allowance. Local suppression remains effective while an unavailable TMS write is retried.

## Private brand tests

[Brand settings](../src/views/Settings.tsx) keeps edits in page memory. **Test configuration** sends the selected brand, draft, failure reason, optional language and a new request ID. The browser supplies no tracking number, customer identity, courier key or operator role.

1. [Start](../server/db/trials.ts) validates the draft with the same schema used for owner saves. A keyed digest of the session, host and request reserves a one-hour tenant before calling the courier. A retry after a lost browser response reopens the same conversation. A concurrent retry while setup is unfinished gets a conflict.
2. [The sandbox](../server/tms/client.ts) creates a fictional shipment. Its creation endpoint can issue a new tracking number on a retry. Only one returned shipment is attached. A unique fingerprint binds the sandbox key and tracking number to this test. An unused synthetic fixture can remain on the courier's server if setup loses a response.
3. The fixture API picks a brand itself. RescueOS applies the chosen brand and language preference to the private copy of the report. The sandbox retains its own label. The draft governs only that chat. The regular [agent](../server/service.ts), PIN lookup and [verified writes](../server/db/actions.ts) use the real test shipment.
4. The [session check](../server/db/case.ts) requires the same viewer, a trial tenant, the current transport host and an unexpired run. Even owner mode has no override. A different browser profile has a different session. Two tabs in the same session still create distinct runs. Each run has separate contact suppression.
5. The [scheduler](../server/scheduler.ts) processes normal deadlines. A skip asks the same scheduler to evaluate the next deadline for that one waiting chat and version. It cannot move a booking date, simulate customer consent or notify an operator. A reply cancels both timer controls. Scheduled cleanup deletes expired test data from RescueOS. Sandbox records follow the external service’s retention rules.

See the [design references](references.md) and [verification matrix](verification.md) for the evidence and limits of these choices.
