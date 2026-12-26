# RescueOS · Pilot discovery

**Decision** — Test whether a timely conversation after a non-delivery report (NDR) can prevent a cash-on-delivery (COD) parcel from returning to the seller. Protect the customer’s right to decline and the courier from duplicate bookings.

## Who needs what

- **Customer** — recognise the order, correct the failure in their own language, change their mind, speak to a person or stop contact. A courier’s “refused” remark may mean a family member answered.
- **Desk and courier** — the 40-person Gurugram desk calls from a spreadsheet and reaches about 35%. By the time it gets through, the parcel may be returning. Agents need one case history and the ability to interrupt automation. Couriers need exactly one valid instruction on their next run.
- **Brand and operations lead** — know which interventions worked, how long they took and what they cost. Each return costs ₹150–200 in freight. A scheduled visit alone proves no saving.

## Evidence and scope

The brief puts first-attempt COD failure at 18%. The pilot pack contains only failures, so it cannot establish that rate. Of 2,000 reports, 757 were unreachable, 462 had address issues, 270 requested later delivery, 266 were marked refused and 245 lacked cash. 613 lacked a language preference and 1,015 were second attempts. Of the 300 sample chats, 21 were silent. Repeated scripts make aggregate accuracy optimistic.

**Pilot path** — Poll the paginated transport management system (TMS) and open a private web chat. Ask one relevant question. Support English, Hindi, Hinglish and Tamil. Validate serviceability, date and slot. Read back the proposed change, wait for consent and verify the TMS result. Show the desk the evidence and pending work. After silence, send one reminder, then hand over. Proposed timing is 30 and 60 minutes after the opening. Confirm these thresholds with the desk.

Include address correction with a landmark, reattempt, prepaid request, explicit return, opt-out and human takeover. Exclude real WhatsApp and voice delivery, collecting money, refunds, offers, dispatch routing and predicting who deserves help. The TMS owns payment links and delivery status.

## Scorecard

| Question | Measurement and target |
|---|---|
| Did we reach people? | Aim to post an opening within 30 minutes of each eligible failure. Track first replies separately. A web message being available does not prove receipt. Separate inherited backlog. |
| Did we resolve it? | Median failure to final disposition under two hours. Show unresolved count and age alongside it. A human handoff remains open. |
| Did it work? | Over four weeks, delivered on reattempt / completed reattempts above 70%. Return-to-origin (RTO) shipments / eligible COD shipments below 24% from 31%. Agree on the baseline cohort and observation window with ops. |
| What did it cost? | Divide inference, channel and handling spend by unique verified positive outcomes. Flag costs above ₹10. Replace this proxy with delivered recoveries once available. |

**What counts today** — A verified booking, address change or prepaid request is a recovery proxy. Count a shipment once, only after its final positive outcome. Divide by unique contacted shipments. Exclude handoffs, opt-outs, returns and unverified writes from recoveries. The sandbox lacks downstream delivery scans and a complete COD denominator.

## Risks and week one

Repeated failures, dropped responses and expiring dates can cause bad bookings. Keep one durable key per confirmed instruction, verify state and send conflicts to the desk. Use IST today through day three, excluding Sunday. Keep contact data out of model input and logs. Suppress outreach immediately on STOP, including reminders. Review disputed refusals, customer corrections and every duplicate, privacy incident or unsupported promise daily.

Roll out to a small set of brands with a comparable manual cohort. Compare by brand, reason, language and attempt number. Capture downstream delivery and return scans before claiming impact. Check desk load, unanswered cases and spend daily. Pause affected automation for a duplicate booking or privacy breach.

*Sources · supplied client brief, kickoff transcript, pilot pack v1.1 and [sandbox contract](https://em6eedf3kv.ap-south-1.awsapprunner.com/).*
