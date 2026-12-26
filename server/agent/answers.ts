import { phrase, type Wording } from './writer'
import type { Move } from '../../shared/interpret'
import type { State } from './engine'
import { askDay, askField, askSlot, say, slotName, type CaseInfo } from './copy'
import { questionFor, nextQuestion, fieldTask } from './dialogue'
import { permitted } from './policy'
import { allowedDate, displayDate } from './time'

export function orderIdentity(info: CaseInfo, l: State['lang']) {
  const ref = info.brand + ' · ••••' + info.awb.slice(-4)
  return say(
    l,
    `It’s the parcel from ${ref}. I’m Dellivery’s AI assistant.`,
    `Yeh ${ref} ka parcel hai. Main Dellivery ka AI assistant hoon.`,
    `यह ${ref} का पार्सल है। मैं डेलिवरी का AI सहायक हूँ।`,
    `இது ${ref} பார்சல். நான் டெல்லிவரியின் AI உதவியாளர்.`,
  )
}

// Choose a replaceable sentence. Identity, policy details and unconfirmed
// status remain in local code, regardless of how the model phrases it.
export function planAnswerWording(
  move: Exclude<Move, 'request'>,
  info: CaseInfo,
  s: State,
  now: number,
  disputed = false,
): string | Wording {
  const render = (written?: string) => answer(move, info, s, now, written, disputed)
  const draft = s.focus === 'delivery' && s.slot && s.date && allowedDate(s.date, now)
  switch (move) {
    case 'dates':
      return phrase(s.slot ? 'day_for_slot' : 'day', render)
    case 'slots':
      return phrase('time', render)
    case 'choices':
      return phrase('options', render)
    case 'pause':
      return phrase('pause', render)
    case 'landmark_help':
      return phrase('landmark', render)
    case 'address_help':
      if (s.field) return phrase(fieldTask(s.field), render)
      break
    case 'status':
      if (draft) return phrase('review_again', render)
      break
    case 'repeat':
      if (draft) return render()
      break
    case 'attempt_info':
    case 'greeting':
    case 'order_info':
    case 'thanks':
      break
    default:
      return render()
  }
  if (move === 'address_help') return render()
  const task = nextQuestion(info, s)
  return task ? phrase(task, render) : render()
}

function answer(
  move: Exclude<Move, 'request'>,
  info: CaseInfo,
  s: State,
  now: number,
  written?: string,
  disputed = false,
) {
  const l = s.lang
  const task = () => questionFor(info, s, false, written)
  const canDeliver = permitted(info.policy, 'reattempt')
  const human = say(
    l,
    'A person from the delivery team can help with that.',
    'Delivery team ismein madad kar sakti hai.',
    'डिलीवरी टीम इसमें मदद कर सकती है।',
    'டெலிவரி குழுவினர் உதவலாம்.',
  )
  switch (move) {
    case 'greeting':
      return (
        say(
          l,
          info.policy.tone === 'formal' ? 'Hello. ' : 'Hi! ',
          'Namaste! ',
          'नमस्ते! ',
          'வணக்கம்! ',
        ) + task()
      )
    case 'thanks':
      return say(l, 'You’re welcome. ', 'Koi baat nahi. ', 'आपका स्वागत है। ', 'பரவாயில்லை. ') + task()
    case 'pause':
      if (written)
        return (
          written +
          ' ' +
          say(
            l,
            'I haven’t made that change.',
            'Abhi koi badlav nahi kiya hai.',
            'अभी कोई बदलाव नहीं किया है।',
            'இப்போது எந்த மாற்றமும் செய்யவில்லை.',
          )
        )
      return say(
        l,
        'Take your time. I haven’t made that change. Let me know when you’re ready.',
        'Aaram se check kar lijiye. Abhi koi badlav nahi kiya hai. Jab ready hon, bata dein.',
        'आराम से जाँच लें। अभी कोई बदलाव नहीं किया है। तैयार हों तो बता दें।',
        'நேரம் எடுத்துக்கொள்ளுங்கள். இப்போது எந்த மாற்றமும் செய்யவில்லை. தயாரானதும் சொல்லுங்கள்.',
      )
    case 'order_info':
      return orderIdentity(info, l) + '\n' + task()
    case 'attempt_info': {
      // Describe only what the courier recorded. Never infer blame or expose the free-text note.
      const reasons = {
        CUSTOMER_NOT_REACHABLE: [
          'couldn’t reach you',
          'contact nahi ho paaya',
          'आपसे संपर्क नहीं हुआ',
          'உங்களைத் தொடர்புகொள்ள முடியவில்லை',
        ],
        ADDRESS_ISSUE: [
          'couldn’t find the address',
          'address nahi mila',
          'पता नहीं मिला',
          'முகவரி கிடைக்கவில்லை',
        ],
        COD_NOT_READY: [
          'marked cash as unavailable',
          'cash ready nahi tha',
          'नकद तैयार नहीं था',
          'பணம் தயாராக இல்லை',
        ],
        FUTURE_DELIVERY_REQUESTED: [
          'noted a request to try later',
          'baad mein aane ko kaha gaya',
          'बाद में आने का अनुरोध था',
          'பிறகு வரச் சொன்னதாக உள்ளது',
        ],
        CUSTOMER_REFUSED: [
          'marked the parcel as refused',
          'parcel refuse hua',
          'पार्सल लेने से मना किया गया',
          'பார்சல் மறுக்கப்பட்டதாக உள்ளது',
        ],
      } as const
      const [en, mixed, hi, ta] = reasons[info.reason]
      const record = say(
        l,
        `The courier’s report says they ${en}.`,
        `Courier ke note mein hai ki ${mixed}.`,
        `कूरियर के अनुसार ${hi}।`,
        `டெலிவரி குறிப்பின்படி ${ta}.`,
      )
      // Don't ask someone who already challenged the report to dispute it twice.
      return (
        record +
        (disputed
          ? ''
          : say(
              l,
              ' If that’s wrong, please tell me.',
              ' Galat hai toh bataiye.',
              ' अगर यह गलत है तो बताइए।',
              ' இது தவறென்றால் சொல்லுங்கள்.',
            )) +
        '\n' +
        task()
      )
    }
    case 'status': {
      const draft =
        s.focus === 'delivery' && s.date && allowedDate(s.date, now) && s.slot
          ? displayDate(s.date, l) + ' · ' + slotName(l, s.slot) + ' (IST)'
          : ''
      if (draft && written)
        return (
          say(
            l,
            `${draft} is still a draft. I haven’t booked it.`,
            `${draft} abhi sirf draft hai. Book nahi hua.`,
            `${draft} अभी केवल प्रस्ताव है। बुक नहीं हुआ है।`,
            `${draft} இன்னும் பதிவு செய்யவில்லை.`,
          ) +
          ' ' +
          written
        )
      return draft
        ? say(
            l,
            `${draft} is still a draft. I haven’t booked it. Would you like to review it again?`,
            `${draft} abhi sirf draft hai. Book nahi hua. Phir se dekhna hai?`,
            `${draft} अभी केवल प्रस्ताव है। बुक नहीं हुआ है। फिर से देखना चाहेंगे?`,
            `${draft} இன்னும் பதிவு செய்யவில்லை. மீண்டும் பார்க்க வேண்டுமா?`,
          )
        : say(
            l,
            'I haven’t confirmed this change. ' + task(),
            'Yeh badlav confirm nahi hua. ' + task(),
            'इस बदलाव की पुष्टि नहीं हुई है। ' + task(),
            'இந்த மாற்றம் உறுதி செய்யப்படவில்லை. ' + task(),
          )
    }
    case 'payment_info':
      if (!permitted(info.policy, 'payment-mode')) return human
      return say(
        l,
        'COD means paying at the door. If you switch to prepaid, Dellivery sends a separate payment link after you confirm. Never share an OTP or PIN here.',
        'COD mein parcel milne par paise dete hain. Online payment confirm karenge toh Dellivery alag se link bhejega. Yahan OTP ya PIN mat bhejna.',
        'COD में पार्सल मिलने पर नकद देते हैं। ऑनलाइन भुगतान चुनने की पुष्टि के बाद डेलिवरी अलग से लिंक भेजेगा। यहाँ OTP या PIN न भेजें।',
        'COD என்றால் பார்சல் வரும்போது பணம் செலுத்துவது. ஆன்லைன் முறையை உறுதி செய்தால் டெல்லிவரி தனியாக இணைப்பு அனுப்பும். இங்கே OTP அல்லது PIN பகிர வேண்டாம்.',
      )
    case 'return_info':
      return say(
        l,
        'A return sends the parcel back to the seller and ends delivery attempts. You haven’t confirmed a return here.',
        'Return karne par parcel seller ke paas wapas jaata hai aur delivery ruk jaati hai. Abhi return confirm nahi hua hai.',
        'वापसी पर पार्सल विक्रेता को भेज दिया जाता है और डिलीवरी के प्रयास रुक जाते हैं। अभी वापसी की पुष्टि नहीं हुई है।',
        'திருப்பி அனுப்பினால் பார்சல் விற்பனையாளருக்குச் செல்லும். மீண்டும் டெலிவரி இருக்காது. நீங்கள் இன்னும் அதை உறுதி செய்யவில்லை.',
      )
    case 'landmark_help':
      if (written)
        return (
          say(
            l,
            'A landmark is a place the driver can spot, like a school or shop.',
            'Landmark matlab paas ki koi pehchaan, jaise school ya dukaan.',
            'पास की कोई जगह जो ड्राइवर को आसानी से दिखे, जैसे स्कूल या दुकान।',
            'ஓட்டுநர் எளிதில் பார்க்கக்கூடிய பள்ளி அல்லது கடை போன்ற இடம்.',
          ) +
          ' ' +
          written
        )
      return say(
        l,
        'A landmark is something the driver can spot nearby, like a school or shop. What’s close to your address?',
        'Landmark matlab paas ki koi pehchaan, jaise school ya dukaan. Aapke paas kya hai?',
        'पास की कोई जगह जो ड्राइवर को आसानी से दिखे, जैसे स्कूल या दुकान। आपके पास क्या है?',
        'ஓட்டுநர் எளிதில் பார்க்கக்கூடிய பள்ளி அல்லது கடை போன்ற இடம். உங்கள் வீட்டருகே என்ன இருக்கிறது?',
      )
    case 'address_help':
      if (s.field) return written ?? askField(l, s.field, true)
      return say(
        l,
        'For an address change, send the house or flat number, street, city, a nearby landmark and the six-digit postal PIN. Please leave out phone numbers.',
        'Address badalne ke liye flat ya ghar ka number, street, city, paas ka landmark aur 6-digit postal PIN bhejein. Phone number nahi chahiye.',
        'पता बदलने के लिए मकान या फ़्लैट नंबर, सड़क, शहर, पास की पहचान और 6 अंकों का पिनकोड भेजें। फ़ोन नंबर न भेजें।',
        'முகவரியை மாற்ற வீட்டு எண், தெரு, நகரம், அருகிலுள்ள அடையாளம், 6 இலக்க அஞ்சல் குறியீடு அனுப்புங்கள். தொலைபேசி எண் வேண்டாம்.',
      )
    case 'dates':
      return canDeliver ? askDay(l, now, undefined, s.slot, false, written) : human
    case 'slots':
      return canDeliver
        ? askSlot(l, s.date && allowedDate(s.date, now) ? s.date : undefined, false, written)
        : human
    case 'repeat':
      if (s.date && s.slot && s.focus === 'delivery' && allowedDate(s.date, now)) {
        const when = displayDate(s.date, l) + ' · ' + slotName(l, s.slot) + ' (IST)'
        return say(
          l,
          `You picked ${when}. It’s still a draft.`,
          `Aapne ${when} chuna tha. Abhi confirm nahi hua.`,
          `आपने ${when} चुना था। अभी पुष्टि नहीं हुई है।`,
          `${when} தேர்வு செய்தீர்கள். இன்னும் உறுதி செய்யவில்லை.`,
        )
      }
      return task()
    case 'choices': {
      const options = [
        permitted(info.policy, 'reattempt') &&
          say(l, 'choose another time', 'doosra time', 'दूसरा समय', 'வேறு நேரம்'),
        permitted(info.policy, 'address') &&
          say(l, 'correct the address', 'address change', 'पता बदलना', 'முகவரி மாற்றம்'),
        permitted(info.policy, 'payment-mode') &&
          say(l, 'switch to prepaid', 'online payment', 'ऑनलाइन भुगतान', 'ஆன்லைன் கட்டணம்'),
        permitted(info.policy, 'rto') &&
          say(l, 'request a return', 'return', 'वापसी', 'திருப்பி அனுப்புதல்'),
        say(l, 'talk to a person', 'team se baat', 'टीम से बात', 'உதவியாளர்'),
      ]
        .filter(Boolean)
        .join(' · ')
      if (written) return written + '\n' + options
      return (
        say(
          l,
          'What would you like to do?',
          'Kya karna chahenge?',
          'आप क्या करना चाहेंगे?',
          'என்ன செய்ய விரும்புகிறீர்கள்?',
        ) +
        '\n' +
        options
      )
    }
  }
}
