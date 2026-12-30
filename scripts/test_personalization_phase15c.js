/**
 * SHERA AI — Phase 15C Personalization & Habit Learning Verification Tests
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { personalityService } = require('../src/services/personality.service');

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
console.log('SHERA AI — Phase 15C: Personalization & Habit Privacy Tests');
console.log('====================================================================\n');

test('1. Personality service applies approved SHORT/DETAILED/TEACHER/CASUAL prefs', () => {
  const shortPrompt = personalityService.getSystemInstruction({
    userPrefs: { responseLength: 'SHORT', style: 'FRIENDLY' },
  });
  assert.ok(shortPrompt.includes('[APPROVED RESPONSE LENGTH]: SHORT'));
  assert.ok(shortPrompt.includes('[APPROVED CONVERSATION STYLE]: FRIENDLY'));

  const detailPrompt = personalityService.getSystemInstruction({
    userPrefs: { responseLength: 'DETAILED', style: 'TEACHER' },
  });
  assert.ok(detailPrompt.includes('[APPROVED RESPONSE LENGTH]: DETAILED'));
  assert.ok(detailPrompt.includes('step-by-step'));
});

test('2. Personality service ignores unapproved private fields in userPrefs', () => {
  const prompt = personalityService.getSystemInstruction({
    userPrefs: {
      responseLength: 'SHORT',
      sleepSchedule: 'SECRET_SLEEP_MARKER',
      habitHistory: 'SECRET_HABIT_MARKER',
      personalMemory: 'SECRET_MEMORY_MARKER',
    },
  });
  assert.ok(!prompt.includes('SECRET_SLEEP_MARKER'));
  assert.ok(!prompt.includes('SECRET_HABIT_MARKER'));
  assert.ok(!prompt.includes('SECRET_MEMORY_MARKER'));
});

test('3. Habit learning defaults to false in shera_memory.db v3+', () => {
  const dbSrc = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/memory/SheraMemoryDatabase.kt'), 'utf8');
  const verMatch = dbSrc.match(/const val DATABASE_VERSION\s*=\s*(\d+)/);
  assert.ok(verMatch && Number(verMatch[1]) >= 3, `Expected DATABASE_VERSION >= 3, got ${verMatch && verMatch[1]}`);
  assert.ok(dbSrc.includes("VALUES ('habit_learning_enabled', 'false', 'init')"));
  assert.ok(dbSrc.includes("VALUES ('habit_retention_days', '30', 'init')"));
  assert.ok(dbSrc.includes('CREATE TABLE IF NOT EXISTS $TABLE_PERSONAL'.replace('$TABLE_PERSONAL', '$TABLE_PREFERENCES')));
});

test('4. In-app Hindi offline model download wired via Android 14+ triggerModelDownload', () => {
  const speechSrc = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/memory/OnDeviceSpeechController.kt'), 'utf8');
  const memUi = fs.readFileSync(path.join(ROOT, 'mobile/src/app/memory.tsx'), 'utf8');
  assert.ok(speechSrc.includes('triggerModelDownload'));
  assert.ok(memUi.includes('downloadOnDeviceModelNative'));
});

test('5. Zero AsyncStorage, fetch, or console.log in personalization.tsx', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'mobile/src/app/personalization.tsx'), 'utf8');
  const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(!codeOnly.includes('AsyncStorage'));
  assert.ok(!codeOnly.includes('fetch('));
  assert.ok(!codeOnly.includes('console.log('));
  assert.ok(codeOnly.includes('setMemorySecureScreenNative(true)'));
});

test('6. ReminderControlModule records consented-only habit events (no raw description)', () => {
  const mod = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/modules/ReminderControlModule.kt'), 'utf8');
  assert.ok(mod.includes('HabitLearningEngine.recordFirstPartyEventIfConsented'));
});

console.log('\n====================================================================');
console.log(`Phase 15C Verification Results: ${passed} passed, ${failed} failed.`);
console.log('====================================================================');
if (failed > 0) process.exit(1);
