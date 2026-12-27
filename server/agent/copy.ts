import type { Action, ActionKind, Reason, Policy } from '../../shared/domain'
import type { Lang, Slot } from '../../shared/interpret'
import type { AddressPart } from './address'
import { availableDates, displayDate, type DateIssue } from './time'

export function say(lang: Lang, ...[en, hinglish, hi, ta]: [string, string, string, string]) {
  return { en, hinglish, hi, ta }[lang]
}

const reasonCopy: Record<Reason, [string, string, string, string]> = {
  CUSTOMER_NOT_REACHABLE: [
    'We couldn’t reach you for your delivery. When would you like us to try again?',
    'Aapse contact nahi ho paaya. Dobara delivery ke liye kaunsa din aur time theek rahega?',
    'आपसे संपर्क नहीं हो पाया। दोबारा डिलीवरी के लिए कौन सा दिन और समय ठीक रहेगा?',
    'உங்களைத் தொடர்புகொள்ள முடியவில்லை. மீண்டும் எந்த நாளில், எந்த நேரத்தில் வரலாம்?',
  ],
  FUTURE_DELIVERY_REQUESTED: [
    'The courier left a note to try again later. What day and time would suit you?',
    'Courier ne baad mein aane ko likha hai. Kaunsa din aur time theek rahega?',
    'कूरियर के अनुसार आपने बाद में डिलीवरी मांगी थी। कौन सा दिन और समय सही रहेगा?',
    'பிறகு வரச் சொன்னதாகக் குறிப்பு உள்ளது. எந்த நாள், எந்த நேரம் வசதியாக இருக்கும்?',
  ],
  CUSTOMER_REFUSED: [
    'The courier marked the order as refused. Would you still like the parcel?',
    'Courier ke note mein likha hai ki parcel lene se mana kiya gaya. Kya aapko abhi bhi parcel chahiye?',
    'कूरियर ने लिखा है कि डिलीवरी लेने से मना किया गया। क्या आपको अभी भी पार्सल चाहिए?',
    'பார்சலை ஏற்கவில்லை எனக் குறிப்பு உள்ளது. உங்களுக்கு இன்னும் பார்சல் வேண்டுமா?',
  ],
  ADDRESS_ISSUE: [
    'The courier couldn’t find your address. Could you share the house or flat number, street, nearby landmark, city and six-digit PIN?',
    'Address dhoondhne mein dikkat hui. House ya flat number, street, paas ka landmark, city aur 6-digit PIN bhej dein.',
    'कूरियर को पता नहीं मिला। घर या फ़्लैट नंबर, सड़क, पास की पहचान, शहर और 6 अंकों का पिनकोड भेजें।',
    'முகவரியைக் கண்டுபிடிக்க முடியவில்லை. வீட்டு எண், தெரு, அருகிலுள்ள அடையாளம், நகரம், 6 இலக்க அஞ்சல் குறியீடு ஆகியவற்றை அனுப்புங்கள்.',
  ],
  COD_NOT_READY: [
    'Cash wasn’t ready at the door. Would you like a payment link, or should we try again another time?',
    'COD ke liye cash ready nahi tha. Online payment link chahiye ya doosra delivery slot?',
    'डिलीवरी पर नकद राशि तैयार नहीं थी। ऑनलाइन भुगतान का लिंक चाहिए या किसी और समय डिलीवरी कराएँगे?',
    'பணம் தயாராக இல்லாததால் டெலிவரி முடியவில்லை. ஆன்லைன் பணம் செலுத்தும் இணைப்பு வேண்டுமா அல்லது வேறு நேரத்தில் வரலாமா?',
  ],
}
export type CaseInfo = {
  reason: Reason
  brand: string
  city: string
  awb: string
  remark: string
  policy: Policy
}
// The answer to "Would you like to speak to a person?" is about help,
// even if the original delivery report says the customer refused the parcel.
export function offersHandoff(info: CaseInfo) {
  const can = info.policy.allowed
  switch (info.reason) {
    case 'ADDRESS_ISSUE':
      return !can.includes('address')
    case 'COD_NOT_READY':
      return !can.includes('payment-mode') && !can.includes('reattempt')
    case 'CUSTOMER_REFUSED':
      return !can.includes('rto') && !can.includes('reattempt')
    default:
      return !can.includes('reattempt')
  }
}

export function opening(info: CaseInfo, l: Lang, noPreference = false) {
  const ref = info.brand + ' · ••••' + info.awb.slice(-4)
  const intro = say(
    l,
    'Dellivery AI assistant',
    'Dellivery AI assistant',
    'डेलिवरी AI सहायक',
    'டெல்லிவரி AI உதவியாளர்',
  )
  const hello =
    info.policy.tone === 'concise'
      ? ''
      : info.policy.tone === 'formal'
        ? say(l, 'Hello. ', 'Namaste. ', 'नमस्कार। ', 'வணக்கம். ')
        : say(l, 'Hi! ', 'Hi! ', 'नमस्ते! ', 'வணக்கம்! ')
  const can = info.policy.allowed
  const reschedule = can.includes('reattempt')
  const pay = can.includes('payment-mode')
  const manual = say(
    l,
    'Our team can help with this failed delivery. Would you like to speak to a person?',
    'Delivery ke liye hamari team madad kar sakti hai. Team se baat karna chahenge?',
    'डिलीवरी में हमारी टीम मदद कर सकती है। क्या आप किसी से बात करना चाहेंगे?',
    'டெலிவரிக்கு எங்கள் குழு உதவ முடியும். ஒருவரிடம் பேச விரும்புகிறீர்களா?',
  )
  let question = say(l, ...(reasonCopy[info.reason] ?? reasonCopy.CUSTOMER_NOT_REACHABLE))
  if (offersHandoff(info)) question = manual
  else if (info.reason === 'COD_NOT_READY') {
    if (!pay)
      question = say(
        l,
        'Cash wasn’t ready. When would you like us to try again?',
        'Cash ready nahi tha. Kab dobara aayein?',
        'नकद राशि तैयार नहीं थी। हम दोबारा कब आएँ?',
        'பணம் தயாராக இல்லை. மீண்டும் எப்போது வரலாம்?',
      )
    else if (!reschedule)
      question = say(
        l,
        'Cash wasn’t ready. Would you like a secure payment link?',
        'Cash ready nahi tha. Online payment link chahiye?',
        'नकद राशि तैयार नहीं थी। क्या आप भुगतान का लिंक चाहते हैं?',
        'பணம் தயாராக இல்லை. பணம் செலுத்த இணைப்பு வேண்டுமா?',
      )
  }
  const footer = say(
    l,
    'Reply STOP to opt out.',
    'Messages band karne ke liye STOP likhein.',
    'संदेश बंद करने के लिए STOP लिखें।',
    'செய்திகளை நிறுத்த STOP என அனுப்புங்கள்.',
  )
  const languages = noPreference
    ? info.policy.languages
        .map((x) => ({ en: 'English', hi: 'हिंदी', ta: 'தமிழ்', hinglish: 'Hinglish' })[x])
        .join(' / ') + ' · '
    : ''
  return `${hello}${intro} · ${ref}\n${question}\n${languages}${footer}`
}

export function slotName(l: Lang, s: Slot) {
  const names: Record<Slot, [string, string, string, string]> = {
    morning: ['morning', 'subah', 'सुबह', 'காலை'],
    afternoon: ['afternoon', 'dopahar', 'दोपहर', 'மதியம்'],
    evening: ['evening', 'shaam', 'शाम', 'மாலை'],
  } as const
  return say(l, ...names[s])
}
export function askSlot(l: Lang, date?: string, repeat = false, written?: string) {
  if (written) {
    const times = (['morning', 'afternoon', 'evening'] as const).map((slot) => slotName(l, slot))
    return [date && displayDate(date, l), written, times.join(' · ')].filter(Boolean).join('\n')
  }
  const pick = repeat
    ? say(
        l,
        'You can reply with just “morning”, “afternoon” or “evening”.',
        'Bas “subah”, “dopahar” ya “shaam” likh dein.',
        'सिर्फ़ “सुबह”, “दोपहर” या “शाम” लिख सकते हैं।',
        '“காலை”, “மதியம்” அல்லது “மாலை” என்று மட்டும் சொல்லலாம்.',
      )
    : say(
        l,
        'Which slot works best — morning, afternoon or evening?',
        'Kaunsa slot chahiye — subah, dopahar ya shaam?',
        'कौन सा समय ठीक है — सुबह, दोपहर या शाम?',
        'காலை, மதியம் அல்லது மாலை — எது வசதி?',
      )
  return date ? displayDate(date, l) + '\n' + pick : pick
}
export function askDay(
  l: Lang,
  now: number,
  issue?: DateIssue,
  slot?: Slot,
  repeat = false,
  written?: string,
  hint?: 'number' | 'help',
) {
  const choices = availableDates(now).map((x) => displayDate(x, l))
  const last = choices.at(-1)!
  const reason: Record<DateIssue, string> = {
    calendar: say(
      l,
      'That date doesn’t exist on the calendar.',
      'Calendar mein yeh date nahi hai.',
      'कैलेंडर में यह तारीख नहीं है।',
      'நாட்காட்டியில் இந்தத் தேதி இல்லை.',
    ),
    sunday: say(
      l,
      'We don’t deliver on Sundays.',
      'Sunday ko delivery nahi hoti.',
      'रविवार को डिलीवरी नहीं होती।',
      'ஞாயிற்றுக்கிழமை டெலிவரி இல்லை.',
    ),
    past: say(
      l,
      'That date has passed.',
      'Yeh date nikal gayi hai.',
      'यह तारीख बीत चुकी है।',
      'அந்தத் தேதி கடந்துவிட்டது.',
    ),
    late: say(
      l,
      `The latest day I can request is ${last}.`,
      `Abhi ${last} tak hi delivery maang sakte hain.`,
      `अभी ${last} तक ही डिलीवरी का अनुरोध कर सकते हैं।`,
      `இப்போது ${last} வரை மட்டுமே டெலிவரி கேட்கலாம்.`,
    ),
    range: say(
      l,
      'We can try today through the next 3 days, except Sundays.',
      'Aaj se agle 3 din tak delivery ho sakti hai, Sunday ko nahi.',
      'आज से अगले 3 दिनों तक डिलीवरी हो सकती है, रविवार को नहीं।',
      'இன்று முதல் அடுத்த 3 நாட்கள் வரை வரலாம். ஞாயிறு விடுமுறை.',
    ),
  }
  const time = slot && slotName(l, slot)
  if (hint) {
    const preference =
      time &&
      say(
        l,
        `I still have ${time} as your preference.`,
        `${time} ka slot yaad hai.`,
        `आपने ${time} का समय चुना था।`,
        `நீங்கள் ${time} நேரத்தைத் தேர்ந்தெடுத்தீர்கள்.`,
      )
    const question =
      written ??
      (hint === 'number'
        ? say(
            l,
            'Which of these dates works for you?',
            'Inmein se kaunsi date theek hai?',
            'इनमें से कौन सी तारीख ठीक है?',
            'இதில் எந்தத் தேதி வசதி?',
          )
        : say(
            l,
            'Would any of these options work?',
            'Inmein se koi option chalega?',
            'क्या इनमें से कोई विकल्प ठीक है?',
            'இதில் எதாவது சரியாக இருக்குமா?',
          ))
    const tip =
      hint === 'number'
        ? say(
            l,
            'Just the day number is enough.',
            'Sirf date ka number likh sakte hain.',
            'केवल तारीख का अंक लिखना काफ़ी है।',
            'தேதி எண்ணை மட்டும் சொன்னால் போதும்.',
          )
        : say(
            l,
            'If none work, reply “human” for help.',
            'Kuch bhi theek na ho toh “insaan” likhein.',
            'अगर कोई तारीख सही नहीं है, तो “इंसान” लिखें।',
            'எதுவும் சரியில்லை என்றால் “உதவியாளர்” என்று சொல்லுங்கள்.',
          )
    return [
      [issue && reason[issue], preference].filter(Boolean).join(' '),
      question,
      choices.join(' · '),
      tip,
    ].join('\n')
  }
  const question = time
    ? say(
        l,
        `Which day works for the ${time} slot?`,
        `${time} ke liye kaunsa din theek hai?`,
        `${time} के लिए कौन सा दिन ठीक है?`,
        `${time} வர எந்த நாள் வசதி?`,
      )
    : say(
        l,
        'Which date works for you?',
        'Kaunsi date theek hai?',
        'कौन सी तारीख ठीक है?',
        'எந்த தேதி வசதி?',
      )
  const tip = repeat
    ? say(
        l,
        'You can reply with just the day number.',
        'Sirf date ka number bhi likh sakte hain.',
        'सिर्फ़ तारीख का अंक भी लिख सकते हैं।',
        'தேதி எண்ணை மட்டும் சொன்னாலும் போதும்.',
      )
    : ''
  return (
    [issue && reason[issue], written?.replace('[SLOT]', time ?? '') ?? question, tip]
      .filter(Boolean)
      .join(' ') +
    '\n' +
    choices.join(' · ')
  )
}
export function askField(l: Lang, field: AddressPart, repeat = false) {
  if (repeat) {
    const help: Record<AddressPart, [string, string, string, string]> = {
      landmark: [
        'A school or shop nearby would help. What should the driver look for?',
        'Paas ka school ya dukaan bata sakte hain. Driver ko kya dikhega?',
        'पास का कोई स्कूल या दुकान बता सकते हैं। ड्राइवर किसे देखकर पहुँचे?',
        'அருகே பள்ளி அல்லது கடை உள்ளதா? ஓட்டுநர் எதை அடையாளமாகப் பார்க்கலாம்?',
      ],
      house: [
        'Just the house or flat number is enough, like “4B”.',
        'Sirf ghar ya flat ka number likh dein, jaise “4B”.',
        'बस मकान या फ़्लैट नंबर लिखें, जैसे “4B”।',
        'வீட்டு எண் மட்டும் போதும், எடுத்துக்காட்டாக “4B”.',
      ],
      line1: [
        'Start with the house number and street. We can fill in the rest next.',
        'Pehle ghar ka number aur street likh dein. Baaki phir dekh lenge.',
        'पहले मकान नंबर और सड़क का नाम लिखें। बाकी बाद में पूछ लूँगा।',
        'முதலில் வீட்டு எண்ணும் தெருப் பெயரும் போதும். பிறகு மற்ற விவரங்களைக் கேட்கிறேன்.',
      ],
      city: [
        'Just the name of the delivery city, please.',
        'Sirf delivery wali city ka naam likh dein.',
        'बस उस शहर का नाम लिखें जहाँ डिलीवरी चाहिए।',
        'டெலிவரி செய்ய வேண்டிய நகரத்தின் பெயர் மட்டும் போதும்.',
      ],
      pincode: [
        'I need the six digits of the postal PIN for this address. Please leave out any OTP.',
        'Is address ka 6-digit postal PIN chahiye. OTP mat bhejein.',
        'इस पते का 6 अंकों का डाक पिनकोड चाहिए। OTP न भेजें।',
        'இந்த முகவரியின் 6 இலக்க அஞ்சல் குறியீடு மட்டும் தேவை. OTP அனுப்பாதீர்கள்.',
      ],
    }
    return say(l, ...help[field])
  }
  const prompts: Record<AddressPart, [string, string, string, string]> = {
    house: [
      'What is the house or flat number?',
      'House ya flat number kya hai?',
      'घर या फ़्लैट नंबर क्या है?',
      'வீடு அல்லது அடுக்குமாடி எண் என்ன?',
    ],
    line1: [
      'Please send the street and locality, including your house or flat number.',
      'Street aur locality ke saath house ya flat number bhej dein.',
      'कृपया घर या फ़्लैट नंबर, सड़क और इलाका भेजें।',
      'வீட்டு எண், தெரு, பகுதியை அனுப்புங்கள்.',
    ],
    landmark: [
      'What nearby landmark will help the courier find you?',
      'Paas mein kaunsa landmark hai?',
      'पास की कोई पहचान बताएं, जैसे कोई दुकान या स्कूल।',
      'அருகில் உள்ள ஒரு அடையாளத்தைச் சொல்லுங்கள்.',
    ],
    city: [
      'Which city should we use?',
      'City ka naam kya hai?',
      'शहर का नाम क्या है?',
      'நகரத்தின் பெயர் என்ன?',
    ],
    pincode: [
      'Please send a valid six-digit PIN code.',
      'Sahi 6-digit PIN bhej dein.',
      'कृपया 6 अंकों का सही पिनकोड भेजें।',
      'சரியான 6 இலக்க அஞ்சல் குறியீட்டை அனுப்புங்கள்.',
    ],
  } as const
  return say(l, ...prompts[field])
}
export function review(
  l: Lang,
  action: Action,
  revision: 'new' | 'edit' | 'suggestion' = 'new',
  written?: string,
) {
  const check = say(
    l,
    'Reply Yes to confirm, or tell me what to change.',
    'Confirm karne ke liye Haan likhein, ya correction bhejein.',
    'पुष्टि के लिए हाँ लिखें या बदलाव बताएं।',
    'உறுதி செய்ய ஆம் எனப் பதிலளிக்கவும் அல்லது மாற்றத்தைச் சொல்லவும்.',
  )
  let detail = ''
  switch (action.kind) {
    case 'reattempt': {
      const when =
        displayDate(action.payload.date, l) + ' · ' + slotName(l, action.payload.slot) + ' (IST)'
      if (written) {
        detail = written.replace('[VISIT]', when)
        break
      }
      detail =
        revision === 'edit'
          ? say(
              l,
              `Got it. Should I switch the delivery to ${when}?`,
              `Theek hai. Delivery ${when} par badal dein?`,
              `ठीक है। डिलीवरी का समय बदलकर ${when} कर दूँ?`,
              `சரி. டெலிவரியை ${when} என மாற்றலாமா?`,
            )
          : revision === 'suggestion'
            ? say(
                l,
                `Would ${when} work for you?`,
                `${when} aapke liye theek rahega?`,
                `क्या ${when} आपके लिए ठीक रहेगा?`,
                `${when} உங்களுக்கு வசதியா?`,
              )
            : say(
                l,
                'Schedule another delivery attempt for ' + when + '?',
                when + ' par delivery dobara schedule karein?',
                when + ' को डिलीवरी का फिर से प्रयास करें?',
                when + ' மீண்டும் டெலிவரிக்கு வரலாமா?',
              )
      break
    }
    case 'address': {
      const { line1, landmark, city, pincode } = action.payload
      const addressQuestion = written
        ? [
            say(
              l,
              'We deliver to this PIN.',
              'Is PIN par delivery hoti hai.',
              'इस पिनकोड पर डिलीवरी उपलब्ध है।',
              'இந்த அஞ்சல் குறியீட்டில் சேவை உள்ளது.',
            ),
            written,
          ].join(' ')
        : say(
            l,
            'We deliver to this PIN. Should I use this address?',
            'PIN serviceable hai. Address update karein?',
            'इस पिनकोड पर डिलीवरी उपलब्ध है। पता बदलें?',
            'இந்த அஞ்சல் குறியீட்டில் சேவை உள்ளது. முகவரியை மாற்றவா?',
          )
      detail =
        addressQuestion +
        `\n${line1}, ${city} – ${pincode}\n` +
        say(l, 'Landmark', 'Landmark', 'पहचान', 'அடையாளம்') +
        ' · ' +
        landmark
      break
    }
    case 'payment-mode':
      if (written) {
        const terms = say(
          l,
          'COD → prepaid. Dellivery sends the payment link after confirmation. Never share an OTP or PIN here.',
          'COD → prepaid. Confirm karne ke baad Dellivery link bhejega. OTP ya PIN kabhi na bhejein.',
          'नकद → ऑनलाइन भुगतान। पुष्टि के बाद डेलिवरी लिंक भेजेगा। यहाँ OTP या PIN न भेजें।',
          'பணம் → ஆன்லைன் கட்டணம். உறுதி செய்தால் டெல்லிவரி இணைப்பை அனுப்பும். OTP அல்லது PIN பகிர வேண்டாம்.',
        )
        detail = written + '\n' + terms
        break
      }
      detail = say(
        l,
        'Switch from COD to prepaid? Dellivery will send the payment link. Never share an OTP or PIN here.',
        'COD se prepaid par switch karein? Dellivery payment link bhejega. Yahan OTP ya PIN kabhi na bhejein.',
        'नकद की जगह ऑनलाइन भुगतान चुनें? डेलिवरी भुगतान का लिंक भेजेगा। यहाँ OTP या PIN कभी न भेजें।',
        'பணத்திற்குப் பதிலாக ஆன்லைன் கட்டணத்திற்கு மாறலாமா? டெல்லிவரி இணைப்பை அனுப்பும். OTP அல்லது PIN பகிர வேண்டாம்.',
      )
      break
    case 'rto':
      if (written) {
        const effect = say(
          l,
          'Confirming returns the parcel to the seller and ends delivery attempts.',
          'Confirm karne par parcel seller ko wapas jayega aur delivery ruk jayegi.',
          'पुष्टि पर पार्सल विक्रेता को वापस जाएगा और डिलीवरी के प्रयास रुक जाएँगे।',
          'உறுதி செய்தால் பார்சல் விற்பனையாளருக்குத் திரும்பும். மீண்டும் டெலிவரி இருக்காது.',
        )
        detail = written + '\n' + effect
        break
      }
      detail = say(
        l,
        'Should I send this parcel back to the seller and stop delivery attempts?',
        'Delivery rok kar parcel seller ko wapas bhej dein?',
        'डिलीवरी रोककर पार्सल विक्रेता को वापस भेजें?',
        'டெலிவரியை நிறுத்தி பார்சலை விற்பனையாளருக்குத் திருப்பி அனுப்பவா?',
      )
      break
    case 'opt-out':
      return ''
  }
  return detail + '\n' + check
}

export function completed(l: Lang, action: Action) {
  switch (action.kind) {
    case 'reattempt': {
      const date =
        displayDate(action.payload.date, l) + ' · ' + slotName(l, action.payload.slot) + ' (IST)'
      return say(
        l,
        'Your next delivery attempt is scheduled for ' + date + '. Thank you!',
        'Agla delivery attempt schedule ho gaya — ' + date + '. Shukriya!',
        'डिलीवरी का अगला प्रयास तय हो गया — ' + date + '। धन्यवाद!',
        'அடுத்த டெலிவரி முயற்சி பதிவு செய்யப்பட்டது — ' + date + '. நன்றி!',
      )
    }
    case 'address':
      return say(
        l,
        'Your delivery address and landmark have been updated. Thank you!',
        'Delivery address aur landmark update ho gaye. Shukriya!',
        'डिलीवरी का पता और पहचान बदल दी गई है। धन्यवाद!',
        'முகவரியும் அடையாளமும் புதுப்பிக்கப்பட்டன. நன்றி!',
      )
    case 'payment-mode':
      return say(
        l,
        'Prepaid requested. Dellivery sent the payment link separately. Payment is still pending.',
        'Prepaid request ho gayi. Dellivery ne payment link alag se bheja hai. Payment abhi pending hai.',
        'ऑनलाइन भुगतान चुना गया है। डेलिवरी ने लिंक अलग से भेजा है। भुगतान अभी बाकी है।',
        'ஆன்லைன் கட்டணம் தேர்வு செய்யப்பட்டது. டெல்லிவரி தனியாக இணைப்பை அனுப்பியுள்ளது. பணம் இன்னும் செலுத்தப்படவில்லை.',
      )
    case 'rto':
      return say(
        l,
        'Understood. The return to the seller is confirmed. Thank you for letting us know.',
        'Theek hai. Parcel seller ko wapas bhejne ki pushti ho gayi. Batane ke liye shukriya.',
        'ठीक है। पार्सल विक्रेता को लौटाने की पुष्टि हो गई है। बताने के लिए धन्यवाद।',
        'சரி. பார்சலைத் திருப்பி அனுப்புவது உறுதி செய்யப்பட்டது. தெரிவித்ததற்கு நன்றி.',
      )
    case 'opt-out':
      return say(
        l,
        'You’re opted out. No more messages.',
        'Messages band ho gaye. Ab aur message nahi aayenge.',
        'संदेश बंद कर दिए गए हैं। अब कोई संदेश नहीं भेजा जाएगा।',
        'செய்திகள் நிறுத்தப்பட்டன. இனி செய்தி அனுப்பப்படாது.',
      )
  }
}
export const actionLabel: Record<ActionKind, string> = {
  reattempt: 'Reattempt scheduled',
  'payment-mode': 'Payment link sent',
  address: 'Address updated',
  rto: 'Return confirmed',
  'opt-out': 'Opted out',
}
export function reminder(l: Lang) {
  return say(
    l,
    'One reminder about your missed delivery. Do you need help with it? Reply STOP to opt out.',
    'Aapki missed delivery ka ek reminder. Kya aapko madad chahiye? Messages band karne ke liye STOP likhein.',
    'आपकी छूटी हुई डिलीवरी के बारे में एक बार याद दिला रहे हैं। क्या आपको मदद चाहिए? संदेश बंद करने के लिए STOP लिखें।',
    'டெலிவரி குறித்த ஒரு நினைவூட்டல். உதவி வேண்டுமா? செய்திகளை நிறுத்த STOP என அனுப்புங்கள்.',
  )
}
export function transfer(l: Lang) {
  return say(
    l,
    'I’ve passed this to the delivery team. A person can continue here.',
    'Maine delivery team ko bata diya hai. Ab team ka member yahan madad kar sakta hai.',
    'मैंने यह बात डिलीवरी टीम को भेज दी है। अब टीम का सदस्य यहाँ मदद कर सकता है।',
    'டெலிவரி குழுவுக்கு அனுப்பியுள்ளேன். குழு உறுப்பினர் இங்கே உதவலாம்.',
  )
}
export function checking(l: Lang) {
  return say(
    l,
    'I’m still checking the delivery system. This change isn’t confirmed yet. Please don’t submit it again.',
    'Delivery system mein check chal raha hai. Abhi confirm nahi hua hai. Dobara submit na karein.',
    'डिलीवरी सिस्टम में जाँच चल रही है। अभी पुष्टि नहीं हुई है। दोबारा न भेजें।',
    'டெலிவரி அமைப்பில் சரிபார்க்கிறேன். மாற்றம் இன்னும் உறுதியாகவில்லை. மீண்டும் அனுப்ப வேண்டாம்.',
  )
}
