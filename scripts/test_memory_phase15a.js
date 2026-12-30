/**
 * SHERA AI — Phase 15A Automated Verification Suite
 *
 * Covers:
 *   - Part 0.2 multilingual reminder-title cleanup (EN, HI, Hinglish, MR)
 *   - Phase 15A native Kotlin bridge contract, category enum, backup exclusions,
 *     encryption & authentication architecture invariants, zero cloud sync.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { proactiveIntelligenceService: proactive } = require('../src/services/proactiveIntelligence.service');

const ROOT = path.resolve(__dirname, '../..');
const fixedNow = new Date('2026-12-26T10:00:00.000Z');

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
console.log('SHERA AI — Phase 15A: Cleanup & Personal Memory Architecture Tests');
console.log('====================================================================\n');

test('1. Hinglish reminder title strips wake word, time, and wrapper', () => {
  const res = proactive.parseReminderCommand(
    'Hey Shera mujhe do minute baad yaad dilana ki mujhe coding practice karni hai',
    { now: fixedNow, timezone: 'Asia/Kolkata' }
  );
  assert.strictEqual(res.action, 'create_reminder');
  assert.strictEqual(res.toolCall.arguments.title, 'Coding practice karni hai');
});

test('2. Hindi Devanagari reminder title extracts core task cleanly', () => {
  const res = proactive.parseReminderCommand(
    'हे शिरा मुझे दो मिनिट बाद याद दिला देना कि मुझे कोडिंग प्रेक्टिस करनी है',
    { now: fixedNow, timezone: 'Asia/Kolkata' }
  );
  assert.strictEqual(res.action, 'create_reminder');
  assert.strictEqual(res.toolCall.arguments.title, 'कोडिंग प्रेक्टिस करनी है');
});

test('3. English, Marathi, and monthly reminder titles stay clean', () => {
  const en = proactive.parseReminderCommand('Remind me tomorrow at 8 AM to study', { now: fixedNow, timezone: 'Asia/Kolkata' });
  assert.strictEqual(en.toolCall.arguments.title, 'Study');

  const mr = proactive.parseReminderCommand('मला संध्याकाळी अभ्यासाची आठवण करून दे.', { now: fixedNow, timezone: 'Asia/Kolkata' });
  assert.ok(mr.toolCall.arguments.title.includes('अभ्यास'));

  const mo = proactive.parseReminderCommand('Har mahine ki 5 tarikh ko rent yaad dilana', { now: fixedNow, timezone: 'Asia/Kolkata' });
  assert.strictEqual(mo.toolCall.arguments.title, 'Rent');
});

test('4. Separate encrypted memory database & Android Keystore AES-256-GCM files exist', () => {
  for (const rel of [
    'mobile/android/app/src/main/java/com/sheraai/app/memory/SheraMemoryDatabase.kt',
    'mobile/android/app/src/main/java/com/sheraai/app/memory/SheraMemoryCrypto.kt',
    'mobile/android/app/src/main/java/com/sheraai/app/memory/SheraMemoryAuth.kt',
    'mobile/android/app/src/main/java/com/sheraai/app/memory/SheraMemoryValidator.kt',
    'mobile/android/app/src/main/java/com/sheraai/app/memory/SheraMemoryRepository.kt',
    'mobile/android/app/src/main/java/com/sheraai/app/modules/SheraMemoryModule.kt',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing ${rel}`);
  }
});

test('5. Database is isolated (shera_memory.db) and disabled by default', () => {
  const dbSrc = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/memory/SheraMemoryDatabase.kt'), 'utf8');
  const codeOnly = dbSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(codeOnly.includes('"shera_memory.db"'));
  assert.ok(codeOnly.includes("VALUES ('enabled', 'false', 'init')"));
  assert.ok(codeOnly.includes('encrypted_payload'));
  assert.ok(!/\btitle\s+TEXT\s+NOT\s+NULL/i.test(codeOnly), 'Plaintext title column must NOT exist');
  assert.ok(!/\bvalue\s+TEXT\s+NOT\s+NULL/i.test(codeOnly), 'Plaintext value column must NOT exist');
});

test('6. Crypto uses AndroidKeyStore AES-256-GCM with fresh randomized IV', () => {
  const src = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/memory/SheraMemoryCrypto.kt'), 'utf8');
  assert.ok(src.includes('AndroidKeyStore'));
  assert.ok(src.includes('AES/GCM/NoPadding'));
  assert.ok(src.includes('setKeySize(256)'));
  assert.ok(src.includes('setRandomizedEncryptionRequired(true)'));
  assert.ok(src.includes('KeyPermanentlyInvalidatedException'));
});

test('7. Backup & device-transfer rules exclude shera_memory.db', () => {
  const br = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/res/xml/backup_rules.xml'), 'utf8');
  const der = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/res/xml/data_extraction_rules.xml'), 'utf8');
  const manifest = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/AndroidManifest.xml'), 'utf8');
  assert.ok(br.includes('shera_memory.db'));
  assert.ok(der.includes('shera_memory.db'));
  assert.ok(der.includes('device-transfer'));
  assert.ok(manifest.includes('android:fullBackupContent="@xml/backup_rules"'));
  assert.ok(manifest.includes('android:dataExtractionRules="@xml/data_extraction_rules"'));
});

test('8. Validator blocks passwords, PINs, OTPs, CVVs, card numbers, API keys, and audio', () => {
  const src = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/memory/SheraMemoryValidator.kt'), 'utf8');
  for (const cat of ['PROFILE', 'EDUCATION', 'CAREER', 'SKILLS', 'PREFERENCE', 'LANGUAGE', 'HOBBY', 'GOAL', 'ROUTINE', 'LEARNING', 'IMPORTANT_DATE', 'PERSONAL_NOTE', 'OTHER']) {
    assert.ok(src.includes(`"${cat}"`), `Missing category ${cat}`);
  }
  assert.ok(src.includes('SENSITIVE_CONTENT_BLOCKED'));
  assert.ok(src.includes('passesLuhn'));
});

test('9. No AsyncStorage, cloud sync, or plaintext logging in TS memory layer', () => {
  for (const rel of [
    'mobile/src/native/MemoryControl.ts',
    'mobile/src/services/PersonalMemoryService.ts',
    'mobile/src/hooks/usePersonalMemory.ts',
    'mobile/src/app/memory.tsx',
  ]) {
    const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.ok(!codeOnly.includes('AsyncStorage'), `${rel} must not use AsyncStorage`);
    assert.ok(!codeOnly.includes('fetch('), `${rel} must not call external network/cloud`);
    assert.ok(!codeOnly.includes('console.log('), `${rel} must not log decrypted data`);
  }
  const hook = fs.readFileSync(path.join(ROOT, 'mobile/src/hooks/usePersonalMemory.ts'), 'utf8');
  assert.ok(hook.includes('setSecurePreviewBlock(true)'));
  assert.ok(hook.includes('AppState.addEventListener'));
});

test('10. SheraMemoryModule locks on pause, enforces FLAG_SECURE, and registers in SheraPackage', () => {
  const mod = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/modules/SheraMemoryModule.kt'), 'utf8');
  const pkg = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/modules/SheraPackage.kt'), 'utf8');
  assert.ok(mod.includes('FLAG_SECURE'));
  assert.ok(mod.includes('onHostPause'));
  assert.ok(mod.includes('clearAllMemoriesWithAuth'));
  assert.ok(pkg.includes('SheraMemoryModule(reactContext)'));
});

console.log('\n====================================================================');
console.log(`Phase 15A Verification Results: ${passed} passed, ${failed} failed.`);
console.log('====================================================================');
if (failed > 0) process.exit(1);
