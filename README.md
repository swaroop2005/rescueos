# RescueOS

**Recover a missed delivery in chat. Show the desk exactly what the customer approved and what the transport system accepted.**

[Open the live workspace](https://rescueos.swaroopchandraponnada999.workers.dev) · [Discovery note](docs/discovery.md) · [20-minute walkthrough](docs/walkthrough.md) · [Cloud checks](https://github.com/swaroop2005/rescueos/actions/workflows/verify.yml)

RescueOS is a solo Forward Deployed Engineer pilot for the Dellivery sandbox. A non-delivery report (NDR) opens a private, WhatsApp-style web conversation. A customer can change the delivery window, correct an address and landmark, switch from cash to prepaid, request a return or ask for a person. The same service handles the two evaluator endpoints.

[Architecture](ARCHITECTURE.md) · [Interface guide](docs/design.md) · [Test evidence](docs/verification.md) · [Deployment and rollback](docs/deployment.md) · [Research and references](docs/references.md)

<p>
  <a href="docs/demo/customer.png"><img alt="The customer changes morning to evening in Hindi and sees the revised booking before confirmation." width="25%" src="docs/demo/customer.png"></a>
  <a href="docs/demo/desk.png"><img alt="The desk shows the exchange and a receipt with the approved evening window and one matching timeline entry." width="70%" src="docs/demo/desk.png"></a>
</p>

*One fictional order in the local rehearsal. The customer changes the time in Hindi. The operator can compare their approval with the final receipt. Select either image to enlarge it.*

## Test access and setup

- **Live demo** — Open the [desk](https://rescueos.swaroopchandraponnada999.workers.dev) in a private window. Guest access starts automatically. Select [Try a rescue](https://rescueos.swaroopchandraponnada999.workers.dev/?try=1) to act as a customer. Guests can take over their own cases and preview policies. Saving brand changes and running model diagnostics require the owner's private key. No shared login is published.
- **Automated tests** — The [judge endpoints](#judge-contract) take an AWB and a key issued by the [current TMS sandbox](https://em6eedf3kv.ap-south-1.awsapprunner.com/). The 26 December change of host requires fresh credentials. The v1.1 ZIP's README still points to the previous server.
- **Local copy** — Follow [Run it locally](#run-it-locally) to run the same interface with a disposable database and simulated transport. Local tests need no provider credentials. [.env.example](.env.example) lists hosting settings and blank secret names. [Deployment](docs/deployment.md) explains which values belong on each Worker.

## Feature status

| Area | Implemented | How to check |
|---|---|---|
| Discovery and intake | [Pilot scope](docs/discovery.md), paginated polling, shared rate limit, backoff | Open **Operator → Transport status**. Read time and write verification are separate. |
| Chat | AI-written questions and acknowledgements in English, Hindi, Hinglish and Tamil, reason-specific openings, time corrections, address and landmark changes, prepaid, refusal, abuse and STOP | Try the correction below. Start a new chat for STOP. The scheduler sends one reminder on silence. |
| Write-back | Reattempt, address, prepaid link, return and opt-out with read-back and a stable idempotency key | Open **View evidence** and the shipment **Timeline**. A pending write earns no recovery credit. |
| Operator tools | Live queues, filters, private guest cases, takeover, handback, scorecard and time to resolution | Try two tabs and check that automation pauses while the operator owns the case. |
| Safety and configuration | Restricted model inputs, protected session data, financial guardrails, per-brand tone, languages, actions and timers | Try a refund request. Preview another language under **Brand settings**. |
| Evaluation and extras | 300 scenario replays, estimated inference cost per recovery, serviceability and native Hindi and Tamil scripts | Inspect a scenario in **Agent lab**. Transport in the replay is simulated. |

This pilot uses fictional records and a WhatsApp-style web chat. It does not make outbound phone calls, charge customers or send real WhatsApp messages. Only a courier delivery scan could establish actual delivery.

## Try it in two minutes

1. Open **Try a rescue**, choose **Unreachable** and **Hinglish**, then **Open customer chat**. No signup, API key or local model is needed. Use fictional details only.
2. Select **Slot chunein**, pick an available morning and click **Chat mein check karein**. In the chat, type **Nahi, shaam ko** before confirming. Check that the day stays fixed and the slot changes to evening. Live dates use India time, today through day three, excluding Sundays.
3. Confirm once. Use **Back to desk → View evidence** to check the approved proposal, TMS event count, operation ID and timing. Open **Timeline** to see the order of events.
4. Start a second case. Use **Open in new tab**, return to the desk and **Take over**. Send an operator reply and watch the customer tab. Hand control back, then send **STOP**.
5. Try **Address issue** with the fictional address form and PIN `999999`. Correct just the PIN to `600020` and review before confirming. Hindi and Tamil use native script.

**Try a conversation in your own words.** In a new [English chat](https://rescueos.swaroopchandraponnada999.workers.dev/?try=1), ask “Which store sent this?” and pick one of the offered dates. Try “Once my shift ends” and ask “Is that booked already?” A suggestion still needs your approval. Change it to “Actually, after lunch” and check the revised time before confirming. In **Timeline**, look for what the assistant used from the model. The [code walkthrough](docs/architecture.md#what-the-models-can-do) traces one turn.

You can also type a day number and time in the chat. For example, if the 29th is offered, try **29 afternoon?** and then **Actually, after work**. The assistant can suggest a window for you to review or ask for one if the meaning is unclear. [How the message becomes a draft](docs/architecture.md#following-a-customers-correction).

The public workspace contains 2,000 synthetic reports and actual sandbox writes. A guest can operate on demo cases. A case becomes private to that guest and the owner once claimed. Some cases already have one reminder. A new trial continues a silent case without repeating outreach. Counts include private cases, so a guest list can be smaller. **Brand settings** supports guest previews and owner-only edits. No real WhatsApp messages, phone calls, payments or customer outreach occur.

## What to look for

| Workspace | Question it answers |
|---|---|
| [Overview](https://rescueos.swaroopchandraponnada999.workers.dev) | How many cases received an opening, replied, reached a disposition or ended in a verified recovery action? **Pilot scorecard** separates inherited delay from new outreach and links to disputed courier reports. |
| [Rescue inbox](https://rescueos.swaroopchandraponnada999.workers.dev/inbox) | Who needs a reply? Which proposal is current? Can a human pause automation and see the evidence? |
| [Shipments](https://rescueos.swaroopchandraponnada999.workers.dev/shipments) | Which AWBs match a brand, issue, language, attempt or status? What did the courier report? |
| [Agent lab](https://rescueos.swaroopchandraponnada999.workers.dev/lab) | How did each language and expected outcome perform? What was the model cost? Open a redacted scenario trace. |
| [Brand settings](https://rescueos.swaroopchandraponnada999.workers.dev/settings) | Which actions, languages, tone and reminder settings does this brand allow? |

Press **Ctrl/⌘ + K** to find a shipment. **Saved views** on Shipments remembers filter choices and sort order on this device. Search text and shipment IDs stay out of saved views. In **Agent lab**, pick a language and outcome together by selecting a cell in the coverage table. Select **Operator → Demo guide** for the short walkthrough.

Open **Operator → Transport status** to compare the last report read with the last verified shipment change. Delayed reads and pending or blocked updates also appear in the header. If a write is delayed, select **View unverified writes** or choose **Unverified writes** in the inbox. The receipt shows when another check is eligible. A blocked write requires human review. Keep the original operation ID and check the courier timeline before trying to change the shipment again.

A **recovery** is a unique contacted shipment whose conversation ends with a verified reattempt, address fix or prepaid request. Returns, opt-outs, handoffs, unverified requests and manual closures do not qualify. A payment link can still be unpaid. The sandbox lacks completed delivery scans and a full COD denominator. The product cannot measure actual delivery lift or causal freight savings from these reports.

## Judge contract

The live Worker has `EVAL_ENABLED=true`. Supply a key from your own [TMS sandbox](https://em6eedf3kv.ap-south-1.awsapprunner.com/) tenant in the JSON body. Keep it out of URLs and screenshots. Neither call requires a browser session or a RescueOS account.

```http
POST /api/eval/conversations
Content-Type: application/json

{"awb":"<your-awb>","tms_api_key":"<your-sandbox-key>"}
```

```json
{"conversation_id":"<opaque-id>","messages":[{"text":"<opening>"}]}
```

```http
POST /api/eval/conversations/{id}/messages
Content-Type: application/json

{"text":"<customer message>"}
```

```json
{"messages":[{"text":"<reply>"}]}
```

Treat the conversation ID as a private capability. Send one turn at a time. A confirmation waits for the operation and verification attempt. Persistent upstream uncertainty produces a pending or handoff message and a durable operation instead of an unverified success. STOP acknowledges once and suppresses further replies, including reminders. Repeated confirmation cannot generate a second booking.

## How it fits together

```mermaid
flowchart LR
  T[Dellivery sandbox] <-->|NDRs, writes and verification| W[Cloudflare Worker and Hono]
  C[Customer chat] <--> W
  D[Ops console] <--> W
  J[Judge HTTP client] <--> W
  K[Minute scheduler] --> W
  W <-->|Hyperdrive| P[(Supabase PostgreSQL)]
  W -->|Filtered words to interpret| M[Private MCP Worker]
  W -->|Four codes to write a reply| M
  M --> G[Gemma on Workers AI]
  M -->|Fallback| Q[Qwen on Groq]
```

RescueOS uses two private MCP tools. [Interpretation](server/agent/interpretation.ts) gives Gemma or Qwen filtered words and a summary of the last question. [The planner](server/agent/planner.ts) checks the evidence and the [coordinator](server/agent/engine.ts) decides what is allowed. A second call can [write the next question or acknowledgement](mcp/writing.ts) from four codes alone. The [reply checks](shared/reply-guard.ts) validate language, topic and placeholders. The app inserts the verified facts locally. The writer sees no shipment details, customer text or earlier model output.

**Try the AI in chat.** Ask “Sorry, which order is this?” or “I’ve been waiting all day and nobody called me”. Try “29 afternoon?” if the 29th is available. On the desk, open **Timeline**. Look for **AI wrote reply**, **AI wording reused**, **Reply safety fallback** or **Reply fallback**. These describe the conversational part of a message. The code supplies the exact dates, identity, payment warnings, confirmation instructions and courier receipts.

STOP, private fields and approvals stay local. Models have no transport or database tools. Corrections replace the current proposal. PostgreSQL stores the approved instruction and a stable operation key before dispatch. If the courier’s reply gets lost, the Worker reads the shipment and timeline before deciding whether to retry.

## AI usage log

| Stage | Use of AI | Verification |
|---|---|---|
| Discovery and planning | OpenAI Codex helped analyse the supplied brief, event distributions and multilingual examples, compare references and plan the architecture. | The [discovery note](docs/discovery.md) separates observed pilot data from proposed rollout targets. |
| Implementation | Codex generated and revised TypeScript, SQL, the UI, the MCP integration, deployment scripts, tests and documentation. It also ran builds, deployments and browser checks. | The [verification record](docs/verification.md) covers fresh installs, database constraints, simulated failures and live sandbox runs. |
| Runtime | Gemma on Cloudflare Workers AI interprets eligible turns and writes checked customer replies through MCP. Qwen on Groq backs it up. A [paired test](evaluation/dialogue.ts) compares the same messages with and without inference. Code controls consent, slots, address validation, opt-outs and writes. | [Provider comparisons](docs/verification.md#comparing-the-providers) and [regression tests](tests) cover ambiguous language and provider failure. |
| Debugging | Codex reproduced dropped replies, slow requests and the old sandbox's HTTP 500 responses, then helped migrate to the host listed in the updated brief. | A separate tenant, read-back of shipment state and an event count distinguish a verified write from a chat acknowledgement. |

The supplied scenarios informed development. They are an in-sample benchmark. No hidden customer conversations were available.

## What passed

[Version 1.3 checks](docs/verification.md#version-13-dialogue-checks) cover multilingual conversation, corrections and repeated approvals on the replacement sandbox. Hosted and offline replays each matched 300/300 supplied outcomes across 130 distinct customer sequences using simulated transport. Separate [paired checks](evaluation/dialogue.ts) probe questions and indirect preferences that the supplied cases rarely exercise. [Cloud verification](https://github.com/swaroop2005/rescueos/actions/runs/51967308568) covered both evaluation routes and recovery after a lost response.

## Run it locally

Use Node.js 22.12+ and npm. For the rehearsal and integration tests, install PostgreSQL 15+ server tools including `pg_config`, `initdb` and `pg_ctl`. Run as a regular user with Bash.

```sh
npm ci
npm run dev
```

Visit [the local rehearsal](http://127.0.0.1:5173). It creates a disposable, socket-only database, applies the same migrations, and seeds 100 invented cases. Outbound TMS calls use a local simulator, hosted models are offline, and Agent lab starts without imported reports. No account, credentials or production database are needed. Stop with Ctrl+C to remove the rehearsal cluster. Restart the rehearsal after a server code change. Vite refreshes browser code automatically.

```sh
npm run build
npm test
npm run test:db
npm run scan
npm run evaluate -- /path/to/sample_conversations.jsonl
```

The [pilot pack](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip) stays outside this repository. Evaluation replays the 300 supplied scenarios against a simulated TMS and a recorded Monday. There are 130 distinct turn sequences including silence. The pack was inspected during design. Treat the score as an in-sample regression benchmark. Separate variation tests, live writes and a cloud runner check other failure modes.

**Rehearse the interface offline.** Stop the development server to free port 5173. After the browser installation, this command tests the interface against a fresh local database and simulated TMS. It ignores `RESCUE_URL`. The local write scenarios include a dropped response, operator takeover, a corrected appointment and STOP. The two checks that require deployed assets or imported benchmark results run separately on the public site.

```sh
npx playwright install chromium --only-shell
npm run test:ui
```

**Live verification creates disposable synthetic shipments.** Run it only against your intended RescueOS deployment. The scheduler check needs a populated demo with at least one silent handoff.

```sh
export RESCUE_URL=https://rescueos.swaroopchandraponnada999.workers.dev
npm run smoke -- "$RESCUE_URL" --all
npm run smoke:dialogue -- "$RESCUE_URL"
npm run verify:scheduler -- "$RESCUE_URL"
npx playwright install chromium --only-shell
npm run e2e
```

Set `SYNTHETIC_WRITES=1` for additional interactive browser tests. The default browser suite reads demo data, tests guest access and simulates a missing asset and a server cooldown. Run the write suite by itself, since the demo allows 10 new trials per network per minute. The manual [GitHub workflow](.github/workflows/verify.yml) needs no deployment secrets.
