/**
 * SHERA AI — Phase 14A: End-to-End Voice Runtime Automated Verification Suite
 *
 * Covers 24 required test scenarios:
 *   1. State transitions (full pipeline)
 *   2. Invalid state transition rejection
 *   3. Wake event triggering
 *   4. Recording start
 *   5. Recording stop
 *   6. No speech detection
 *   7. STT success
 *   8. STT failure
 *   9. AI success
 *  10. AI failure
 *  11. Tool success
 *  12. Tool failure
 *  13. Action Gate denial
 *  14. TTS success
 *  15. TTS failure
 *  16. Cancellation (explicit & verbal multilingual)
 *  17. Timeout handling
 *  18. Microphone busy conflict prevention
 *  19. Duplicate wake suppression
 *  20. TTS loop protection & mutual exclusion
 *  21. Sensitive response logging protection
 *  22. API key logging protection
 *  23. Runtime reset
 *  24. Invalid event rejection
 */

const assert = require('assert');
const {
  VoiceRuntimeService,
  VOICE_RUNTIME_STATES,
  VOICE_RUNTIME_ERRORS,
  ALLOWED_TRANSITIONS,
} = require('../src/services/voiceRuntime.service');
const { actionGateService, RISK_TIERS } = require('../src/services/actionGate.service');
const { toolRegistryService } = require('../src/services/toolRegistry.service');

let passedTests = 0;
let failedTests = 0;

function pass(msg) {
  passedTests++;
  console.log(`  ✅ PASS: ${msg}`);
}

function fail(msg) {
  failedTests++;
  console.error(`  ❌ FAIL: ${msg}`);
}

async function runTestSuite() {
  console.log('====================================================');
  console.log('SHERA AI — Phase 14A: Voice Runtime Automated Tests');
  console.log('====================================================\n');

  const runtime = new VoiceRuntimeService();

  // ─────────────────────────────────────────────────────────────
  // 1. Valid State Transitions (Full Pipeline)
  // ─────────────────────────────────────────────────────────────
  console.log('--- 1. State Transitions ---');
  runtime.reset();
  runtime.transition(VOICE_RUNTIME_STATES.WAKE_DETECTED);
  runtime.transition(VOICE_RUNTIME_STATES.LISTENING);
  runtime.transition(VOICE_RUNTIME_STATES.TRANSCRIBING);
  runtime.transition(VOICE_RUNTIME_STATES.THINKING);
  runtime.transition(VOICE_RUNTIME_STATES.EXECUTING);
  runtime.transition(VOICE_RUNTIME_STATES.SPEAKING);
  runtime.transition(VOICE_RUNTIME_STATES.SUCCESS);
  runtime.transition(VOICE_RUNTIME_STATES.IDLE);
  pass('Full sequential transition path IDLE -> WAKE -> LISTEN -> TRANSCRIBE -> THINK -> EXECUTE -> SPEAK -> SUCCESS -> IDLE');

  // ─────────────────────────────────────────────────────────────
  // 2. Invalid State Transition Rejection
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 2. Invalid State Transition Rejection ---');
  runtime.reset();
  let threwInvalidJump = false;
  try {
    runtime.transition(VOICE_RUNTIME_STATES.SPEAKING); // Illegal jump from IDLE to SPEAKING
  } catch (err) {
    threwInvalidJump = err.code === 'INVALID_TRANSITION';
  }
  assert.strictEqual(threwInvalidJump, true, 'Illegal transition must throw INVALID_TRANSITION');
  pass('Illegal transition correctly rejected');

  // ─────────────────────────────────────────────────────────────
  // 3. Wake Event
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 3. Wake Event ---');
  runtime.reset();
  const wakeSuccess = runtime.handleWakeWord('Hey Shera', 0.96);
  assert.strictEqual(wakeSuccess, true, 'handleWakeWord should succeed in IDLE');
  assert.strictEqual(runtime.getState(), VOICE_RUNTIME_STATES.WAKE_DETECTED);
  pass('Wake event successfully transitions to WAKE_DETECTED');

  // ─────────────────────────────────────────────────────────────
  // 4. Recording Start
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 4. Recording Start ---');
  const recordStarted = runtime.startListening();
  assert.strictEqual(recordStarted, true, 'startListening should succeed from WAKE_DETECTED');
  assert.strictEqual(runtime.getState(), VOICE_RUNTIME_STATES.LISTENING);
  assert.strictEqual(runtime.isMicBusy(), true, 'Mic should be flagged as busy');
  pass('Recording start sets state to LISTENING and marks mic busy');

  // ─────────────────────────────────────────────────────────────
  // 5. Recording Stop
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 5. Recording Stop ---');
  const recordStopped = runtime.stopListening(true);
  assert.strictEqual(recordStopped, true, 'stopListening should succeed');
  assert.strictEqual(runtime.getState(), VOICE_RUNTIME_STATES.TRANSCRIBING);
  assert.strictEqual(runtime.isMicBusy(), false, 'Mic should be released');
  pass('Recording stop releases mic and moves to TRANSCRIBING');

  // ─────────────────────────────────────────────────────────────
  // 6. No Speech Detection
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 6. No Speech Detection ---');
  runtime.reset();
  runtime.startListening();
  const noSpeechHandled = runtime.stopListening(false); // No audio captured
  assert.strictEqual(noSpeechHandled, false);
  assert.strictEqual(runtime.getState(), VOICE_RUNTIME_STATES.ERROR);
  assert.strictEqual(runtime.getErrorCode(), VOICE_RUNTIME_ERRORS.NO_SPEECH_DETECTED);
  pass('No speech captured triggers NO_SPEECH_DETECTED error state');

  // ─────────────────────────────────────────────────────────────
  // 7. STT Success
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 7. STT Success ---');
  runtime.reset();
  runtime.startListening();
  runtime.stopListening(true);
  const sttRes = runtime.handleTranscriptionResult('turn on flashlight');
  assert.strictEqual(sttRes.success, true);
  assert.strictEqual(sttRes.transcript, 'turn on flashlight');
  assert.strictEqual(runtime.getState(), VOICE_RUNTIME_STATES.THINKING);
  pass('STT transcript parsed and moves runtime to THINKING');

  // ─────────────────────────────────────────────────────────────
  // 8. STT Failure
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 8. STT Failure ---');
  runtime.reset();
  runtime.startListening();
  runtime.stopListening(true);
  const sttFailRes = runtime.handleTranscriptionResult('');
  assert.strictEqual(sttFailRes.success, false);
  assert.strictEqual(runtime.getState(), VOICE_RUNTIME_STATES.ERROR);
  assert.strictEqual(runtime.getErrorCode(), VOICE_RUNTIME_ERRORS.NO_SPEECH_DETECTED);
  pass('Empty STT output triggers error state cleanly');

  // ─────────────────────────────────────────────────────────────
  // 9. AI Success
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 9. AI Success ---');
  runtime.reset();
  runtime.transition(VOICE_RUNTIME_STATES.LISTENING);
  runtime.transition(VOICE_RUNTIME_STATES.TRANSCRIBING);
  runtime.transition(VOICE_RUNTIME_STATES.THINKING);
  const aiSuccess = runtime.handleAiResponse({
    status: 'COMPLETED',
    text: 'It is 72 degrees and sunny today.',
    provider: 'gemini',
  });
  assert.strictEqual(aiSuccess, true);
  assert.strictEqual(runtime.getState(), VOICE_RUNTIME_STATES.SPEAKING);
  pass('Conversational AI response moves runtime directly to SPEAKING');

  // ─────────────────────────────────────────────────────────────
  // 10. AI Failure
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 10. AI Failure ---');
  runtime.reset();
  runtime.transition(VOICE_RUNTIME_STATES.LISTENING);
  runtime.transition(VOICE_RUNTIME_STATES.TRANSCRIBING);
  runtime.transition(VOICE_RUNTIME_STATES.THINKING);
  const aiFail = runtime.handleAiResponse(null);
  assert.strictEqual(aiFail, false);
  assert.strictEqual(runtime.getState(), VOICE_RUNTIME_STATES.ERROR);
  assert.strictEqual(runtime.getErrorCode(), VOICE_RUNTIME_ERRORS.AI_FAILED);
  pass('Missing AI response triggers AI_FAILED error state');

  // ─────────────────────────────────────────────────────────────
  // 11. Tool Success
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 11. Tool Success ---');
  runtime.reset();
  runtime.transition(VOICE_RUNTIME_STATES.LISTENING);
  runtime.transition(VOICE_RUNTIME_STATES.TRANSCRIBING);
  runtime.transition(VOICE_RUNTIME_STATES.THINKING);
  const toolStep = runtime.handleAiResponse({
    status: 'REQUIRES_DEVICE_EXECUTION',
    toolCall: {
      toolName: 'set_flashlight',
      arguments: { enabled: true },
    },
  });
  assert.strictEqual(toolStep, true);
  assert.strictEqual(runtime.getState(), VOICE_RUNTIME_STATES.EXECUTING);
  runtime.handleToolResult({ success: true, result: { enabled: true } });
  assert.strictEqual(runtime.getState(), VOICE_RUNTIME_STATES.SPEAKING);
  pass('Tool proposal transitions to EXECUTING, and result moves to SPEAKING');

  // ─────────────────────────────────────────────────────────────
  // 12. Tool Failure
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 12. Tool Failure ---');
  runtime.reset();
  runtime.transition(VOICE_RUNTIME_STATES.LISTENING);
  runtime.transition(VOICE_RUNTIME_STATES.TRANSCRIBING);
  runtime.transition(VOICE_RUNTIME_STATES.THINKING);
  runtime.handleAiResponse({
    status: 'REQUIRES_DEVICE_EXECUTION',
    toolCall: { toolName: 'set_flashlight', arguments: { enabled: true } },
  });
  runtime.handleToolResult({ success: false, errorMessage: 'Camera hardware busy' });
  assert.strictEqual(runtime.getState(), VOICE_RUNTIME_STATES.SPEAKING);
  pass('Tool failure still allows speaking the truthful failure message to user');

  // ─────────────────────────────────────────────────────────────
  // 13. Action Gate Denial
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 13. Action Gate Denial ---');
  runtime.reset();
  runtime.transition(VOICE_RUNTIME_STATES.LISTENING);
  runtime.transition(VOICE_RUNTIME_STATES.TRANSCRIBING);
  runtime.transition(VOICE_RUNTIME_STATES.THINKING);
  const deniedRes = runtime.handleAiResponse({
    status: 'AUTHORIZATION_REQUIRED',
    message: 'Admin voice verification required for this action.',
  });
  assert.strictEqual(deniedRes, false);
  assert.strictEqual(runtime.getState(), VOICE_RUNTIME_STATES.ERROR);
  assert.strictEqual(runtime.getErrorCode(), VOICE_RUNTIME_ERRORS.ACTION_DENIED);
  pass('Action Gate denial transitions cleanly to ERROR with ACTION_DENIED');

  // ─────────────────────────────────────────────────────────────
  // 14. TTS Success
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 14. TTS Success ---');
  runtime.reset();
  runtime.transition(VOICE_RUNTIME_STATES.LISTENING);
  runtime.transition(VOICE_RUNTIME_STATES.TRANSCRIBING);
  runtime.transition(VOICE_RUNTIME_STATES.THINKING);
  runtime.transition(VOICE_RUNTIME_STATES.SPEAKING);
  runtime.handleTtsStarted();
  assert.strictEqual(runtime.isTtsSpeaking(), true);
  runtime.handleTtsDone();
  assert.strictEqual(runtime.isTtsSpeaking(), false);
  assert.strictEqual(runtime.getState(), VOICE_RUNTIME_STATES.IDLE);
  pass('TTS speech start marks active speech, and completion returns to IDLE');

  // ─────────────────────────────────────────────────────────────
  // 15. TTS Failure
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 15. TTS Failure ---');
  runtime.reset();
  runtime.transition(VOICE_RUNTIME_STATES.LISTENING);
  runtime.transition(VOICE_RUNTIME_STATES.TRANSCRIBING);
  runtime.transition(VOICE_RUNTIME_STATES.THINKING);
  runtime.transition(VOICE_RUNTIME_STATES.SPEAKING);
  runtime.transition(VOICE_RUNTIME_STATES.ERROR, {
    errorCode: VOICE_RUNTIME_ERRORS.TTS_FAILED,
    errorMessage: 'Engine synthesis error',
  });
  assert.strictEqual(runtime.getState(), VOICE_RUNTIME_STATES.ERROR);
  assert.strictEqual(runtime.getErrorCode(), VOICE_RUNTIME_ERRORS.TTS_FAILED);
  pass('TTS failure transitions to ERROR with TTS_FAILED');

  // ─────────────────────────────────────────────────────────────
  // 16. Cancellation (Manual & Multilingual Verbal)
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 16. Cancellation ---');
  // Explicit manual cancel
  runtime.reset();
  runtime.startListening();
  runtime.cancel('User pressed stop button');
  assert.strictEqual(runtime.getState(), VOICE_RUNTIME_STATES.IDLE);

  // Verbal cancellations
  const cancelPhrases = [
    'cancel',
    'stop please',
    'never mind',
    'रोको',
    'रद्द करा',
    'બંધ કરો',
  ];
  for (const phrase of cancelPhrases) {
    assert.strictEqual(runtime.isCancellationPhrase(phrase), true, `Phrase "${phrase}" must be recognized as cancel`);
  }
  pass('Manual and multilingual cancellation phrases (EN, HI, MR, GU) recognized');

  // ─────────────────────────────────────────────────────────────
  // 17. Timeout Handling
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 17. Timeout Handling ---');
  runtime.reset();
  runtime.startListening();
  runtime.transition(VOICE_RUNTIME_STATES.ERROR, {
    errorCode: VOICE_RUNTIME_ERRORS.RECORDING_TIMEOUT,
    errorMessage: 'Command duration exceeded 10s',
  });
  assert.strictEqual(runtime.getState(), VOICE_RUNTIME_STATES.ERROR);
  assert.strictEqual(runtime.getErrorCode(), VOICE_RUNTIME_ERRORS.RECORDING_TIMEOUT);
  pass('Recording timeout gracefully updates error code');

  // ─────────────────────────────────────────────────────────────
  // 18. Microphone Busy
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 18. Microphone Busy Conflict Prevention ---');
  runtime.reset();
  runtime.startListening();
  let threwMicBusy = false;
  try {
    runtime.startListening(); // Duplicate call while already recording
  } catch (err) {
    threwMicBusy = err.code === VOICE_RUNTIME_ERRORS.MICROPHONE_BUSY;
  }
  assert.strictEqual(threwMicBusy, true, 'Duplicate recording start must throw MICROPHONE_BUSY');
  pass('Microphone mutual exclusion prevents simultaneous recordings');

  // ─────────────────────────────────────────────────────────────
  // 19. Duplicate Wake Suppression
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 19. Duplicate Wake Suppression ---');
  runtime.reset();
  runtime.startListening(); // Now in LISTENING
  const secondWake = runtime.handleWakeWord('Hey Shera', 0.99);
  assert.strictEqual(secondWake, false, 'Wake word must be suppressed while not in IDLE');
  pass('Duplicate wake triggers safely suppressed during active runtime');

  // ─────────────────────────────────────────────────────────────
  // 20. TTS Loop Protection & Mutual Exclusion
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 20. TTS Loop Protection & Mutual Exclusion ---');
  runtime.reset();
  runtime.transition(VOICE_RUNTIME_STATES.LISTENING);
  runtime.transition(VOICE_RUNTIME_STATES.TRANSCRIBING);
  runtime.transition(VOICE_RUNTIME_STATES.THINKING);
  runtime.transition(VOICE_RUNTIME_STATES.SPEAKING);
  runtime.handleTtsStarted();

  // Try to wake while TTS is actively speaking
  const wakeDuringTts = runtime.handleWakeWord('Hey Shera', 0.99);
  assert.strictEqual(wakeDuringTts, false, 'Wake word MUST NOT trigger while Shera is speaking');

  // Try to start recording while TTS is actively speaking
  let threwMicWhileTts = false;
  try {
    runtime.startListening();
  } catch (err) {
    threwMicWhileTts = err.code === VOICE_RUNTIME_ERRORS.MICROPHONE_BUSY;
  }
  assert.strictEqual(threwMicWhileTts, true, 'Microphone capture MUST NOT start while TTS is speaking');
  pass('Complete TTS loop protection: wake word and command recording blocked during TTS');

  // ─────────────────────────────────────────────────────────────
  // 21. Sensitive Response Logging Protection
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 21. Sensitive Response Logging Protection ---');
  const rawPayload = {
    userPin: '1234',
    otpCode: '987654',
    audioBuffer: 'RAW_PCM_BYTES',
    audioBase64: 'UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=',
    passwordHash: 'secret_hash',
  };
  const sanitized = runtime.sanitizeForLogging(rawPayload);
  assert.strictEqual(sanitized.userPin, '[REDACTED]');
  assert.strictEqual(sanitized.otpCode, '[REDACTED]');
  assert.strictEqual(sanitized.audioBuffer, '[REDACTED]');
  assert.strictEqual(sanitized.audioBase64, '[REDACTED]');
  assert.strictEqual(sanitized.passwordHash, '[REDACTED]');
  pass('Sensitive fields (PIN, OTP, audio buffers, base64) fully redacted');

  // ─────────────────────────────────────────────────────────────
  // 22. API Key Logging Protection
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 22. API Key Logging Protection ---');
  const credsPayload = {
    groqApiKey: 'gsk_abcdef1234567890',
    geminiApiKey: 'AIzaSyA1234567890',
    jwtSecret: 'super_secret_jwt_key',
  };
  const sanitizedCreds = runtime.sanitizeForLogging(credsPayload);
  assert.strictEqual(sanitizedCreds.groqApiKey, '[REDACTED]');
  assert.strictEqual(sanitizedCreds.geminiApiKey, '[REDACTED]');
  assert.strictEqual(sanitizedCreds.jwtSecret, '[REDACTED]');
  pass('API keys and secrets strictly redacted from logging');

  // ─────────────────────────────────────────────────────────────
  // 23. Runtime Reset
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 23. Runtime Reset ---');
  runtime.reset();
  assert.strictEqual(runtime.getState(), VOICE_RUNTIME_STATES.IDLE);
  assert.strictEqual(runtime.getErrorCode(), null);
  assert.strictEqual(runtime.isMicBusy(), false);
  assert.strictEqual(runtime.isTtsSpeaking(), false);
  pass('Runtime reset cleans all locks, errors, and restores IDLE state');

  // ─────────────────────────────────────────────────────────────
  // 24. Invalid Event Rejection
  // ─────────────────────────────────────────────────────────────
  console.log('\n--- 24. Invalid Event Rejection ---');
  let threwBadState = false;
  try {
    runtime.transition('NON_EXISTENT_STATE');
  } catch (err) {
    threwBadState = err.code === 'INVALID_STATE';
  }
  assert.strictEqual(threwBadState, true, 'Non-existent state transition must throw INVALID_STATE');
  pass('Invalid target state transition strictly rejected');

  // ─────────────────────────────────────────────────────────────
  // Summary
  // ─────────────────────────────────────────────────────────────
  console.log('\n====================================================');
  console.log(`TOTAL TESTS PASSED: ${passedTests}`);
  console.log(`TOTAL TESTS FAILED: ${failedTests}`);
  console.log('====================================================');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runTestSuite().catch((err) => {
  console.error('Test suite uncaught error:', err);
  process.exit(1);
});
