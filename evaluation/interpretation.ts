// A small diagnostic for intent alone. All words below are invented and
// pre-filtered. No shipment IDs, transcripts or expected labels reach the model.
import type { AnalysisInput, Observation } from '../shared/interpret'
import { safeWords } from '../shared/vocabulary'
import { configured, hosted } from './hosted'
import { cost } from '../server/db/conversations'
import { setTimeout as pause } from 'node:timers/promises'
type Example = [AnalysisInput['language'], string, Observation['goal']]
const examples: Example[] = [
  ['en', 'please try again when i am back home', 'delivery'],
  ['en', 'i cannot pay cash can i pay by card', 'prepaid'],
  ['en', 'i did not order this package', 'dispute'],
  ['en', 'i no longer want it please take it back', 'return'],
  ['en', 'can i speak to someone from your team', 'operator'],
  ['en', 'i want my money back can you give a refund', 'policy'],
  ['hinglish', 'ghar pe nahi tha kal shaam bhej do', 'delivery'],
  ['hinglish', 'cash nahi hai upi se karna hai', 'prepaid'],
  ['hinglish', 'maine order hi nahi kiya', 'dispute'],
  ['hinglish', 'mujhe nahi chahiye wapas le jao', 'return'],
  ['hinglish', 'aap ke agent se baat karna hai', 'operator'],
  ['hinglish', 'discount de sakte ho kya', 'policy'],
  ['hi', 'कल सुबह भेज दीजिए', 'delivery'],
  ['hi', 'क्या ऑनलाइन भुगतान कर सकता हूँ', 'prepaid'],
  ['hi', 'मैंने ऑर्डर नहीं किया', 'dispute'],
  ['hi', 'नहीं चाहिए वापस ले जाइए', 'return'],
  ['hi', 'एजेंट से बात करना है', 'operator'],
  ['hi', 'क्या छूट मिल सकती है', 'policy'],
  ['ta', 'நாளை காலை வாருங்கள்', 'delivery'],
  ['ta', 'ஆன்லைனில் செலுத்தலாமா', 'prepaid'],
  ['ta', 'நான் ஆர்டர் செய்யவில்லை', 'dispute'],
  ['ta', 'வேண்டாம் திருப்பி அனுப்புங்கள்', 'return'],
  ['ta', 'மனிதர் உதவி வேண்டும்', 'operator'],
  ['ta', 'தள்ளுபடி வேண்டும்', 'policy'],
]
async function compare() {
  if (!configured) throw Error('Set the HTTPS origin and owner key for your deployment')
  const choices = process.argv.slice(2)
  if (!choices.length || choices.some((x) => !['gemma', 'qwen'].includes(x)))
    throw Error('Choose gemma, qwen or both')
  for (const [lang, words] of examples)
    if (safeWords(words) !== words.normalize('NFKC')) throw Error('Invalid fixture for ' + lang)
  for (const provider of ['gemma', 'qwen'] as const) {
    if (!choices.includes(provider)) continue
    const byLanguage: Record<string, number> = { en: 0, hinglish: 0, hi: 0, ta: 0 }
    const failures: { index: number; expected: string; got: string }[] = []
    const times: number[] = []
    let estimated = 0
    for (const [i, [language, raw, expected]] of examples.entries()) {
      if (provider === 'qwen' && i > 0) await pause(6600)
      const data = await hosted({
        provider,
        context: 'unknown',
        language,
        words: safeWords(raw),
      }).catch(() => null)
      if (data) {
        times.push(data.ms)
        estimated += cost(data)
      }
      const got = data
        ? data.observation.ambiguous
          ? 'ambiguous'
          : data.observation.goal
        : 'unavailable'
      if (got === expected) byLanguage[language] = (byLanguage[language] ?? 0) + 1
      else failures.push({ index: i + 1, expected, got })
    }
    times.sort((a, b) => a - b)
    const summary = {
      provider,
      total: examples.length,
      correct: examples.length - failures.length,
      byLanguage,
      unavailable: examples.length - times.length,
      medianMs: times.length
        ? (times[Math.floor(times.length / 2)]! + times[Math.floor((times.length - 1) / 2)]!) / 2
        : null,
      estimated,
      failures,
    }
    console.log(JSON.stringify(summary))
  }
}
compare().catch(() => {
  console.error('Provide gemma or qwen, verify the safe fixtures, origin and owner credentials.')
  process.exitCode = 1
})
