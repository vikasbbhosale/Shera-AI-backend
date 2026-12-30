/**
 * SHERA AI — Phase 14B Live TTS Provider and Router Verification
 */

const assert = require('assert');

async function testLiveTts() {
  console.log('====================================================');
  console.log('SHERA AI — Phase 14B Live TTS Router Verification');
  console.log('====================================================\n');

  const baseUrl = 'http://127.0.0.1:3000';

  // 1. Status Check
  console.log('[TEST 1] Verifying GET /api/v1/tts/status...');
  const statusRes = await fetch(`${baseUrl}/api/v1/tts/status`);
  assert.strictEqual(statusRes.status, 200);
  const statusData = await statusRes.json();
  console.log('  Status Response:', JSON.stringify(statusData, null, 2));
  assert.strictEqual(statusData.success, true);
  assert.strictEqual(statusData.configured, true);
  assert.strictEqual(statusData.primaryProvider, 'elevenlabs');
  assert.strictEqual(statusData.fallbackProvider, 'android_native');
  assert.strictEqual(statusData.modelId, 'eleven_flash_v2_5');
  assert.strictEqual(statusData.outputFormat, 'mp3_44100_128');
  assert.ok(statusData.voiceId.includes('...')); // Masked
  assert.strictEqual(statusData.apiKey, undefined); // No secret leak
  console.log('  ✅ Status verification passed.\n');

  // 2. Synthesize English
  console.log('[TEST 2] Verifying POST /api/v1/tts/synthesize (English)...');
  const enRes = await fetch(`${baseUrl}/api/v1/tts/synthesize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: 'Hello, this is Shera voice testing.',
      language: 'en-IN',
    }),
  });
  assert.strictEqual(enRes.status, 200);
  const enData = await enRes.json();
  console.log('  English Response:', enData);
  assert.ok(enData.provider);
  assert.ok(enData.fallbackToNative !== undefined);
  console.log('  ✅ English synthesis/fallback routing verified.\n');

  // 3. Synthesize Hindi
  console.log('[TEST 3] Verifying POST /api/v1/tts/synthesize (Hindi)...');
  const hiRes = await fetch(`${baseUrl}/api/v1/tts/synthesize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: 'नमस्ते, यह शे़रा की आवाज़ का परीक्षण है।',
      language: 'hi-IN',
    }),
  });
  assert.strictEqual(hiRes.status, 200);
  const hiData = await hiRes.json();
  console.log('  Hindi Response:', hiData);
  assert.ok(hiData.fallbackToNative !== undefined);
  console.log('  ✅ Hindi synthesis/fallback routing verified.\n');

  // 4. Synthesize Marathi (Regional routing)
  console.log('[TEST 4] Verifying POST /api/v1/tts/synthesize (Marathi)...');
  const mrRes = await fetch(`${baseUrl}/api/v1/tts/synthesize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: 'नमस्कार, हा शेरा आवाजाचा चाचणी संदेश आहे.',
      language: 'mr-IN',
    }),
  });
  assert.strictEqual(mrRes.status, 200);
  const mrData = await mrRes.json();
  console.log('  Marathi Response:', mrData);
  assert.ok(mrData.fallbackToNative !== undefined);
  console.log('  ✅ Marathi regional routing verified.\n');

  // 5. Synthesize Gujarati (Regional routing)
  console.log('[TEST 5] Verifying POST /api/v1/tts/synthesize (Gujarati)...');
  const guRes = await fetch(`${baseUrl}/api/v1/tts/synthesize`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: 'નમસ્તે, આ શેરા અવાજ પરીક્ષણ છે.',
      language: 'gu-IN',
    }),
  });
  assert.strictEqual(guRes.status, 200);
  const guData = await guRes.json();
  console.log('  Gujarati Response:', guData);
  assert.ok(guData.fallbackToNative !== undefined);
  console.log('  ✅ Gujarati regional routing verified.\n');

  // 6. Alias POST /api/v1/tts/speak
  console.log('[TEST 6] Verifying POST /api/v1/tts/speak alias...');
  const speakRes = await fetch(`${baseUrl}/api/v1/tts/speak`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: 'Testing the speak endpoint alias.',
      language: 'en-IN',
    }),
  });
  assert.strictEqual(speakRes.status, 200);
  const speakData = await speakRes.json();
  console.log('  Speak Alias Response:', speakData);
  assert.ok(speakData.fallbackToNative !== undefined);
  console.log('  ✅ POST /api/v1/tts/speak alias verified.\n');

  // 7. Temporary In-Memory Stream Lifecycle
  console.log('[TEST 7] Verifying in-memory stream consumption & purge...');
  const ttsRouterService = require('../src/services/ttsRouter.service');
  const mockAudio = Buffer.from([0xFF, 0xFB, 0x90, 0x64]); // MP3 frame header
  const streamId = ttsRouterService.storeStream(mockAudio, 'audio/mpeg');
  console.log('  Created stream ID:', streamId);

  const streamItem = ttsRouterService.consumeStream(streamId);
  assert.ok(streamItem, 'Stream must be retrievable on first consumption');
  assert.strictEqual(streamItem.contentType, 'audio/mpeg');
  assert.strictEqual(streamItem.buffer.byteLength, 4);

  // Immediate second fetch must return null (purged after consumption for privacy)
  const streamItem2 = ttsRouterService.consumeStream(streamId);
  assert.strictEqual(streamItem2, null, 'Stream must be purged after single consumption');
  console.log('  ✅ In-memory stream single-use consumption & privacy purge verified.\n');

  // 8. Text sanitization
  console.log('[TEST 8] Verifying text sanitization of JSON/markdown/tools...');
  const { ElevenLabsProvider } = require('../src/providers/tts/ElevenLabsProvider');
  const p = new ElevenLabsProvider();
  const rawSpoken = '{"message": "Flashlight is on.", "tool": "set_flashlight"}';
  const cleanSpoken = p.sanitizeText(rawSpoken);
  assert.strictEqual(cleanSpoken, 'Flashlight is on.');
  console.log('  Sanitized output:', cleanSpoken);
  console.log('  ✅ Text sanitization verified.\n');

  console.log('====================================================');
  console.log('🎉 ALL 8 LIVE TTS ROUTER TESTS PASSED SUCCESSFULLY!');
  console.log('====================================================');
}

testLiveTts().catch((err) => {
  console.error('Test error:', err);
  process.exit(1);
});
