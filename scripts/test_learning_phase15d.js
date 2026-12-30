/**
 * SHERA AI — Phase 15D Learning Roadmap Schema & Privacy Verification Tests
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { validateInput, validateRoadmapSchema, extractJsonObject } = require('../src/services/learningRoadmap.service');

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
console.log('SHERA AI — Phase 15D: Learning Roadmap & Privacy Tests');
console.log('====================================================================\n');

test('1. Rejects roadmap generation without explicit cloud consent (403)', () => {
  const res = validateInput({ goalTitle: 'Learn Kubernetes', category: 'CAREER', dailyMinutes: 60 });
  assert.strictEqual(res.valid, false);
  assert.strictEqual(res.errorCode, 'CONSENT_REQUIRED');
  assert.strictEqual(res.statusCode, 403);
});

test('2. Validates valid input and rejects invalid dailyMinutes/category/days', () => {
  const ok = validateInput({
    consentConfirmed: true,
    goalTitle: 'Learn Python',
    category: 'PROGRAMMING',
    currentLevel: 'BEGINNER',
    targetLevel: 'INTERMEDIATE',
    dailyMinutes: 60,
    availableDays: [1, 2, 3, 4, 5],
  });
  assert.strictEqual(ok.valid, true);
  assert.strictEqual(validateInput({ consentConfirmed: true, goalTitle: 'X', dailyMinutes: 60 }).valid, false);
  assert.strictEqual(validateInput({ consentConfirmed: true, goalTitle: 'Test Goal', dailyMinutes: 5 }).valid, false);
  assert.strictEqual(validateInput({ consentConfirmed: true, goalTitle: 'Test Goal', category: 'BOGUS', dailyMinutes: 60 }).valid, false);
  assert.strictEqual(validateInput({ consentConfirmed: true, goalTitle: 'Test Goal', dailyMinutes: 60, availableDays: [] }).valid, false);
});

test('3. Rejects malformed JSON, duplicate milestones, invalid durations, and unverified URLs', () => {
  assert.strictEqual(extractJsonObject('no json here'), null);
  assert.strictEqual(validateRoadmapSchema(null, 60).errorCode, 'MALFORMED_ROADMAP_JSON');

  const dup = validateRoadmapSchema({
    title: 'Plan',
    estimatedWeeks: 2,
    modules: [
      { title: 'Basics', activities: [{ title: 'T1', estimatedMinutes: 30 }] },
      { title: 'basics', activities: [{ title: 'T2', estimatedMinutes: 30 }] },
    ],
  }, 60);
  assert.strictEqual(dup.errorCode, 'DUPLICATE_MILESTONE');

  const badDur = validateRoadmapSchema({
    title: 'Plan',
    estimatedWeeks: 2,
    modules: [{ title: 'Basics', activities: [{ title: 'T1', estimatedMinutes: 999 }] }],
  }, 60);
  assert.strictEqual(badDur.errorCode, 'INVALID_ACTIVITY_DURATION');

  const fakeUrl = validateRoadmapSchema({
    title: 'Plan',
    estimatedWeeks: 2,
    modules: [{ title: 'Basics', activities: [{ title: 'Watch https://fake-course.example', estimatedMinutes: 30 }] }],
  }, 60);
  assert.strictEqual(fakeUrl.errorCode, 'UNVERIFIED_URL_REJECTED');
});

test('4. Accepts valid fenced JSON roadmap and normalizes cleanly', () => {
  const raw = '```json\n{"title":"Python Basics","estimatedWeeks":3,"prerequisites":["Laptop"],"modules":[{"title":"Syntax","activities":[{"title":"Variables","type":"TOPIC","estimatedMinutes":30,"required":true}]}]}\n```';
  const parsed = extractJsonObject(raw);
  const res = validateRoadmapSchema(parsed, 60);
  assert.strictEqual(res.valid, true);
  assert.strictEqual(res.roadmap.modules.length, 1);
  assert.strictEqual(res.roadmap.modules[0].activities[0].estimatedMinutes, 30);
});

test('5. Backend route mounted under /api/v1/learning with zero DB persistence', () => {
  const v1 = fs.readFileSync(path.join(ROOT, 'backend/src/routes/v1.routes.js'), 'utf8');
  const ctrl = fs.readFileSync(path.join(ROOT, 'backend/src/controllers/learning.controller.js'), 'utf8');
  assert.ok(v1.includes("router.use('/learning', learningRoutes)"));
  assert.ok(ctrl.includes('backendPersistence: false'));
  assert.ok(ctrl.includes('checkRateLimit'));
});

test('6. Mobile learning.tsx enforces FLAG_SECURE and zero AsyncStorage/console.log', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'mobile/src/app/learning.tsx'), 'utf8');
  const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(codeOnly.includes('setLearningSecureScreen(true)'));
  assert.ok(codeOnly.includes('consentConfirmed: true'));
  assert.ok(!codeOnly.includes('AsyncStorage'));
  assert.ok(!codeOnly.includes('console.log('));
});

console.log('\n====================================================================');
console.log(`Phase 15D Verification Results: ${passed} passed, ${failed} failed.`);
console.log('====================================================================');
if (failed > 0) process.exit(1);
