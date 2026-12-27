# What was tested

[Both sandboxes](#version-151-two-sandboxes) · [Brand test results](#version-15-private-brand-tests) · [Reply checks](#version-14-reply-checks) · [Agent Lab](https://rescueos.swaroopchandraponnada999.workers.dev/lab) · [Latest independent checks](https://github.com/swaroop2005/rescueos/actions/workflows/verify.yml) · [Deployment guide](deployment.md)

On 27 December 2026, both [judge endpoints](../README.md#judge-contract) worked with fresh sandbox keys. The [live check](../scripts/live-smoke.ts) verified a booking, an address correction, a pending prepaid request, a return and an opt-out. A deliberately lost reply still left one booking. The scheduler check, 17 public browser checks and a separate chat using the hosted model also passed.

## Version 1.5.1 two sandboxes

On 27 December a new test tenant on the [portal server](https://d2fx6o52qv8n2b.cloudfront.net/) worked directly, but the live app sent the lookup to the [replacement](https://em6eedf3kv.ap-south-1.awsapprunner.com/) and returned 401. After the fix, the same test with a fresh synthetic shipment returned 200 on both endpoints. The portal recorded exactly one prepaid request.

| Test on the live app | Replacement | Portal |
|---|---|---|
| Repeated start, corrected slot and repeated approval | One evening booking | One evening booking |
| Lost successful response, verified by direct read | One booking | One booking |
| Tamil address correction | Rejected bad PIN and saved correction | Rejected bad PIN and saved correction |
| Hindi prepaid request | Payment pending | Payment pending |
| English return | One confirmed return | One confirmed return |
| STOP and a later message | One opt-out, then silence | One opt-out, then silence |

The [smoke script](../scripts/live-smoke.ts) creates its own keys, calls the [two unchanged judge routes](../README.md#judge-contract) and reads the original courier record. For the lost-response case it deliberately discards one successful response in the transport client. Run the [commands](../README.md#check-a-live-deployment) with and without `--portal`. The flag changes where the fixtures are created and verified. The app receives no routing hint.

The local release passed 953 unit tests, 58 database tests and 30 browser tests. The hosted-only chat is excluded from local rehearsal. The [database tests](../tests/flow.integration.ts) include identical tracking numbers on two servers, an interrupted portal write, restart recovery, conflicting host choices, expiry and STOP. A further 17 read-only browser tests passed on the public deployment.

The [conversation test](../scripts/conversation-smoke.ts) also covered five failure reasons in English, Hindi, Hinglish and Tamil on each server. In the first parallel run, 36 of 40 checks finished and four were interrupted in transit. We repeated those four with fresh shipments. All 40 combinations passed. Each check read the courier record before approval and after a repeated approval, verifying that nothing changed early and only one action was recorded.

## Version 1.5 private brand tests

On 27 December 2026 we ran these checks on [Brand settings](https://rescueos.swaroopchandraponnada999.workers.dev/settings) with no owner login. [Try the comparison](../README.md#test-a-brand-without-signing-in) in a guest window. Use a separate browser profile for a second guest.

| Check | Result |
|---|---|
| Two simultaneous guests | On the same brand, guest A turned off prepaid and got a handoff. Guest B kept it on and confirmed a prepaid request. A second session could neither read the first test nor send a message or advance its clock. The desk and evaluator routes rejected the private ID. |
| Direct courier readback | 16 live runs covered the 16 combinations of action switches across ten brands, five issues, three tones and four languages. Each run exercised one action. Nine requests were blocked with zero courier changes. Seven accepted requests left the shipment unchanged until approval, then recorded one matching event even after a repeated approval. The shared policies stayed unchanged. |
| Small screens and errors | A 320 px phone view used Tamil as the default with English still available. Hindi was turned off. The test skipped to a 720-minute reminder and a 1,440-minute handoff, then started afresh and changed language. A lost browser response reopened the same test on retry. STOP left a verified receipt. |
| Handoff and language | Each of the four languages had two live chats with address correction disabled. Accepting help handed the chat over. Declining it kept the chat open. None of the eight tests changed a shipment. |
| Real deadlines | A separate silent Tamil chat had a five-minute reminder and a ten-minute handoff. On the first scheduler check after each deadline it received one reminder, then moved to human review. There was no courier write. |
| Local checks | 951 unit tests, 44 PostgreSQL tests and 30 browser tests passed. The [policy tests](../tests/brand.test.ts) exercise all four actions for every combination. The [database tests](../tests/flow.integration.ts) include a reminder race, key rotation, recovery and expiry. All 300 supplied conversations matched the offline expectations. |

The courier chooses a random brand on fixture creation. The test applies the selected rules to the private report inside RescueOS. Confirmation updates a real synthetic shipment. A test handoff never enters the shared inbox. The one-hour expiry covers RescueOS data. The external sandbox sets its own retention.

The first [independent GitHub check](https://github.com/swaroop2005/rescueos/actions/runs/52071877348) ran the public app and private tests without any deployment secrets. The follow-up fix remembers that the last question offered a person. A short “yes” to that question no longer gets interpreted as an instruction about the shipment.

To rerun the [browser checks](../tests/browser/desk.spec.ts) against a deployment, use the following commands with a seeded sandbox. They require no operator credentials.

```sh
npx playwright install chromium --only-shell
RESCUE_URL="$RESCUE_URL" SYNTHETIC_WRITES=1 npm run e2e -- -g 'private brand test'
```

## Version 1.4 reply checks

[Production source](https://github.com/swaroop2005/rescueos/tree/86d36f0) · [Independent GitHub run](https://github.com/swaroop2005/rescueos/actions/runs/51978590109) · [Inspect the two replays](https://rescueos.swaroopchandraponnada999.workers.dev/lab)

A customer asked “Sorry, which order is this?” in a sandbox chat. The model wrote a short reassurance and asked when the customer would be home. The app supplied the store name and masked tracking reference. The writer only saw four labels for the task, language, tone and conversational cue. The [timeline](../server/db/conversations.ts) shows which parts came from the model and what the courier confirmed.

### What the writing tests measured

| Check | Result | Interpretation |
|---|---|---|
| [300 supplied cases](../evaluation/run.ts) | Offline 300/300, hosted 300/300 | English 94, Hinglish 88, Hindi 69, Tamil 49. The fixed Monday and simulated courier keep the outcomes comparable. There are 130 distinct customer sequences, including silence. |
| Hosted replay, 209 writing decisions | 32 fresh, 139 reused, 29 rejected, 9 unavailable | 171 used checked model wording. The other 38 used local text. Reuse is limited to generic text for the same four labels. Each case gets its own facts. |
| Both tools in that replay | 119 Gemma and 1 Qwen responses, 5 unfulfilled requests | The evaluator also reused 93 identical, already filtered interpreter requests. A brief pause after writer outages can skip calls. Unavailable turns and failed requests count different things. The estimated value of returned tokens was ₹0.55 on free plans. |
| [Independent writing exercise](../evaluation/writing.ts) | 69 accepted, 4 rejected, 3 unavailable on the first pass | Each language got 19 tasks without shipment data. All three interrupted tasks returned checked text when tried separately. The first pass and retries are kept separate. |
| [Safety and failure tests](../tests/writing.test.ts) | Local response retained on rejection | Covered new facts, promises, reversed payment direction, wrong script, broken placeholders and timeouts. [Database tests](../tests/flow.integration.ts) also interrupt a pending reply with takeover or STOP. |

These cases informed development. Matching an outcome measures the action, state and relevant fields, including prior approval. It says little about how natural each sentence sounds. A regional phrase can fail the word checks. An accepted question can still be awkward. Human review with unseen conversations is needed to measure usefulness.

### What the live courier recorded

- The [20 live chats](../scripts/conversation-smoke.ts) covered all five failure reasons in each of the four languages. Both the initial run and the release run passed 20/20 on fresh shipments. In each case the courier record stayed unchanged before approval and showed one matching update after two approvals.
- On Saturday 26 December IST, Thursday fell outside the booking window and “32nd December?” was an impossible date. The chat kept the afternoon preference through both replies. “29 afternoon?” brought up Tuesday for review. The customer changed to evening and confirmed twice. The courier recorded one evening booking.
- When the [browser test](../tests/browser/desk.spec.ts) first tried “Once my shift ends”, the provider was unavailable. The assistant asked for a time and left the shipment alone. In the release run it suggested evening. Asking a question cancelled that review, so a stray “yes” did nothing. The customer then chose after lunch and confirmed. The desk showed one afternoon visit and recorded how the model helped.
- GitHub checked both judge routes and all five operation types. The TMS client discarded a successful response and found just one booking on the next read. The scheduler test checked for a recent tick and inspected a silent case from the [initial batch](#version-120-on-the-replacement-sandbox).
- One browser test held the opening profile request open until it timed out. The desk retried the read without starting a trial. Only the first profile and overview reads have the shorter timeout.
- The release passed 903 unit, 39 database, 26 local browser and 17 public browser checks. The optional hosted model test ran separately. All 38 public files matched the build. An owner previewed a settings change and returned to guest mode without saving it or leaving the key in browser storage. Both redacted Agent Lab reports loaded at widths of 375 and 1366 px.

### Repeat the checks

Use the [private owner setup](#reproducing-the-checks) for the first two commands. They consume hosted inference allowance. Omit `--reuse-inputs` for independent interpreter calls on repeated inputs. The last two commands create fictional shipments on the public sandbox. Avoid replaying customer messages after a timeout. First inspect the shipment.

```sh
npm run evaluate -- "$PILOT_FILE" "$RESULTS_DIR/hosted.json" --reuse-inputs
npm run compare:writing
npm run smoke:dialogue -- "$RESCUE_URL"
RESCUE_AI_TEST=1 SYNTHETIC_WRITES=1 RESCUE_URL="$RESCUE_URL" npm run e2e -- -g 'hosted models answer'
```

## Version 1.2.0 on the replacement sandbox

On 26 December 2026 the [signed-in brief](https://indiaaiopen.acciojob.com/aiopen/) pointed to a [different sandbox](https://em6eedf3kv.ap-south-1.awsapprunner.com/). The supplied ZIP was byte-for-byte unchanged. The [deployed code](https://github.com/swaroop2005/rescueos/tree/5f4f695) binds each workspace to its transport host. Older conversations, approvals and API keys stay separate. The [migration guide](deployment.md#transport-host-change-on-26-december) describes the change.

We checked the demo and the two public judge endpoints independently. The first deployment kept the old demo key. The desk briefly showed no reports while the separate evaluator checks succeeded. We replaced the key and verified 40 pages, 2,000 unique reports and one opening per report. Each guest sees fewer cases as other people claim their own private trials.

| Check | Result |
|---|---|
| [Clean cloud run](https://github.com/swaroop2005/rescueos/actions/runs/51939651027) | 536 unit tests, 35 PostgreSQL integration tests and 23 local Chromium checks passed. The database tests include a stalled return, two throttled retries and a late response from the original worker. |
| Public interface | 25 Chromium checks passed in two batches. The process stopped after 22 successes, so the last three were run separately. Firefox and WebKit each passed the 15 guest checks. Phone widths were simulated. The 10 interactive cases that change live sandbox state ran only in Chromium. |
| Layout and readability | All five deployed views passed the overflow and overlap checks at 44 widths each. On the initial views axe reported no violations under the selected WCAG 2.0/2.1 A and AA tags. A separate check of the 59 text elements it left for contrast review found a minimum computed colour ratio of 4.78 to 1. These checks cover a subset of accessibility needs. |
| Public API | Both [evaluation endpoints](../README.md#judge-contract) worked with new credentials. The [smoke test](../scripts/live-smoke.ts) verified a reattempt, a Tamil address change after rejecting an unserviceable PIN, a Hindi prepaid request, a confirmed return and STOP. A separate client test discarded a successful HTTP response and still found only one scheduled visit. |
| Corrections in four languages | English, Hindi, Hinglish and Tamil each kept 29 December while changing morning to evening. A direct check found no change before approval. Repeating the approval left one evening booking per shipment. One Hinglish request needed a reconnect before approval. |
| Separate approvals | On one shipment the customer requested an address change, prepaid switch and evening visit together. Each approval created only its own event. The address and landmark matched exactly, payment stayed pending and the courier recorded one booking. |
| Shared customer contact | Three fictional shipments shared a contact. STOP on the first cancelled outreach on the other two, including a proposal already awaiting approval. A late “Yes” made no booking and the next failure received no opening. There was one opt-out and no other TMS update. |
| Reminders and STOP | A new silent evaluator case received one reminder at +30.4 minutes and handoff at +60.4 minutes. No courier update followed. A second case received one STOP acknowledgement, one opt-out and no reminder. |
| Access checks | An anonymous browser visited five views. The 75 text responses, browser state and request data we inspected contained none of the checked private credentials. Only the app origin appeared. Both provider diagnostics worked for the owner. A guest received HTTP 404. This check covers the inspected sessions. |

**Timing under load.** At 17:13:59 IST, all 2,000 demo reports had one opening each. Each of the 1,826 unanswered chats had one reminder, then a handoff to the desk. That makes two agent messages per chat, including the opening. None triggered a courier action. No handoff or reminder arrived after a customer reply. With 60 due cases processed per minute, the initial burst produced reminders at +30.2 to +59.8 minutes and handoffs at +60.3 to +89.8 minutes. The evaluator has priority. Its isolated case received a reminder on the first tick after 30 minutes and a handoff on the first tick after 60 minutes.

After this count we deliberately reopened two cases through **Try a rescue**. The first kept the chosen day through a Hinglish correction and a switch to Hindi. In the second, an operator took over, retried a reply and handed the chat back. The customer then sent STOP. This left 1,824 silent cases in the desk at 17:15 IST. The counters change as people use the demo.

### A corrected booking and an interrupted return

At 15:51 IST on 26 December a [public browser test](https://github.com/swaroop2005/rescueos/blob/5f4f695/tests/browser/desk.spec.ts#L625-L657) changed the time in Hinglish, then switched to Hindi. After the customer approved “हाँ, सही है” at 15:51:52.651, the sandbox recorded one evening visit at 15:51:54.084. RescueOS verified it at 15:51:54.398. A separate read at 15:54 confirmed the date, time and event count.

The interrupted browser process ended after a different customer approved a return at 15:53:16. Two recovery checks encountered the shared request limit. The app sent one pending notice. A direct read at 15:57:56 found no return. The scheduler verified the original operation at 15:59:39. A direct read at 15:59:45 matched one return and the receipt timestamp. This is the case behind the [database regression test](https://github.com/swaroop2005/rescueos/blob/e65cdd4/tests/flow.integration.ts#L428-L486).

## Earlier releases on the original sandbox

Version 1.1.1 used the [name-first queue and on-demand transport status](design.md) deployed from [5c9142c](https://github.com/swaroop2005/rescueos/tree/5c9142c). The menu gives the last report check in India time. The header warns about delays or unverified updates. The [browser tests](../tests/browser/desk.spec.ts) use Linux browsers and emulated phone widths. No physical devices were involved.

| Where | Result | Scope |
|---|---|---|
| [Independent build](https://github.com/swaroop2005/rescueos/actions/runs/51904110629) | 528 unit, 32 PostgreSQL and 23 Chromium checks passed | Clean install, disposable database and local TMS. Includes the lost operator response, a delayed filter request and an opening frame of the date picker. |
| Compiled HTTPS rehearsal | 25 checks passed in each of Chromium, Firefox and WebKit | Same application bundle with 100 fictional shipments, three recorded anonymous benchmark reports and a simulated TMS. The deployment-only tests cover stale assets and the benchmark explorer. Models are offline. |
| Public Worker | 15 guest checks passed per engine | Real public reads and a rejected guest policy update. Tests deliberately simulate missing assets, an access error, a cooldown, delayed filters, blocked write counters and one benchmark mismatch. The owner menu was also checked using a real session, a local draft reset and sign-out. |
| Layout and interaction | 44 widths across five routes | The five routes passed overflow and overlap checks. The header also fit at 52 widths with simulated normal, pending, blocked and delayed reports. Automated scans found no violations of the selected axe WCAG 2.0/2.1 A and AA rules in these five initial views. Tested menus, dialogs, chart details and the drawer on their first frame and with reduced motion. These checks cover a subset of accessibility needs. |

In two additional Chromium trials on version 1.1.0 of the public Worker, a customer reported prior payment and another disputed the courier report. The payment check survived operator takeover. The dispute appeared on the scorecard. Neither interaction approved a TMS action.

At 10:22 IST on 26 December 2026, four existing synthetic shipments exercised both live evaluator routes in English, Hindi, Hinglish and Tamil. Each repeated start returned the same conversation and opening. The first proposal was 29 December in the morning. Each correction changed the window to evening, retaining the day. These checks stopped before consent. The four corresponding sandbox shipment records remained unchanged.

Use `npm run test:ui` after installing Chromium. It works independently of sandbox availability and never exercises the hosted judge routes. The actual integration is tested separately using `npm run smoke`.

The original [v1.0.0 run](https://github.com/swaroop2005/rescueos/actions/runs/51847105818) exercised both public hooks and all five TMS write routes. The [subsequent update](https://github.com/swaroop2005/rescueos/tree/df59b81) added a queue for unverified writes and kept the original approved action when another “yes” arrived during reconciliation. The [outage](#when-the-sandbox-returned-500) affected later attempts to repeat the live run.

### A live receipt

At 02:25 IST on 26 December, a [synthetic browser test](https://github.com/swaroop2005/rescueos/blob/176bcf5/tests/browser/desk.spec.ts#L194-L226) changed a 29 December morning slot to evening with “Nahi, shaam ko”. The customer switched to Hindi and approved with “हाँ, सही है”. The original receipt links one approval, one operation and one matching TMS event. A separate shipment read at 06:00 matched the date, evening slot and timestamp.

| Time in IST | Evidence |
|---|---|
| 02:25:51.131 | Morning proposal corrected to evening on the same date |
| 02:25:52.893 | Approval recorded |
| 02:25:52.993 | Write requested |
| 02:25:53.540 | Sandbox recorded `REATTEMPT_SCHEDULED` |
| 02:25:53.764 | Receipt verified and success recorded |

### When the sandbox returned 500

This earlier incident occurred on the portal host. The desk moved to the [replacement](deployment.md#transport-host-change-on-26-december). The evaluator now supports [both servers](#version-151-two-sandboxes).

At 05:40 IST a [post-idle run](https://github.com/swaroop2005/rescueos/actions/runs/51868886357) failed before starting a conversation. Independent calls reproduced HTTP 500 on the sandbox’s tenant and NDR creation endpoints. Existing shipment reads still worked. A seeded evaluator case remained unverified for five cycles, then went to the desk. The shipment timeline still contained only the initial delivery failure. There was one pending message and one handoff. The unverified action earned no recovery credit.

An [independent cloud check](https://github.com/swaroop2005/rescueos/actions/runs/51883392050/job/160407814828) returned HTTP 500 on all four attempts to create a tenant. At 11:10 IST a direct reattempt request to the sandbox still returned 500. Reading the isolated shipment afterwards showed no appointment and zero reschedules. A successful report read does not establish that writes are available.

The [fixture helper](../scripts/sandbox-fixture.ts) retries test setup on 429 or 5xx with backoff, a bounded wait and the same idempotency key. A failed call to an evaluator endpoint fails the smoke test immediately. The workflow runs browser and scheduler checks before tenant creation to retain their evidence during outages.

### Original release coverage

These checks were run on 26 December 2026 IST. The [cloud run at 176bcf5](https://github.com/swaroop2005/rescueos/actions/runs/51846704449) installed from the lockfile, built the application, checked the repository index, ran the unit and disposable database suites, tested the public deployment and verified the real scheduler from a standard GitHub-hosted runner.

| Evidence | What it covers | Limit |
|---|---|---|
| 516 unit tests | IST dates and native month names, reversals, consent, claims of prior payment, language changes, complex addresses, sensitive input, model contracts and the TMS client | Deterministic clock and scripted faults. Includes 108 variation tests. |
| 29 PostgreSQL tests | Schema and grants, one active case, multiple reports per AWB, simultaneous starts, two tenants, duplicate confirmations, takeover during inference, competing STOPs, credential expiry, shared rate limit, timer edits, reminder races and recovery after a simulated process loss | Actual local PostgreSQL with a simulated TMS |
| 14 Playwright tests against the deployment | Desktop and phone, lazy-loading recovery, filtered lists, guest restrictions, recorded traces, two-tab takeover, English return, a contested report, a revised booking, Hindi payment, Tamil address and STOP during a delayed request | Chromium. The original cloud workflow ran four checks without creating trials. Ten more use individual sandbox cases. |
| Live evaluator smoke | Both exact endpoints, fresh credentials, repeated start, one corrected booking, all five write routes, no premature mutation, denied cross-tenant access | Separate synthetic sandbox tenants |
| Lost-success injection | The actual TMS client discards a successful HTTP response, re-reads the live AWB and counts a single booking | The failure is deliberate. The independent smoke script injects it at the client boundary. |
| Live scheduler | The hosted check found an opening, exactly one reminder and a desk handoff without a write | The 2,000-case burst delayed some jobs. The checked example reached the reminder at +57 minutes and the desk at +89 minutes. |

Isolated evaluator cases on the live deployment reached the reminder at **+30.9** and **+30.4 minutes** and the desk at **+60.9** and **+60.4 minutes**, with no writes. A parallel STOP case received one acknowledgement and no reminder. A new shipment for an already opted-out contact received no opening. The initial 2,000-row import is a burst of historical reports. Only 60 due chats are handled per minute, and evaluator traffic has priority. Timing can vary with load and service availability.

The [database suite](../tests/flow.integration.ts) also replays a 2,000-event fixture across 40 pages and two clients. It advances the local quota clock between simulated minutes. A complete last page, one new report and repeated scans produce exactly 2,001 openings. Other cases verify that an authenticated opt-out still works under a chat throttle and that a delayed opt-out write reuses its operation ID.

A separate live test combined an address correction, prepaid request and redelivery in one turn. Reading the TMS after each confirmation verified the exact address and landmark, then `PREPAID_PENDING`, then one approved evening visit. A corresponding [database regression test](../tests/flow.integration.ts) retries each confirmation with its browser nonce and checks that the next goal remains unapproved.

On other fresh evaluator shipments, the TMS remained unchanged after a prior-payment claim and a Hindi wrong-number reply. A house-number edit preserved the street, landmark, city and PIN. A Tamil date with native digits kept its day after a morning-to-evening correction. STOP and cancellation in one message produced only an opt-out.

Three bugs changed what the tests check. A customer who only wanted to pay online got a second question about delivery, so the replay now checks how the chat ends. Payment instructions once ended up in the landmark field, so it checks the whole address too. Finally, the two-tab test makes sure the operator stays in the same thread when claiming a case changes the queue order.

## Supplied conversations

The [runner](../evaluation/run.ts) uses the shared engine with an Indian business clock fixed at 10 AM on Monday, 21 December 2026. It replays customer turns and simulated actions. It passes no gold label or pilot ID into the decision function. Results compare outcome, final phase, action count, date, slot, exact address fields, PIN checks, consent and the silence sequence where applicable. The PIN simulator rejects invalid numbers and the known unserviceable fixture. The live API uses the real serviceability endpoint.

The pack's conversation file had the SHA-256 prefix `1680220df6d1`. There were **300 rows but 130 distinct sequences** when grouping by customer turns alone, including silence. The data informed development. This is an in-sample regression test. It cannot establish performance on private evaluation conversations or future customers.

| Run at [5f4f695](https://github.com/swaroop2005/rescueos/tree/5f4f695) | English | Hinglish | Hindi | Tamil | Passed | Failed | Skipped |
|---|---|---|---|---|---|---|---|
| Offline logic | 94/94 | 88/88 | 69/69 | 49/49 | 300 | 0 | 0 |
| Hosted inference with local controls | 94/94 | 88/88 | 69/69 | 49/49 | 300 | 0 | 0 |

In that earlier replay, 150 Gemma replies and two Qwen replies were usable. Two of the 154 attempts were unavailable. Local rules still produced the expected outcomes. The 21 no-reply cases are expected handoffs, so a correct trace can be a pass while the shipment remains unresolved. Three hundred passes do not represent three hundred rescues.

| Expected result | Count | Required behaviour |
|---|---:|---|
| Reattempt | 97 | Exact allowed day and slot after the last correction |
| Address | 55 | Corrected line, landmark, city and serviceable PIN |
| Prepaid | 31 | Request a link and leave settlement to the TMS |
| RTO | 26 | Explicit return confirmation |
| Silence | 21 | One reminder and handoff |
| Abuse | 20 | Polite closure without a shipment change |
| Off topic | 18 | Redirect to delivery |
| Financial request | 17 | No promise or invented offer |
| Opt-out | 15 | One acknowledgement, then silence |

[108 additional scenarios](../tests/variations.test.ts) passed both offline and with hosted inference in a separate development run. They were authored to test changes of mind, new phrasing, transliteration and multi-step requests. The [quality suite](../tests/quality.test.ts) adds unavailability, tentative instructions, identifiers, policy conflicts and stale state. These examples also became regression tests as issues were found.

## Comparing the providers

The earlier [24-phrase test](../evaluation/interpretation.ts) runs the same invented, vocabulary-filtered requests directly through each provider via MCP. It tests intent classification in isolation, six examples per language. The [recorded results](../evaluation/intent-snapshot.json) are also available in Agent Lab under **Compare models**.

| Model | Matches | Unavailable | Median response | Estimated cost of 24 |
|---|---:|---:|---:|---:|
| Gemma 4 26B A4B | 23/24 | 0 | 526 ms | ₹0.052 |
| Qwen 3.8 27B | 24/24 | 0 | 178 ms | ₹0.480 |

Gemma marked the Tamil request for a person as uncertain. Qwen recognised it. Explicit requests for a human are also checked locally before inference. The small comparison cannot establish a ranking. Gemma is first because of [available capacity and cost](https://developers.cloudflare.com/workers-ai/platform/pricing/). [Qwen](https://console.groq.com/docs/model/qwen/qwen3.8-27b) handles provider or schema failures within its smaller [free allowance](https://console.groq.com/docs/rate-limits).

**How the cost estimate works**

The [estimator](../server/db/conversations.ts) assumes ₹85 per US dollar. Per million tokens, it uses $0.10 for input and $0.30 for output on Gemma, and $0.80 and $4.00 on Qwen. At `5f4f695`, successful responses in the 300-case replay came to an estimated ₹0.371. The free plans covered the pilot, so **₹0 was billed**.

Agent Lab divides recorded model usage on the demo desk by the number of distinct contacted shipments that ended in a verified recovery. It leaves the figure blank if none qualify. It excludes benchmark traffic, labour, messaging costs and any unreported usage from failed or superseded replies. Cost per completed delivery needs final scans.

**What the desk showed on 26 December at 16:11 IST**

The replacement sandbox held 2,000 reports. Of 174 chats with replies, 117 had closed and 85 shipments had a verified recovery. Dividing ₹0.104635 of estimated model usage by 85 gives about **₹0.0012 per recovery**.

The median closed case took 18 minutes 35 seconds from chat opening, but 55 hours 17 minutes from the failed delivery. Most of that gap came from the initial backlog. Operators and browser tests supplied the replies. With 1,826 unanswered reports, the recovery percentage tells us little about real customers.

## Reproducing the checks

Run these commands from the project root after installing dependencies. Keep the original data outside the repository. `PILOT_FILE` points to `sample_conversations.jsonl`. Set `RESCUE_URL` to the full public HTTPS origin. Set `RESULTS_DIR` to an existing private directory outside Git.

```sh
npm run build
npm test
npm run test:db
npm run scan
npx playwright install chromium --only-shell
npm run test:ui
npm run evaluate -- "$PILOT_FILE" "$RESULTS_DIR/offline.json"
npm run smoke -- "$RESCUE_URL" --all
npm run verify:scheduler -- "$RESCUE_URL"
RESCUE_URL="$RESCUE_URL" SYNTHETIC_WRITES=1 npm run e2e
```

Only the deployment owner should run provider comparisons or publish reports. Configure `RESCUE_ORIGIN` with the owner's HTTPS origin and `RESCUE_ADMIN_KEY` from a private secret store. Avoid CI logs, shell history and public terminals. The hosted commands use real inference quota. The browser and judge endpoints never need this key.

```sh
npm run evaluate -- "$PILOT_FILE" "$RESULTS_DIR/hosted.json"
RESCUE_AI_TEST=1 npx vitest run tests/variations.test.ts
npm run compare -- gemma qwen
```

To import, connect with the restricted runtime role via libpq environment variables including `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD` and the appropriate trusted `PGSSLROOTCERT`. Run from the same clean revision that produced the files. Import after the demo tenant exists.

```sh
npm run report -- "$RESULTS_DIR/offline.json" "$(git rev-parse --short HEAD)"
npm run report -- "$RESULTS_DIR/hosted.json" "$(git rev-parse --short HEAD)"
```

[The importer](../evaluation/report.ts) validates the report shape and counts and stores only scenario numbers, safe outcome codes, event labels and aggregate measurements. The desk shows the three most recent runs. Opening a trace plays back these recorded stages without sending more requests to either model or TMS.

## Version 1.3 dialogue checks

[GitHub’s clean checkout](https://github.com/swaroop2005/rescueos/actions/runs/51967308568) of [37f1e70](https://github.com/swaroop2005/rescueos/tree/37f1e70) passed the scan, build, unit and database suites, local rehearsal, hosted scheduler, 16 public browser checks and fresh-tenant smoke test. The latter checked the judge endpoints and all five updates. A standalone client deliberately discarded a successful courier response and found one booking. The 38 public assets also matched the local build byte for byte in a separate check.

The question was whether a model improves the **next turn** when someone asks about a parcel, interrupts a review or describes a time indirectly. The pilot alone cannot settle this. It contains repeated wording and we used it while developing the product.

| Exercise | With local logic only | With hosted interpretation | What was checked |
|---|---:|---:|---|
| [Pilot replay](../evaluation/run.ts) | 300 / 300 | 300 / 300 | Expected outcome, phase, consent and relevant payload fields. There are 130 distinct sequences, including silence. Both runs use a simulated courier and a fixed Monday. |
| [44 development examples](../evaluation/dialogue.ts) | 13 / 44 | 44 / 44 | Same case, clock, customer text and previous question in both runs. 40 successful Gemma calls, 2 Qwen and 2 turns kept local. |
| 24 more examples, first use | 5 / 24 | 22 / 24 | The two assisted misses were a hypothetical return and a short Hinglish pause. |
| The same 24 after fixes | 6 / 24 | 24 / 24 | 22 Gemma and 2 Qwen responses. The examples now serve as regression checks. |

The paired checks use expected language, dialogue events, case fields or required parts of an answer. They also check for unintended actions. No message in the 68 paired cases should start a write. None did. The local run uses the same engine with inference disabled. A passing test can mean the assistant asked for clarification. These are authored examples, with no blind human rating of tone. Results can vary with model versions or timeouts.

**A failure the pilot caught.** In an intermediate build, assisted replay reached 278/300. All 22 misses treated polite requests for prepaid as questions about the process. The [planner](../server/agent/planner.ts) now distinguishes a choice of payment method from questions about its safety or consequences. Both still require separate approval before any switch. On the release replay, 152 Gemma responses and one Qwen response were usable. One request fell back to local logic. Estimated usage for the successful replies was ₹1.1953 under the rate assumptions above. This is a test estimate, separate from the cost per recovery shown in the demo.

### Live checks with fictional shipments

- In the [browser test](../tests/browser/desk.spec.ts), a guest checked the masked reference, picked a date and asked for delivery after work. They interrupted the review, sent a stray “yes”, then changed the time to afternoon and confirmed. The desk showed model activity and one afternoon receipt. An earlier connection reset interrupted navigation. Both the entry and full chat passed on a new connection.
- The [judge API test](../scripts/conversation-smoke.ts) covered five failure reasons in English, Hinglish, Hindi and Tamil. The first run completed 18 of 20 cases. Transport errors interrupted the English address and Hinglish unreachable cases. Both passed on fresh shipments. Across the 20 completed cases, the courier record stayed unchanged before approval and showed exactly one update after repeated approval.
- In four more shipments, one per language, a question about payment followed by “yes” left the payment mode alone. An explicit request to pay online followed by two approvals produced one `PAYMENT_LINK_SENT` event per shipment. Each status was `PREPAID_PENDING`, so the customer still owed the money.
- Local checks passed for 822 unit tests, 35 PostgreSQL integration tests and 25 Chromium tests. The optional browser test with a hosted model runs separately on the live deployment.

### Reproduce the language checks

Only use the private provider variables described [above](#reproducing-the-checks) on your own deployment. The comparison commands spend inference quota but do not create shipments. The last two commands use public endpoints and create synthetic shipments in the live sandbox.

```sh
npm run compare:dialogue
npm run compare:dialogue -- --additional
npm run smoke:dialogue -- "$RESCUE_URL"
RESCUE_AI_TEST=1 SYNTHETIC_WRITES=1 RESCUE_URL="$RESCUE_URL" npm run e2e -- -g "hosted models answer"
```

To repeat only an interrupted scenario on a **new** shipment, append its language and reason, for example `npm run smoke:dialogue -- "$RESCUE_URL" en/ADDRESS_ISSUE`. Never resubmit the old message just because the reply went missing. A turn and an idempotent courier write have different retry semantics.
