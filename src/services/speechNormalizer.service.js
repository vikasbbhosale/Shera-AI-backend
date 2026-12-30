/**
 * SHERA AI — Indian Speech-Text Normalization Layer (Phase 14C.2)
 *
 * Normalizes display text into natural spoken text for Indian TTS voices while keeping
 * original display text strictly separate and never mutating tool parameters,
 * recipients, financial data, or authorization details.
 */

const HINDI_UNITS = [
  'शून्य', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ',
  'दस', 'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह', 'सोलह', 'सत्रह', 'अठारह', 'उन्नीस',
  'बीस', 'इक्कीस', 'बाईस', 'तेईस', 'चौबीस', 'पच्चीस', 'छब्बीस', 'सत्ताईस', 'अट्ठाईस', 'उनतीस',
  'तीस', 'इकतीस', 'बत्तीस', 'तैंतीस', 'चौंतीस', 'पैंतीस', 'छत्तीस', 'सैंतीस', 'अड़तीस', 'उनतालीस',
  'चालीस', 'इकतालीस', 'बयालीस', 'तैंतालीस', 'चवालीस', 'पैंतालीस', 'छियालीस', 'सैंतालीस', 'अड़तालीस', 'उनचास',
  'पचास', 'इक्यावन', 'बावन', 'तिरेपन', 'चौवन', 'पचपन', 'छप्पन', 'सत्तावन', 'अट्ठावन', 'उनसठ',
  'साठ', 'इकसठ', 'बासठ', 'तिरेसठ', 'चौंसठ', 'पैंसठ', 'छियासठ', 'सड़सठ', 'अड़सठ', 'उनहत्तर',
  'सत्तर', 'इकहत्तर', 'बहत्तर', 'तिहत्तर', 'चौहत्तर', 'पचहत्तर', 'छिहत्तर', 'सतहत्तर', 'अठहत्तर', 'उन्यासी',
  'अस्सी', 'इक्यासी', 'बयासी', 'तिरासी', 'चौरासी', 'पचासी', 'छियासी', 'सत्तासी', 'अठासी', 'नवासी',
  'नब्बे', 'इक्यानबे', 'बानबे', 'तिरानबे', 'चौरानबे', 'पचानबे', 'छियानबे', 'सत्तानबे', 'अट्ठानबे', 'निन्यानबे',
];

const MARATHI_UNITS = [
  'शून्य', 'एक', 'दोन', 'तीन', 'चार', 'पाच', 'सहा', 'सात', 'आठ', 'नऊ',
  'दहा', 'अकरा', 'बारा', 'तेरा', 'चौदा', 'पंधरा', 'सोळा', 'सतरा', 'अठरा', 'एकोणीस',
  'वीस', 'एकवीस', 'बावीस', 'तेवीस', 'चोवीस', 'पंचवीस', 'सव्वीस', 'सत्तावीस', 'अठ्ठावीस', 'एकोणतीस',
  'तीस', 'एकतीस', 'बत्तीस', 'तेहतीस', 'चौतीस', 'पस्तीस', 'छत्तीस', 'सदतीस', 'अडतीस', 'एकोणचाळीस',
  'चाळीस', 'एक्केचाळीस', 'बेचाळीस', 'त्रेचाळीस', 'चव्वेचाळीस', 'पंचेचाळीस', 'सेहेचाळीस', 'सत्तेचाळीस', 'अठ्ठेचाळीस', 'एकोणपन्नास',
  'पन्नास', 'एक्कावन्न', 'बावन्न', 'त्रेपन्न', 'चोपन्न', 'पंचावन्न', 'छप्पन्न', 'सत्तावन्न', 'अठ्ठावन्न', 'एकोणसाठ',
  'साठ', 'एकसष्ठ', 'बासष्ठ', 'त्रेसष्ठ', 'चौसष्ठ', 'पासष्ठ', 'सहासष्ठ', 'सदुसष्ठ', 'अडुसष्ठ', 'एकोणसत्तर',
  'सत्तर', 'एक्काहत्तर', 'बाहत्तर', 'त्र्याहत्तर', 'चौऱ्याहत्तर', 'पंच्याहत्तर', 'शहात्तर', 'सत्याहत्तर', 'अठ्ठ्याहत्तर', 'एकोणऐंशी',
  'ऐंशी', 'एक्क्याऐंशी', 'ब्याऐंशी', 'त्र्याऐंशी', 'चौऱ्याऐंशी', 'पंच्याऐंशी', 'शहाऐंशी', 'सत्याऐंशी', 'अठ्ठ्याऐंशी', 'एकोणनव्वद',
  'नव्वद', 'एक्क्याण्णव', 'ब्याण्णव', 'त्र्याण्णव', 'चौऱ्याण्णव', 'पंच्याण्णव', 'शहाण्णव', 'सत्याण्णव', 'अठ्ठ्याण्णव', 'नव्व्याण्णव',
];

const ENGLISH_ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const ENGLISH_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function twoDigitsToEnglish(n) {
  if (n < 20) return ENGLISH_ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o === 0 ? ENGLISH_TENS[t] : `${ENGLISH_TENS[t]} ${ENGLISH_ONES[o]}`;
}

function twoDigitsToIndianWord(n, locale) {
  if (n < 0 || n > 99) return String(n);
  if (locale === 'mr-IN') return MARATHI_UNITS[n];
  if (locale === 'hi-IN') return HINDI_UNITS[n];
  return twoDigitsToEnglish(n);
}

/**
 * Convert an integer into natural Indian numbering system words (crore, lakh, thousand, hundred).
 */
function numberToIndianWords(numInput, locale = 'en-IN') {
  const num = Math.floor(Math.abs(Number(numInput)));
  if (!Number.isFinite(num)) return String(numInput);
  if (num > 999999999) return String(numInput);
  if (num === 0) {
    if (locale === 'mr-IN' || locale === 'hi-IN') return 'शून्य';
    return 'zero';
  }

  // Marathi special hundred compounds like 500 -> पाचशे
  if (locale === 'mr-IN' && num >= 100 && num < 1000 && num % 100 === 0) {
    const mapHundreds = {
      1: 'शंभर',
      2: 'दोनशे',
      3: 'तीनशे',
      4: 'चारशे',
      5: 'पाचशे',
      6: 'सहाशे',
      7: 'सातशे',
      8: 'आठशे',
      9: 'नऊशे',
    };
    return mapHundreds[num / 100];
  }

  const parts = [];
  let rem = num;

  const crore = Math.floor(rem / 10000000);
  rem %= 10000000;
  const lakh = Math.floor(rem / 100000);
  rem %= 100000;
  const thousand = Math.floor(rem / 1000);
  rem %= 1000;
  const hundred = Math.floor(rem / 100);
  const rest = rem % 100;

  if (locale === 'hi-IN') {
    if (crore > 0) parts.push(`${twoDigitsToIndianWord(crore, locale)} करोड़`);
    if (lakh > 0) parts.push(`${twoDigitsToIndianWord(lakh, locale)} लाख`);
    if (thousand > 0) parts.push(`${twoDigitsToIndianWord(thousand, locale)} हज़ार`);
    if (hundred > 0) parts.push(`${twoDigitsToIndianWord(hundred, locale)} सौ`);
    if (rest > 0) parts.push(twoDigitsToIndianWord(rest, locale));
  } else if (locale === 'mr-IN') {
    if (crore > 0) parts.push(`${twoDigitsToIndianWord(crore, locale)} कोटी`);
    if (lakh > 0) parts.push(`${twoDigitsToIndianWord(lakh, locale)} लाख`);
    if (thousand > 0) parts.push(`${twoDigitsToIndianWord(thousand, locale)} हजार`);
    if (hundred > 0) {
      parts.push(hundred === 1 ? 'शंभर' : `${MARATHI_UNITS[hundred]}शे`);
    }
    if (rest > 0) parts.push(twoDigitsToIndianWord(rest, locale));
  } else {
    if (crore > 0) parts.push(`${twoDigitsToEnglish(crore)} crore`);
    if (lakh > 0) parts.push(`${twoDigitsToEnglish(lakh)} lakh`);
    if (thousand > 0) parts.push(`${twoDigitsToEnglish(thousand)} thousand`);
    if (hundred > 0) parts.push(`${ENGLISH_ONES[hundred]} hundred`);
    if (rest > 0) parts.push(twoDigitsToEnglish(rest));
  }

  return parts.join(' ');
}

/**
 * Strip markdown, emojis, and internal system tags safely.
 */
function stripFormattingAndEmojis(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw.trim();

  // Extract JSON message if model returned wrapped text
  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const parsed = JSON.parse(text);
      text = parsed.message || parsed.text || parsed.response || parsed.error || text;
    } catch {}
  }

  text = text.replace(/```[\s\S]*?```/g, '');
  text = text.replace(/`([^`]+)`/g, '$1');
  text = text.replace(/#{1,6}\s+/g, '');
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/\*([^*]+)\*/g, '$1');
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  text = text.replace(/\[(?:Action Gate|Tool|Status|Debug|System)[^\]]*\]:?/gi, '');

  // Strip pictographic / emoji symbols while keeping Indian scripts, punctuation & ₹
  text = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '');
  text = text.replace(/\s+/g, ' ').trim();
  return text;
}

/**
 * Normalize text for natural Indian TTS pronunciation without touching display text.
 *
 * @param {string} rawText
 * @param {Object} [options]
 * @param {string} [options.locale='en-IN']
 * @param {string} [options.mode='en-IN']
 * @returns {{ displayText: string, spokenText: string }}
 */
function normalizeForSpeech(rawText, options = {}) {
  const displayText = typeof rawText === 'string' ? rawText.trim() : '';
  if (!displayText) {
    return { displayText: '', spokenText: '' };
  }

  const locale = options.locale || 'en-IN';
  const mode = options.mode || locale;
  let spoken = stripFormattingAndEmojis(displayText);

  // 1. Indian Currency normalization: ₹500, ₹1,50,000, Rs. 500, INR 1200
  spoken = spoken.replace(/(?:₹|Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]+)?)/gi, (_, rawNum) => {
    const cleanNum = Number(String(rawNum).replace(/,/g, ''));
    if (!Number.isFinite(cleanNum)) return rawNum;
    const intPart = Math.floor(cleanNum);
    const words = numberToIndianWords(intPart, locale);
    if (locale === 'hi-IN') return `${words} रुपये`;
    if (locale === 'mr-IN') return `${words} रुपये`;
    if (mode === 'hinglish' || mode === 'marathi-english') return `${words} rupees`;
    return `${words.charAt(0).toUpperCase() + words.slice(1)} rupees`;
  });

  // 2. Percentages: 75% -> पचहत्तर प्रतिशत (hi) / पंच्याहत्तर टक्के (mr) / 75 percent (en)
  spoken = spoken.replace(/(\d+(?:\.\d+)?)\s*%/g, (_, rawPct) => {
    const pctNum = Number(rawPct);
    if (locale === 'hi-IN') {
      const w = Number.isInteger(pctNum) && pctNum < 100 ? HINDI_UNITS[pctNum] : rawPct;
      return `${w} प्रतिशत`;
    }
    if (locale === 'mr-IN') {
      const w = Number.isInteger(pctNum) && pctNum < 100 ? MARATHI_UNITS[pctNum] : rawPct;
      return `${w} टक्के`;
    }
    return `${rawPct} percent`;
  });

  // 3. Time pronunciation: 8:00 AM -> 8 AM, 8:30 PM -> 8 30 PM
  spoken = spoken.replace(/\b(\d{1,2}):00\s*(AM|PM|am|pm)\b/g, (_, h, mer) => {
    const m = mer.toUpperCase().split('').join(' ');
    return `${h} ${m}`;
  });
  spoken = spoken.replace(/\b(\d{1,2}):(\d{2})\s*(AM|PM|am|pm)\b/g, (_, h, min, mer) => {
    const m = mer.toUpperCase().split('').join(' ');
    return `${h} ${min} ${m}`;
  });

  // 4. Date format DD/MM/YYYY or DD-MM-YYYY -> DD MM YYYY spaced for clear reading
  spoken = spoken.replace(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/g, '$1 $2 $3');

  // 5. Common Indian tech abbreviations (preserving WhatsApp, Instagram, YouTube, Google, ChatGPT, PhonePe)
  const abbrevMap = locale === 'hi-IN' || locale === 'mr-IN'
    ? {
        UPI: 'यू पी आई',
        OTP: 'ओ टी पी',
        SMS: 'एस एम एस',
        PIN: 'पिन',
        CPU: 'सी पी यू',
        API: 'ए पी आई',
      }
    : {
        UPI: 'U P I',
        OTP: 'O T P',
        SMS: 'S M S',
        API: 'A P I',
      };

  spoken = spoken.replace(/\b(UPI|OTP|SMS|PIN|CPU|API)\b/g, (m) => abbrevMap[m] || m);

  // 6. Gentle Roman-Hindi pronunciation cleanup only inside pure hi-IN Devanagari context
  if (locale === 'hi-IN' && mode === 'hi-IN') {
    const romanHindiMap = {
      haan: 'हाँ',
      namaste: 'नमस्ते',
      shukriya: 'शुक्रिया',
      dhanyawad: 'धन्यवाद',
    };
    spoken = spoken.replace(/\b(haan|namaste|shukriya|dhanyawad)\b/gi, (m) => romanHindiMap[m.toLowerCase()] || m);
  }

  spoken = spoken.replace(/\s+/g, ' ').trim();
  return { displayText, spokenText: spoken };
}

module.exports = {
  normalizeForSpeech,
  numberToIndianWords,
  stripFormattingAndEmojis,
};
