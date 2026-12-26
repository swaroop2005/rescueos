// Both sides of the private binding enforce the same small vocabulary.
// Address and identifier screening happens before this token filter.
const vocabulary = new Set(
  `
a aa aaen aaj aana aao aap aapko aapne aasakta aata aatahu aati aaunga aaya aaye aayega
aayenge ab abhi able about abt abtak accept accepting accha acha actually address advance
after afternoon again agent agli ah ahead already alright also alternate alternative although
am an and annoyed annoying another anuppunga anxious any anyhow anymore anyone anything apart
apna apni apologies apologise apologize appointment approx apram are around arranged
arrangement arranging arrival arrive arrived as ask asked asli atm attempted aur authentic
availability available avoids away baad baaki baar baare baat back bad badal bata bataiye
batana batao batata batati bataunga bataungi be because been before behalf being better
beyond bhai bhaiya bhej bheja bhejna bhejo bhi bilkul billed bit blank board bohot bol bolo
book booked booking both bother bought brand break breakfast bring brother btao busy but buy
buyer buying by call called calling came can can't cancel canceling cancelled cannot cant
card cash cashless chahata chahiye chahta chahti chai chaiye chalega change chat check
checking chhutti choice choices choose claimed clarification clarify class classes clearly
cod coins collect college come coming committed commute commuting company completed
completely completion complicated concern concerned confirm confirmation confirmed confirming
confused consider considering contact contacted contactless convenience convenient correct
correcting could couldn't courier dad dark date dates dawn day days daytime de debit decide
decline declining delay deliver delivery dena desk details did didn't didnt different digital
digits dijiye dinner directly disappointed disappointing discount dispatch dispatched diya do
dobara does don't done dont door doosra dopahar dopehar drawing driver drop dropped due
duration during dusra dusri duty each earlier earliest early either ek electronic else empty
end ending ends enna enough entha epdi eppo even evening everyone exact exactly except expect
expected explain explained fail failed failure familiar family faster fastest father fault
fees few figure final finalise finalised finalized finally find fine finish finished finishes
finishing fir first flat flexible follow following for forget forgotten forward fourth free
from frustrated frustrating funds galat galti genuinely get getting ghar give go goes going
gone good got great group gussa gym ha haa haan hai hain hamara hamne hand handed handle hang
happen happens hard has hassle have haven't having he hear heard hello help helping hereafter
hey hi hiya ho hoga hogi hold home hoon hour hours house how hu hua huh hui hum human hume
hun husband i i'd i'll i'm i've idea if illa immediate immediately in inconvenience inniku
insaan instead instructions intezaar into involve involved irunga is issue it item items
jaldi jao just ka kaalai kaam kab kabhi kabki kaha kahan kaisa kaise kal kar kardo karna karo
karta karunga karungi kaun kaunsa kaunse kaunsi kb ke keep keeping kept khatam ki kidhar kids
kijiye kindly kis kiski kisne kitne kiya know ko koi kon konjam konsa krdo kuch kya kyu kyun
kyunki laga lana landmark last late later latest launch le leave leeway left legitimate leke
lena lesson lessons let let's leta letting lijiye like link liya located locked long longer
looking lot lunch lunchbreak lunchtime maaf maal maalai made mai main maine make manage
mangaya mark mat match mathiyam matlab matter may maybe me mean means meant mein member mera
merchant mere meri mess message messages method middle might mil milega milegi milenge mind
mine minute miss missed missing mistake mom moment monday money more morning move moved much
mudinju mujhe mujko mum my naalai naalaiku naaliku nahi nahin nandri near need needed
negation negative neither neram never new news next nhi night nikalne no nobody none noon
normal not notes nothing notice now number occur odd of off offer office ok okay on once one
ones online only opt opted option options or order ordered ordering orders origin original
other otherwise our out over package pahuchne pahunch paid paisa paise par parcel parcels
pardon parent parents pareshaan pareshan parso parson part pata patthu pay payee paying
payment pe pehle perfect perhaps person personal phir phone pick picking pickup pin place
placed plans please pls pooch possible possibly post postpone prefer preferred prepaid
prepared previously price problem process processing product products promise puch purchase
purchased purchases pushing put question raasta raha rahe rahi rakh rang rather reach reached
ready real really reason rebook receipt receive received receiving recognise recognize record
recorded refer referring refund refuse refused refusing regarding reject rejected related
remember remind reminder repeat reported request required reschedule rescheduled resend
reservation resolve retailer retry return returned right ringing roommate roughly route ruko
run running sa saamaan sach safe safety sahi sakta sakte sakti samajh samay same samjhao sath
saturday savere scam schedule scheduled scheduling school score se sec second secure seen
selection seller send sender sending sent service set settle settled shaam shall sham sharp
she shift shifts shipment shipping short shortly should show showed side simple sirf sister
site slot slots soch somebody someone something sometime somewhere soon sooner soonest sorry
sort sorting source speak speaking spoke start status step steps still stone stop stopped
store stuck subah submitted suit suited suits suna sunday sunrise sunset support sure switch
take taking talk talking tareeka tarika tea team teatime tell tentatively terms tha than
thank thanks that that's the theek then there they thik thing things think third this thoda
those through thursday thx time times tired tiring to today toh tomorrow tonight track
tracking travelling try trying tuesday tum tumhara twice unable unavailable understand
understanding unfamiliar unless unsubscribe unsure until update upi upset urgent us used
usually vaanga valid vandha vapas veetukku vendam venum very visit visited waali wahi wait waited
waiting wala wale wali walk wallet want wanted wapas waqt was wasn't wasted way we we're
website wednesday weekdays weekend welcome went were weren't what what's whatever when
whenever where whether which whichever while who whoever whose why wife will window windows
wish without won't wondering wont work working works worried would wrong ya yaad yaar yahi ye
yeah yeh yep yes yesterday yet you you're your zero

अपने अब अभी अलविदा आ आए आएँगा आएंगे आएगा आखिरी आज आते आदेश आना आने आप आपके आपने आया इंतज़ार
इंतजार इंसान इसे उस एक एजेंट ऐसा ऑनलाइन ऑर्डर और कब कर करना करने करें कल कहाँ का काफी काम
किया किये किस किसका किसकी किसने कुछ कृपया के कैसी कैसे को कोई कौन कौनसा कौनसी कौनसे क्या
क्यों खत्म खरीद खरीदा खाने गई गया गलत गलती घर चाय चाहिए चीज़ चुका छुट्टी छूट जब ज़रा जाइए
जाऊँ जाऊंगी जाना डिलीवरी ड्यूटी तरीका तारीख तीसरा तो था थी थे थोड़ा दिए दिक्कत दिन दिनांक
दीजिए दुकान दूँ दूसरा दे देना देर दो दोपहर नकद नमस्ते नहीं पक्का पता पर परसों परेशानी पहला
पहली पहले पहुँचूँगा पार्सल पास पूछ पूछा पे पैसा पैसे प्रीपेड बजाय बजे बता बताइए बताऊँगा
बताऊँगी बताएं बताता बदला बस बात बाद बार बिना बुक ब्रांड भुगतान भेज भेजा भेजिए भेजी भेजो माफ़
मिनट मिल मिला मुझ मुझे में मेरा मेरी मैंने यह याद रखा रद्द रहा रही रहूँगा राख रास्ता रुकना
रुकिए रोकें लंच लिये लूँ ले लें लेंगे लेकर लेना लोग लौटकर लौटने वापस वाला वाली वाह शाम
शुक्रिया सकता सकती सकते सकेगी समझ समय सा सामान सुबह से स्कूल स्लॉट हम हाँ हुआ हुई हूँ है हैं
हो होगा होता

அனுப்பினார்கள் அனுப்பியது அனுப்புங்கள் அன்று ஆன்லைனில் ஆம் ஆர்டர் இதற்கு இது இதை இன்னும்
இன்று இப்போது இரண்டாவது இரவு இருக்கா இருக்கிறதா இருக்கிறேன் இருங்க இல்லை உணவுக்கு உண்டு உதவி
உதவியாளர் உறுதி எங்கிருந்து எங்கே எதற்கு எது எதுவும் எதை எந்த எனக்கு என்ன என்னால் என்னுடைய
எப்படி எப்போது ஒரு கடை கடைசி கடையில் கட்ட கட்டுவது காசு காரணம் காலை கிடைக்குமா குழு கேட்டு
கேட்டுவிட்டு கையில் கொஞ்சம் சரி சாப்பாடு சென்ற செய்கிறேன் செய்து செய்தேன் செய்ய செய்யவில்லை
செய்யுங்கள் செய்வது செலுத்த செலுத்தலாமா செல்லும் சொல்கிறேன் சொல்லுங்கள் டெலிவரி தகவல் தயவு தர
தள்ளுபடி தவறாக தவறு திருப்பி நன்றி நான் நாளை நாள் நிச்சயம் நிமிடம் நேரத்தில் நேரம் பணமாக
பணமில்லாமல் பணம் பணி பற்றி பள்ளி பார்சல் பின் பிறகு புரியவில்லை பெயர் பெற பேச பொருள் மதிய
மதியம் மனிதர் மன்னிக்கவும் மறுநாள் மறுபடியும் மாலை மீண்டும் முகவரி முடிந்த முடிந்ததும்
முடிந்தவுடன் முடிந்து முடியாது முடியுமா முடியும் முடியும்போது முதல் முறையில் யாரிடம் யார்
ரத்து ரொக்கம் வகுப்பு வணக்கம் வந்த வந்ததும் வந்து வர வரணும் வரலாமா வரலாம் வரவும் வருகிறேன்
வரும் வழி வாங்க வாங்கினேன் வாங்கிய வாருங்கள் விரும்புகிறேன் வீடு வீட்டில வீட்டில் வீட்டுக்கு
வேணும் வேண்டாம் வேண்டுமா வேண்டும் வேறு வேலை வேலையிலிருந்து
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
