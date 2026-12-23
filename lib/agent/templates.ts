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
  | "handoff"
  | "opted_out"
  | "not_understood"
  | "sunday_unavailable";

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
  handoff: "I'm connecting you with our team for help.",
  opted_out: "You have been opted out. We will not message you again.",
  not_understood: "Sorry, I didn't understand. Please reply with the requested details.",
  sunday_unavailable: "Sunday delivery is not available. Please choose another day (today to next 3 days).",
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
  handoff: "Main aapko hamari team se connect kar raha/rahi hoon.",
  opted_out: "Aap opt-out ho gaye hain. Hum aapko aur message nahi bhejenge.",
  not_understood: "Maaf kijiye, mujhe samajh nahi aaya. Kripya requested details bhejein.",
  sunday_unavailable: "Sunday delivery available nahi hai. Kripya koi aur din choose karein (aaj se agle 3 din).",
};

const HI: Dict = {
  opening_unreachable: "नमस्ते, आपकी डिलीवरी कोशिश मिस हो गई। हम दोबारा कब आएँ? कृपया दिन (आज से अगले 3 दिन) और समय (सुबह/दोपहर/शाम) बताएं।",
  opening_future_delivery: "नमस्ते, आपको डिलीवरी कब चाहिए? कृपया दिन (आज से अगले 3 दिन) और समय (सुबह/दोपहर/शाम) बताएं।",
  opening_address_issue: "नमस्ते, डिलीवरी में पता समस्या आई थी। कृपया पूरा पता, लैंडमार्क और 6-अंकों का पिनकोड भेजें।",
  opening_cod_not_ready: "नमस्ते, आपकी COD डिलीवरी पूरी नहीं हो सकी। क्या आप डिलीवरी रीशेड्यूल करना चाहते हैं या प्रीपेड पर बदलना चाहते हैं? (जवाब: reschedule / prepaid)",
  opening_refused: "नमस्ते, हमें जानकारी मिली कि डिलीवरी अस्वीकार की गई। क्या आप अभी भी ऑर्डर चाहते हैं? रीशेड्यूल के लिए yes, रद्द के लिए no लिखें।",
  ask_day: "किस दिन आएँ? (आज से अगले 3 दिन)",
  ask_slot: "कौन सा समय सही रहेगा: सुबह, दोपहर, या शाम?",
  ask_address: "कृपया घर/फ्लैट, इलाका, लैंडमार्क और 6-अंकों का पिनकोड भेजें।",
  confirm_reattempt: "कृपया पुष्टि करें: {details}. पुष्टि के लिए \"yes\" लिखें, या बदलाव बताएं।",
  confirm_address: "कृपया इस पते की पुष्टि करें: {details}. पुष्टि के लिए \"yes\" लिखें, या बदलाव बताएं।",
  confirmed_reattempt: "पुष्टि हो गई। डिलीवरी रीअटेम्प्ट {details} के लिए शेड्यूल कर दिया गया है।",
  handoff: "मैं आपको हमारी टीम से जोड़ रहा/रही हूँ।",
  opted_out: "आपने ऑप्ट-आउट कर दिया है। हम आपको और संदेश नहीं भेजेंगे।",
  not_understood: "माफ़ कीजिए, मुझे समझ नहीं आया। कृपया माँगी गई जानकारी भेजें।",
  sunday_unavailable: "रविवार को डिलीवरी उपलब्ध नहीं है। कृपया कोई और दिन चुनें (आज से अगले 3 दिन)।",
};

const TA: Dict = {
  opening_unreachable: "வணக்கம், உங்கள் டெலிவரி முயற்சி தவறியது. மீண்டும் எப்போது வரலாம்? நாள் (இன்று முதல் 3 நாட்கள்) மற்றும் நேரம் (காலை/மதியம்/மாலை) சொல்லுங்கள்.",
  opening_future_delivery: "வணக்கம், டெலிவரி எப்போது வேண்டும்? நாள் (இன்று முதல் 3 நாட்கள்) மற்றும் நேரம் (காலை/மதியம்/மாலை) சொல்லுங்கள்.",
  opening_address_issue: "வணக்கம், டெலிவரியில் முகவரி சிக்கல் இருந்தது. முழு முகவரி, அடையாளம் (landmark) மற்றும் 6 இலக்க பின்கோடை அனுப்புங்கள்.",
  opening_cod_not_ready: "வணக்கம், உங்கள் COD டெலிவரி முடிக்க முடியவில்லை. மீண்டும் திட்டமிட வேண்டுமா அல்லது prepaid-க்கு மாற்ற வேண்டுமா? (பதில்: reschedule / prepaid)",
  opening_refused: "வணக்கம், டெலிவரி மறுக்கப்பட்டதாக தகவல் வந்தது. இன்னும் இந்த ஆர்டர் வேண்டுமா? reschedule என்றால் yes, ரத்து என்றால் no என பதிலளிக்கவும்.",
  ask_day: "எந்த நாளில் வரலாம்? (இன்று முதல் அடுத்த 3 நாட்கள்)",
  ask_slot: "எந்த நேரம் சரி: காலை, மதியம், அல்லது மாலை?",
  ask_address: "வீடு/ப்ளாட், பகுதி, landmark மற்றும் 6 இலக்க பின்கோடு அனுப்புங்கள்.",
  confirm_reattempt: "உறுதிப்படுத்துங்கள்: {details}. உறுதி செய்ய \"yes\" என்று பதிலளிக்கவும், அல்லது மாற்றத்தை சொல்லுங்கள்.",
  confirm_address: "இந்த முகவரியை உறுதிப்படுத்துங்கள்: {details}. உறுதி செய்ய \"yes\" என்று பதிலளிக்கவும், அல்லது மாற்றத்தை சொல்லுங்கள்.",
  confirmed_reattempt: "உறுதி செய்யப்பட்டது. டெலிவரி மீண்டும் முயற்சி {details} க்கு திட்டமிடப்பட்டது.",
  handoff: "உங்களுக்கு உதவ எங்கள் குழுவுடன் இணைக்கிறேன்.",
  opted_out: "நீங்கள் opt-out செய்துவிட்டீர்கள். இனி செய்திகள் அனுப்ப மாட்டோம்.",
  not_understood: "மன்னிக்கவும், புரியவில்லை. தயவுசெய்து கேட்ட விவரங்களை அனுப்புங்கள்.",
  sunday_unavailable: "ஞாயிறு டெலிவரி கிடைக்காது. தயவுசெய்து மற்ற நாளை தேர்வு செய்யுங்கள் (இன்று முதல் அடுத்த 3 நாட்கள்).",
};

const DICTS: Record<Language, Dict> = { en: EN, hinglish: HINGLISH, hi: HI, ta: TA };

export function t(lang: Language, key: TemplateKey, vars?: Record<string, string>): string {
  const raw = (DICTS[lang] ?? EN)[key] ?? EN[key];
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "");
}
