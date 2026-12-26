import { langs } from '../shared/language'
import { replyTasks, type ReplyInput } from '../shared/reply'
import { configured, hostWriter, inference } from './hosted'

// A separate probe of the deployed private writer. One fresh response per
// task and language, never a customer record. This measures acceptance, not
// truth, customer satisfaction or the correctness of a courier action.
async function main() {
  if (!configured) throw new Error('Owner endpoint required')
  const examples = process.argv.includes('--examples')
  for (const language of langs) {
    const counts = { accepted: 0, rejected: 0, unavailable: 0 }
    for (const [i, task] of replyTasks.entries()) {
      const input: ReplyInput = {
        language,
        task,
        tone: i % 2 === 0 ? 'formal' : 'concise',
        cue:
          task === 'availability'
            ? 'waiting'
            : task === 'visit'
              ? 'tentative'
              : task === 'time'
                ? 'repeat'
                : task === 'day'
                  ? 'clarify'
                  : 'neutral',
      }
      try {
        const { draft } = await hostWriter(input)
        if (draft) {
          counts.accepted++
          if (examples)
            console.log(language, task, [draft.ack, draft.text].filter(Boolean).join(' '))
        } else {
          counts.rejected++
          console.log(language, task, 'safety fallback')
        }
      } catch {
        counts.unavailable++
      }
      if (counts.unavailable >= 3) throw new Error('Writer unavailable')
    }
    console.log('Result', language, counts)
    if (counts.unavailable || !counts.accepted) process.exitCode = 1
  }
  console.log('Usage', inference)
}
main().catch(() => {
  console.error('Check the owner endpoint, credentials and provider availability.')
  process.exitCode = 1
})
