export type CannedLanguage = "en" | "hi" | "ta";

export type CannedReply = {
  id: string;
  label: string;
  text: string;
};

type CannedReplyDef = {
  id: string;
  label: string;
  texts: Record<CannedLanguage, string>;
};

/**
 * Safe desk replies. They ask for missing details or set expectations without
 * promising refunds, discounts, free delivery or an exact delivery time.
 */
const DEFS: readonly CannedReplyDef[] = [
  {
    id: "ask_preferred_date",
    label: "Ask preferred date",
    texts: {
      en: "Please tell us which date works for you and whether morning, afternoon or evening is better.",
      hi: "कृपया बताएं कि आपके लिए कौन सी तारीख ठीक रहेगी और सुबह, दोपहर या शाम में से कौन सा समय बेहतर है।",
      ta: "எந்த தேதி உங்களுக்கு வசதி என்றும், காலை, மதியம் அல்லது மாலை எது சிறந்தது என்றும் தயவுசெய்து சொல்லுங்கள்.",
    },
  },
  {
    id: "checking_with_team",
    label: "Checking with team",
    texts: {
      en: "We are checking this with our delivery team and will update you here.",
      hi: "हम अपनी डिलीवरी टीम से इसकी जांच कर रहे हैं और यहीं आपको अपडेट देंगे।",
      ta: "எங்கள் டெலிவரி குழுவுடன் இதைச் சரிபார்க்கிறோம், இங்கே உங்களுக்குத் தகவல் தருவோம்.",
    },
  },
  {
    id: "ask_pincode",
    label: "Ask pincode",
    texts: {
      en: "Please share your delivery pincode so we can confirm serviceability.",
      hi: "कृपया अपना डिलीवरी पिनकोड साझा करें ताकि हम सेवा की उपलब्धता की पुष्टि कर सकें।",
      ta: "சேவை கிடைக்குமா என்பதை உறுதிப்படுத்த உங்கள் டெலிவரி பின்கோடைப் பகிரவும்.",
    },
  },
  {
    id: "address_details",
    label: "Ask address details",
    texts: {
      en: "Please share the corrected address details or a nearby landmark so the delivery team can review the update.",
      hi: "कृपया सही पते का विवरण या आस-पास का लैंडमार्क साझा करें ताकि डिलीवरी टीम बदलाव की समीक्षा कर सके।",
      ta: "டெலிவரி குழு மாற்றத்தை மதிப்பாய்வு செய்ய சரியான முகவரி விவரங்கள் அல்லது அருகிலுள்ள அடையாளத்தைப் பகிரவும்.",
    },
  },
  {
    id: "team_will_reply",
    label: "Team will reply here",
    texts: {
      en: "Thanks. Our delivery team has your message and will reply here.",
      hi: "धन्यवाद। हमारी डिलीवरी टीम को आपका संदेश मिल गया है और वह यहीं जवाब देगी।",
      ta: "நன்றி. உங்கள் செய்தி எங்கள் டெலிவரி குழுவுக்குக் கிடைத்துள்ளது, அவர்கள் இங்கே பதிலளிப்பார்கள்.",
    },
  },
];

export function getCannedReplies(language?: string | null): CannedReply[] {
  const lang: CannedLanguage = language === "hi" || language === "ta" ? language : "en";
  return DEFS.map((d) => ({ id: d.id, label: d.label, text: d.texts[lang] }));
}

export function getCannedReplyById(id: string, language?: string | null): CannedReply | null {
  return getCannedReplies(language).find((r) => r.id === id) ?? null;
}
