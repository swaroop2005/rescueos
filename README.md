# RescueOS

[Try a rescue](https://rescueos.swaroopchandraponnada999.workers.dev/?try=1) · [Open the desk](https://rescueos.swaroopchandraponnada999.workers.dev) · [Discovery note](docs/discovery.md) · [Walkthrough](docs/walkthrough.md) · [Test a brand](https://rescueos.swaroopchandraponnada999.workers.dev/settings) · [Test results](docs/verification.md)

A customer asks for a morning delivery, then writes “Nahi, shaam ko” (no, in the evening). Which slot did the courier actually book?

RescueOS follows up on failed deliveries for the Dellivery pilot. It keeps the day the customer chose, asks them to confirm the new time and checks the courier's record. An operator can open the conversation and see exactly which change went through.

<p>
  <a href="docs/demo/customer.png"><img alt="The customer changes morning to evening in Hindi and sees the revised booking before confirmation." width="25%" src="docs/demo/customer.png"></a>
  <a href="docs/demo/desk.png"><img alt="The desk shows the exchange and a receipt with the approved evening window and one matching timeline entry." width="70%" src="docs/demo/desk.png"></a>
</p>

*The customer switches to evening in Hindi. The operator sees the approved time and the matching courier entry. Click either screenshot to enlarge it.*

## Test logins and feature status

**Guest access** opens automatically in a private browser window. No username, password or AI account is needed. Judges can try a rescue, take over that chat and test a copy of any brand’s settings. Saving rules across the desk requires owner access.

| Status | What to try |
|---|---|
| Live | [Chat](#try-it-in-two-minutes) in English, Hindi, Hinglish or Tamil. Review a slot, address and landmark, prepaid request or return. Check PIN coverage, reminders, STOP and the verified courier timeline. |
| Live | [Operator desk](#what-the-desk-shows), [private brand tests](#test-a-brand-without-signing-in) and [both judge endpoints](#judge-contract). |
| Recorded replay | Agent Lab shows the 300 supplied examples and estimated model cost. The benchmark uses a simulated courier. |
| Outside the pilot | Outbound voice, real WhatsApp messages, collecting payments and final delivery scans. |

[Local setup](#run-it-locally) · [Configuration example](.env.example) · [AI usage log](#ai-usage-log) · [Architecture](ARCHITECTURE.md)

## Try it in two minutes

Open the [guest demo](https://rescueos.swaroopchandraponnada999.workers.dev/?try=1) in a private window. You can play both the customer and the operator without signing in. Please use fictional details. The chat looks like WhatsApp and writes to a sandbox. It can't contact real customers or take payments.

1. Pick **Unreachable** and **Hinglish**, then **Open customer chat**.
2. Choose **Slot chunein**, pick a morning and select **Chat mein check karein**.
3. Before confirming, type **Nahi, shaam ko**. Check that the day stays the same and the time changes to evening.
4. Confirm once. Go to **Back to desk → View evidence**. Look for one evening visit. **Timeline** shows the correction, approval and courier response.

You can also start in English and ask “Sorry, which order is this?” Pick an offered date, then try “Once my shift ends”. Ask “Is that booked already?” before you agree. The assistant should explain that the visit still needs confirmation. Try “Actually, after lunch” and check the time again.

**For a handoff**, start another case. Choose **Open in new tab** and select **Take over** on the desk. Send a reply, check the customer tab and hand the conversation back. Type **STOP** to end contact.

## Test a brand without signing in

1. Open [Brand settings](https://rescueos.swaroopchandraponnada999.workers.dev/settings). Keep **Cash unavailable** selected in the preview and turn off **Switch to prepaid**.
2. Choose **Test configuration** and type “I want to pay online”. Look for **Handed off** and **No shipment changes**. No operator is notified.
3. Close the chat, turn prepaid back on and start a new test. Ask the same question. Only after confirmation should the result show **Prepaid requested · Verified**. No money moves.
4. Try **Formal**, make Tamil the default and choose **No preference**. Start a fresh test. Before replying, use **Skip to reminder** and **Skip to handoff**. The numbers on these buttons count from the opening message.

Each test gets a new fictional shipment and a private copy of the rules for one hour. It uses the same agent and writes to a separate courier sandbox account. It stays out of the inbox, metrics and automated judging cases. Close the chat to edit your draft. Reload the page to discard it.

## What the desk shows

| Open | What to check |
|---|---|
| [Overview](https://rescueos.swaroopchandraponnada999.workers.dev) | Open **Pilot scorecard** to see how long cases had already been waiting before the first message. |
| [Rescue inbox](https://rescueos.swaroopchandraponnada999.workers.dev/inbox) | Read the chat beside the shipment. **Unverified writes** lists changes that still need a courier check. |
| [Shipments](https://rescueos.swaroopchandraponnada999.workers.dev/shipments) | Filter by brand, issue, attempt or status. Use **Ctrl/⌘ + K** to find a tracking number. Saved views keep filters and sort order on this device. |
| [Agent lab](https://rescueos.swaroopchandraponnada999.workers.dev/lab) | Select a language and outcome to replay a redacted example. Compare hosted and offline results and estimated model cost. |
| [Brand settings](https://rescueos.swaroopchandraponnada999.workers.dev/settings) | Test the opening tone, languages, allowed actions and timers in a private chat. Only the owner can save settings for everyone. |

The demo starts with 2,000 synthetic non-delivery reports (NDRs). **Try a rescue** may pick up a shared case that already received its reminder. Once a guest claims a case, only that guest and the owner can open it. The totals include private cases, so the list you see can be smaller.

If you have the private operator key, open **Operator → Workspace access → Owner access** and sign in. Choose **Return to demo access** when you finish. Judges can use the guest demo without this key.

The desk counts a **recovery** once per contacted shipment that ends with a verified reattempt, address correction or prepaid request. A payment link can still be unpaid. Measuring actual deliveries or savings would require final delivery scans.

If a change is pending, open **Operator → Transport status**. It shows when the app last read reports and when it last verified a change. For a blocked update, keep the original operation ID and check the courier timeline before trying again.

## Judge contract

Both routes are live with `EVAL_ENABLED=true`. Use a tracking number (AWB) and test key from the same tenant on either the [replacement sandbox](https://em6eedf3kv.ap-south-1.awsapprunner.com/) or the [portal sandbox](https://d2fx6o52qv8n2b.cloudfront.net/). The two request bodies below work unchanged.

**Where the test key goes.** For a new `tms_` key, RescueOS checks a fixed public PIN on the replacement server. Only an explicit authentication rejection triggers the same check on the portal server. A portal key can therefore reach both official servers during setup. The shipment lookup, approvals and retries stay on the server that accepted it. To send a key to just one server, set the optional `X-RescueOS-Sandbox` header to `portal` or `replacement` on the start request. [Routing details](docs/architecture.md#which-sandbox-owns-the-shipment)

Send the key in the request body. Keep it and the conversation ID private. The judge routes work without a browser session or RescueOS account.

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

Send one message at a time. On confirmation, the app attempts the update and checks the result before replying. If the courier can't verify the change, the request stays pending or goes to the desk. Repeating the confirmation won't create another booking. STOP gets one acknowledgement and silences later messages and reminders.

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

The browser and the judge routes share a [coordinator](server/service.ts). When a report arrives, the assistant asks about the specific failure in English, Hindi, Hinglish or Tamil. If the customer stays silent, it sends one reminder and then hands the case to the desk.

1. [Interpret the message](server/agent/interpretation.ts). The private MCP tool `interpret_delivery` receives filtered words and a summary of the last question. STOP, consent and private fields stay local.
2. [Check the request](server/agent/planner.ts). The app checks the customer's words against the brand policy and available options. Delivery dates run from today through the next three days in India, excluding Sundays. For an address correction, try changing PIN `999999` to `600020` and check that the landmark survives.
3. [Write the reply](mcp/writing.ts). The second tool, `write_reply`, receives just the task, language, tone and conversational cue. The app [checks the wording](shared/reply-guard.ts) and fills in the facts. On the timeline you can see when the writer produced a new phrase, reused one or fell back to local text.
4. [Verify the change](server/tms/client.ts). PostgreSQL saves the approved action before the courier call. Retries use the same operation ID. If a response goes missing, RescueOS checks the shipment and timeline first.

[Architecture](ARCHITECTURE.md) · [Step through a correction](docs/architecture.md#following-a-customers-correction) · [Interface guide](docs/design.md) · [Research and references](docs/references.md)

## AI usage log

- **During development**, OpenAI Codex helped analyse the pilot pack, compare approaches and plan the architecture. It generated and revised TypeScript, SQL, the interface, MCP tools, tests, deployment scripts and docs. It also ran builds, deployed the app and helped diagnose lost responses and the sandbox migration.
- **Checking a failure**, a portal-issued key produced HTTP 401 against the replacement server. Codex reproduced it with a synthetic order, added support for both servers and tested the original request again. It returned HTTP 200 with one matching prepaid event. The routing decision uses the TMS response and the stored tenant, without a model call.
- **In the app**, Gemma on Cloudflare Workers AI handles interpretation and writing. Qwen on Groq provides a fallback. Neither model can approve a change or call the courier. The [paired examples](evaluation/dialogue.ts) compare decisions with and without a model.

## What passed

[Version 1.5.1](docs/verification.md#version-151-two-sandboxes) passed the live booking, corrected address, prepaid, return and STOP checks on each sandbox. The test read the shipment back from the server that issued the key.

[Version 1.5](docs/verification.md#version-15-private-brand-tests) added private brand tests. Two guest sessions tried opposite prepaid rules on the same brand. Direct courier checks covered all 16 combinations of action switches. The blocked requests made no changes. Each approved request produced one matching courier event.

[Version 1.4](docs/verification.md#version-14-reply-checks) matched all 300 supplied outcomes in both offline and hosted replays. The sample includes 130 distinct conversations and informed development. The replays use a simulated courier. Of 209 writing steps in the hosted run, 32 used new wording, 139 reused checked wording and 38 used local replies.

The [1.4 release workflow](https://github.com/swaroop2005/rescueos/actions/runs/51979844725) tested both judge routes against the real sandbox, including a lost response. A [separate run](scripts/conversation-smoke.ts) checked all five failure reasons in each of the four languages.

## Run it locally

Use Node.js 22.12+, npm, Bash and PostgreSQL 15+ server tools (`pg_config`, `initdb` and `pg_ctl`). Run as a regular user.

```sh
npm ci
npm run dev
```

Open [localhost:5173](http://127.0.0.1:5173). The server starts a temporary database with 100 fictional shipments and a courier simulator. Hosted inference is off and Agent lab starts empty. You don't need any keys. Vite reloads the UI automatically. Restart after server changes. Ctrl+C removes the temporary database.

For the last command, extract the [pilot pack](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip) outside the repo and supply the path to its conversation file.

```sh
npm run build
npm test
npm run test:db
npm run scan
npm run evaluate -- /path/to/sample_conversations.jsonl
```

Stop the dev server before running the local browser tests on port 5173. They use a fresh database and ignore `RESCUE_URL`.

```sh
npx playwright install chromium --only-shell
npm run test:ui
```

### Check a live deployment

The smoke tests create fictional shipments. The scheduler check needs a populated desk with at least one silent case already handed to an operator.

```sh
export RESCUE_URL=https://rescueos.swaroopchandraponnada999.workers.dev
npm run smoke -- "$RESCUE_URL" --all
npm run smoke -- "$RESCUE_URL" --all --portal
npm run smoke:dialogue -- "$RESCUE_URL"
npm run smoke:dialogue -- "$RESCUE_URL" --portal
npm run verify:scheduler -- "$RESCUE_URL"
npx playwright install chromium --only-shell
npm run e2e
SYNTHETIC_WRITES=1 npm run e2e -- -g 'private brand test'
```

The `--portal` switch changes where the test creates shipments and checks results. It leaves the requests sent to the judge endpoints unchanged.

The browser suite uses read-only checks by default. The last command creates private test shipments. Brand tests allow eight starts per session per minute. **Try a rescue** has a separate limit of ten shared cases per network per minute.

See the [deployment guide](docs/deployment.md) for secret setup, free limits and rollback. [`.env.example`](.env.example) lists the settings. The manual [GitHub workflow](.github/workflows/verify.yml) runs without deployment secrets.
