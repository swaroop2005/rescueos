# RescueOS · 20-minute walkthrough

**00 to 03 min · Discovery and scope**

[Open RescueOS](https://rescueos.swaroopchandraponnada999.workers.dev) · [Source](https://github.com/swaroop2005/rescueos) · [Discovery note](discovery.md) · [Verification](verification.md)

> If a customer changes “morning” to “evening” and the courier system loses its reply, can the desk prove which visit was booked? RescueOS keeps the correction, approval and transport evidence together.

## Start with a real decision

A non-delivery report, or NDR, says an attempt failed. The courier might have met a relative or written down the wrong reason. The 40-person desk calls customers from a spreadsheet and reaches about 35%. Each return costs the brand ₹150 to ₹200. First verify what the customer actually wants.

Of 2,000 failures, 757 were unreachable, 462 had address issues and 266 were refusals. With 613 language preferences missing, customers need a language switch and an easy route to a person.

| Choice | Why it fits the pilot |
|---|---|
| A web chat and desk | A judge can play both sides with a browser. No real customer receives a message. |
| Private model service | AI interprets filtered words and writes questions. Code controls consent, dates and addresses. |
| Polling and receipts | The client reports dropped webhooks and lost replies. Reconciliation matters more than extra channels. |
| Scope boundary | No real payments, voice calls, predictive scoring or unauthorised cancellation. |

## What makes the demonstration useful

Existing NDR products already automate outreach. Show how an operator can challenge a specific decision. A disputed refusal stays a report until the customer confirms a return. A booked redelivery remains a recovery proxy until a delivery scan arrives.

<!-- page -->

# A customer changes their mind

**03 to 08 min · Live chat, correction and takeover**

Open [the live workspace](https://rescueos.swaroopchandraponnada999.workers.dev) in guest mode. Use fictional details. **Operator → Demo guide** has the steps.

## 1. Book the corrected visit

1. Choose **Try a rescue → Unreachable → Hinglish → Open customer chat**. Read the brand and masked tracking reference.
2. Choose **Slot chunein**. Pick a day, choose morning, then **Chat mein check karein**. Pause here. No TMS booking should exist yet.
3. Type **Nahi, shaam ko**. Check that the date stays the same and the assistant changes the slot to evening. For a language switch, select **हिंदी**. Check the current proposal before confirming it.
4. Confirm the revised proposal. Return using **Back to desk**. Open **View evidence**, then **Timeline**. Point to the correction, customer approval, event count and operation ID. The last two identify what was sent and what the TMS returned.

For a free-text demo, type the day number of an offered date followed by “afternoon?” in **Unreachable**. Check the full date in the review. Try “Actually, after lunch would be better” or “after work” and explain why only the current review can be approved. [Follow the four steps in the code](architecture.md#following-a-customers-correction).

The live calendar uses India time. Sunday, 27 December 2026 is excluded. On Saturday, “tomorrow” needs a new choice. The assistant must not silently move the visit to Monday.

## 2. Show a human taking control

Use **Try a rescue** again. Choose **Open in new tab** and return to the desk. Choose **Take over**. Send “I can help with the delivery time.” The customer tab should show an operator reply. **Hand back** resumes automation. Type **STOP**. The customer gets one acknowledgement. Further replies and reminders stop.

### If a judge asks to try brand settings

Open [Brand settings](https://rescueos.swaroopchandraponnada999.workers.dev/settings), disable **Switch to prepaid**, choose **Cash unavailable** and select **Test configuration**. Type “Can I pay online?” Show the handoff and zero shipment changes. Close the test, turn prepaid on and try again. Wait for a confirmation prompt before approving. Point to the verified request. A payment link is still unpaid.

Explain it in your own words. “Each test gets a fresh sandbox shipment. The server copies the draft into a private workspace for an hour. The chat uses our normal agent and checks the courier after a change. The owner is the only one who can save a rule for everyone.” For the timer demo, start a new test and skip to each deadline before typing anything. [Follow the checks in code](architecture.md#private-brand-tests).

## 3. Keep a second example ready

Choose **Address issue → தமிழ்**. Use the form with the fictional line “Flat 3B, Fiction Street”, landmark “Library”, city “Chennai” and PIN **999999**. Submit for review. Send **600020** to replace the rejected PIN. Show the corrected review before authorising it.

If a change is pending, leave the original operation alone. Show **Unverified writes** in the inbox, compare the [recorded booking](verification.md#a-live-receipt) and return to the live case.

<!-- page -->

# Where the AI fits

**08 to 13 min · Code and privacy**

Open [a new rescue](https://rescueos.swaroopchandraponnada999.workers.dev/?try=1). Choose **Unreachable** in English. For each message, explain what the customer meant, what the program knows and whether the courier changed anything.

| Customer says | Follow the decision |
|---|---|
| “Which store sent this?” | [The private tool](../mcp/index.ts) can return `order_info`. [The app](../server/agent/answers.ts) looks up the actual brand and masks the tracking number. |
| An available date, then “Once my shift ends” | [listen](../server/agent/interpretation.ts) sends approved words with the previous question. [Gemma or Qwen](../mcp/models.ts) can suggest evening with the words that support it. |
| “Is it booked yet?” | This asks about the draft. [The coordinator](../server/agent/engine.ts) answers and removes the old approval. No visit has been booked. |
| “Actually, after lunch” | [The planner](../server/agent/planner.ts) checks the new time and preserves the date. Read the afternoon proposal aloud. |
| “Yes” | Check permission and date again. [The database](../server/db/conversations.ts) stores one approved operation. Compare the timeline with the receipt. |

## Does the AI write the reply?

“Yes. After the app decides what to ask, [the writer](../mcp/writing.ts) receives the task, language, tone and conversational cue. It can write ‘Would [VISIT] work for you?’ [Local checks](../shared/reply-guard.ts) validate the draft. The app fills in the actual day and time. Open **Timeline** to see new wording, reuse or fallback.”

## What if the AI is wrong?

“Someone may work nights. Evening is only a proposal. They can correct it. The model can’t approve a change or contact the courier.” Both [judge routes](../server/index.ts) and chat share [one coordinator](../server/service.ts). STOP and approval stay local. If inference fails, the app can clarify or use a prepared reply.

<!-- page -->

# When a booking goes wrong

**13 to 17 min · Lost responses and incident response**

## Walk one operation through the system

1. **Persist** the confirmed proposal, its version, the approving message and one opaque operation ID in the same database statement. A retry must reuse that ID.
2. **Check** the current shipment, owner, opt-out, brand permission and date. Use the operation ID as the TMS `Idempotency-Key`.
3. **Verify** the current shipment and matching timeline event. Compare both the date and slot. A missing response alone cannot establish failure.
4. **Recover** by reading first on a retry. Keep the same payload and key. An incompatible status goes to manual review. After a process crash, the scheduler can pick up the expired lease.

Follow [db/actions.ts](../server/db/actions.ts), [tms/client.ts](../server/tms/client.ts) and [scheduler.ts](../server/scheduler.ts). The [live smoke test](../scripts/live-smoke.ts) deliberately discards a successful reply from the sandbox. The [PostgreSQL suite](../tests/flow.integration.ts) also simulates an outage of every read-back before a new worker recovers the operation.

## What changed when the TMS moved?

A fresh key from the portal got a 401 on the replacement service. Both servers issue the same type of key. [The start route](../server/db/sandbox.ts) checks a constant PIN with a new sandbox key and only tries the portal on an explicit authentication rejection. For a portal key both services may see that credential. A caller who already knows the right server can specify it on the first request. Each saved conversation keeps the same server, even after a timeout or restart.

## Role-play with the operations head

> “I’m pausing automatic changes on this shipment and checking the courier’s current instruction. I’ll compare what the customer last requested, the proposal they approved, the payload we sent and the visit the TMS now shows. I won’t send a second booking to guess at a fix.”

If the courier received a different slot, tell the desk what is verified and what is still uncertain. Check whether dispatch can still intervene. Obtain customer consent for a supported correction. This sandbox exposes no booking amendment endpoint. Escalate to the courier team when a verified booking must change. Never promise an unsupported fix.

Identify the failing step. A wrong proposal points to parsing or stale state. A correct approval with a different payload points to persistence or dispatch. A correct payload with a different result needs TMS investigation. Check the affected cohort, add a regression and verify one accepted instruction before resuming.

<!-- page -->

# Measuring the pilot

**17 to 20 min · Evidence, trade-offs and week one**

Open **Overview → Pilot scorecard**. Separate inherited backlog from new failures. The opening is available in a web chat. Only a reply demonstrates customer engagement. A handoff stays open.

| Measure | Definition and interpretation |
|---|---|
| Timely outreach | New failures with an opening within 30 minutes ÷ eligible new failures. Audit missing reports. |
| Resolution time | Median time from failure to closure. Compare chat-to-close and unresolved age. Target under two hours. |
| Recovery proxy | Unique contacted shipments ending in verified reattempt, address or prepaid changes ÷ unique contacted shipments. Exclude returns and handoffs. |
| Reattempt success | Delivered on reattempt ÷ completed reattempts. Target above 70%. Needs final scans. |
| RTO | Returns ÷ mature COD shipments. Four-week goal below 24%, from 31%. The 18% figure is first-attempt failure. |

## Give an honest answer about accuracy and cost

The 300 supplied cases contain 130 distinct conversations and informed development. Both [replays](verification.md#version-14-reply-checks) matched all expected outcomes with a fixed Monday and simulated TMS. Some replies used checked wording again or fell back to local text. A correct STOP or handoff also passes. On 68 harder examples, 19 passed locally and 68 with model help after fixes. We still need unseen customers to assess quality.

Pilot spend was ₹0. Agent Lab estimates token costs per verified positive shipment. Actual costs need final scans, messaging and labour. A booking proves no freight saving.

## Week one

Compare a small brand cohort with manual handling by reason, language and attempt. Review booking errors, opt-outs, disputes, outages, desk load and response times daily. Pause the affected path immediately for a duplicate booking or privacy breach.
