import { langs, type Lang } from './language'
import type { ReplyTask } from './reply'

// Each row is English, Hinglish, Hindi, Tamil. The model writes a sentence,
// never a selection from a list of sentences. Check every word against the
// specific job, including when a provider returns well-formed JSON.
type Words = [string, string, string, string]
const common: Words = [
  "a the an this that these those one i i'd i'm me my we us our you you'd you're your yours it it's is are was would will do does could can may shall should might which what when how where if for to at on in of from with then or and by as out be being please just kindly like prefer preferred want wish need best better good right okay ok well most more suitable work works fit suits suit convenient convenience comfortable easiest possible fine ideal available choose pick use go ahead help let know tell share give have try again next different another instead rather delivery deliver attempt reschedule make change any so still also provide using get",
  'aap aapko aapke aapki aapka apne apni apna mera main mai hum humare humein humko hi is iss ise isse yeh ye ya woh wo ke ki ka ko se aur par pe paas mein me liye to toh bhi kya kab kaun kon kaunsa kaunsi konsa konsi kaunse konse sa si kis kaisi kaisa kaise kahan kabhi yehi hai hain ho hoga hogi rahega rahegi rahenge sakta sakti sakte sakenge chahte chahti chahenge chahengi pasand pasandida bolo bol bata batayein batayenge bataiye batao batana dein dijiye denge de kar karein kare karen karna karenge karwana karwa karvayein rakh rakhein theek thik sahi achha accha achhi behtar aasaan asaan chalega rahe chalegi suvidha suvidhajanak zyada sabse phir fir dobara dubara koi naya nayi dusra badal badalna chahiye delivery deliver trial try karne please best better convenient suitable prefer option okay choose select karegi suit achhe lena lenge dena hame',
  'इस इसे ये यह वो वह उस इन आपको आपका आपकी आपके आप अपने अपनी हमें हम मैं के लिए की को और या का पर से में तो भी ही क्या कौन कौनसा कौनसी किस सा सी कैसे कैसी कैसा कब कहाँ है हैं हो होगा होगी होंगे रहेगी रहेगा रहेंगे सकते सकती सकता सकेंगे करना करते कर करें करूँ करेंगे करवाना करवाएँ करने बदलना बदल बदलें रखना रख रखें लेंगे दें दीजिए दे बताएं बताएँ बताइए बताना बता चाहेंगे चाहें चाहते चाहती चाहतीं चाहिए चुनना चुनेंगे चुनें पसंद बेहतर सही सुविधाजनक आरामदायक आसान सबसे ठीक अच्छा अच्छी उचित उपयुक्त दोबारा फिर कोई दूसरे दूसरा दूसरी बार नया नई अलग पुनः कृपया डिलीवरी डिलिवरी प्रयास मदद मुझे बस ज़्यादा लगता लगेगा करवानी कराना अगली अगले करनी करानी करवाएं वाले देंगे देकर',
  'உங்கள் உங்களுக்கு உங்களுக்குப் உங்களுக்காக உங்களுடைய நீங்கள் நான் நாங்கள் எனக்கு எங்களுக்கு இது இந்த இவை அந்த இதில் அதை அதைத் அதில் இதை இதைத் உங்களால் என்ன எந்த எது எப்படி எப்போது எங்கே எதை அல்லது மற்றும் ஒரு இன்னும் மீண்டும் மறுபடியும் வேறு அடுத்த மட்டும் சரி சரியாக சரியா வசதி வசதியாக வசதியான வசதியாகவும் வசதியா எளிதாக நன்றாக நன்றா சிறந்த பொருத்தமான பொருத்தமாக பொருத்தமா நல்ல இருக்கும் இருக்கிறதா இருக்குமா உள்ளது உள்ளதா உண்டா இருக்கிறது முடியுமா முடியுமே விரும்புகிறீர்கள் விரும்புவீர்கள் விரும்புகிறீர்களா வேண்டுமா வேண்டும் வேணுமா தேவையா செய்ய செய்யலாம் செய்யலாமா செய்யவா செய்வதற்கு செய்வது செய்யுங்கள் மாற்ற மாற்றலாமா மாற்றவா மாற்றிக்கொள்ள தேர்வு தேர்ந்தெடுக்க தேர்ந்தெடுப்பீர்கள் தெரிவு வர வருவது வரலாமா வரலாம் வரவும் வருவதற்கு வழங்க வழங்கலாமா டெலிவரி டெலிவரிக்கு டெலிவரிக்காக டெலிவரியை விநியோகம் விநியோகத்திற்கு கொடுக்க கூற கூறுங்கள் சொல்ல சொல்லுங்கள் சொல்லுங்க சொல்லலாம் தெரிவிக்க தர பகிர பகிர்ந்து கொள்ள தருகிறீர்களா தயவுசெய்து ஒன்றை பார்க்கலாம் உதவும் உதவியாக மிக மிகவும் உங்க எந்தத் எந்தப் எந்தச் சொல்லமுடியுமா சொல்லுவீங்களா பண்ண பண்ணலாம் பண்ணலாமா பண்ணனும் வேற ஏதாச்சும் வாங்கலாமா இல்ல நீங்க',
]
const topics = {
  day: [
    'day days date dates',
    'din tareekh taarikh tarikh date wale wala wali',
    'दिन तारीख तारीख़ तिथि वाली',
    'நாள் நாளில் தேதியில் தேதி நாளும் நாளுக்கு தேதியை நாள்ல தேதில',
  ],
  time: [
    'time times timing window windows slot slots',
    'time waqt vakt samay slot timing',
    'समय वक़्त वक्त टाइम स्लॉट',
    'நேரம் நேரமும் நேரத்தில் நேரத்தை நேரத்திற்கு நேரத்துக்கு நேர இடைவெளி நேரத்துல நேரமா நேரம்னு வரட்டும் வரட்டுமா நேரத்தில நேரம்தான்',
  ],
  visit: [
    'visit schedule book arrange request plan set new updated proposed revised window appointment time slot',
    'slot time naya nayi rakhna schedule karva book badla',
    'समय टाइम तय स्लॉट नया अनुरोध बुक',
    'நேரம் நேரத்தில் நேரத்தை பதிவு திட்டமிட புதிய',
  ],
  option: [
    'option options choice choices alternative alternatives among proceed available',
    'option options vikalp tarika tareeka tarike',
    'विकल्प विकल्पों तरीका तरीके आगे बढ़ना',
    'விருப்பம் விருப்பங்களில் தேர்வுகளில் வழி இவற்றில் பிடிக்கும்',
  ],
  pause: [
    "take time reply back get reach whenever when ready check plans message much as need rush no worries there's feel once your own pace convenient",
    'samay time aaram aram jaldi baad jab tab ready taiyar tayyar reply message le lijiye soch koi nahin nahi dena lekar',
    'समय आराम जब जवाब दें संदेश तैयार जल्दी नहीं बाद लें लीजिए सोचकर देख लेकर अपना फुर्सत ले भेज सकते',
    'நேரம் அவசரம் இல்லை எடுத்துக் எடுத்துக்கொள்ளுங்கள் கொள்ளுங்கள் தயாராக இருக்கும்போது பதில் பதிலளிக்கலாம் அனுப்புங்கள் செய்தி தயாரானதும் வசதிப்படும்போது வசதியாகும்போது பின்னர் பொறுமையாக சொல்லலாம் மெதுவா நேரத்துல நேரத்துக்கு நிதானமாக யோசித்துவிட்டு பிறகு நேரத்தில் நேரமும் வசதிப்படும் எப்போ பின் பதிலளிக்கவும்',
  ],
  again: [
    'review draft look through over see check details revisit read once proposal back',
    'draft review check dekhein dekh dekhna details ek baar dobara',
    'देखना देखें लूँ विवरण प्रस्ताव जाँच समीक्षा एक बार जांचना ड्राफ्ट मसौदा',
    'பார்க்க சரிபார்க்க விவரங்களை விவரங்கள் வரைவை சரிபார்க்கலாமா பார்க்கலாமா மறுபடியும் ஒருமுறை டிராஃப்ட்டை செக் பண்ணி',
  ],
  keep: [
    'parcel package order receive get accept now',
    'parcel package order lena lenge milna receive abhi ab',
    'पार्सल सामान ऑर्डर लेना पाना प्राप्त अभी',
    'பார்சல் பார்சலை ஆர்டர் பொருள் பெற வாங்க பெற்றுக்கொள்ள இப்போது இப்பவும்',
  ],
  pay: [
    'cash paying pay payment online prepaid switch payments method mode digitally digital using',
    'cash online payment prepaid pay switch badle jagah dena paise karna nakad kar bajaye bajaay bajay karoge',
    'नकद कैश ऑनलाइन प्रीपेड भुगतान पैसे जगह बजाय करना बदलकर बदलना पेमेंट देना चुनना',
    'பணம் ரொக்கமாக கட்டணம் ஆன்லைனில் ஆன்லைன் செலுத்த செலுத்துவதற்கு செலுத்துவதற்குப் பதிலாக முறைக்கு பணமாக பணத்திற்குப் டிஜிட்டல் ஆன்லைன்ல பேமெண்ட் பண்ணலாமா கேஷ் பதிலா காசுக்கு குடுப்பீங்களா கொடுக்க மூலமா செலுத்தணுமா கொடுக்கப் போறீங்களா ரொக்கமா கொடுக்கணுமா பணத்துக்கு நகதா',
  ],
  link: [
    'link later',
    'link baad mein',
    'लिंक बाद में',
    'இணைப்பு இணைப்பை பின்னர் பிறகு லிங்க் அப்புறம் அப்புறமா',
  ],
  back: [
    'send sent sending parcel package order back return returned seller store shop merchant retailer it',
    'parcel order seller wapas vaapas bhej bhejna lautana return dukaan ko',
    'पार्सल वापस भेजना विक्रेता दुकान ऑर्डर लौटाना लौटाने भेजें सेलर को',
    'பார்சலை பார்சல் விற்பனையாளரிடம் விற்பனையாளருக்கு கடைக்கு திருப்பி திரும்ப அனுப்ப அனுப்பலாமா அனுப்பவா விற்பனையாளருக்கே அனுப்பணுமா',
  ],
  house: [
    'flat house apartment building unit door home number please',
    'ghar makaan makan flat number house door',
    'घर मकान फ्लैट फ़्लैट नंबर संख्या',
    'வீட்டு வீட்டின் வீடு கதவு எண் எண்ணை எண்ணும் அடுக்குமாடி குடியிருப்பு நம்பர் நம்பரும் நம்பரை மட்டும் பிளாட் ஃப்ளாட் ஃபிளாட்',
  ],
  street: [
    'street road name locality lane area',
    'gali street road area naam locality name',
    'सड़क गली नाम इलाका मोहल्ला रोड',
    'தெரு தெருவின் தெருப் பெயர் பெயரை பெயரையும் வீதி பெயரும்',
  ],
  landmark: [
    'landmark nearby near spot place driver courier find locate close easy identify address location area around help helps recognise recognize visible look something school shop local see point there easily could building along route',
    'landmark nishaan pehchaan nazdeek paas wala wali jagah driver courier address dhoondhne ghar asani aasani mil sake pehchan liye madad dikhe nearby nazdik',
    'पहचान जगह नज़दीक आसपास आस पास नजदीकी कोई निशान लैंडमार्क जिससे पता मिले कूरियर ढूँढने ढूंढने खोजने आसानी ताकि दिखे सके ड्राइवर मशहूर नज़दीकी नजदीक ठिकाना रास्ता मिल पहचानने दिखने दिखता निकट',
    'அடையாளம் அடையாளத்தை அடையாளமாக அருகில் அருகிலுள்ள அருகே அருகிலிருக்கும் இடம் இடத்தை ஓட்டுநருக்கு கண்டுபிடிக்க முகவரியை எளிதில் டிரைவர் இடத்தின் முக்கிய இடமுண்டா வீட்டுக்கு பக்கத்துல ஏதாவது இருக்கா அட்ரஸ் லேண்ட்மார்க் பக்கத்தில் எதாவது',
  ],
  city: [
    'city town name',
    'city shehar shahar naam sheher',
    'शहर नाम नगर करनी',
    'நகரம் ஊர் பெயர் நகரத்தில் நகரின் நகரத்தை ஊரில் பெயரை ஊருக்கு நகருக்கு நகரத்திற்கு வேண்டிய',
  ],
  postal: [
    'postal code postcode pin pincode zip area six digit digits address delivery',
    'pin pincode postal code chhe chhah digit ankon address six digits wala',
    'पिनकोड पिन कोड डाक अंक अंकों छह पते वाला का',
    'அஞ்சல் குறியீடு குறியீட்டை ஆறு இலக்க முகவரியின் முகவரிக்கு தபால் முகவரியோட',
  ],
  address: [
    'address correct details accurate look looks shown below listed check use',
    'address pata yehi dekhkar details naya',
    'पता पते विवरण सही यही ठीक दिया हुआ गया दिखाया वाला',
    'முகவரி முகவரியை முகவரிதானா விவரங்கள் சரியான சரியானதா துல்லியமாக காட்டிருக்குற அட்ரஸ் கரெக்டா காட்டப்பட்டுள்ள சரிதானா காட்டப்பட்ட கொடுக்கப்பட்டுள்ள கொடுத்திருக்கும் கொடுக்கப்பட்ட காட்டப்பட்டிருக்கும் இதுதானா சரிதானே',
  ],
} satisfies Record<string, Words>
type Topic = keyof typeof topics
export const allowed: Record<ReplyTask, Topic[]> = {
  availability: ['day', 'time'],
  day: ['day'],
  day_for_slot: ['day', 'time'],
  time: ['time'],
  visit: ['visit'],
  change: ['day', 'time'],
  options: ['option'],
  pause: ['pause'],
  review_again: ['again'],
  keep: ['keep'],
  payment_choice: ['pay', 'link'],
  street: ['house', 'street'],
  house: ['house'],
  landmark: ['landmark'],
  city: ['city'],
  postal: ['postal'],
  check_address: ['address'],
  check_payment: ['pay'],
  check_return: ['back'],
}
const empathy: Words = [
  "i i'm i’m am i’ve i've know understand see how that this it can could must be been is has you you've you’ve have to had your waiting wait long all day so sorry for about the trouble inconvenience delay frustration frustrating being kept keeping making appreciate patience concern certainly completely of course thanks thank sharing letting me telling clarifying correcting update change preference clarification got sure no problem worries at that's that’s okay fine alright welcome you're you’re hi hello there again here help happy glad absolutely understandable please don't apologize apologise need there's just very really terribly sincerely apologies causing caused",
  'main mujhe humein hamein hai hoon hum aap aapko aapki aapka is iss yeh baat ke liye ko se takleef dikkat deri der pareshani intezaar intezar wait padi pada hua hui raha rahi karne karane samajh gaya gayi sakta sakti bilkul shukriya dhanyavaad dhanyawad batane bataya dene jaankari badlav chinta patience sabr dhairya samay waqt maaf kijiye sorry theek thik koi problem nahi nahin ji zaroor namaste swagat thanks thank you hello hi karwana maafi chahta chahti tension mat lijiye karna karni bahut zyada hoga mafi chahte hain chahunga',
  'आप आपके आपका आपको आपकी तकलीफ परेशानी इंतज़ार इंतजार प्रतीक्षा देर देरी असुविधा हुई इस लिए के का से करना पड़ी पड़ा कराने होने है हैं मैं हूँ हमें समझ सकता सकती गया गई बात चिंता धैर्य खेद माफ़ माफ कीजिए क्षमा करें कोई नहीं बिल्कुल ठीक जरूर बताने धन्यवाद बदलाव जानकारी समय देने शुक्रिया स्वागत नमस्ते नमस्कार माफी माफ़ी चाहता चाहती माँगने मांगने की ज़रूरत जरूरत मिल बहुत दिल चाहते मुझसे कराया करवाने लंबा लंबी',
  'உங்கள் உங்களை உங்களுக்கு உங்களுக்குப் சிரமத்திற்கு சிரமத்துக்கு சிரமம் தாமதத்திற்கு ஏற்பட்ட காத்திருக்க காத்திருந்ததற்கு வைத்ததற்கு பொறுமைக்கு வருந்துகிறேன் மன்னிக்கவும் புரிகிறது எனக்கு கவலை பரவாயில்லை சரி நன்றி தெரிவித்ததற்கு சொன்னதற்கு தகவலுக்கு ஒரு வணக்கம் நிச்சயமாக உதவ மகிழ்ச்சி எதுவும் இல்லை மன்னிப்பு கேட்க வேண்டாம் உங்களைத் தாமதப்படுத்தியதற்கு வருந்துகிறோம் சரிங்க மிகவும் உங்களைச் உங்க நீங்க தாமதமானதற்கு காத்திருந்ததுக்கு மன்னிச்சிடுங்க காத்திருக்கச் வைத்ததுக்கு',
]
const dictionaries = new Map<string, Set<string>>()
export function containsOnly(text: string, lang: Lang, fields: Topic[] | 'ack') {
  const key = lang + '-' + (fields === 'ack' ? 'ack' : fields.join('-'))
  let words = dictionaries.get(key)
  if (!words) {
    const i = langs.indexOf(lang)
    const lists: Words[] = fields === 'ack' ? [empathy] : [common, ...fields.map((k) => topics[k])]
    words = new Set(
      lists
        .map((row) => row[i])
        .join(' ')
        .normalize('NFKC')
        .split(' '),
    )
    dictionaries.set(key, words)
  }
  return text.split(' ').every((w) => words.has(w))
}
