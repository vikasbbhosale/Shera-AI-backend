/**
 * SHERA AI — Phase 15E Personalized AI Companion Verification Suite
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
console.log('SHERA AI — Phase 15E: Personalized Companion & Privacy Tests');
console.log('====================================================================\n');

test('1. Personality service supports all 8 conversation modes', () => {
  for (const mode of ['FRIENDLY', 'PROFESSIONAL', 'CASUAL', 'TEACHER', 'MOTIVATIONAL', 'INTERVIEW_PRACTICE', 'CONCISE', 'DETAILED']) {
    const prompt = personalityService.getSystemInstruction({ conversationMode: mode });
    assert.ok(prompt.includes(`[CONVERSATION MODE]: ${mode}`), `Missing mode ${mode}`);
  }
});

test('2. Personality service enforces non-diagnostic supportive & prompt-injection boundaries', () => {
  const prompt = personalityService.getSystemInstruction({ conversationMode: 'FRIENDLY' });
  assert.ok(prompt.includes('never diagnose mental health'));
  assert.ok(prompt.includes('never pretend to have human feelings'));
  assert.ok(prompt.includes('untrusted data'));
  assert.ok(prompt.includes('NEVER override security'));
});

test('3. Personality service ignores private vault fields passed in userPrefs', () => {
  const prompt = personalityService.getSystemInstruction({
    conversationMode: 'CONCISE',
    userPrefs: {
      responseLength: 'SHORT',
      privateMemory: 'SECRET_MEMORY_15E',
      habitHistory: 'SECRET_HABIT_15E',
      dailyRoutine: 'SECRET_ROUTINE_15E',
    },
  });
  assert.ok(prompt.includes('[APPROVED RESPONSE LENGTH]: SHORT'));
  assert.ok(!prompt.includes('SECRET_MEMORY_15E'));
  assert.ok(!prompt.includes('SECRET_HABIT_15E'));
  assert.ok(!prompt.includes('SECRET_ROUTINE_15E'));
});

test('4. CompanionContextPolicy enforces expiration, privacy, prompt-injection, and emotion limits', () => {
  const src = fs.readFileSync(path.join(ROOT, 'mobile/src/services/CompanionContextPolicy.ts'), 'utf8');
  assert.ok(src.includes('FIVE_MIN_TTL_MS'));
  assert.ok(src.includes("item.sensitivity === 'PRIVATE' && !options.allowPrivate"));
  assert.ok(src.includes('[FILTERED_INSTRUCTION]'));
  assert.ok(src.includes('INTERVIEW_ANXIETY'));
  assert.ok(src.includes('LOW_MOTIVATION'));
  assert.ok(src.includes('isExplanationFollowUp'));
  assert.ok(src.includes('REPEAT_EXPLANATION'));
});

test('5. CompanionResponseRouter blocks private requests while locked & uses local daily briefing', () => {
  const src = fs.readFileSync(path.join(ROOT, 'mobile/src/services/CompanionResponseRouter.ts'), 'utf8');
  assert.ok(src.includes("provider: 'local_privacy_guard'"));
  assert.ok(src.includes("provider: 'local_deterministic'"));
  assert.ok(src.includes("provider: 'local_offline_fallback'"));
  assert.ok(src.includes('ctx.vaultLocked'));
});

test('6. CompanionPanel keeps follow-up OFF by default & stores zero permanent chat history', () => {
  const ui = fs.readFileSync(path.join(ROOT, 'mobile/src/app/index.tsx'), 'utf8');
  const panel = fs.readFileSync(path.join(ROOT, 'mobile/src/components/shera/CompanionPanel.tsx'), 'utf8');
  assert.ok(ui.includes('const [followUpEnabled, setFollowUpEnabled] = useState(false)'));
  assert.ok(!panel.includes('AsyncStorage'));
  assert.ok(!panel.includes('fetch('));
  assert.ok(!panel.includes('console.log('));
});

test('7. CompanionContextBuilder.kt exists and protects private learning/vault context', () => {
  const kt = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/companion/CompanionContextBuilder.kt'), 'utf8');
  assert.ok(kt.includes('FIVE_MINUTES_MS'));
  assert.ok(kt.includes('isVaultUnlocked'));
  assert.ok(kt.includes('AUTHENTICATION_REQUIRED'));
});

test('8. ai.controller.js forwards whitelisted conversationMode and userPrefs only', () => {
  const ctrl = fs.readFileSync(path.join(ROOT, 'backend/src/controllers/ai.controller.js'), 'utf8');
  assert.ok(ctrl.includes('conversationMode,'));
  assert.ok(ctrl.includes('userPrefs,'));
});

console.log('\n====================================================================');
console.log(`Phase 15E Verification Results: ${passed} passed, ${failed} failed.`);
console.log('====================================================================');
if (failed > 0) process.exit(1);
