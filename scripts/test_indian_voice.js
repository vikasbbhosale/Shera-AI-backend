/**
 * SHERA AI — Phase 14C.2: Indian Voice, Accent, Detection & Normalization Tests
 *
 * Covers:
 *   - Multilingual Indian language detection (hi-IN, en-IN, mr-IN, gu-IN, hinglish, marathi-english)
 *   - Marathi vs Hindi Devanagari disambiguation
 *   - Roman Marathi vs Hinglish vs Indian English classification
 *   - Speech normalization (₹ currency, lakh/crore, percentages, times, dates, abbreviations, brands)
 *   - Display text preservation & non-mutation
 *   - Sarah / US default suppression (SHERA_ALLOW_US_FALLBACK=false)
 *   - Model selection per language (eleven_flash_v2_5 for EN/HI, eleven_v3 for MR/GU)
 *   - Cloud failure & offline preference fallback routing
 *   - ElevenLabs 402 paid_plan_required & missing permission error codes
 *   - Natural Indian personality & gender grammar alignment
 */

const assert = require('assert');
const indianVoiceRouter = require('../src/services/indianVoiceRouter.service');
const speechNormalizer = require('../src/services/speechNormalizer.service');
const { personalityService } = require('../src/services/personality.service');
const ttsRouterService = require('../src/services/ttsRouter.service');
const { ElevenLabsProvider, TTS_ERROR_CODES } = require('../src/providers/tts/ElevenLabsProvider');

let passed = 0;
let failed = 0;

function check(label, fn) {
  try {
    const out = fn();
    if (out && typeof out.then === 'function') {
      return out.then(
        () => {
          console.log(`  ✅ PASS: ${label}`);
          passed++;
        },
        (err) => {
          console.error(`  ❌ FAIL: ${label}\n     ${err.message}`);
          failed++;
        }
      );
    }
    console.log(`  ✅ PASS: ${label}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${label}\n     ${err.message}`);
    failed++;
  }
  return Promise.resolve();
}

async function runTests() {
  console.log('======================================================================');
  console.log('SHERA AI — Phase 14C.2: Indian Voice & Personality Test Suite');
  console.log('======================================================================\n');

  // 1. Hindi Devanagari detection
  await check('1. Hindi Devanagari detects hi-IN accurately', () => {
    const res = indianVoiceRouter.detectLanguageAndMode({
      text: 'अभी तुम्हारे फोन में 75 प्रतिशत बैटरी है।',
    });
    assert.strictEqual(res.locale, 'hi-IN');
    assert.strictEqual(res.providerLanguageCode, 'hi');
  });

  // 2. Marathi Devanagari detection (must NOT be misclassified as Hindi)
  await check('2. Marathi Devanagari distinguishes mr-IN from hi-IN', () => {
    const res1 = indianVoiceRouter.detectLanguageAndMode({
      text: 'नमस्कार विकास, कसा आहेस? बोल, आज काय करूया?',
    });
    assert.strictEqual(res1.locale, 'mr-IN');
    assert.strictEqual(res1.providerLanguageCode, 'mr');

    const res2 = indianVoiceRouter.detectLanguageAndMode({
      text: 'तुझ्या फोनमध्ये अजून 75 टक्के बॅटरी आहे.',
    });
    assert.strictEqual(res2.locale, 'mr-IN');
  });

  // 3. Roman Marathi vs Roman Hindi (Hinglish)
  await check('3. Roman Marathi ("tu kay kartoy", "mala udya aathvan karun de") detects mr-IN', () => {
    const r1 = indianVoiceRouter.detectLanguageAndMode({ text: 'tu kay kartoy' });
    assert.strictEqual(r1.locale, 'mr-IN');
    assert.strictEqual(r1.mode, 'marathi-english');

    const r2 = indianVoiceRouter.detectLanguageAndMode({ text: 'mala udya aathvan karun de' });
    assert.strictEqual(r2.locale, 'mr-IN');
    assert.strictEqual(r2.mode, 'marathi-english');
  });

  // 4. Hinglish & Indian English
  await check('4. Hinglish and Indian English detection work accurately', () => {
    const h1 = indianVoiceRouter.detectLanguageAndMode({ text: 'tum kya kar rahe ho' });
    assert.strictEqual(h1.locale, 'hi-IN');
    assert.strictEqual(h1.mode, 'hinglish');

    const h2 = indianVoiceRouter.detectLanguageAndMode({ text: 'mera phone kitna charge hai' });
    assert.strictEqual(h2.locale, 'hi-IN');
    assert.strictEqual(h2.mode, 'hinglish');

    const en = indianVoiceRouter.detectLanguageAndMode({ text: 'what is my battery percentage' });
    assert.strictEqual(en.locale, 'en-IN');
    assert.strictEqual(en.providerLanguageCode, 'en');
  });

  // 5. Gujarati detection & User preference override
  await check('5. Gujarati script detection and manual user language override respected', () => {
    const gu = indianVoiceRouter.detectLanguageAndMode({ text: 'મારી બેટરી કેટલી છે?' });
    assert.strictEqual(gu.locale, 'gu-IN');

    const manual = indianVoiceRouter.detectLanguageAndMode({
      text: 'What is the time?',
      preferredLanguage: 'mr-IN',
    });
    assert.strictEqual(manual.locale, 'mr-IN');
    assert.strictEqual(manual.source, 'user_preference');
  });

  // 6. Conversation continuity prevents unnecessary switching
  await check('6. Short follow-up preserves previous session language continuity', () => {
    const cont = indianVoiceRouter.detectLanguageAndMode({
      text: 'Okay',
      previousLanguage: 'mr-IN',
    });
    assert.strictEqual(cont.locale, 'mr-IN');
  });

  // 7. Indian Currency & Number System normalization (₹500, ₹1,50,000, crore/lakh)
  await check('7. Speech normalizer converts Indian currency (₹500, ₹1,50,000) across HI/MR/EN', () => {
    const hi500 = speechNormalizer.normalizeForSpeech('₹500 भेजने हैं', { locale: 'hi-IN' });
    assert.strictEqual(hi500.displayText, '₹500 भेजने हैं');
    assert.ok(hi500.spokenText.includes('पाँच सौ रुपये'), `Got: ${hi500.spokenText}`);

    const mr500 = speechNormalizer.normalizeForSpeech('₹500 पाठवायचे आहेत', { locale: 'mr-IN' });
    assert.ok(mr500.spokenText.includes('पाचशे रुपये'), `Got: ${mr500.spokenText}`);

    const hiLakh = speechNormalizer.normalizeForSpeech('कुल ₹1,50,000 बाकी हैं', { locale: 'hi-IN' });
    assert.ok(hiLakh.spokenText.includes('एक लाख पचास हज़ार रुपये'), `Got: ${hiLakh.spokenText}`);

    const en500 = speechNormalizer.normalizeForSpeech('Balance is ₹500', { locale: 'en-IN' });
    assert.ok(en500.spokenText.toLowerCase().includes('five hundred rupees'), `Got: ${en500.spokenText}`);
  });

  // 8. Percentage, time, date, abbreviations, brands & markdown stripping
  await check('8. Speech normalizer handles percentages, time, abbreviations, brands, and markdown', () => {
    const hiPct = speechNormalizer.normalizeForSpeech('**75%** बैटरी है 🎉', { locale: 'hi-IN' });
    assert.strictEqual(hiPct.displayText, '**75%** बैटरी है 🎉');
    assert.ok(hiPct.spokenText.includes('पचहत्तर प्रतिशत'));
    assert.ok(!hiPct.spokenText.includes('**') && !hiPct.spokenText.includes('🎉'));

    const mrPct = speechNormalizer.normalizeForSpeech('75% बॅटरी आहे', { locale: 'mr-IN' });
    assert.ok(mrPct.spokenText.includes('पंच्याहत्तर टक्के'), `Got: ${mrPct.spokenText}`);

    const brands = speechNormalizer.normalizeForSpeech('Open WhatsApp and PhonePe for UPI at 8:30 AM', { locale: 'en-IN' });
    assert.ok(brands.spokenText.includes('WhatsApp') && brands.spokenText.includes('PhonePe'));
    assert.ok(brands.spokenText.includes('U P I') && brands.spokenText.includes('8 30 A M'), `Got: ${brands.spokenText}`);
  });

  // 9. Sarah / US default suppression for India
  await check('9. American Sarah default is never selected automatically for region IN', () => {
    const resDefault = indianVoiceRouter.resolveVoiceAndModel({ locale: 'hi-IN', mode: 'hi-IN' });
    assert.strictEqual(resDefault.cloudEligible, false);
    assert.strictEqual(resDefault.fallbackToNative, true);

    const resSarahBlocked = indianVoiceRouter.resolveVoiceAndModel({
      locale: 'en-IN',
      mode: 'en-IN',
      requestedVoiceId: 'EXAVITQu4vr4xnSDxMaL',
    });
    assert.strictEqual(resSarahBlocked.cloudEligible, false);
    assert.strictEqual(resSarahBlocked.reason, 'US_VOICE_BLOCKED_FOR_IN_REGION');
  });

  // 10. Model routing & Marathi/Gujarati eleven_v3 selection
  await check('10. ElevenLabs models route hi/en to flash_v2_5 and mr/gu to eleven_v3', () => {
    const hiModel = indianVoiceRouter.resolveVoiceAndModel({
      locale: 'hi-IN',
      requestedVoiceId: 'custom_indian_voice_id',
    });
    assert.strictEqual(hiModel.cloudEligible, true);
    assert.strictEqual(hiModel.modelId, 'eleven_flash_v2_5');
    assert.strictEqual(hiModel.languageCode, 'hi');

    const mrModel = indianVoiceRouter.resolveVoiceAndModel({
      locale: 'mr-IN',
      requestedVoiceId: 'custom_indian_voice_id',
      requestedModelId: 'eleven_flash_v2_5', // incompatible with mr -> upgrades to eleven_v3
    });
    assert.strictEqual(mrModel.cloudEligible, true);
    assert.strictEqual(mrModel.modelId, 'eleven_v3');
    assert.strictEqual(mrModel.languageCode, 'mr');
  });

  // 11. TTS Router fallback when cloud Indian voice is missing or offline_only requested
  await check('11. TTS Router selects Android Native Indian fallback without Sarah and supports offline_only', async () => {
    const r1 = await ttsRouterService.routeSynthesis('अभी तुम्हारे फोन में 75% बैटरी है।');
    assert.strictEqual(r1.success, false);
    assert.strictEqual(r1.fallbackToNative, true);
    assert.strictEqual(r1.fallbackProvider, 'android_native');
    assert.strictEqual(r1.detectedLocale, 'hi-IN');
    assert.ok(r1.spokenText.includes('पचहत्तर प्रतिशत'));

    const rOff = await ttsRouterService.routeSynthesis('नमस्कार विकास, कसा आहेस?', {
      cloudPreference: 'offline_only',
    });
    assert.strictEqual(rOff.fallbackToNative, true);
    assert.strictEqual(rOff.errorCode, 'OFFLINE_PREFERENCE_SELECTED');
    assert.strictEqual(rOff.detectedLocale, 'mr-IN');
  });

  // 12. Personality system instruction Indian tone & gender grammar alignment
  await check('12. Personality injects natural Indian conversational prompt and grammatical gender', () => {
    const sysFemale = personalityService.getSystemInstruction({
      userName: 'Vikas',
      detectedMode: 'mr-IN',
      voiceGender: 'female',
    });
    assert.ok(sysFemale.includes('Vikas'));
    assert.ok(sysFemale.includes('तुझं ऐकतेय'));
    assert.ok(sysFemale.includes('feminine'));

    const sysMale = personalityService.getSystemInstruction({
      detectedMode: 'hi-IN',
      voiceGender: 'male',
    });
    assert.ok(sysMale.includes('masculine'));
  });

  // 13. Canonical error codes for permission & free-tier library voice gating
  await check('13. Canonical ElevenLabs permission and paid-tier error codes defined', () => {
    const p = new ElevenLabsProvider({ apiKey: 'test_key', voiceId: '' });
    assert.strictEqual(p.defaultVoiceId, '');
    assert.strictEqual(TTS_ERROR_CODES.TTS_MISSING_PERMISSION, 'TTS_MISSING_PERMISSION');
    assert.strictEqual(TTS_ERROR_CODES.TTS_PLAN_UPGRADE_REQUIRED, 'TTS_PLAN_UPGRADE_REQUIRED');
  });

  console.log('\n======================================================================');
  console.log(`Phase 14C.2 Verification Results: ${passed} passed, ${failed} failed.`);
  console.log('======================================================================');

  if (failed > 0) process.exit(1);
}

runTests();
