/**
 * SHERA AI — Indian Language, Dialect & Accent Voice Router (Phase 14C.2)
 *
 * Centralizes:
 *   1. Multilingual Indian language & mixed-mode detection (hi-IN, en-IN, mr-IN, gu-IN,
 *      hinglish, marathi-english) distinguishing Marathi vs Hindi Devanagari as well as
 *      Roman Marathi vs Roman Hindi without forcing every Devanagari input into Hindi.
 *   2. Provider-specific language codes and ElevenLabs model capability checks.
 *   3. Server-side Indian voice selection with strict suppression of unrequested US/Sarah defaults.
 */

const config = require('../config');

const SUPPORTED_LOCALES = Object.freeze(['hi-IN', 'en-IN', 'mr-IN', 'gu-IN']);
const MIXED_MODES = Object.freeze(['hinglish', 'marathi-english']);

// Known non-Indian premade voice IDs from ElevenLabs default catalogue (never auto-select for region=IN)
const KNOWN_NON_INDIAN_DEFAULT_VOICES = new Set([
  'EXAVITQu4vr4xnSDxMaL', // Sarah (American)
  'hpp4J3VqNfWAUOO0d1Us', // Bella (American)
  'CwhRBWXzGAHq8TQ4Fs17', // Roger (American)
  'FGY2WhTYpPnrIDTdsKH5', // Laura (American)
  'IKne3meq5aSn9XLyUdCD', // Charlie (Australian)
  'JBFqnCBsd6RMkjVDRZzb', // George (British)
  'N2lVS1w4EtoT3dr4eOWO', // Callum (American)
  'SAz9YHcvj6GT2YYXdXww', // River (American)
  'SOYHLrjzK2X1ezoPC6cr', // Harry (American)
  'TX3LPaxmHKxFdv7VOQHJ', // Liam (American)
  'Xb7hH8MSUJpSbSDYk0k2', // Alice (British)
  'XrExE9yKIg1WjnnlVkGX', // Matilda (American)
  'bIHbv24MWmeRgasZH58o', // Will (American)
  'cgSgspJ2msm6clMCkdW9', // Jessica (American)
  'cjVigY5qzO86Huf0OWal', // Eric (American)
  'iP95p4xoKVk53GoZ742B', // Chris (American)
  'nPczCjzI2devNBz1zQrb', // Brian (American)
  'onwK4e9ZLuTAKqWW03F9', // Daniel (British)
  'pFZP5JQG7iQjIQuC4Bku', // Lily (British)
  'pNInz6obpgDQGcFmaJgB', // Adam (American)
  'pqHfZKP75CvOlQylNhV4', // Bill (American)
]);

// Model language compatibility verified via GET https://api.elevenlabs.io/v1/models
const MODEL_LANGUAGE_SUPPORT = Object.freeze({
  eleven_flash_v2_5: ['en', 'hi'],
  eleven_turbo_v2_5: ['en', 'hi'],
  eleven_multilingual_v2: ['en', 'hi'],
  eleven_v3: ['en', 'hi', 'mr', 'gu'],
  eleven_v3_conversational: ['en', 'hi', 'mr', 'gu'],
  eleven_v4: ['en', 'hi', 'mr', 'gu'],
  eleven_v4_turbo: ['en', 'hi', 'mr', 'gu'],
});

// Devanagari lexical markers to distinguish Marathi vs Hindi accurately (token-bounded, never matching inside words like विकास/नमस्कार)
const MARATHI_DEVANAGARI_RE =
  /(?:ळ|(?:^|[\s,।?!.])(?:आहे|आहेस|आहेत|नाही|नाहीये|करा|करूया|करून|करतेय|करतोय|करतोस|झाले|झालं|झाला|कसा|कसी|कसे|कसं|काय|कोण|उद्या|संध्याकाळी|सकाळी|रात्री|माझ्या|माझा|माझी|तुझ्या|तुझा|तुझी|तुझं|मला|तुला|आम्ही|तुम्ही|आठवण|बॅटरी|टक्के|पाचशे|शंभर|किती|सांग|बोल|म्हणून|आणि|ठेव|अभ्यास|अजून|थांबा|नको)(?=$|[\s,।?!.]))/g;

const HINDI_DEVANAGARI_RE =
  /(?:^|[\s,।?!.])(?:है|हैं|हूँ|करो|करना|करती|करता|रही|रहा|रहे|क्या|कैसे|कैसा|कैसी|तुम्हारे|तुम्हारी|तुम्हारा|मेरा|मेरी|मेरे|मुझे|तुझे|कितनी|कितना|कितने|बोलो|बताओ|चाहिए|प्रतिशत|अभी|कल|सुबह|शाम|पाँच|हज़ार|याद|दिलाना|बात|हुआ|में|की|का|को)(?=$|[\s,।?!.])/g;

// Roman Marathi & Marathi-English patterns
const ROMAN_MARATHI_RE =
  /\b(?:tu\s+kay|kay\s+kartoy|kay\s+kartes|kay\s+jhala|kay\s+zala|mala|tula|udya|aathvan|karun\s+de|majhya|majha|majhi|tujhya|tujha|tujhi|kasa\s+aahes|kashi\s+aahes|kiti\s+aahe|aahe|aahes|aahet|nahi|nako|karu|karuya|sang\s+na|bol\s+na|sandhyakali|sakali|chalu\s+kar|band\s+kar|thamba)\b/i;

// Roman Hindi / Hinglish patterns
const ROMAN_HINDI_RE =
  /\b(?:tum\s+kya|kya\s+kar\s+rahe|kya\s+kar\s+rahi|kaise\s+ho|kaisi\s+ho|kya\s+hua|mera|meri|mere|mujhe|tujhe|tumhe|tumhare|kitna|kitni|kitne|karo|karna|chahiye|batao|bolo|yaad\s+dilana|pani\s+pine|baad|kal\s+subah|baje|haan|nahi|nahin|accha|theek|chalu\s+karo|band\s+karo|aaj|hai|hain|hoon|baat|samajh)\b/i;

/**
 * Normalize external preference/language tokens to internal Indian locales & modes.
 */
function normalizeLocaleOrMode(raw) {
  if (!raw || typeof raw !== 'string') return { locale: null, mode: null };
  const v = raw.trim().toLowerCase();
  if (!v || v === 'auto') return { locale: null, mode: null };
  if (v === 'hinglish' || v === 'hi-en') return { locale: 'hi-IN', mode: 'hinglish' };
  if (v === 'marathi-english' || v === 'mr-en' || v === 'minglish') {
    return { locale: 'mr-IN', mode: 'marathi-english' };
  }
  if (v === 'hi' || v === 'hi-in' || v === 'hindi') return { locale: 'hi-IN', mode: 'hi-IN' };
  if (v === 'mr' || v === 'mr-in' || v === 'marathi') return { locale: 'mr-IN', mode: 'mr-IN' };
  if (v === 'gu' || v === 'gu-in' || v === 'gujarati') return { locale: 'gu-IN', mode: 'gu-IN' };
  if (v === 'en' || v === 'en-in' || v === 'english' || v === 'indian_english' || v === 'en-us' || v === 'en-gb') {
    return { locale: 'en-IN', mode: 'en-IN' };
  }
  return { locale: null, mode: null };
}

/**
 * Detect Indian language locale and conversational mode from text, STT metadata,
 * explicit user preferences, and session context.
 */
function detectLanguageAndMode({
  text = '',
  sttLanguage = '',
  preferredLanguage = '',
  previousLanguage = '',
  contextLanguage = '',
} = {}) {
  const cleanText = typeof text === 'string' ? text.trim() : '';

  // 1. Honor explicit user language override when not 'auto'
  const explicit = normalizeLocaleOrMode(preferredLanguage);
  if (explicit.locale) {
    return {
      locale: explicit.locale,
      mode: explicit.mode,
      providerLanguageCode: explicit.locale.slice(0, 2),
      confidence: 1.0,
      source: 'user_preference',
    };
  }

  // 2. Gujarati Unicode block check
  if (/[\u0A80-\u0AFF]/.test(cleanText)) {
    return {
      locale: 'gu-IN',
      mode: 'gu-IN',
      providerLanguageCode: 'gu',
      confidence: 0.98,
      source: 'script_gujarati',
    };
  }

  // 3. Devanagari Unicode block: score Marathi vs Hindi vocabulary carefully
  const hasDevanagari = /[\u0900-\u097F]/.test(cleanText);
  const hasLatin = /[a-zA-Z]{2,}/.test(cleanText);

  if (hasDevanagari) {
    const mrMatches = (cleanText.match(MARATHI_DEVANAGARI_RE) || []).length;
    const hiMatches = (cleanText.match(HINDI_DEVANAGARI_RE) || []).length;
    const prevNorm = normalizeLocaleOrMode(previousLanguage || contextLanguage || sttLanguage);

    let locale = 'hi-IN';
    let source = 'script_devanagari_default';
    if (mrMatches > hiMatches) {
      locale = 'mr-IN';
      source = 'devanagari_marathi_vocab';
    } else if (mrMatches === hiMatches) {
      if (prevNorm.locale === 'mr-IN' || normalizeLocaleOrMode(sttLanguage).locale === 'mr-IN') {
        locale = 'mr-IN';
        source = 'devanagari_context_marathi';
      } else if (ROMAN_MARATHI_RE.test(cleanText)) {
        locale = 'mr-IN';
        source = 'mixed_marathi_vocab';
      } else {
        locale = 'hi-IN';
        source = hiMatches > 0 ? 'devanagari_hindi_vocab' : 'devanagari_fallback_hindi';
      }
    } else {
      locale = 'hi-IN';
      source = 'devanagari_hindi_vocab';
    }

    let mode = locale;
    if (hasLatin) {
      if (locale === 'mr-IN') mode = 'marathi-english';
      else if (locale === 'hi-IN') mode = 'hinglish';
    }

    return {
      locale,
      mode,
      providerLanguageCode: locale.slice(0, 2),
      confidence: mrMatches !== hiMatches ? 0.95 : 0.78,
      source,
    };
  }

  // 4. Romanized Marathi / Marathi-English detection (before Hinglish check)
  if (ROMAN_MARATHI_RE.test(cleanText)) {
    return {
      locale: 'mr-IN',
      mode: 'marathi-english',
      providerLanguageCode: 'mr',
      confidence: 0.92,
      source: 'roman_marathi_vocab',
    };
  }

  // 5. Romanized Hindi / Hinglish detection
  if (ROMAN_HINDI_RE.test(cleanText)) {
    return {
      locale: 'hi-IN',
      mode: 'hinglish',
      providerLanguageCode: 'hi',
      confidence: 0.92,
      source: 'roman_hindi_vocab',
    };
  }

  // 6. STT language metadata check (e.g. Groq Whisper detected Hindi/Marathi/Gujarati)
  const sttNorm = normalizeLocaleOrMode(sttLanguage);
  if (sttNorm.locale && sttNorm.locale !== 'en-IN') {
    const mode = hasLatin && sttNorm.locale === 'hi-IN'
      ? 'hinglish'
      : (hasLatin && sttNorm.locale === 'mr-IN' ? 'marathi-english' : sttNorm.mode);
    return {
      locale: sttNorm.locale,
      mode,
      providerLanguageCode: sttNorm.locale.slice(0, 2),
      confidence: 0.85,
      source: 'stt_metadata',
    };
  }

  // 7. Short ambiguous replies preserve recent conversational language
  if (cleanText.split(/\s+/).length <= 3) {
    const prevNorm = normalizeLocaleOrMode(previousLanguage || contextLanguage);
    if (prevNorm.locale && prevNorm.locale !== 'en-IN') {
      return {
        locale: prevNorm.locale,
        mode: prevNorm.mode,
        providerLanguageCode: prevNorm.locale.slice(0, 2),
        confidence: 0.7,
        source: 'conversation_continuity',
      };
    }
  }

  // 8. Default for English / India region is Indian English ('en-IN')
  return {
    locale: 'en-IN',
    mode: 'en-IN',
    providerLanguageCode: 'en',
    confidence: 0.9,
    source: 'indian_english_default',
  };
}

/**
 * Check if a voice ID is a known non-Indian default voice (e.g. American Sarah).
 */
function isNonIndianDefaultVoice(voiceId) {
  if (!voiceId) return false;
  return KNOWN_NON_INDIAN_DEFAULT_VOICES.has(voiceId.trim());
}

/**
 * Check whether an ElevenLabs model supports the target language code.
 */
function isModelCompatibleWithLanguage(modelId, languageCode) {
  if (!modelId || !languageCode) return false;
  const cleanLang = languageCode.slice(0, 2).toLowerCase();
  const supported = MODEL_LANGUAGE_SUPPORT[modelId];
  if (!supported) {
    // Unknown custom/future model: let provider report accurately
    return true;
  }
  return supported.includes(cleanLang);
}

/**
 * Select the best ElevenLabs model and verified voice for an Indian locale/mode.
 * Respects SHERA_ALLOW_US_FALLBACK=false and never silently picks American Sarah for India.
 */
function resolveVoiceAndModel({
  locale = 'en-IN',
  mode = 'en-IN',
  requestedVoiceId = '',
  requestedModelId = '',
} = {}) {
  const providerLang = locale.slice(0, 2).toLowerCase();

  // Select appropriate model per language
  let modelId = requestedModelId || '';
  if (!modelId) {
    if (providerLang === 'mr' || providerLang === 'gu') {
      modelId = config.elevenLabsMarathiModel || 'eleven_v3';
    } else if (providerLang === 'hi') {
      modelId = config.elevenLabsHindiModel || config.elevenLabsModelId || 'eleven_flash_v2_5';
    } else {
      modelId = config.elevenLabsEnglishModel || config.elevenLabsModelId || 'eleven_flash_v2_5';
    }
  }

  // Upgrade to eleven_v3 automatically if requested model doesn't support mr/gu
  if (!isModelCompatibleWithLanguage(modelId, providerLang)) {
    modelId = 'eleven_v3';
  }

  // Determine voice ID (explicit manual request > language-specific env > general Indian env)
  let candidateVoiceId = (requestedVoiceId || '').trim();
  let voiceSource = candidateVoiceId ? 'manual_selection' : 'none';

  if (!candidateVoiceId) {
    if (mode === 'hinglish' && config.elevenLabsHinglishVoiceId) {
      candidateVoiceId = config.elevenLabsHinglishVoiceId;
      voiceSource = 'env_hinglish';
    } else if (providerLang === 'hi' && config.elevenLabsHindiVoiceId) {
      candidateVoiceId = config.elevenLabsHindiVoiceId;
      voiceSource = 'env_hindi';
    } else if (providerLang === 'mr' && config.elevenLabsMarathiVoiceId) {
      candidateVoiceId = config.elevenLabsMarathiVoiceId;
      voiceSource = 'env_marathi';
    } else if (providerLang === 'gu' && config.elevenLabsGujaratiVoiceId) {
      candidateVoiceId = config.elevenLabsGujaratiVoiceId;
      voiceSource = 'env_gujarati';
    } else if (providerLang === 'en' && config.elevenLabsIndianEnglishVoiceId) {
      candidateVoiceId = config.elevenLabsIndianEnglishVoiceId;
      voiceSource = 'env_indian_english';
    } else if (config.elevenLabsVoiceId) {
      candidateVoiceId = config.elevenLabsVoiceId;
      voiceSource = 'env_default';
    }
  }

  // Strict Phase 14C.2 rule: never auto-route Indian region speech to American Sarah/US defaults
  const regionIsIndia = config.sheraVoiceRegion === 'IN';
  const allowUsFallback = !!config.sheraAllowUsFallback;

  if (!candidateVoiceId) {
    return {
      cloudEligible: false,
      reason: 'NO_VERIFIED_INDIAN_CLOUD_VOICE',
      voiceId: null,
      voiceSource: 'none',
      modelId,
      languageCode: providerLang,
      locale,
      mode,
      fallbackToNative: true,
    };
  }

  if (regionIsIndia && !allowUsFallback && isNonIndianDefaultVoice(candidateVoiceId)) {
    return {
      cloudEligible: false,
      reason: 'US_VOICE_BLOCKED_FOR_IN_REGION',
      voiceId: null,
      voiceSource,
      modelId,
      languageCode: providerLang,
      locale,
      mode,
      fallbackToNative: true,
    };
  }

  return {
    cloudEligible: true,
    reason: null,
    voiceId: candidateVoiceId,
    voiceSource,
    modelId,
    languageCode: providerLang,
    locale,
    mode,
    fallbackToNative: false,
  };
}

module.exports = {
  SUPPORTED_LOCALES,
  MIXED_MODES,
  KNOWN_NON_INDIAN_DEFAULT_VOICES,
  MODEL_LANGUAGE_SUPPORT,
  normalizeLocaleOrMode,
  detectLanguageAndMode,
  isNonIndianDefaultVoice,
  isModelCompatibleWithLanguage,
  resolveVoiceAndModel,
};
