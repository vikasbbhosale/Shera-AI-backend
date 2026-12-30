/**
 * SHERA AI — Phase 15B Voice-Based Personal Memory Architecture & Privacy Tests
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { toolRegistryService } = require('../src/services/toolRegistry.service');

const ROOT = path.resolve(__dirname, '../..');
let passed = 0;
let failed = 0;

const test = (name, fn) => {
  try {
    fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}\n     ${err.message}`);
    failed++;
  }
};

console.log('====================================================================');
console.log('SHERA AI — Phase 15B: Voice Memory Privacy & Isolation Tests');
console.log('====================================================================\n');

test('1. Only open_personal_memory is exposed to Gemini/Groq; 6 private tools excluded', () => {
  const geminiNames = toolRegistryService.getGeminiFunctionDeclarations().map((t) => t.name);
  const groqNames = toolRegistryService.getGroqTools().map((t) => t.function.name);

  assert.ok(geminiNames.includes('open_personal_memory'), 'open_personal_memory must be in Gemini declarations');
  assert.ok(groqNames.includes('open_personal_memory'), 'open_personal_memory must be in Groq declarations');

  for (const priv of ['remember_memory', 'recall_memory', 'update_memory', 'forget_memory', 'search_memory', 'check_memory']) {
    assert.ok(toolRegistryService.getTool(priv), `${priv} must be registered`);
    assert.ok(!geminiNames.includes(priv), `${priv} MUST NOT be exposed to Gemini`);
    assert.ok(!groqNames.includes(priv), `${priv} MUST NOT be exposed to Groq`);
  }
});

test('2. OnDeviceSpeechController uses ONLY createOnDeviceSpeechRecognizer (no cloud fallback)', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/memory/OnDeviceSpeechController.kt'), 'utf8');
  const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(codeOnly.includes('createOnDeviceSpeechRecognizer'));
  assert.ok(codeOnly.includes('checkRecognitionSupport'));
  assert.ok(!codeOnly.includes('createSpeechRecognizer('), 'Must NOT instantiate cloud SpeechRecognizer');
  assert.ok(!codeOnly.includes('EXTRA_PREFER_OFFLINE'), 'Must NOT rely solely on EXTRA_PREFER_OFFLINE');
  assert.ok(!codeOnly.includes('whisper'), 'Must NOT touch cloud Whisper');
});

test('3. Private memory speech output uses offline Android TTS only & defaults to DISPLAY_ONLY', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/modules/SheraMemoryModule.kt'), 'utf8');
  const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(codeOnly.includes('DISPLAY_ONLY'));
  assert.ok(codeOnly.includes('HEADPHONES_ONLY'));
  assert.ok(codeOnly.includes('!v.isNetworkConnectionRequired'));
  assert.ok(!codeOnly.includes('ElevenLabs'), 'Must NEVER invoke ElevenLabs for private memory');
  assert.ok(codeOnly.includes('stopPrivateTtsInternal()'));
  assert.ok(codeOnly.includes('FORGET_MEMORY'));
  assert.ok(!codeOnly.includes('voiceClearAll'), 'Must NOT expose voice clear-all');
});

test('4. Zero cloud calls or AsyncStorage in TS Phase 15B voice memory files', () => {
  for (const rel of [
    'mobile/src/native/MemoryControl.ts',
    'mobile/src/services/PersonalMemoryService.ts',
    'mobile/src/hooks/usePersonalMemory.ts',
    'mobile/src/app/memory.tsx',
  ]) {
    const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.ok(!codeOnly.includes('fetch('), `${rel} must not call external APIs`);
    assert.ok(!codeOnly.includes('AsyncStorage'), `${rel} must not use AsyncStorage`);
    assert.ok(!codeOnly.includes('console.log('), `${rel} must not log decrypted text`);
  }
});

test('5. All Phase 15B Kotlin components exist and protect accessibility + FLAG_SECURE', () => {
  for (const rel of [
    'mobile/android/app/src/main/java/com/sheraai/app/memory/MemoryIntentParser.kt',
    'mobile/android/app/src/main/java/com/sheraai/app/memory/MemoryConfirmationManager.kt',
    'mobile/android/app/src/main/java/com/sheraai/app/memory/MemoryCommandOrchestrator.kt',
    'mobile/android/app/src/main/java/com/sheraai/app/memory/OnDeviceSpeechController.kt',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing ${rel}`);
  }
  const mod = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/modules/SheraMemoryModule.kt'), 'utf8');
  assert.ok(mod.includes('FLAG_SECURE'));
  assert.ok(mod.includes('isProtectedMemoryScreenActive'));
  assert.ok(mod.includes('isProtectedAuthActive'));
});

test('6. usePersonalMemory lifecycle useEffect does not lock vault on language/mode change', () => {
  const hook = fs.readFileSync(path.join(ROOT, 'mobile/src/hooks/usePersonalMemory.ts'), 'utf8');
  assert.ok(hook.includes('speechModeRef.current'));
  assert.ok(hook.includes('voiceLocaleRef.current'));
  assert.ok(!hook.includes('loadMemories, speechMode, voiceLocale]'));
});

console.log('\n====================================================================');
console.log(`Phase 15B Verification Results: ${passed} passed, ${failed} failed.`);
console.log('====================================================================');
if (failed > 0) process.exit(1);
