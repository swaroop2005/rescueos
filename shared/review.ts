// Stable timeline labels tie the reason recorded by the coordinator to
// practical guidance in the operator's view. Never infer an outcome from it.
const steps = {
  'Recipient mismatch':
    'Check the contact with the brand before reaching out. Keep order details private and leave the shipment unchanged.',
  'Address privacy concern':
    'Offer an approved private support channel. Avoid asking for the address again in chat.',
  'Customer reports prior payment':
    'Check the brand’s payment record before requesting another link. Never ask for an OTP or payment details.',
  'Customer reports delivery':
    'Check the latest courier scan and the item the customer received before arranging another delivery or a return.',
} as const
export type ReviewReason = keyof typeof steps

export function guidance(timeline: { label: string; otherAttempt?: number | null }[]) {
  for (let i = timeline.length - 1; i >= 0; i--) {
    const event = timeline[i]!
    if (event.otherAttempt != null) continue
    if (event.label === 'Automation resumed') return
    if (Object.hasOwn(steps, event.label)) {
      const label = event.label as ReviewReason
      return { label, advice: steps[label] }
    }
  }
}
