import type { Language } from "./language";

export type TemplateKey =
  | "opening_unreachable"
  | "opening_future_delivery"
  | "opening_address_issue"
  | "opening_cod_not_ready"
  | "opening_refused"
  | "ask_day"
  | "ask_slot"
  | "ask_address"
  | "confirm_reattempt"
  | "confirm_address"
  | "confirmed_reattempt"
  | "confirmed_address"
  | "confirmed_prepaid"
  | "confirmed_rto"
  | "handoff"
  | "opted_out"
  | "not_understood"
  | "sunday_unavailable"
  | "opening_generic"
  | "refuse_promise"
  | "abusive_close"
  | "ask_pincode"
  | "confirm_prepaid"
  | "confirm_rto"
  | "handoff_post_done"
  | "ask_day_slot_change"
  | "slot_over"
  | "ask_different_pincode"
  | "handoff_bad_pincode"
  | "handoff_confirm_missing"
  | "ask_pincode_check"
  | "out_of_range"
  | "ask_address_missing"
  | "addr_field_line1"
  | "addr_field_landmark"
  | "addr_field_pincode"
  | "reminder"
  | "pay_cod_amount"
  | "pay_prepaid"
  | "pay_unknown"
  | "slot_morning"
  | "slot_afternoon"
  | "slot_evening";

type Dict = Record<TemplateKey, string>;

const EN: Dict = {
  opening_unreachable: "Hi, we missed your delivery attempt. When should we try again? Please reply with a day (today to next 3 days) and a time (morning/afternoon/evening).",
  opening_future_delivery: "Hi, when would you like delivery? Please reply with a day (today to next 3 days) and a time (morning/afternoon/evening).",
  opening_address_issue: "Hi, there was an address issue with your delivery. Please share your full address with landmark and 6-digit pincode.",
  opening_cod_not_ready: "Hi, your COD delivery could not be completed. Would you like to reschedule delivery or switch to prepaid? (Reply: reschedule / prepaid)",
  opening_refused: "Hi, we got an update that delivery was refused. Can you confirm if you still want this order? Reply yes to reschedule or no to cancel delivery.",
  ask_day: "Which day should we come? (today to next 3 days)",
  ask_slot: "What time works best: morning, afternoon, or evening?",
  ask_address: "Please share house/flat, area, landmark, and 6-digit pincode.",
  confirm_reattempt: "Please confirm: {details}. Reply \"yes\" to confirm or tell me what to change.",
  confirm_address: "Please confirm this address: {details}. Reply \"yes\" to confirm or tell me what to change.",
  confirmed_reattempt: "Confirmed. We have scheduled the delivery reattempt for {details}.",
  confirmed_address: "Confirmed. Address updated (pincode {pincode}).",
  confirmed_prepaid: "Confirmed. We will switch this delivery to prepaid (pay online).",
  confirmed_rto: "Confirmed. We will return this delivery to sender.",
  handoff: "I'm connecting you with our team for help.",
  opted_out: "You have been opted out. We will not message you again.",
  not_understood: "Sorry, I didn't understand. Please reply with the requested details.",
  sunday_unavailable: "Sunday delivery is not available. Available days: {allowed}.",
  opening_generic: "Hi, about your delivery: please reply with what you need (reschedule, address update, or help from our team).",
  refuse_promise: "Sorry, I can't promise refunds, discounts, free delivery, or an exact delivery time. I can help with reschedule, address update, prepaid switch, or connect you to our team.",
  abusive_close: "I can help with your delivery, but I can't continue with abusive messages. I'm connecting you with our team.",
  ask_pincode: "Please share the 6-digit pincode.",
  confirm_prepaid: "Please confirm: switch this delivery to prepaid (pay online). Reply \"yes\" to confirm or tell me what to change.",
  confirm_rto: "Please confirm: you want to cancel this delivery and return it to sender. Reply \"yes\" to confirm or tell me what to change.",
  handoff_post_done: "This delivery request is already completed. I'm connecting you with our team to help with changes.",
  ask_day_slot_change: "Which day and time should we come? (today to next 3 days; morning/afternoon/evening)",
  slot_over: "That slot is no longer available today. Please choose another slot or day (today to next 3 days).",
  ask_different_pincode: "This pincode is not serviceable. Please share a different 6-digit pincode.",
  handoff_bad_pincode: "I couldn't confirm a serviceable pincode. I'm connecting you with our team for help.",
  handoff_confirm_missing: "I've noted it. Our team will confirm this shortly.",
  ask_pincode_check: "I can confirm the address after a quick pincode check.",
  ask_address_missing: "Please share the missing details: {missing}.",
  addr_field_line1: "house/flat",
  addr_field_landmark: "landmark",
  addr_field_pincode: "6-digit pincode",
  out_of_range: "I can only schedule within the next 3 days. Available days: {allowed}.",
  reminder: "Just a reminder about your delivery. Please reply with your preferred option, or reply STOP to opt out.",
  pay_cod_amount: "The cash-on-delivery amount for this order is ₹{amount}. Please keep it ready for the delivery attempt.",
  pay_prepaid: "This order is prepaid, so there is no cash-on-delivery amount due at delivery.",
  pay_unknown: "I don't have the payment details here. I'm connecting you with our team to confirm.",
  slot_morning: "morning",
  slot_afternoon: "afternoon",
  slot_evening: "evening",
};

const HINGLISH: Dict = {
  opening_unreachable: "Hi, aapki delivery attempt miss ho gayi. Hum kab dobara aayein? Day (aaj se 3 din) aur time (morning/afternoon/evening) batayein.",
  opening_future_delivery: "Hi, aap delivery kab chahte hain? Day (aaj se 3 din) aur time (morning/afternoon/evening) batayein.",
  opening_address_issue: "Hi, delivery me address issue aaya tha. Kripya poora address landmark aur 6-digit pincode ke saath bhejein.",
  opening_cod_not_ready: "Hi, COD delivery complete nahi ho paayi. Aap reschedule karna chahenge ya prepaid pe switch karna hai? (Reply: reschedule / prepaid)",
  opening_refused: "Hi, hume update mila ki delivery refuse hui. Kya aap abhi bhi order chahte hain? Reschedule ke liye yes, cancel ke liye no reply karein.",
  ask_day: "Kaunse din aayein? (aaj se agle 3 din)",
  ask_slot: "Kaunsa time theek rahega: morning, afternoon, ya evening?",
  ask_address: "Kripya house/flat, area, landmark aur 6-digit pincode bhejein.",
  confirm_reattempt: "Please confirm: {details}. Confirm ke liye \"yes\" likhein, ya jo change karna hai batayein.",
  confirm_address: "Please confirm address: {details}. Confirm ke liye \"yes\" likhein, ya jo change karna hai batayein.",
  confirmed_reattempt: "Confirm ho gaya. Delivery reattempt {details} ke liye schedule kar diya gaya hai.",
  confirmed_address: "Confirm ho gaya. Address update ho gaya (pincode {pincode}).",
  confirmed_prepaid: "Confirm ho gaya. Is delivery ko prepaid (online payment) par switch kar diya jayega.",
  confirmed_rto: "Confirm ho gaya. Is delivery ko sender ko return kar diya jayega.",
  handoff: "Main aapko hamari team se connect kar raha/rahi hoon.",
  opted_out: "Aap opt-out ho gaye hain. Hum aapko aur message nahi bhejenge.",
  not_understood: "Maaf kijiye, mujhe samajh nahi aaya. Kripya requested details bhejein.",
  sunday_unavailable: "Sunday delivery available nahi hai. Available din: {allowed}.",
  opening_generic: "Hi, aapki delivery ke baare mein: please batayein aapko kya chahiye (reschedule, address update, ya team ki help).",
  refuse_promise: "Maaf kijiye, main refund, discount, free delivery, ya exact delivery time ka promise nahi kar sakta/sakti. Main reschedule, address update, prepaid switch, ya team se connect karne mein help kar sakta/sakti hoon.",
  abusive_close: "Main delivery mein help kar sakta/sakti hoon, lekin abusive messages ke saath continue nahi kar sakta/sakti. Main aapko team se connect kar raha/rahi hoon.",
  ask_pincode: "Kripya 6-digit pincode bhejein.",
  confirm_prepaid: "Please confirm: is delivery ko prepaid (online payment) par switch karein? Confirm ke liye \"yes\" likhein, ya jo change karna hai batayein.",
  confirm_rto: "Please confirm: aap is delivery ko cancel karke return karna chahte hain. Confirm ke liye \"yes\" likhein, ya jo change karna hai batayein.",
  handoff_post_done: "Ye delivery request already complete ho chuki hai. Changes ke liye main aapko team se connect kar raha/rahi hoon.",
  ask_day_slot_change: "Kaunsa din aur time theek rahega? (aaj se agle 3 din; morning/afternoon/evening)",
  slot_over: "Aaj ka ye slot available nahi hai. Kripya koi aur slot ya din choose karein (aaj se agle 3 din).",
  ask_different_pincode: "Ye pincode serviceable nahi hai. Kripya koi aur 6-digit pincode bhejein.",
  handoff_bad_pincode: "Main serviceable pincode confirm nahi kar paya/payi. Main aapko team se connect kar raha/rahi hoon.",
  handoff_confirm_missing: "Maine note kar liya hai. Hamari team isse confirm karegi.",
  ask_pincode_check: "Pincode check ke baad main address confirm kar sakta/sakti hoon.",
  ask_address_missing: "Kripya missing details bhejein: {missing}.",
  addr_field_line1: "house/flat",
  addr_field_landmark: "landmark",
  addr_field_pincode: "6-digit pincode",
  out_of_range: "Main sirf agle 3 din ke andar schedule kar sakta/sakti hoon. Available din: {allowed}.",
  reminder: "Delivery ke baare mein ek reminder. Kripya apna preferred option reply karein, ya opt out ke liye STOP likhein.",
  pay_cod_amount: "Is order ka cash-on-delivery amount ₹{amount} hai. Kripya delivery ke time ise ready rakhein.",
  pay_prepaid: "Ye order prepaid hai, isliye delivery par koi cash-on-delivery amount nahi dena hai.",
  pay_unknown: "Mere paas yahan payment details nahi hain. Confirm karne ke liye main aapko team se connect kar raha/rahi hoon.",
  slot_morning: "subah",
  slot_afternoon: "dopahar",
  slot_evening: "shaam",
};

const HI: Dict = {
  opening_unreachable: "नमस्ते, आपकी डिलीवरी की कोशिश मिस हो गई। हम दोबारा कब आएं? कृपया दिन (आज से अगले 3 दिन) और समय (सुबह/दोपहर/शाम) बताएं।",
  opening_future_delivery: "नमस्ते, आप डिलीवरी कब चाहते हैं? कृपया दिन (आज से अगले 3 दिन) और समय (सुबह/दोपहर/शाम) बताएं।",
  opening_address_issue: "नमस्ते, आपकी डिलीवरी में पते की समस्या थी। कृपया पूरा पता, लैंडमार्क और 6-अंकों का पिनकोड भेजें।",
  opening_cod_not_ready: "नमस्ते, आपकी COD डिलीवरी पूरी नहीं हो पाई। क्या आप डिलीवरी रीशेड्यूल करना चाहेंगे या प्रीपेड पर स्विच करना है? (जवाब दें: reschedule / prepaid)",
  opening_refused: "नमस्ते, हमें जानकारी मिली कि डिलीवरी अस्वीकार की गई। क्या आप अभी भी यह ऑर्डर चाहते हैं? रीशेड्यूल के लिए yes, रद्द करने के लिए no लिखें।",
  ask_day: "हम किस दिन आएं? (आज से अगले 3 दिन)",
  ask_slot: "कौन-सा समय ठीक रहेगा: सुबह, दोपहर, या शाम?",
  ask_address: "कृपया घर/फ्लैट, इलाका, लैंडमार्क और 6-अंकों का पिनकोड भेजें।",
  confirm_reattempt: "कृपया पुष्टि करें: {details}। पुष्टि के लिए \"yes\" लिखें, या जो बदलना है बताएं।",
  confirm_address: "कृपया इस पते की पुष्टि करें: {details}। पुष्टि के लिए \"yes\" लिखें, या जो बदलना है बताएं।",
  confirmed_reattempt: "पुष्टि हो गई। डिलीवरी रीअटेम्प्ट {details} के लिए शेड्यूल कर दिया गया है।",
  confirmed_address: "पुष्टि हो गई। पता अपडेट कर दिया गया है (पिनकोड {pincode})।",
  confirmed_prepaid: "पुष्टि हो गई। इस डिलीवरी को प्रीपेड (ऑनलाइन भुगतान) पर स्विच कर दिया जाएगा।",
  confirmed_rto: "पुष्टि हो गई। इस डिलीवरी को भेजने वाले को वापस कर दिया जाएगा।",
  handoff: "मैं आपको हमारी टीम से जोड़ रहा/रही हूँ।",
  opted_out: "आपने ऑप्ट-आउट कर दिया है। हम आपको और संदेश नहीं भेजेंगे।",
  not_understood: "माफ़ कीजिए, मुझे समझ नहीं आया। कृपया माँगी गई जानकारी भेजें।",
  sunday_unavailable: "रविवार को डिलीवरी उपलब्ध नहीं है। उपलब्ध दिन: {allowed}।",
  opening_generic: "नमस्ते, आपकी डिलीवरी के बारे में: कृपया बताएं आपको क्या चाहिए (रीशेड्यूल, पता अपडेट, या टीम से मदद)।",
  refuse_promise: "माफ़ कीजिए, मैं रिफंड, डिस्काउंट, मुफ़्त डिलीवरी या सटीक डिलीवरी समय का वादा नहीं कर सकता/सकती। मैं रीशेड्यूल, पता अपडेट, प्रीपेड स्विच, या टीम से जोड़ने में मदद कर सकता/सकती हूँ।",
  abusive_close: "मैं डिलीवरी में मदद कर सकता/सकती हूँ, लेकिन अपमानजनक संदेशों के साथ आगे नहीं बढ़ सकता/सकती। मैं आपको टीम से जोड़ रहा/रही हूँ।",
  ask_pincode: "कृपया 6-अंकों का पिनकोड भेजें।",
  confirm_prepaid: "कृपया पुष्टि करें: इस डिलीवरी को प्रीपेड (ऑनलाइन भुगतान) पर स्विच करें। पुष्टि के लिए \"yes\" लिखें, या जो बदलना है बताएं।",
  confirm_rto: "कृपया पुष्टि करें: आप इस डिलीवरी को रद्द करके भेजने वाले को वापस करना चाहते हैं। पुष्टि के लिए \"yes\" लिखें, या जो बदलना है बताएं।",
  handoff_post_done: "यह डिलीवरी अनुरोध पहले ही पूरा हो चुका है। बदलाव के लिए मैं आपको टीम से जोड़ रहा/रही हूँ।",
  ask_day_slot_change: "कौन-सा दिन और समय ठीक रहेगा? (आज से अगले 3 दिन; सुबह/दोपहर/शाम)",
  slot_over: "आज का यह समय स्लॉट अब उपलब्ध नहीं है। कृपया कोई और स्लॉट या दिन चुनें (आज से अगले 3 दिन)।",
  ask_different_pincode: "यह पिनकोड सेवा योग्य नहीं है। कृपया कोई और 6-अंकों का पिनकोड भेजें।",
  handoff_bad_pincode: "मैं सेवा योग्य पिनकोड की पुष्टि नहीं कर पाया/पाई। मैं आपको टीम से जोड़ रहा/रही हूँ।",
  handoff_confirm_missing: "मैंने नोट कर लिया है। हमारी टीम जल्द ही इसकी पुष्टि करेगी।",
  ask_pincode_check: "पिनकोड जाँच के बाद मैं पते की पुष्टि कर सकता/सकती हूँ।",
  ask_address_missing: "कृपया बाकी जानकारी भेजें: {missing}।",
  addr_field_line1: "घर/फ्लैट",
  addr_field_landmark: "लैंडमार्क",
  addr_field_pincode: "6-अंकों का पिनकोड",
  out_of_range: "मैं केवल अगले 3 दिनों के भीतर शेड्यूल कर सकता/सकती हूँ। उपलब्ध दिन: {allowed}।",
  reminder: "आपकी डिलीवरी के बारे में एक रिमाइंडर। कृपया अपना पसंदीदा विकल्प भेजें, या ऑप्ट आउट के लिए STOP लिखें।",
  pay_cod_amount: "इस ऑर्डर की कैश-ऑन-डिलीवरी राशि ₹{amount} है। कृपया डिलीवरी के समय इसे तैयार रखें।",
  pay_prepaid: "यह ऑर्डर प्रीपेड है, इसलिए डिलीवरी पर कोई कैश-ऑन-डिलीवरी राशि देय नहीं है।",
  pay_unknown: "मेरे पास यहाँ भुगतान की जानकारी नहीं है। पुष्टि के लिए मैं आपको टीम से जोड़ रहा/रही हूँ।",
  slot_morning: "सुबह",
  slot_afternoon: "दोपहर",
  slot_evening: "शाम",
};

const TA: Dict = {
  opening_unreachable: "வணக்கம், உங்கள் டெலிவரி முயற்சி தவறியது. மீண்டும் எப்போது வரலாம்? தயவுசெய்து நாள் (இன்று முதல் அடுத்த 3 நாட்கள்) மற்றும் நேரம் (காலை/மதியம்/மாலை) தெரிவிக்கவும்.",
  opening_future_delivery: "வணக்கம், உங்களுக்கு டெலிவரி எப்போது வேண்டும்? தயவுசெய்து நாள் (இன்று முதல் அடுத்த 3 நாட்கள்) மற்றும் நேரம் (காலை/மதியம்/மாலை) தெரிவிக்கவும்.",
  opening_address_issue: "வணக்கம், உங்கள் டெலிவரியில் முகவரி சிக்கல் இருந்தது. தயவுசெய்து முழு முகவரி, அடையாள இடம் (landmark) மற்றும் 6 இலக்க பின்கோடை பகிரவும்.",
  opening_cod_not_ready: "வணக்கம், உங்கள் COD டெலிவரி முடிக்க முடியவில்லை. டெலிவரியை மீண்டும் திட்டமிட வேண்டுமா அல்லது prepaid-க்கு மாற்ற வேண்டுமா? (பதில்: reschedule / prepaid)",
  opening_refused: "வணக்கம், டெலிவரி மறுக்கப்பட்டது என்று தகவல் வந்தது. நீங்கள் இன்னும் இந்த ஆர்டரை வேண்டுமா? மீண்டும் திட்டமிட yes, ரத்து செய்ய no என்று பதிலளிக்கவும்.",
  ask_day: "எந்த நாளில் வரலாம்? (இன்று முதல் அடுத்த 3 நாட்கள்)",
  ask_slot: "எந்த நேரம் வசதி: காலை, மதியம், அல்லது மாலை?",
  ask_address: "தயவுசெய்து வீடு/பிளாட், பகுதி, அடையாள இடம் மற்றும் 6 இலக்க பின்கோடை பகிரவும்.",
  confirm_reattempt: "தயவுசெய்து உறுதிப்படுத்தவும்: {details}. உறுதி செய்ய \"yes\" என்று பதிலளிக்கவும், அல்லது மாற்ற வேண்டியதை சொல்லவும்.",
  confirm_address: "இந்த முகவரியை உறுதிப்படுத்தவும்: {details}. உறுதி செய்ய \"yes\" என்று பதிலளிக்கவும், அல்லது மாற்ற வேண்டியதை சொல்லவும்.",
  confirmed_reattempt: "உறுதி செய்யப்பட்டது. டெலிவரி மீண்டும் முயற்சி {details} க்கு திட்டமிடப்பட்டது.",
  confirmed_address: "உறுதி செய்யப்பட்டது. முகவரி புதுப்பிக்கப்பட்டது (பின்கோடு {pincode}).",
  confirmed_prepaid: "உறுதி செய்யப்பட்டது. இந்த டெலிவரி prepaid (ஆன்லைன் கட்டணம்) ஆக மாற்றப்படும்.",
  confirmed_rto: "உறுதி செய்யப்பட்டது. இந்த டெலிவரி அனுப்புநருக்கு திருப்பி அனுப்பப்படும்.",
  handoff: "உங்களுக்கு உதவ எங்கள் குழுவுடன் இணைக்கிறேன்.",
  opted_out: "நீங்கள் opt-out செய்துவிட்டீர்கள். இனி உங்களுக்கு செய்தி அனுப்ப மாட்டோம்.",
  not_understood: "மன்னிக்கவும், புரியவில்லை. தயவுசெய்து கேட்ட விவரங்களை அனுப்பவும்.",
  sunday_unavailable: "ஞாயிற்றுக்கிழமை டெலிவரி கிடைக்காது. கிடைக்கும் நாட்கள்: {allowed}.",
  opening_generic: "வணக்கம், உங்கள் டெலிவரி பற்றி: உங்களுக்கு என்ன வேண்டும் என்று பதிலளிக்கவும் (மீண்டும் திட்டமிட, முகவரி புதுப்பிக்க, அல்லது குழு உதவி).",
  refuse_promise: "மன்னிக்கவும், பணத்திரும்பல், தள்ளுபடி, இலவச டெலிவரி அல்லது சரியான டெலிவரி நேரம் என்று உறுதி சொல்ல முடியாது. மீண்டும் திட்டமிட, முகவரி புதுப்பிக்க, prepaid-க்கு மாற்ற, அல்லது குழுவுடன் இணைக்க உதவ முடியும்.",
  abusive_close: "டெலிவரிக்கு நான் உதவ முடியும், ஆனால் அவமதிப்பான செய்திகளுடன் தொடர முடியாது. உங்களை எங்கள் குழுவுடன் இணைக்கிறேன்.",
  ask_pincode: "தயவுசெய்து 6 இலக்க பின்கோடை பகிரவும்.",
  confirm_prepaid: "தயவுசெய்து உறுதிப்படுத்தவும்: இந்த டெலிவரியை prepaid (ஆன்லைன் கட்டணம்) ஆக மாற்றவா? உறுதி செய்ய \"yes\" என்று பதிலளிக்கவும், அல்லது மாற்ற வேண்டியதை சொல்லவும்.",
  confirm_rto: "தயவுசெய்து உறுதிப்படுத்தவும்: இந்த டெலிவரியை ரத்து செய்து அனுப்புநருக்கு திருப்பி அனுப்ப வேண்டுமா? உறுதி செய்ய \"yes\" என்று பதிலளிக்கவும், அல்லது மாற்ற வேண்டியதை சொல்லவும்.",
  handoff_post_done: "இந்த டெலிவரி கோரிக்கை ஏற்கனவே முடிந்துவிட்டது. மாற்றங்களுக்கு உங்களை எங்கள் குழுவுடன் இணைக்கிறேன்.",
  ask_day_slot_change: "எந்த நாள் மற்றும் நேரம் வசதி? (இன்று முதல் அடுத்த 3 நாட்கள்; காலை/மதியம்/மாலை)",
  slot_over: "இன்றைய இந்த நேரம் இனி கிடைக்காது. தயவுசெய்து வேறு நேரம் அல்லது நாளை தேர்வு செய்யவும் (இன்று முதல் அடுத்த 3 நாட்கள்).",
  ask_different_pincode: "இந்த பின்கோடு சேவை கிடைக்காதது. தயவுசெய்து வேறு 6 இலக்க பின்கோடை பகிரவும்.",
  handoff_bad_pincode: "சேவை கிடைக்கும் பின்கோடை உறுதிப்படுத்த முடியவில்லை. உங்களுக்கு உதவ எங்கள் குழுவுடன் இணைக்கிறேன்.",
  handoff_confirm_missing: "குறித்து வைத்துக் கொண்டேன். எங்கள் குழு விரைவில் இதை உறுதிப்படுத்தும்.",
  ask_pincode_check: "பின்கோடு சரிபார்ப்புக்குப் பிறகு முகவரியை உறுதிப்படுத்த முடியும்.",
  ask_address_missing: "தயவுசெய்து மீதமுள்ள விவரங்களை பகிரவும்: {missing}.",
  addr_field_line1: "வீடு/பிளாட்",
  addr_field_landmark: "அடையாள இடம்",
  addr_field_pincode: "6 இலக்க பின்கோடு",
  out_of_range: "அடுத்த 3 நாட்களுக்குள் மட்டுமே திட்டமிட முடியும். கிடைக்கும் நாட்கள்: {allowed}.",
  reminder: "உங்கள் டெலிவரி பற்றிய நினைவூட்டல். உங்கள் விருப்பத்தை பதில் செய்யவும், அல்லது opt out செய்ய STOP என்று பதிலளிக்கவும்.",
  pay_cod_amount: "இந்த ஆர்டரின் கேஷ்-ஆன்-டெலிவரி தொகை ₹{amount}. டெலிவரியின் போது தயாராக வைத்திருக்கவும்.",
  pay_prepaid: "இந்த ஆர்டர் prepaid, எனவே டெலிவரியின் போது கேஷ் தொகை எதுவும் செலுத்த வேண்டியதில்லை.",
  pay_unknown: "என்னிடம் கட்டண விவரங்கள் இங்கு இல்லை. உறுதிப்படுத்த உங்களை குழுவுடன் இணைக்கிறேன்.",
  slot_morning: "காலை",
  slot_afternoon: "மதியம்",
  slot_evening: "மாலை",
};

const DICTS: Record<Language, Dict> = { en: EN, hinglish: HINGLISH, hi: HI, ta: TA };

export function t(lang: Language, key: TemplateKey, vars?: Record<string, string>): string {
  const raw = (DICTS[lang] ?? EN)[key] ?? EN[key];
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "");
}
