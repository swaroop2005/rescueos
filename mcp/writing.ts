import type { ReplyInput, ReplyTask } from '../shared/reply'

// Only these instructions can enter the writing prompt. The earlier model's
// output, the original chat and local fact blocks never enter this request.
const tasks: Record<ReplyTask, string> = {
  availability: 'Ask which day and time suit them for delivery. Mention both day and time.',
  day: 'Ask which day or date works for them. The app shows dates separately. Do not ask about time.',
  day_for_slot:
    'They already chose a time. Ask which day works for the [SLOT] slot. Include the exact marker [SLOT] once in the question. It stands for a time of day.',
  time: 'They need a time window. Ask which time or slot suits them. The app lists the windows separately.',
  visit:
    'Ask whether [VISIT] would suit them for delivery. Include the exact marker [VISIT] once. It stands for the date and time. Never imply it is booked.',
  change: 'Ask if they would like to change the day or time. Mention both day and time.',
  options: 'Ask which option they would prefer. The app adds the choices.',
  pause:
    'Reassure them that they can take their time and reply when ready. One short sentence ending with a period. Do not ask a question.',
  review_again: 'Ask if they would like to review the draft again. The app shows its status.',
  keep: 'Ask if they still want the parcel.',
  payment_choice: 'Ask if they prefer a payment link or paying cash later. Include both options.',
  street: 'Ask for the house number and street name together.',
  house: 'Ask for just the flat or house number.',
  landmark:
    'Ask for a nearby landmark to help the driver locate the address. You are not the driver.',
  city: 'Ask for the name of the delivery city.',
  postal:
    'Ask for the six-digit postal code of the delivery address. Spell out six. Never ask for a personal or security code.',
  check_address: 'Ask whether the delivery address shown is correct.',
  check_payment: 'Ask if they would like to pay online instead of cash. Mention both methods.',
  check_return:
    'Ask whether they want to send the parcel back to the seller. No pressure. Mention the parcel and seller.',
}
const contexts: Record<ReplyInput['cue'], string> = {
  neutral: '',
  revised: 'They revised an earlier choice. Thank them briefly for clarifying.',
  tentative: 'Offer this as a tentative suggestion. The customer may prefer a different time.',
  clarify: 'They were unclear. Use simple, helpful words.',
  repeat: 'Ask differently and more simply this time.',
  concerned: 'Acknowledge their concern briefly.',
  apologetic: 'Briefly reassure them. Use just a few words.',
  frustrated: 'Briefly apologise for the trouble.',
  waiting: 'Offer a short apology for the wait.',
}
const language = {
  en: 'English',
  hinglish: 'conversational Hindi in Latin letters (Hinglish)',
  hi: 'Hindi using only Devanagari script',
  ta: 'conversational Tamil using only Tamil script',
}
export function writingPrompt(input: ReplyInput) {
  const ack = ['waiting', 'frustrated', 'concerned', 'apologetic', 'revised'].includes(input.cue)
  const context = contexts[input.cue]
  const body =
    input.task === 'pause'
      ? 'one short sentence ending in a period'
      : 'one short question ending in ?'
  const json = ack
    ? '{"ack":"brief acknowledgement","text":"' + body + '"}'
    : '{"text":"' + body + '"}'
  return {
    messages: [
      {
        role: 'system',
        content: `Write in ${language[input.language]} for a ${input.tone} courier chat. Use simple everyday words. Return only JSON ${json}. The text field must contain ONLY the request, without any introduction or apology. No names, numbers, dates, specific times, links, promises, status claims, emojis or explanations. Copy any marker exactly.${ack ? ' Put all empathy in ack only.' : ''}`,
      },
      {
        role: 'user',
        content: [context && (ack ? 'ack: ' : '') + context, 'text: ' + tasks[input.task]]
          .filter(Boolean)
          .join('\n'),
      },
    ],
    temperature: 0.55,
    max_completion_tokens: 112,
    response_format: { type: 'json_object' },
  }
}
