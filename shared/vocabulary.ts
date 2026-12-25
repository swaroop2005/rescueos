// Positive vocabulary filter. An unknown word, number, proper noun, identifier
// or address fragment never becomes an instruction or a free-form model prompt.
const vocabulary = new Set(
  `
i my me we us our it they the this that your you he she someone family brother sister by for from to of
a an is am are was were will would be can could should shall may please kindly do don't dont want need
order ordered did didn't didnt never placed buying bought mine mistake no longer any anymore keep
return back take refuse refused reject rejected cancel cancelled canceling accept accepting received
delivery deliver send come bring package parcel shipment courier driver try again retry later reschedule change
schedule shift move make postpone book rebook reach contact missed travelling home available away busy time day
good yes ok okay tomorrow today after tomorrow morning afternoon evening night noon late next early only
can’t can't cannot not won't wont possible instead prefer choose actually but rather first second new exact slot
wrong correct last address missing pin number house flat landmark update cash ready pay payment online prepaid
cod card link money want upi digital switch now instead person human agent team help support call speak talk
refund discount free give offer if then only why what score match phone stop opt out unsubscribe messages
or also and both urgent bad need unavailable cancel don't confirm sorry thank thanks
kal aaj parso parson subah savere dopahar dopehar sham shaam karo kardo kar do krdo nahi nahin mat chahiye chaiye
aa aao jao le bhejo bhej ghar pe hoon hai tha main maine order kiya hi ab abhi bhaiya haan haa ha thik theek
sahi mujhe mujko mera wapas vapas galat pata se baat karna kab aana paisa paise nahin tha chalega nahi lena
ka ko me mein aur ya par aap mera mujhe de do sakte ho kya karna chahata karta nahi chalega
आज कल परसों सुबह दोपहर शाम भेज दो दीजिए भेजो हाँ चाहिए नहीं वापस कर रद्द आदेश ऑर्डर मैंने नहीं पता
गलत है का घर पास भुगतान ऑनलाइन नकद पैसा दे लें ले जाइए माफ़ समय अभी नहीं मिल सकता बाद
இன்று நாளை மறுநாள் காலை மாலை மதியம் அனுப்புங்கள் வாருங்கள் வேண்டாம் வேண்டும் பணம் இல்லை ஆன்லைனில்
செலுத்தலாமா ரத்து செய்யுங்கள் முகவரி தவறு வாங்க வேண்டும் இல்லை திருப்பி ஆம் சரி நான் ஆர்டர் செய்யவில்லை
naalaiku naalai naaliku inniku kaalai maalai mathiyam venum vendam patthu illa anuppunga vaanga
`
    .trim()
    .normalize('NFKC')
    .split(/\s+/u),
)
export function safeWords(value: string) {
  const words =
    value
      .normalize('NFKC')
      .toLowerCase()
      .replaceAll('’', "'")
      .match(/[\p{L}\p{M}']+/gu) ?? []
  return words
    .filter((w) => vocabulary.has(w))
    .slice(0, 40)
    .join(' ')
    .slice(0, 380)
    .trim()
}
