# What was tested

[Agent Lab](https://rescueos.swaroopchandraponnada999.workers.dev/lab) · [Independent run](https://github.com/swaroop2005/rescueos/actions/runs/51846704449) · [Deployment guide](deployment.md)

## Release checks

These checks were run on 26 December 2026 IST. The [cloud run at 176bcf5](https://github.com/swaroop2005/rescueos/actions/runs/51846704449) installed from the lockfile, built the application, checked the repository index, ran the unit and disposable database suites, tested the public deployment and verified the real scheduler from a standard GitHub-hosted runner.

| Evidence | What it covers | Limit |
|---|---|---|
| 516 unit tests | IST dates and native month names, reversals, consent, claims of prior payment, language changes, complex addresses, sensitive input, model contracts and the TMS client | Deterministic clock and scripted faults. Includes 108 variation tests. |
| 29 PostgreSQL tests | Schema and grants, one active case, multiple reports per AWB, simultaneous starts, two tenants, duplicate confirmations, takeover during inference, competing STOPs, credential expiry, shared rate limit, timer edits, reminder races and recovery after a simulated process loss | Actual local PostgreSQL with a simulated TMS |
| 14 Playwright tests against the deployment | Desktop and phone, lazy-loading recovery, filtered lists, guest restrictions, recorded traces, two-tab takeover, English return, a contested report, a revised booking, Hindi payment, Tamil address and STOP during a delayed request | Chromium. The cloud workflow runs four checks with no browser writes. Ten more use individual sandbox cases. |
| Live evaluator smoke | Both exact endpoints, fresh credentials, repeated start, one corrected booking, all five write routes, no premature mutation, denied cross-tenant access | Separate synthetic sandbox tenants |
| Lost-success injection | The actual TMS client discards a successful HTTP response, re-reads the live AWB and counts a single booking | The failure is deliberate. The independent smoke script injects it at the client boundary. |
| Live scheduler | The hosted check found an opening, exactly one reminder and a desk handoff without a write | The 2,000-case burst delayed some jobs. The checked example reached the reminder at +57 minutes and the desk at +89 minutes. |

An isolated evaluator case on the live deployment reached the reminder at **+30.9 minutes** and the desk at **+60.9 minutes**, with no write. The initial 2,000-row import is a burst of historical reports. Only 60 due chats are handled per minute, and evaluator traffic has priority. Timing can vary with load and service availability.

The [database suite](../tests/flow.integration.ts) also replays a 2,000-event fixture across 40 pages and two clients. It advances the local quota clock between simulated minutes. A complete last page, one new report and repeated scans produce exactly 2,001 openings. Other cases verify that an authenticated opt-out still works under a chat throttle and that a delayed opt-out write reuses its operation ID.

A separate live test combined an address correction, prepaid request and redelivery in one turn. Reading the TMS after each confirmation verified the exact address and landmark, then `PREPAID_PENDING`, then one approved evening visit. A corresponding [database regression test](../tests/flow.integration.ts) retries each confirmation with its browser nonce and checks that the next goal remains unapproved.

On other fresh evaluator shipments, the TMS remained unchanged after a prior-payment claim and a Hindi wrong-number reply. A house-number edit preserved the street, landmark, city and PIN. A Tamil date with native digits kept its day after a morning-to-evening correction. STOP and cancellation in one message produced only an opt-out.

**What changed during testing** — A payment-only request initially triggered a second delivery question. Checking the final phase exposed it. A later mixed request put payment instructions in the landmark. The suite now checks the full payload. An operator taking the top unassigned result could lose the selected thread when the queue refreshed. The two-tab test now checks that the operator stays in that same case.

## Supplied conversations

The [runner](../evaluation/run.ts) uses the shared engine with an Indian business clock fixed at 10 AM on Monday, 21 December 2026. It replays customer turns and simulated actions. It passes no gold label or pilot ID into the decision function. Results compare outcome, final phase, action count, date, slot, exact address fields, PIN checks, consent and the silence sequence where applicable. The PIN simulator rejects invalid numbers and the known unserviceable fixture. The live API uses the real serviceability endpoint.

The pack's conversation file had the SHA-256 prefix `1680220df6d1`. There were **300 rows but 130 distinct sequences** when grouping by customer turns alone, including silence. The data informed development. This is an in-sample regression test. It cannot establish performance on private evaluation conversations or future customers.

| Run at [a367b6c](https://github.com/swaroop2005/rescueos/tree/a367b6c) | English | Hinglish | Hindi | Tamil | Passed | Failed | Skipped |
|---|---|---|---|---|---|---|---|
| Offline logic | 94/94 | 88/88 | 69/69 | 49/49 | 300 | 0 | 0 |
| Hosted inference with local controls | 94/94 | 88/88 | 69/69 | 49/49 | 300 | 0 | 0 |

The second run attempted 154 inferences. All 152 Gemma responses and 2 Qwen responses were usable. A previous replay at [b4d7fd2](https://github.com/swaroop2005/rescueos/tree/b4d7fd2) continued successfully through two unavailable inferences. The 21 no-reply cases are expected handoffs, so a correct trace can be a pass while the shipment remains unresolved. Three hundred passes do not represent three hundred rescues.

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

The [24-phrase test](../evaluation/interpretation.ts) runs the same invented, vocabulary-filtered requests directly through each provider via MCP. It tests intent classification in isolation, six examples per language. The [recorded results](../evaluation/intent-snapshot.json) are also available in Agent Lab under **Compare models**.

| Model | Matches | Unavailable | Median response | Estimated cost of 24 |
|---|---:|---:|---:|---:|
| Gemma 4 26B A4B | 23/24 | 0 | 526 ms | ₹0.052 |
| Qwen 3.8 27B | 24/24 | 0 | 178 ms | ₹0.480 |

Gemma marked the Tamil request for a person as uncertain. Qwen recognised it. Explicit requests for a human are also checked locally before inference. The small comparison cannot establish a ranking. Gemma is first because of [available capacity and cost](https://developers.cloudflare.com/workers-ai/platform/pricing/). [Qwen](https://console.groq.com/docs/model/qwen/qwen3.8-27b) handles provider or schema failures within its smaller [free allowance](https://console.groq.com/docs/rate-limits).

**Cost interpretation** — At an assumed ₹85/USD, [the estimator](../server/db/conversations.ts) uses dollars per million tokens. Input/output rates are 0.10/0.30 for Gemma and 0.80/4.00 for Qwen. The hosted 300-row run reported ₹0.375 of estimated inference for successful responses. The pilot used free plans, with **₹0 billed**. Agent Lab divides metered demo inference by distinct contacted demo shipments ending in a verified positive action. This figure excludes unknown usage from failed or superseded replies, benchmark traffic, labour and channel costs. It is unavailable when there are no qualifying shipments. A cost per completed delivery requires final scans.

**Worked example from the desk, 26 Dec at 02:27 IST** — The synthetic workspace had 2,000 contacted shipments, 120 terminal outcomes and 81 distinct positive recoveries. Its estimated inference total was ₹0.113084, or about **₹0.0014 per verified recovery** and ₹0 billed. The median among terminal cases was 8 minutes 57 seconds from chat opening and about 21 hours 10 minutes from failure. The difference includes the age of the historical backlog. The other 1,880 cases were still open. Operator role-plays and browser tests drive these counts. They change as people try the demo and are unsuitable for estimating a real customer's response rate.

## Reproducing the checks

Run these commands from the project root after installing dependencies. Keep the original data outside the repository. `PILOT_FILE` points to `sample_conversations.jsonl`. Set `RESCUE_URL` to the full public HTTPS origin. Set `RESULTS_DIR` to an existing private directory outside Git.

```sh
npm run build
npm test
npm run test:db
npm run scan
npm run evaluate -- "$PILOT_FILE" "$RESULTS_DIR/offline.json"
npm run smoke -- "$RESCUE_URL" --all
npm run verify:scheduler -- "$RESCUE_URL"
npx playwright install chromium --only-shell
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
