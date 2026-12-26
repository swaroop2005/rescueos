# RescueOS · 20-minute walkthrough

**00–03 min · Discovery and scope**

[Open RescueOS](https://rescueos.swaroopchandraponnada999.workers.dev) · [Source](https://github.com/swaroop2005/rescueos) · [Discovery note](discovery.md) · [Verification](verification.md)

> If a customer changes “morning” to “evening” and the courier system loses its reply, can the desk prove which visit was booked? RescueOS keeps the correction, approval and transport evidence together.

## Start with a real decision

A non-delivery report, or NDR, says an attempt failed. The courier might have met a relative or written down the wrong reason. The 40-person desk calls customers from a spreadsheet and reaches about 35%. Each return costs the brand ₹150–200. First verify what the customer actually wants.

The supplied 2,000 failures include 757 unreachable customers, 462 address issues and 266 refusals. There are 613 missing language preferences. These observations justify an issue-specific opening, a language switch, and an easy route to a person. They cannot tell us which customer deserves a second chance.

| Choice | Why it fits the pilot |
|---|---|
| A web chat and desk | A judge can play both sides with a browser. No real customer receives a message. |
| Private model service | Local code validates consent, addresses and dates. The model can help interpret an unclear request. |
| Polling and receipts | The client reports dropped webhooks and lost replies. Reconciliation matters more than extra channels. |
| Scope boundary | No real payments, voice calls, predictive scoring or unauthorised cancellation. |

## What makes the demonstration useful

Existing NDR products already automate outreach. Show how an operator can challenge a specific decision. A disputed refusal stays a report until the customer confirms a return. A booked redelivery remains a recovery proxy until a delivery scan arrives.

<!-- page -->

# A customer changes their mind

**03–08 min · Live chat, correction and takeover**

Open [the live workspace](https://rescueos.swaroopchandraponnada999.workers.dev) in guest mode. Use fictional details. **Operator → Demo guide** has the steps.

## 1. Book the corrected visit

1. Choose **Try a rescue → Unreachable → Hinglish → Open customer chat**. Read the brand and masked tracking reference.
2. Choose **Slot chunein**. Pick a day, choose morning, then **Chat mein check karein**. Pause here. No TMS booking should exist yet.
3. Type **Nahi, shaam ko**. Check that the date stays the same and the assistant changes the slot to evening. For a language switch, select **हिंदी**. Check the current proposal before confirming it.
4. Confirm the revised proposal. Return using **Back to desk**. Open **View evidence**, then **Timeline**. Point to the correction, customer approval, event count and operation ID. The last two identify what was sent and what the TMS returned.

For a free-text demo, type the day number of an offered date followed by “afternoon?” in **Unreachable**. Check the full date in the review. Try “Actually, after lunch would be better” or “after work” and explain why only the current review can be approved. [Follow the four steps in the code](architecture.md#following-a-customers-correction).

The live calendar uses India time. Sunday, 27 December 2026 is excluded. On Saturday, “tomorrow” needs a new choice. The assistant must not silently move the visit to Monday.

## 2. Show a human taking control

Start another trial. Use **Open in new tab** and return to the desk. Choose **Take over**. Send “I can help with the delivery time.” The customer tab should show an operator reply. **Hand back** resumes automation. Type **STOP**. The customer gets one acknowledgement. Further replies and reminders stop.

## 3. Keep a second example ready

Choose **Address issue → தமிழ்**. Use the form with the fictional line “Flat 3B, Fiction Street”, landmark “Library”, city “Chennai” and PIN **999999**. Submit for review. Send **600020** to replace the rejected PIN. Show the corrected review before authorising it.

If a change is pending, leave the original operation alone. Show **Unverified writes** in the inbox, compare the [recorded booking](verification.md#a-live-receipt) and return to the live case.

<!-- page -->

# Where the AI fits

**08–13 min · Code and privacy**

Start at the two POST routes in [server/index.ts](../server/index.ts). A start request looks up the requested AWB with the supplied sandbox key. A message request identifies a single conversation. Browser turns and evaluator turns share [server/service.ts](../server/service.ts).

| Open this file | Explain this decision |
|---|---|
| [db/intake.ts](../server/db/intake.ts) | Scope data by credential. Deduplicate the external failure ID. A simultaneous new failure on the same AWB pauses old consent. |
| [db/conversations.ts](../server/db/conversations.ts) | Claim the turn with a version and lease. A takeover or STOP during inference makes an old answer ineligible to commit. |
| [agent/engine.ts](../server/agent/engine.ts) | Amend the draft, check scope and consent, and keep independent requests in order. Confirm every change separately. |
| [agent/understand.ts](../server/agent/understand.ts) | Detect requests for a person, money, abuse and opt-out locally. Remove identifiers and bypass the model for address details. |
| [agent/mcp.ts](../server/agent/mcp.ts) and [mcp/index.ts](../mcp/index.ts) | The internal MCP connection exposes only one interpretation tool. A browser never receives a TMS key or Groq credential. |
| [mcp/models.ts](../mcp/models.ts) | Try Gemma, then Qwen on failure. Validate the structured answer. A suggestion has no authority to book a visit. |

## Show the distinction in one sentence

“I am home now. Can the driver come back?” can produce a suggested delivery goal. It still lacks a date. The assistant asks for one. A customer's address stays on the application side even when the same turn contains another goal.

Open **Agent lab → Compare models**. In 24 invented intent examples Gemma matched 23 and Qwen matched 24. Gemma was unsure about a Tamil request for a person. The local handoff rule also checks that phrase. This is a small diagnostic, separate from the 300-scenario test.

<!-- page -->

# When a booking goes wrong

**13–17 min · Lost responses and incident response**

## Walk one operation through the system

1. **Persist** the confirmed proposal, its version, the approving message and one opaque operation ID in the same database statement. A retry must reuse that ID.
2. **Check** the current shipment, owner, opt-out, brand permission and date. Use the operation ID as the TMS `Idempotency-Key`.
3. **Verify** the current shipment and matching timeline event. Compare both the date and slot. A missing response alone cannot establish failure.
4. **Recover** by reading first on a retry. Keep the same payload and key. An incompatible status goes to manual review. After a process crash, the scheduler can pick up the expired lease.

Follow [db/actions.ts](../server/db/actions.ts), [tms/client.ts](../server/tms/client.ts) and [scheduler.ts](../server/scheduler.ts). The [live smoke test](../scripts/live-smoke.ts) deliberately discards a successful reply from the sandbox. The [PostgreSQL suite](../tests/flow.integration.ts) also simulates an outage of every read-back before a new worker recovers the operation.

## Role-play with the operations head

> “I’m pausing automatic changes on this shipment and checking the courier’s current instruction. I’ll compare what the customer last requested, the proposal they approved, the payload we sent and the visit the TMS now shows. I won’t send a second booking to guess at a fix.”

If the courier received a different slot, tell the desk what is verified and what is still uncertain. Check whether dispatch can still intervene. Obtain customer consent for a supported correction. This sandbox exposes no booking amendment endpoint. Escalate to the courier team when a verified booking must change. Never promise an unsupported fix.

Identify the failing step. A wrong proposal points to parsing or stale state. A correct approval with a different payload points to persistence or dispatch. A correct payload with a different result needs TMS investigation. Check the affected cohort, add a regression and verify one accepted instruction before resuming.

<!-- page -->

# Measuring the pilot

**17–20 min · Evidence, trade-offs and week one**

Open **Overview → Pilot scorecard**. Separate inherited backlog from new failures. The opening is available in a web chat. Only a reply demonstrates customer engagement. A handoff stays open.

| Measure | Definition and interpretation |
|---|---|
| Timely outreach | New failures with an opening within 30 minutes ÷ eligible new failures. Audit missing reports. |
| Resolution time | Median time from failure to closure. Compare chat-to-close and unresolved age. Target under two hours. |
| Recovery proxy | Unique contacted shipments ending in verified reattempt, address or prepaid changes ÷ unique contacted shipments. Exclude returns and handoffs. |
| Reattempt success | Delivered on reattempt ÷ completed reattempts. Target above 70%. Needs final scans. |
| RTO | Returns ÷ mature COD shipments. Four-week goal below 24%, from 31%. The 18% figure is first-attempt failure. |

## Give an honest answer about accuracy and cost

The 300 supplied rows cover 130 distinct turn sequences and informed development. All passed a replay with simulated TMS and a fixed Monday. Two of 154 hosted interpretation calls failed, and the agent still chose the expected outcomes. A polite refusal, correct STOP or handoff can pass without a rescue.

Pilot spend was ₹0. Agent Lab estimates token costs per verified positive shipment. Actual costs need final scans, messaging and labour. A booking proves no freight saving.

## Week one

Compare a small brand cohort with manual handling by reason, language and attempt. Review booking errors, opt-outs, disputes, outages, desk load and response times daily. Pause the affected path immediately for a duplicate booking or privacy breach.
