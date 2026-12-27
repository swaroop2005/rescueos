# RescueOS · Pilot discovery

A courier marks a delivery “refused”. Did the customer turn it away, or did someone else answer the door? Before sending a cash-on-delivery (COD) parcel back, give the customer a chance to explain what happened and choose what to do next.

## Who needs what

- **Customers** need to recognise the order, correct the courier’s account in their own language, change their mind, ask for a person or stop further messages.
- **The operations desk** in Gurugram has 40 people calling from a spreadsheet. They reach about 35% of customers. By then the parcel may be on its way back. An operator needs the conversation and shipment history together, with a way to take over.
- **Couriers** need one clear instruction for the next run. If the customer changes their mind, the latest confirmed choice should be the one on record.
- **Brands** lose ₹150 to ₹200 in freight on each return. They need to know how many parcels were delivered on the next attempt and what each recovery cost.

## Evidence and scope

The brief puts first-attempt COD failure at 18%. The dataset only includes failures, so it can’t tell us how common they are. Of 2,000 non-delivery reports (NDRs), 757 involved an unreachable customer, 462 an address issue, 270 a request for later delivery, 266 a refusal and 245 a lack of cash. Of those reports, 613 had no language preference and 1,015 came from a second attempt.

RescueOS polls the transport management system (TMS) for new reports. A private web chat opens with a question about the reported problem. Customers can use English, Hindi, Hinglish or Tamil to pick a new slot, correct an address or landmark, switch to prepaid or confirm a return. The app checks dates and PIN coverage, asks for approval and verifies the result with the TMS.

The pilot leaves payment links and delivery status to the TMS. It excludes real WhatsApp messages, voice calls, collecting money, refunds, offers, dispatch routing and customer scoring.

## Scorecard

| Question | Measurement and target |
|---|---|
| Did we reach people? | Post the first message within 30 minutes of an eligible failure. Count replies separately, since posting a message doesn’t prove the customer saw it. Report the initial backlog separately. |
| Did we resolve it? | Aim for a median under two hours from failure to closure. Show the number and age of open cases. A handoff stays open. |
| Did the parcel arrive? | Over four weeks, aim for successful delivery on more than 70% of completed reattempts. Bring return-to-origin (RTO) below 24% of eligible COD shipments, from 31%. Agree on the baseline and observation window with the desk. |
| What did it cost? | Divide model, messaging and handling costs by the number of distinct shipments with a verified recovery. Review costs above ₹10 each. Use delivered parcels once final scans are available. |

The sandbox can verify a booking, address update or prepaid request. The desk counts each shipment once if it ends in one of those outcomes, then divides by unique contacted shipments. Handoffs, opt-outs, returns and unverified changes stay out of the recovery count. Measuring delivery and RTO needs final scans and the full set of COD orders.

## Risks and week one

Of 300 sample chats, 21 had no reply. Try one reminder after 30 minutes and hand the case to a person at 60 minutes from opening. Confirm those timings with the desk. STOP must silence reminders immediately.

Start with a few brands and compare similar cases handled by phone. Break results down by brand, reason, language and attempt. Check desk workload, unanswered cases, corrected bookings, disputed refusals, unsupported promises and cost daily. Repeated scripts in the pilot can overstate accuracy on new conversations.

Keep contact details out of prompts and logs. Allow visits from today through the next three days in India, excluding Sundays. Reuse the same operation key after a lost response and verify the shipment before retrying. Pause affected automation for a duplicate booking or privacy breach.

*Sources include the supplied client brief, kickoff transcript, pilot pack v1.1 and [sandbox contract](https://em6eedf3kv.ap-south-1.awsapprunner.com/).*
