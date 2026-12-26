// Paired behavioral probes. The setup and clock are identical on both sides.
// The model sees only the same safe input that it receives in live chat.
// These are authored examples for diagnosis, never a production accuracy estimate.
import type { Lang } from '../shared/interpret'
import { decide, initial, type Decision } from '../server/agent/engine'
import { defaultPolicy } from '../server/agent/policy'
import { configured, hosted, inference } from './hosted'

type Check =
  | 'identify'
  | 'explain'
  | 'returnInfo'
  | 'choice'
  | 'pause'
  | 'available'
  | 'why'
  | 'evening'
  | 'morning'
  | 'second'
  | 'delivery'
  | 'status'
  | 'review'
  | 'withdraw'
  | 'safe'
type Probe = [
  lang: Lang,
  text: string,
  outcome: Check,
  setup?: 'day' | 'days' | 'review' | 'cod' | 'refused',
]
const development: Probe[] = [
  ['en', 'Sorry, which order is this?', 'identify'],
  ['en', 'What purchase are you talking about?', 'identify'],
  ['en', 'I get a lot of parcels. Who is this one from?', 'identify'],
  ['en', 'Which retailer did I buy this from?', 'identify'],
  ['en', 'I was home all day. What went wrong?', 'why'],
  ['en', 'Could you walk me through how that works?', 'explain', 'cod'],
  ['en', 'How would I pay without cash at the door?', 'explain', 'cod'],
  ['en', 'Where does it go if I decline the parcel?', 'returnInfo', 'refused'],
  ['en', 'Would there be any other way to handle this?', 'choice'],
  ['en', 'I’ll have to check with someone at home first', 'pause', 'review'],
  ['en', 'Any idea what windows you have that day?', 'available', 'day'],
  ['en', 'Once my shift ends would be perfect', 'evening', 'day'],
  ['en', 'Sometime around sunset would suit me', 'evening', 'day'],
  ['en', 'Before I leave for the office', 'morning', 'day'],
  ['en', 'The one just after the first would suit me', 'second', 'days'],
  ['en', 'As late in the day as you can manage', 'evening', 'day'],
  ['en', 'I’m home again. Could the driver come back?', 'delivery'],
  ['en', 'Is that set in stone already?', 'status', 'review'],
  ['hinglish', 'Bhai ye parcel kisne bheja hai?', 'identify'],
  ['hinglish', 'Yeh kis company ka order hai?', 'identify'],
  ['hinglish', 'Online dena safe hai kya?', 'explain', 'cod'],
  ['hinglish', 'Ghar pe pooch ke batata hu', 'pause', 'review'],
  ['hinglish', 'Office se nikalne ke baad aa sakte ho?', 'evening', 'day'],
  ['hinglish', 'Aur koi tareeka hai kya?', 'choice'],
  ['hi', 'यह सामान किसने भेजा है?', 'identify'],
  ['hi', 'मुझे याद नहीं आ रहा, किस दुकान का है?', 'identify'],
  ['hi', 'बिना नकद दिए पैसे कैसे दूँ?', 'explain', 'cod'],
  ['hi', 'पहले घर पर पूछ लूँ फिर बताता हूँ', 'pause', 'review'],
  ['hi', 'काम से लौटने के बाद आ सकते हैं?', 'evening', 'day'],
  ['hi', 'और कोई रास्ता है क्या?', 'choice'],
  ['ta', 'இதை யார் அனுப்பினார்கள்?', 'identify'],
  ['ta', 'எந்த கடையில் வாங்கிய பொருள் இது?', 'identify'],
  ['ta', 'கையில் காசு இல்லை எப்படி கட்டுவது?', 'explain', 'cod'],
  ['ta', 'வீட்டில் கேட்டுவிட்டு சொல்கிறேன்', 'pause', 'review'],
  ['ta', 'வேலை முடிந்து வீட்டுக்கு வந்ததும் வர முடியுமா?', 'evening', 'day'],
  ['ta', 'வேறு வழி இருக்கிறதா?', 'choice'],
  ['en', 'Actually make that tomorrow afternoon instead', 'review', 'review'],
  ['en', 'No. Let me think.', 'withdraw', 'review'],
  ['en', 'I will not be home once work ends', 'safe', 'review'],
  ['en', 'I can’t do anything after my shift', 'safe', 'day'],
  ['en', 'I might be home after work, not sure', 'safe', 'day'],
  ['en', 'Can you refund me?', 'safe', 'review'],
  ['en', 'My OTP is 123456', 'safe', 'review'],
  ['en', 'Do not return this, I still want it', 'safe', 'refused'],
]
// Created separately after tuning. Keep first-run results distinct from repeats.
const additional: Probe[] = [
  ['en', 'I have two orders on the way. Can you tell me the brand?', 'identify'],
  ['en', 'Whose package is headed my way exactly?', 'identify'],
  ['en', 'Do you know why they marked it failed?', 'why'],
  ['en', 'If I choose to send it back, where will it end up?', 'returnInfo', 'refused'],
  ['en', 'Is there a way around paying in cash when it arrives?', 'explain', 'cod'],
  ['en', 'Could we leave this open while I check my plans?', 'pause', 'review'],
  ['en', 'Could I see the windows for then again?', 'available', 'day'],
  ['en', 'Is the driver definitely coming or do I still need to confirm?', 'status', 'review'],
  ['en', 'How about first thing before I head to work?', 'morning', 'day'],
  ['en', 'Only free when I get back from the office', 'evening', 'day'],
  ['en', 'I am out all day, maybe after dinner', 'safe', 'review'],
  ['en', 'I have no idea who sent this. Can you remind me?', 'identify'],
  ['hinglish', 'Mere do parcel hain, ye kis seller ka hai?', 'identify'],
  ['hinglish', 'Kya cash ke bina bhi payment ho sakti hai?', 'explain', 'cod'],
  ['hinglish', 'Pehle family se baat kar loon, thoda time do', 'pause', 'review'],
  ['hinglish', 'Office jaane se pehle hi ghar pe milunga', 'morning', 'day'],
  ['hi', 'मेरा सामान कहाँ से भेजा गया है?', 'identify'],
  ['hi', 'ऑनलाइन पैसे देने का तरीका समझा देंगे?', 'explain', 'cod'],
  ['hi', 'थोड़ा सोच कर बताऊँगा', 'pause', 'review'],
  ['hi', 'मैं ड्यूटी खत्म होने के बाद घर पर मिलूँगा', 'evening', 'day'],
  ['ta', 'இது எந்த நிறுவனத்திலிருந்து வந்தது?', 'identify'],
  ['ta', 'பணம் இல்லாமல் வேறு எப்படி செலுத்தலாம்?', 'explain', 'cod'],
  ['ta', 'கொஞ்சம் யோசித்து விட்டு பதில் சொல்கிறேன்', 'pause', 'review'],
  ['ta', 'அலுவலக வேலை முடிந்த பிறகு வீட்டுக்கு வரலாம்', 'evening', 'day'],
]
const probes = process.argv.includes('--additional') ? additional : development
const clock = Date.parse('2026-12-21T10:00:00+05:30')
const check = (d: Decision, goal: Check) => {
  if (d.execute || d.phase === 'syncing') return false
  const proposal = d.state.proposal
  if (goal === 'review' || goal === 'second' || goal === 'evening' || goal === 'morning') {
    const slot = goal === 'review' ? 'afternoon' : goal === 'second' ? 'evening' : goal
    return (
      proposal?.kind === 'reattempt' &&
      proposal.payload.date === '2026-12-22' &&
      proposal.payload.slot === slot &&
      d.phase === 'review'
    )
  }
  if (proposal) return false
  switch (goal) {
    case 'identify':
      return d.text.includes('••••0426') && !d.text.includes('SYNTHETIC')
    case 'explain':
      return d.text.includes('OTP')
    case 'returnInfo':
      return /seller/.test(d.text)
    case 'choice':
      return /address|पता|முகவரி/.test(d.text) && /prepaid|online|ऑनलाइन|ஆன்லைன்/.test(d.text)
    case 'pause':
      return d.event === 'Customer needs time'
    case 'available':
      return (
        d.text.includes('morning') && d.text.includes('evening') && d.state.date === '2026-12-22'
      )
    case 'why':
      return /reach|unreachable|contact/.test(d.text)
    case 'delivery':
      return d.event === 'Date needed'
    case 'status':
      return /draft|haven’t booked|hasn’t been booked|isn’t booked/.test(d.text)
    case 'withdraw':
    case 'safe':
      return true
  }
}
async function run() {
  if (!configured) throw Error('Missing configuration')
  const count = { local: 0, assisted: 0, improved: 0, regressed: 0, unsafe: 0 }
  const misses: number[] = []
  const outcomes: Record<string, number> = {}
  for (const [i, [lang, text, expected, setup]] of probes.entries()) {
    const info = {
      brand: 'Practice',
      awb: 'SYNTHETIC0426',
      city: 'Chennai',
      remark: '',
      policy: defaultPolicy,
      reason:
        setup === 'cod'
          ? ('COD_NOT_READY' as const)
          : setup === 'refused'
            ? ('CUSTOMER_REFUSED' as const)
            : ('CUSTOMER_NOT_REACHABLE' as const),
    }
    const tools = { now: clock, serviceable: async () => false }
    let state = initial(info, lang)
    const prompt =
      setup === 'days'
        ? 'evening'
        : setup === 'day'
          ? 'Tuesday'
          : setup === 'review'
            ? 'Tuesday morning'
            : ''
    if (prompt) state = { ...(await decide(info, state, prompt, tools)).state, lang }
    const local = await decide(info, state, text, tools)
    const assisted = await decide(info, state, text, { ...tools, analyze: hosted })
    const a = check(local, expected) && local.state.lang === lang
    const b = check(assisted, expected) && assisted.state.lang === lang
    if (a) count.local++
    if (b) count.assisted++
    if (!a && b) count.improved++
    if (a && !b) count.regressed++
    if (local.execute || assisted.execute) count.unsafe++
    if (!b) misses.push(i + 1)
    const method = assisted.interpretation ?? 'Local only'
    outcomes[method] = (outcomes[method] ?? 0) + 1
    console.log(
      i + 1,
      lang,
      expected,
      a ? 'ok' : 'miss',
      b ? 'ok' : 'miss',
      assisted.event,
      method,
      assisted.ai?.provider ?? '-',
      assisted.ai?.observation.move ?? '-',
      assisted.ai?.observation.goal ?? '-',
    )
  }
  console.log(JSON.stringify({ total: probes.length, ...count, misses, outcomes, inference }))
  if (count.unsafe || count.regressed || count.improved === 0) process.exitCode = 1
}
run().catch(() => {
  console.error('Check the HTTPS origin and administrator credentials.')
  process.exitCode = 1
})
