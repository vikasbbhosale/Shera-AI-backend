/**
 * SHERA AI — Phase 14D: Proactive Assistant & Context-Aware Suggestions Test Suite
 *
 * Covers all 30 required test cases:
 *   1. Valid reminder creation
 *   2. Invalid reminder date rejection
 *   3. Ambiguous time clarification
 *   4. Reminder cancellation
 *   5. Reminder update
 *   6. Reminder snooze
 *   7. Recurring reminder validation
 *   8. Timezone handling
 *   9. Task creation
 *  10. Task completion
 *  11. Task cancellation
 *  12. Duplicate task prevention
 *  13. Duplicate reminder prevention
 *  14. Verified low-battery suggestion
 *  15. Missing device context rejection
 *  16. Suggestion expiration
 *  17. Suggestion cooldown
 *  18. Daily suggestion limit
 *  19. Quiet hours enforcement
 *  20. Proactive OFF mode
 *  21. REMINDERS_ONLY mode
 *  22. SMART_SUGGESTIONS opt-in
 *  23. Action Gate enforcement
 *  24. Unauthorized execution rejection
 *  25. Sensitive data redaction
 *  26. Multilingual reminder parsing
 *  27. Notification permission denial
 *  28. Native scheduling failure
 *  29. Exact scheduling fallback
 *  30. Voice runtime interruption prevention
 */

const assert = require('assert');
const {
  ProactiveIntelligenceService,
  PROACTIVE_MODES,
  SUGGESTION_CATEGORIES,
  resolveTimezone,
  zonedWallClockToDate,
} = require('../src/services/proactiveIntelligence.service');
const { toolRegistryService } = require('../src/services/toolRegistry.service');
const { toolOrchestratorService } = require('../src/services/toolOrchestrator.service');
const { actionGateService, RISK_TIERS } = require('../src/services/actionGate.service');

let passedTests = 0;
let failedTests = 0;

function pass(msg) {
  passedTests++;
  console.log(`  ✅ PASS: ${msg}`);
}

function fail(msg, err) {
  failedTests++;
  console.error(`  ❌ FAIL: ${msg}`, err ? `\n     Error: ${err.message}` : '');
}

async function runTests() {
  console.log('====================================================================');
  console.log('SHERA AI — Phase 14D: Proactive Assistant Automated Test Suite');
  console.log('====================================================================\n');

  const proactive = new ProactiveIntelligenceService();
  const fixedNow = new Date('2026-12-16T10:00:00.000Z');

  // 1. Valid reminder creation
  try {
    const liveNow = new Date();
    const parsed = proactive.parseReminderCommand('Remind me in 30 minutes to drink water.', {
      timezone: 'Asia/Kolkata',
      now: liveNow,
      turnId: 'turn_rem_valid_1',
    });
    assert.strictEqual(parsed.handled, true);
    assert.strictEqual(parsed.action, 'create_reminder');
    assert.strictEqual(parsed.toolCall.toolName, 'create_reminder');
    assert.strictEqual(parsed.toolCall.arguments.timezone, 'Asia/Kolkata');
    const diffMs = new Date(parsed.toolCall.arguments.scheduledAt).getTime() - liveNow.getTime();
    assert.strictEqual(diffMs, 30 * 60 * 1000);
    const val = toolRegistryService.validateToolCall(parsed.toolCall.toolName, parsed.toolCall.arguments);
    assert.strictEqual(val.valid, true);
    pass('1. Valid reminder creation parses and passes strict schema validation.');
  } catch (err) {
    fail('1. Valid reminder creation failed', err);
  }

  // 2. Invalid reminder date rejection
  try {
    const pastParsed = proactive.parseReminderCommand('Remind me yesterday at 8 AM to study', {
      timezone: 'Asia/Kolkata',
      now: fixedNow,
    });
    assert.strictEqual(pastParsed.invalid, true);
    assert.strictEqual(pastParsed.errorCode, 'PAST_REMINDER_DATE');

    const badClock = proactive.parseReminderCommand('Remind me at 25:99 to call', {
      timezone: 'Asia/Kolkata',
      now: fixedNow,
    });
    assert.strictEqual(badClock.invalid, true);

    const schemaReject = toolRegistryService.validateToolCall('create_reminder', {
      title: 'Past reminder',
      scheduledAt: '2020-01-01T10:00:00.000Z',
    });
    assert.strictEqual(schemaReject.valid, false);
    assert.strictEqual(schemaReject.errorCode, 'PAST_REMINDER_DATE');
    pass('2. Invalid and past reminder dates are rejected cleanly.');
  } catch (err) {
    fail('2. Invalid reminder date rejection failed', err);
  }

  // 3. Ambiguous time clarification
  try {
    const missingTime = proactive.parseReminderCommand('Remind me to study', {
      timezone: 'Asia/Kolkata',
      now: fixedNow,
    });
    assert.strictEqual(missingTime.needsClarification, true);
    assert.strictEqual(missingTime.status, 'NEEDS_CLARIFICATION');

    const ambigClock = proactive.parseReminderCommand('Remind me at 7 to read', {
      timezone: 'Asia/Kolkata',
      now: fixedNow,
    });
    assert.strictEqual(ambigClock.needsClarification, true);
    assert.strictEqual(ambigClock.errorCode, 'AMBIGUOUS_REMINDER_TIME');
    pass('3. Ambiguous reminder time triggers NEEDS_CLARIFICATION instead of guessing.');
  } catch (err) {
    fail('3. Ambiguous time clarification failed', err);
  }

  // 4. Reminder cancellation
  try {
    const cancelParsed = proactive.parseReminderCommand('Cancel my reminder.', {
      timezone: 'Asia/Kolkata',
      now: fixedNow,
    });
    assert.strictEqual(cancelParsed.action, 'cancel_reminder');
    const decision = toolOrchestratorService.processToolCall({
      toolName: 'cancel_reminder',
      arguments: { reminderId: 'rem_123' },
      callId: 'c_rem_cancel',
    });
    assert.strictEqual(decision.action, 'DISPATCH_TO_DEVICE');
    assert.strictEqual(decision.riskLevel, RISK_TIERS.LOW);
    pass('4. Reminder cancellation routes through Tool Registry and Action Gate as LOW risk.');
  } catch (err) {
    fail('4. Reminder cancellation failed', err);
  }

  // 5. Reminder update
  try {
    const futureIso = new Date(Date.now() + 3600_000).toISOString();
    const val = toolRegistryService.validateToolCall('update_reminder', {
      reminderId: 'rem_123',
      title: 'Updated Study Session',
      scheduledAt: futureIso,
    });
    assert.strictEqual(val.valid, true);
    assert.strictEqual(val.sanitizedArgs.title, 'Updated Study Session');
    pass('5. Reminder update validates reminderId, title, and future scheduledAt.');
  } catch (err) {
    fail('5. Reminder update failed', err);
  }

  // 6. Reminder snooze
  try {
    const snoozeParsed = proactive.parseReminderCommand('Snooze reminder by 15 minutes');
    assert.strictEqual(snoozeParsed.action, 'snooze_reminder');
    assert.strictEqual(snoozeParsed.toolCall.arguments.snoozeMinutes, 15);
    const badSnooze = toolRegistryService.validateToolCall('snooze_reminder', {
      reminderId: 'rem_123',
      snoozeMinutes: 5000,
    });
    assert.strictEqual(badSnooze.valid, false);
    assert.strictEqual(badSnooze.errorCode, 'INVALID_ARGUMENT_RANGE');
    pass('6. Reminder snooze validates positive range 1..1440 minutes.');
  } catch (err) {
    fail('6. Reminder snooze failed', err);
  }

  // 7. Recurring reminder validation
  try {
    const dailyParsed = proactive.parseReminderCommand('Remind me daily at 8 AM to meditate', {
      timezone: 'Asia/Kolkata',
      now: fixedNow,
    });
    assert.strictEqual(dailyParsed.toolCall.arguments.recurrence, 'DAILY');
    const badRec = toolRegistryService.validateToolCall('create_reminder', {
      title: 'Invalid recurrence',
      scheduledAt: new Date(Date.now() + 600_000).toISOString(),
      recurrence: 'HOURLY',
    });
    assert.strictEqual(badRec.valid, false);
    assert.strictEqual(badRec.errorCode, 'INVALID_ENUM_VALUE');
    pass('7. Daily recurring reminder accepted and unsupported recurrence enum rejected.');
  } catch (err) {
    fail('7. Recurring reminder validation failed', err);
  }

  // 8. Timezone handling
  try {
    const istDate = zonedWallClockToDate(2026, 12, 17, 8, 0, 'Asia/Kolkata');
    // 08:00 IST (UTC+5:30) == 02:30 UTC
    assert.strictEqual(istDate.toISOString(), '2026-12-17T02:30:00.000Z');
    const defaultTz = resolveTimezone(undefined);
    assert.ok(typeof defaultTz === 'string' && defaultTz.length > 0);
    const badTz = toolRegistryService.validateToolCall('create_reminder', {
      title: 'Test TZ',
      scheduledAt: new Date(Date.now() + 60_000).toISOString(),
      timezone: 'Invalid/Zone_XYZ',
    });
    assert.strictEqual(badTz.valid, false);
    assert.strictEqual(badTz.errorCode, 'INVALID_TIMEZONE');
    pass('8. Timezone-aware wall-clock conversion and invalid timezone rejection verified.');
  } catch (err) {
    fail('8. Timezone handling failed', err);
  }

  // 9. Task creation
  try {
    const taskParsed = proactive.parseTaskCommand('Add a task to complete my assignment.', {
      turnId: 'turn_task_1',
    });
    assert.strictEqual(taskParsed.handled, true);
    assert.strictEqual(taskParsed.action, 'create_task');
    assert.strictEqual(taskParsed.toolCall.arguments.title, 'Complete my assignment');
    const val = toolRegistryService.validateToolCall('create_task', taskParsed.toolCall.arguments);
    assert.strictEqual(val.valid, true);
    pass('9. Task creation parses title, sets default priority, and validates schema.');
  } catch (err) {
    fail('9. Task creation failed', err);
  }

  // 10. Task completion
  try {
    const compParsed = proactive.parseTaskCommand('Mark my assignment as completed.');
    assert.strictEqual(compParsed.handled, true);
    assert.strictEqual(compParsed.action, 'complete_task');
    assert.strictEqual(compParsed.toolCall.arguments.title, 'assignment');
    pass('10. Task completion parses natural phrase into complete_task tool call.');
  } catch (err) {
    fail('10. Task completion failed', err);
  }

  // 11. Task cancellation
  try {
    const cancelTask = proactive.parseTaskCommand('Cancel my assignment task');
    assert.strictEqual(cancelTask.handled, true);
    assert.strictEqual(cancelTask.action, 'cancel_task');
    const decision = toolOrchestratorService.processToolCall({
      toolName: 'cancel_task',
      arguments: { title: 'assignment' },
      callId: 'c_task_cancel',
    });
    assert.strictEqual(decision.action, 'DISPATCH_TO_DEVICE');
    pass('11. Task cancellation validates and dispatches safely.');
  } catch (err) {
    fail('11. Task cancellation failed', err);
  }

  // 12. Duplicate task prevention
  try {
    const first = proactive.parseTaskCommand('Aaj ka study task add karo.', {
      turnId: 'turn_dup_task_99',
    });
    assert.strictEqual(first.action, 'create_task');
    const second = proactive.parseTaskCommand('Aaj ka study task add karo.', {
      turnId: 'turn_dup_task_99',
    });
    assert.strictEqual(second.isDuplicate, true);
    assert.strictEqual(second.errorCode, 'DUPLICATE_TASK_TURN');
    pass('12. Duplicate task creation blocked for repeated turnId.');
  } catch (err) {
    fail('12. Duplicate task prevention failed', err);
  }

  // 13. Duplicate reminder prevention (turnId + suggestion dedupe)
  try {
    const first = proactive.parseReminderCommand('Remind me in 15 minutes to stretch', {
      timezone: 'Asia/Kolkata',
      now: fixedNow,
      turnId: 'turn_dup_rem_88',
    });
    assert.strictEqual(first.action, 'create_reminder');
    const second = proactive.parseReminderCommand('Remind me in 15 minutes to stretch', {
      timezone: 'Asia/Kolkata',
      now: fixedNow,
      turnId: 'turn_dup_rem_88',
    });
    assert.strictEqual(second.isDuplicate, true);
    assert.strictEqual(second.errorCode, 'DUPLICATE_REMINDER_TURN');
    pass('13. Duplicate reminder creation blocked for repeated turnId.');
  } catch (err) {
    fail('13. Duplicate reminder prevention failed', err);
  }

  // 14. Verified low-battery suggestion
  try {
    const evalBat = proactive.evaluateWithPolicy({
      now: fixedNow,
      deviceContext: { battery: { level: 15, charging: false, verified: true } },
      userPreferences: { mode: PROACTIVE_MODES.SMART_SUGGESTIONS, timezone: 'Asia/Kolkata' },
      voiceRuntimeState: { state: 'IDLE', isRecording: false, isSpeaking: false },
    });
    assert.strictEqual(evalBat.allowed, true);
    assert.strictEqual(evalBat.suggestion.category, SUGGESTION_CATEGORIES.DEVICE_ASSISTANCE);
    assert.ok(evalBat.suggestion.suggestionId);
    assert.ok(evalBat.suggestion.title);
    assert.ok(evalBat.suggestion.message.includes('15%'));
    assert.ok(evalBat.suggestion.reason);
    assert.ok(evalBat.suggestion.expiresAt);
    assert.strictEqual(evalBat.suggestion.requiresConfirmation, true);
    pass('14. Verified low-battery (<20%) emits compliant DEVICE_ASSISTANCE suggestion.');
  } catch (err) {
    fail('14. Verified low-battery suggestion failed', err);
  }

  // 15. Missing device context rejection
  try {
    const missingCtx = proactive.evaluateWithPolicy({
      now: fixedNow,
      deviceContext: {},
      requireDeviceContext: true,
      userPreferences: { mode: PROACTIVE_MODES.SMART_SUGGESTIONS },
    });
    assert.strictEqual(missingCtx.allowed, false);
    assert.strictEqual(missingCtx.suppressionReason, 'MISSING_DEVICE_CONTEXT');

    const unverifiedBat = proactive.evaluateWithPolicy({
      now: fixedNow,
      deviceContext: { battery: { level: 10, charging: false, verified: false } },
      userPreferences: { mode: PROACTIVE_MODES.SMART_SUGGESTIONS },
    });
    assert.strictEqual(unverifiedBat.allowed, false);
    assert.strictEqual(unverifiedBat.suppressionReason, 'UNVERIFIED_OR_INVALID_BATTERY_CONTEXT');
    pass('15. Missing or unverified device context is rejected without fabricating values.');
  } catch (err) {
    fail('15. Missing device context rejection failed', err);
  }

  // 16. Suggestion expiration
  try {
    const sug = proactive.buildSuggestion({
      now: fixedNow,
      ttlMs: 5000,
      category: SUGGESTION_CATEGORIES.PRODUCTIVITY,
      title: 'Test',
      message: 'Test msg',
      reason: 'Test reason',
    });
    assert.strictEqual(proactive.isSuggestionExpired(sug, new Date(fixedNow.getTime() + 1000)), false);
    assert.strictEqual(proactive.isSuggestionExpired(sug, new Date(fixedNow.getTime() + 6000)), true);

    const revalExpired = proactive.revalidateAcceptedSuggestion(
      sug,
      null,
      new Date(fixedNow.getTime() + 6000)
    );
    assert.strictEqual(revalExpired.accepted, false);
    assert.strictEqual(revalExpired.errorCode, 'SUGGESTION_EXPIRED');
    pass('16. Suggestion expiration enforced on evaluation and acceptance.');
  } catch (err) {
    fail('16. Suggestion expiration failed', err);
  }

  // 17. Suggestion cooldown
  try {
    const evalCool = proactive.evaluateWithPolicy({
      now: fixedNow,
      deviceContext: { battery: { level: 14, charging: false, verified: true } },
      userPreferences: {
        mode: PROACTIVE_MODES.SMART_SUGGESTIONS,
        cooldownMs: 15 * 60 * 1000,
      },
      historyState: {
        lastSuggestionShownAt: new Date(fixedNow.getTime() - 5 * 60 * 1000).toISOString(),
        suggestionsShownToday: 1,
      },
    });
    assert.strictEqual(evalCool.allowed, false);
    assert.strictEqual(evalCool.suppressionReason, 'COOLDOWN_ACTIVE');
    assert.strictEqual(evalCool.cooldownRemainingMs, 10 * 60 * 1000);
    pass('17. Suggestion cooldown (15m) suppresses premature suggestions.');
  } catch (err) {
    fail('17. Suggestion cooldown failed', err);
  }

  // 18. Daily suggestion limit (explicit reminders excluded)
  try {
    const evalLimit = proactive.evaluateWithPolicy({
      now: fixedNow,
      deviceContext: { battery: { level: 12, charging: false, verified: true } },
      userPreferences: {
        mode: PROACTIVE_MODES.SMART_SUGGESTIONS,
        maxDailySuggestions: 5,
      },
      historyState: {
        suggestionsShownToday: 5,
      },
    });
    assert.strictEqual(evalLimit.allowed, false);
    assert.strictEqual(evalLimit.suppressionReason, 'DAILY_LIMIT_REACHED');

    // Explicit reminder check bypasses smart suggestion daily cap
    const explicitRem = proactive.parseReminderCommand('Remind me in 10 minutes to stretch', {
      now: fixedNow,
      timezone: 'Asia/Kolkata',
    });
    assert.strictEqual(explicitRem.handled, true);
    assert.strictEqual(explicitRem.action, 'create_reminder');
    pass('18. Daily smart suggestion cap (5/day) enforced while explicit reminders remain allowed.');
  } catch (err) {
    fail('18. Daily suggestion limit failed', err);
  }

  // 19. Quiet hours enforcement
  try {
    // 23:30 IST falls inside 22:00 - 07:00 quiet hours
    const nightUtc = zonedWallClockToDate(2026, 12, 16, 23, 30, 'Asia/Kolkata');
    const evalQuiet = proactive.evaluateWithPolicy({
      now: nightUtc,
      deviceContext: { battery: { level: 12, charging: false, verified: true } },
      userPreferences: {
        mode: PROACTIVE_MODES.SMART_SUGGESTIONS,
        timezone: 'Asia/Kolkata',
        quietHours: { enabled: true, start: '22:00', end: '07:00' },
      },
    });
    assert.strictEqual(evalQuiet.allowed, false);
    assert.strictEqual(evalQuiet.suppressionReason, 'QUIET_HOURS_ACTIVE');
    pass('19. Overnight quiet hours (22:00 - 07:00) suppress smart suggestions.');
  } catch (err) {
    fail('19. Quiet hours enforcement failed', err);
  }

  // 20. Proactive OFF mode
  try {
    const evalOff = proactive.evaluateWithPolicy({
      now: fixedNow,
      deviceContext: { battery: { level: 10, charging: false, verified: true } },
      userPreferences: { mode: PROACTIVE_MODES.OFF },
    });
    assert.strictEqual(evalOff.allowed, false);
    assert.strictEqual(evalOff.suppressionReason, 'PROACTIVE_MODE_OFF');
    pass('20. Proactive OFF mode disables unsolicited suggestions.');
  } catch (err) {
    fail('20. Proactive OFF mode failed', err);
  }

  // 21. REMINDERS_ONLY mode (default)
  try {
    const evalRemOnly = proactive.evaluateWithPolicy({
      now: fixedNow,
      deviceContext: { battery: { level: 10, charging: false, verified: true } },
      userPreferences: { mode: PROACTIVE_MODES.REMINDERS_ONLY },
    });
    assert.strictEqual(evalRemOnly.allowed, false);
    assert.strictEqual(evalRemOnly.suppressionReason, 'SMART_SUGGESTIONS_DISABLED');
    pass('21. REMINDERS_ONLY default mode suppresses unsolicited smart suggestions.');
  } catch (err) {
    fail('21. REMINDERS_ONLY mode failed', err);
  }

  // 22. SMART_SUGGESTIONS opt-in
  try {
    const evalOptIn = proactive.evaluateWithPolicy({
      now: fixedNow,
      conversationContext: {
        lastUserMessage: 'Shera, aaj bahut kaam pending hai.',
        language: 'hi',
      },
      userPreferences: {
        mode: PROACTIVE_MODES.SMART_SUGGESTIONS,
        userName: 'Vikas',
      },
    });
    assert.strictEqual(evalOptIn.allowed, true);
    assert.strictEqual(evalOptIn.suggestion.category, SUGGESTION_CATEGORIES.PRODUCTIVITY);
    assert.ok(evalOptIn.suggestion.message.includes('Vikas'));
    assert.strictEqual(evalOptIn.suggestion.suggestedAction.toolName, 'create_task');
    pass('22. SMART_SUGGESTIONS opt-in surfaces personalized productivity offer without hardcoding name.');
  } catch (err) {
    fail('22. SMART_SUGGESTIONS opt-in failed', err);
  }

  // 23. Action Gate enforcement
  try {
    const bulkClass = actionGateService.classify('clear all reminders');
    assert.strictEqual(bulkClass.riskLevel, RISK_TIERS.HIGH);
    assert.strictEqual(bulkClass.requiresAdminVoice, true);

    const lowClass = actionGateService.classify('remind me in 10 minutes');
    assert.strictEqual(lowClass.riskLevel, RISK_TIERS.LOW);
    assert.strictEqual(lowClass.requiresAdminVoice, false);
    pass('23. Action Gate classifies individual reminder/task as LOW and bulk clear as HIGH.');
  } catch (err) {
    fail('23. Action Gate enforcement failed', err);
  }

  // 24. Unauthorized execution rejection
  try {
    const highSuggestion = proactive.buildSuggestion({
      now: fixedNow,
      category: SUGGESTION_CATEGORIES.PRODUCTIVITY,
      title: 'Clear Reminders',
      message: 'Clear all reminders?',
      reason: 'Test Action Gate',
      suggestedAction: {
        toolName: 'clear_all_reminders',
        arguments: { confirm: true },
      },
    });
    const denied = proactive.revalidateAcceptedSuggestion(highSuggestion, null, fixedNow);
    assert.strictEqual(denied.authorized, false);
    assert.strictEqual(denied.status, 'AUTHORIZATION_REQUIRED');

    const authorized = proactive.revalidateAcceptedSuggestion(
      highSuggestion,
      { authorized: true, verdict: 'PASS' },
      fixedNow
    );
    assert.strictEqual(authorized.authorized, true);
    assert.strictEqual(authorized.status, 'REQUIRES_DEVICE_EXECUTION');
    pass('24. Unauthorized HIGH-risk suggestion acceptance is rejected; Admin PASS authorizes.');
  } catch (err) {
    fail('24. Unauthorized execution rejection failed', err);
  }

  // 25. Sensitive data redaction
  try {
    const evalSensitive = proactive.evaluateWithPolicy({
      now: fixedNow,
      conversationContext: {
        lastUserMessage: 'My assignment password is MySecret99 and OTP 482910 pending',
      },
      userPreferences: { mode: PROACTIVE_MODES.SMART_SUGGESTIONS },
    });
    if (evalSensitive.suggestion) {
      assert.strictEqual(evalSensitive.suggestion.message.includes('MySecret99'), false);
      assert.strictEqual(evalSensitive.suggestion.reason.includes('482910'), false);
    }
    const remSensitive = proactive.parseReminderCommand(
      'Remind me in 10 minutes about pin 123456',
      { now: fixedNow, timezone: 'Asia/Kolkata' }
    );
    assert.strictEqual(remSensitive.toolCall.arguments.title.includes('123456'), false);
    pass('25. Sensitive passwords/PINs/OTPs are strictly redacted from suggestions and reminders.');
  } catch (err) {
    fail('25. Sensitive data redaction failed', err);
  }

  // 26. Multilingual reminder parsing (EN, Hinglish, Marathi)
  try {
    const rHi = proactive.parseReminderCommand('Mujhe 10 minute baad pani pine ki yaad dilana.', {
      timezone: 'Asia/Kolkata',
      now: fixedNow,
    });
    assert.strictEqual(rHi.action, 'create_reminder');
    assert.strictEqual(rHi.toolCall.arguments.title, 'Drink water');

    const rTom = proactive.parseReminderCommand('Kal subah 7 baje exercise karne ki yaad dilana.', {
      timezone: 'Asia/Kolkata',
      now: fixedNow,
    });
    assert.strictEqual(rTom.action, 'create_reminder');
    assert.ok(/exercise/i.test(rTom.toolCall.arguments.title));

    const rMr = proactive.parseReminderCommand('मला संध्याकाळी अभ्यासाची आठवण करून दे.', {
      timezone: 'Asia/Kolkata',
      now: fixedNow,
    });
    assert.strictEqual(rMr.action, 'create_reminder');
    assert.ok(rMr.toolCall.arguments.title.includes('अभ्यास'));
    pass('26. Multilingual reminder parsing verified across English, Hinglish, and Marathi.');
  } catch (err) {
    fail('26. Multilingual reminder parsing failed', err);
  }

  // 27. Notification permission denial normalization
  try {
    const normDenied = toolOrchestratorService.normalizeResult('create_reminder', {
      success: false,
      result: { notificationPermissionGranted: false, schedulingMode: 'FAILED' },
      errorCode: 'NOTIFICATION_PERMISSION_DENIED',
      errorMessage: 'Notification permission is denied.',
    });
    assert.strictEqual(normDenied.success, false);
    assert.strictEqual(normDenied.errorCode, 'NOTIFICATION_PERMISSION_DENIED');
    assert.strictEqual(normDenied.result.notificationPermissionGranted, false);
    pass('27. Notification permission denial propagates truthfully without fake success.');
  } catch (err) {
    fail('27. Notification permission denial failed', err);
  }

  // 28. Native scheduling failure normalization
  try {
    const normFail = toolOrchestratorService.normalizeResult('create_reminder', {
      success: false,
      result: null,
      errorCode: 'NATIVE_SCHEDULING_FAILED',
      errorMessage: 'AlarmManager rejected alarm limit.',
    });
    assert.strictEqual(normFail.success, false);
    assert.strictEqual(normFail.errorCode, 'NATIVE_SCHEDULING_FAILED');
    pass('28. Native scheduling failure is preserved truthfully.');
  } catch (err) {
    fail('28. Native scheduling failure failed', err);
  }

  // 29. Exact scheduling fallback normalization
  try {
    const normFallback = toolOrchestratorService.normalizeResult('create_reminder', {
      success: true,
      result: {
        reminderId: 'rem_fb_1',
        title: 'Study',
        schedulingMode: 'APPROXIMATE_FALLBACK',
        exactAlarmPermitted: false,
        limitationReason: 'SCHEDULE_EXACT_ALARM not granted; scheduled via approximate fallback.',
      },
    });
    assert.strictEqual(normFallback.success, true);
    assert.strictEqual(normFallback.result.schedulingMode, 'APPROXIMATE_FALLBACK');
    assert.strictEqual(normFallback.result.exactAlarmPermitted, false);
    assert.ok(normFallback.result.limitationReason.includes('approximate'));
    pass('29. Exact scheduling fallback reports APPROXIMATE_FALLBACK and limitation truthfully.');
  } catch (err) {
    fail('29. Exact scheduling fallback failed', err);
  }

  // 30. Voice runtime interruption prevention
  try {
    for (const busyState of ['LISTENING', 'AUTHENTICATING', 'EXECUTING', 'SPEAKING']) {
      const blocked = proactive.evaluateWithPolicy({
        now: fixedNow,
        deviceContext: { battery: { level: 10, charging: false, verified: true } },
        userPreferences: { mode: PROACTIVE_MODES.SMART_SUGGESTIONS },
        voiceRuntimeState: {
          state: busyState,
          isRecording: busyState === 'LISTENING',
          isSpeaking: busyState === 'SPEAKING',
        },
      });
      assert.strictEqual(blocked.allowed, false);
      assert.strictEqual(blocked.suppressionReason, 'VOICE_RUNTIME_BUSY');
    }
    pass('30. Proactive engine never interrupts LISTENING, AUTHENTICATING, EXECUTING, or SPEAKING.');
  } catch (err) {
    fail('30. Voice runtime interruption prevention failed', err);
  }

  // 31. Weekly, Monthly, and Custom recurrence parsing
  try {
    const rWeekly = proactive.parseReminderCommand('Every Monday remind me to submit my report', {
      timezone: 'Asia/Kolkata',
      now: fixedNow,
    });
    assert.strictEqual(rWeekly.action, 'create_reminder');
    assert.strictEqual(rWeekly.toolCall.arguments.recurrence, 'WEEKLY');

    const rMonthly = proactive.parseReminderCommand('Har mahine ki 5 tarikh ko rent yaad dilana', {
      timezone: 'Asia/Kolkata',
      now: fixedNow,
    });
    assert.strictEqual(rMonthly.action, 'create_reminder');
    assert.strictEqual(rMonthly.toolCall.arguments.recurrence, 'MONTHLY');

    const rCustom = proactive.parseReminderCommand('Remind me every 3 days to water plants', {
      timezone: 'Asia/Kolkata',
      now: fixedNow,
    });
    assert.strictEqual(rCustom.action, 'create_reminder');
    assert.strictEqual(rCustom.toolCall.arguments.recurrence, 'CUSTOM');
    assert.strictEqual(rCustom.toolCall.arguments.recurrenceIntervalDays, 3);
    pass('31. Weekly, monthly, and custom recurrence reminder commands parse accurately.');
  } catch (err) {
    fail('31. Weekly/monthly/custom recurrence parsing failed', err);
  }

  // 32. Word-number Hinglish relative time ("do minute baad")
  try {
    const rWord = proactive.parseReminderCommand(
      'Hey Shera, mujhe do minute baad yaad dilana ki mujhe coding practice karni hai.',
      { timezone: 'Asia/Kolkata', now: fixedNow }
    );
    assert.strictEqual(rWord.action, 'create_reminder');
    const diffMs = new Date(rWord.toolCall.arguments.scheduledAt).getTime() - fixedNow.getTime();
    assert.ok(diffMs >= 119000 && diffMs <= 121000, `Expected ~120s diff, got ${diffMs}`);
    pass('32. Hindi/Hinglish word-number relative time ("do minute baad") parses to ~2 minutes.');
  } catch (err) {
    fail('32. Word-number relative time parsing failed', err);
  }

  // 33. URGENT priority & task category validation + new tools registered
  try {
    const vTask = toolRegistryService.validateToolCall('create_task', {
      title: 'Prepare exam notes',
      priority: 'URGENT',
      category: 'STUDY',
      recurrence: 'DAILY',
    });
    assert.strictEqual(vTask.valid, true);
    for (const toolName of [
      'delete_task', 'reopen_task', 'get_today_tasks', 'get_upcoming_tasks',
      'get_overdue_tasks', 'search_tasks', 'get_task_summary', 'get_daily_briefing',
      'update_proactive_preferences',
    ]) {
      assert.ok(toolRegistryService.getTool(toolName), `Missing tool: ${toolName}`);
    }
    pass('33. URGENT priority, categories, recurrence, and all 9 new Phase 14D tools validated.');
  } catch (err) {
    fail('33. URGENT priority and new tool registration failed', err);
  }

  // 34. Overdue task proactive suggestion grounded in real local task
  try {
    const pastIso = new Date(fixedNow.getTime() - 3600 * 1000).toISOString();
    const evalOverdue = proactive.evaluateWithPolicy({
      now: fixedNow,
      pendingTasks: [{ taskId: 't_ov_1', title: 'Submit report', status: 'PENDING', dueDate: pastIso }],
      userPreferences: { mode: PROACTIVE_MODES.SMART_SUGGESTIONS },
    });
    assert.strictEqual(evalOverdue.allowed, true);
    assert.ok(evalOverdue.suggestion.message.includes('Submit report'));
    assert.strictEqual(evalOverdue.suggestion.suggestedAction.toolName, 'get_overdue_tasks');
    pass('34. Overdue task rule surfaces grounded suggestion pointing to get_overdue_tasks.');
  } catch (err) {
    fail('34. Overdue task suggestion failed', err);
  }

  // 35. Interruption guards: DND, active phone call, paused, snoozed
  try {
    const basePrefs = { mode: PROACTIVE_MODES.SMART_SUGGESTIONS };
    const batCtx = { battery: { level: 12, charging: false, verified: true } };

    const dnd = proactive.evaluateWithPolicy({
      now: fixedNow, deviceContext: batCtx, userPreferences: { ...basePrefs, dndActive: true },
    });
    assert.strictEqual(dnd.allowed, false);
    assert.strictEqual(dnd.suppressionReason, 'DND_ACTIVE');

    const call = proactive.evaluateWithPolicy({
      now: fixedNow, deviceContext: batCtx, userPreferences: basePrefs, voiceRuntimeState: { inPhoneCall: true },
    });
    assert.strictEqual(call.allowed, false);
    assert.strictEqual(call.suppressionReason, 'PHONE_CALL_ACTIVE');

    const paused = proactive.evaluateWithPolicy({
      now: fixedNow, deviceContext: batCtx, userPreferences: { ...basePrefs, pausedUntilMs: fixedNow.getTime() + 60000 },
    });
    assert.strictEqual(paused.allowed, false);
    assert.strictEqual(paused.suppressionReason, 'SUGGESTIONS_PAUSED');

    const snoozed = proactive.evaluateWithPolicy({
      now: fixedNow, deviceContext: batCtx, userPreferences: { ...basePrefs, snoozedUntilMs: fixedNow.getTime() + 60000 },
    });
    assert.strictEqual(snoozed.allowed, false);
    assert.strictEqual(snoozed.suppressionReason, 'SUGGESTIONS_SNOOZED');
    pass('35. Interruption guards enforce DND, active phone call, pause, and snooze policies.');
  } catch (err) {
    fail('35. Interruption guards failed', err);
  }

  // 36. STT router never falls back to paid OpenAI on 401 auth errors
  try {
    const { SpeechProviderRouter } = require('../src/providers/speech');
    const router = new SpeechProviderRouter();
    let openaiCalled = false;
    router.groqProvider = {
      configured: true,
      transcribe: async () => { const e = new Error('Invalid key'); e.status = 401; throw e; },
    };
    router.whisperProvider = {
      configured: true,
      transcribe: async () => { openaiCalled = true; return { text: 'bad' }; },
    };
    let caughtStatus = null;
    try {
      await router.transcribe('fake.wav');
    } catch (e) {
      caughtStatus = e.status;
    }
    assert.strictEqual(caughtStatus, 401);
    assert.strictEqual(openaiCalled, false);
    pass('36. STT router blocks automatic paid OpenAI fallback on Groq 401 auth failure.');
  } catch (err) {
    fail('36. STT 401 fallback guard failed', err);
  }

  console.log('\n====================================================================');
  console.log(`Phase 14D Test Results: ${passedTests} passed, ${failedTests} failed.`);
  console.log('====================================================================');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exit(1);
});
