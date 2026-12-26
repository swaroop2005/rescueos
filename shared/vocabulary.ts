// Both sides of the private binding enforce the same small vocabulary.
// Address and identifier screening happens before this token filter.
const vocabulary = new Set(
  `
breakfast lunch office work works school dinner before around better drop off
baad pehle काम लंच खाने के बाद को में आना மதிய உணவுக்கு வேலை முடிந்த பிறகு அன்று வர
a aaj accept accepting actually address after afternoon again agent also am an and any anymore
anyone are arrive as asked available away back bad be because being book both bought bring
brother busy but buying by call called can can't cancel canceling cancelled cannot can’t card
cash chahiye chaiye change choice choose cod come confirm contact correct could courier day delay
deliver delivery did didn't didnt digital discount do don't dont dopahar dopehar driver early
evening exact family find first flat for free from give good he help home house how human i if
instead is issue it kal kar kardo karo keep kindly krdo landmark last late later leave left link
longer make mat match may me messages mine missed missing mistake money morning move my nahi
nahin need never new next night no noon not now number of offer ok okay online only opt or order
ordered ordering original our out package parcel parso parson pay payment person phone pin placed
please possible postpone prefer prepaid rather reach ready rebook receive received refund refuse
refused refusing reject rejected reschedule resend resolve retry return savere schedule score
second seller send shaam shall sham she shift shipment should sister slot somebody someone sorry
speak stop subah support switch take talk team thank thanks that the then they thing this time to
today tomorrow travelling try unavailable unsubscribe update upi urgent us valid want was we
weekend were what when where while why will wish without won't wont would wrong yes you your

aa aana aao aap aasakta ab abhi anuppunga aur baat bhaiya bhej bhejo chahata chahta chahti
chalega de dijiye diya dobara galat galti ghar ha haa haan hai hamne hi ho hoon illa inniku
insaan jao ka kaalai kab kaise karna karta ke kijiye kiya ko koi kya lana le leke lena liya
maalai main maine mathiyam mein mera milega milegi mujhe mujko naalai naalaiku naaliku pahunch
paisa paise par pata patthu pe sahi sakta sakte sakti se tha theek thik vaanga vapas vendam venum
wapas ya

अभी आज आदेश आप इंसान एजेंट ऑनलाइन ऑर्डर कर करना करें कल का किया कृपया क्या गलत घर चाहिए छूट जाइए
दीजिए दे देना दो दोपहर नकद नहीं पता परसों पार्सल पास पैसा बात बाद भुगतान भेज भेजिए भेजो माफ़ मिल
मुझे मेरा मैंने रद्द रोकें ले लें लेंगे लेकर लेना वापस शाम सकता सकती सकते सकेगी समय सामान सुबह से
हाँ हूँ है हैं

அனுப்புங்கள் ஆன்லைனில் ஆம் ஆர்டர் இன்று இரவு இல்லை உதவி உதவியாளர் உறுதி எனக்கு காலை குழு சரி
செய்கிறேன் செய்தேன் செய்யவில்லை செய்யுங்கள் செலுத்த செலுத்தலாமா டெலிவரி தர தள்ளுபடி தவறு திருப்பி
நான் நாளை பணமாக பணம் பார்சல் பெற பேச மதியம் மனிதர் மறுநாள் மாலை மீண்டும் முகவரி முடியுமா முடியும்
ரத்து வரவும் வாங்க வாருங்கள் வேண்டாம் வேண்டும்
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
