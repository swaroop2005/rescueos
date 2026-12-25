// A customer can report a real-world outcome the NDR feed cannot verify.
// Describing one is never permission for a prepaid request or a return.
// Use only safe labels on the timeline. Keep the claim separate from evidence.
import type { Lang } from '../../shared/interpret'
import type { ReviewReason } from '../../shared/review'
import { say, transfer } from './copy'

export function mismatch(t: string): ReviewReason | undefined {
  if (
    /\b(?:wrong (?:phone |mobile |contact )?number|wrong person|not my (?:phone )?number|galat (?:number|no))\b|गलत (?:नंबर|नम्बर)|தவறான (?:எண்|நபர்)/u.test(
      t,
    )
  )
    return 'Recipient mismatch'
  if (
    /\b(?:cannot|can't|won't|don't want to|do not want to|not comfortable|prefer not to) (?:share|sharing|give|giving|provide|providing|send) (?:my |the )?(?:full )?(?:address|location|details)\b/u.test(
      t,
    )
  )
    return 'Address privacy concern'
  if (
    /\b(?:i(?:'ve| have)? (?:already )?paid|already (?:paid|made (?:the )?payment)|(?:payment|money|amount|cash) (?:has |was |is |been |already |got ){0,3}(?:deducted|debited|taken|paid|collected|charged|successful|completed)|account (?:was |is |got |has been )?(?:debited|charged)|(?:payment|pay|paisa|paise) (?:kar (?:diya|di|chuka|chuki)|ho gay[ai]|kat gay[ae])|pehle (?:hi )?(?:pay|payment|paid))\b|(?:भुगतान|पेमेंट).{0,12}(?:कर (?:दिया|चुका|चुकी)|हो (?:गया|गई))|(?:पैसे|राशि) (?:कट|काट|दे दिए|दे दिये)|(?:பணம்|கட்டணம்).{0,18}(?:செலுத்தி|பிடித்தம்|கழிக்கப்பட்ட)/u.test(
      t,
    )
  )
    return 'Customer reports prior payment'
  if (
    /\b(?:already (?:delivered|collected|picked up)|(?:it|order|parcel|shipment|package) (?:is|was|has been) (?:already )?delivered|(?:(?:i|we) (?:have |had )?(?:already )?|^|already )(?:received|got|collected) (?:the |a |my |this |our )?(?:(?:wrong|damaged|broken|different) )?(?:parcel|item|product|order|package|shipment)|(?:parcel|order|delivery|package) (?:mil (?:gaya|gya|gayi|gyi)|aa gay[ai]))\b|(?:पार्सल|ऑर्डर|डिलीवरी) (?:मिल|आ) (?:गया|गयी|गई)|(?:பார்சல்|பொருள்|ஆர்டர்).{0,15}(?:வந்துவிட்டது|கிடைத்தது|பெற்றுவிட்டேன்)/u.test(
      t,
    )
  )
    return 'Customer reports delivery'
}

export function reconciliationMessage(why: NonNullable<ReturnType<typeof mismatch>>, lang: Lang) {
  const introduction =
    why === 'Customer reports prior payment'
      ? say(
          lang,
          'I can’t verify a past payment here. I won’t request another payment link.',
          'Yahan payment verify nahi kar sakta. Doosri payment link nahi maangunga.',
          'मैं यहाँ पहले हुए भुगतान की जाँच नहीं कर सकता। दूसरा भुगतान लिंक नहीं मँगाऊँगा।',
          'முந்தைய கட்டணத்தை இங்கே சரிபார்க்க முடியாது. மீண்டும் பணம் செலுத்த இணைப்பு கோரமாட்டேன்.',
        )
      : why === 'Customer reports delivery'
        ? say(
            lang,
            'Thanks for letting me know. The delivery record needs checking.',
            'Batane ke liye shukriya. Delivery record check karna hoga.',
            'बताने के लिए धन्यवाद। डिलीवरी रिकॉर्ड की जाँच करनी होगी।',
            'தகவலுக்கு நன்றி. டெலிவரி பதிவைச் சரிபார்க்க வேண்டும்.',
          )
        : say(
            lang,
            'Thanks for telling me. There’s no need to share any more details here.',
            'Batane ke liye shukriya. Yahan aur details dene ki zaroorat nahi hai.',
            'बताने के लिए धन्यवाद। यहाँ और जानकारी देने की ज़रूरत नहीं है।',
            'தகவலுக்கு நன்றி. இங்கே மேலும் விவரங்களைப் பகிரத் தேவையில்லை.',
          )
  return introduction + ' ' + transfer(lang)
}
