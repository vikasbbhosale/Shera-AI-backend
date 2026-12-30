/**
 * SHERA AI — Phase 14C: Conversational Intelligence Automated Verification Suite
 *
 * Verifies all 32 required test scenarios:
 *   1. new conversation creation
 *   2. same-session follow-up
 *   3. session TTL
 *   4. session expiration
 *   5. clear session
 *   6. last tool context
 *   7. pronoun/reference resolution
 *   8. ambiguous reference
 *   9. clarification request
 *  10. clarification continuation
 *  11. cancellation
 *  12. pending communication continuation
 *  13. unrelated new intent overrides pending task
 *  14. context compaction
 *  15. sensitive data redaction
 *  16. no sensitive data in summary
 *  17. duplicate turn protection
 *  18. duplicate tool execution protection
 *  19. multilingual context
 *  20. mixed-language context
 *  21. response-length control
 *  22. result-grounded response
 *  23. failed tool context
 *  24. stale task cleanup
 *  25. TTS interruption
 *  26. voice state continuity
 *  27. invalid context update
 *  28. malformed AI context
 *  29. session isolation
 *  30. no API key leakage
 *  31. no phone-number leakage
 *  32. no message-body leakage
 */

const assert = require('assert');
const {
  ConversationSessionService,
  conversationSessionService,
} = require('../src/services/conversationSession.service');
const { conversationContextService } = require('../src/services/conversationContext.service');
const { communicationOrchestratorService } = require('../src/services/communicationOrchestrator.service');
const { personalityService } = require('../src/services/personality.service');
const { toolRegistryService } = require('../src/services/toolRegistry.service');
const { toolOrchestratorService } = require('../src/services/toolOrchestrator.service');
const { VoiceRuntimeService, VOICE_RUNTIME_STATES } = require('../src/services/voiceRuntime.service');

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

async function runTestSuite() {
  console.log('================================================================');
  console.log('SHERA AI — Phase 14C: Conversational Intelligence Test Suite');
  console.log('================================================================\n');

  const sessionService = new ConversationSessionService({ ttlMs: 1000, maxTurns: 6, maxChars: 200 });

  // ── TEST 1: New Conversation Creation ──
  try {
    const session = sessionService.getOrCreateSession('conv_test_1', { language: 'en' });
    assert.strictEqual(session.conversationId, 'conv_test_1');
    assert.strictEqual(session.sessionState, 'ACTIVE');
    assert.strictEqual(session.currentLanguage, 'en');
    assert.strictEqual(session.recentTurns.length, 0);
    assert.ok(session.sessionStartedAt > 0);
    pass('1. New conversation creation initializes clean active state.');
  } catch (err) {
    fail('1. New conversation creation failed', err);
  }

  // ── TEST 2: Same-Session Follow-Up ──
  try {
    sessionService.addTurn('conv_test_1', {
      turnId: 't1',
      role: 'user',
      content: "What's my battery level?",
    });
    sessionService.addTurn('conv_test_1', {
      role: 'assistant',
      content: 'Your battery is at 52%.',
    });
    const s = sessionService.getSession('conv_test_1');
    assert.strictEqual(s.recentTurns.length, 2);
    assert.strictEqual(s.recentTurns[0].content, "What's my battery level?");
    assert.strictEqual(s.recentTurns[1].content, 'Your battery is at 52%.');
    pass('2. Same-session follow-up appends turns to sliding window.');
  } catch (err) {
    fail('2. Same-session follow-up failed', err);
  }

  // ── TEST 3: Session TTL ──
  try {
    const s = sessionService.getSession('conv_test_1');
    assert.ok(s);
    assert.ok(sessionService.ttlMs === 1000);
    pass('3. Session TTL is properly configured.');
  } catch (err) {
    fail('3. Session TTL failed', err);
  }

  // ── TEST 4: Session Expiration ──
  try {
    const shortSession = sessionService.getOrCreateSession('conv_expiring', { language: 'en' });
    shortSession.lastActivityAt = Date.now() - 2000; // Force age past 1000ms TTL
    const lookup = sessionService.getSession('conv_expiring');
    assert.strictEqual(lookup, null, 'Expired session must return null');
    pass('4. Session expiration evicts stale session after TTL.');
  } catch (err) {
    fail('4. Session expiration failed', err);
  }

  // ── TEST 5: Clear Session ──
  try {
    sessionService.getOrCreateSession('conv_clear_test');
    sessionService.clearSession('conv_clear_test');
    const lookup = sessionService.getSession('conv_clear_test');
    assert.strictEqual(lookup, null);
    pass('5. Clear session explicitly deletes session data.');
  } catch (err) {
    fail('5. Clear session failed', err);
  }

  // ── TEST 6: Last Tool Context ──
  try {
    const s = sessionService.getOrCreateSession('conv_tool_ctx');
    sessionService.addTurn('conv_tool_ctx', {
      turnId: 't_tool',
      role: 'tool',
      toolCall: { name: 'set_flashlight', callId: 'c1' },
      toolResult: { success: true, details: { enabled: true } },
    });
    assert.strictEqual(s.lastTool, 'set_flashlight');
    assert.strictEqual(s.lastToolResult.success, true);
    assert.strictEqual(s.lastToolResult.enabled, true);
    assert.strictEqual(s.lastMentionedEntity, 'flashlight');
    pass('6. Last tool context normalized and stored in session.');
  } catch (err) {
    fail('6. Last tool context failed', err);
  }

  // ── TEST 7: Pronoun/Reference Resolution ──
  try {
    const s = sessionService.getSession('conv_tool_ctx');
    // User says "Turn it off" after flashlight was turned on
    const res = sessionService.resolveReferences('Turn it off', s);
    assert.strictEqual(res.resolved, true);
    assert.strictEqual(res.type, 'TOOL_CALL');
    assert.strictEqual(res.toolName, 'set_flashlight');
    assert.strictEqual(res.arguments.enabled, false);
    assert.strictEqual(res.targetEntity, 'flashlight');
    pass('7. Pronoun/reference resolution correctly maps "it" to flashlight.');
  } catch (err) {
    fail('7. Pronoun/reference resolution failed', err);
  }

  // ── TEST 8: Ambiguous Reference ──
  try {
    const freshSession = sessionService.getOrCreateSession('conv_ambiguous');
    const res = sessionService.resolveReferences('Turn it off', freshSession);
    assert.strictEqual(res.resolved, false);
    assert.strictEqual(res.needsClarification, true);
    assert.strictEqual(res.reason, 'PRONOUN_WITHOUT_REFERENT');
    pass('8. Ambiguous reference without prior context flags clarification.');
  } catch (err) {
    fail('8. Ambiguous reference failed', err);
  }

  // ── TEST 9: Clarification Request ──
  try {
    const freshSession = sessionService.getOrCreateSession('conv_clarify');
    const ref = sessionService.resolveReferences('Use it', freshSession);
    assert.strictEqual(ref.needsClarification, true);
    pass('9. System identifies when clarification is required.');
  } catch (err) {
    fail('9. Clarification request failed', err);
  }

  // ── TEST 10: Clarification Continuation ──
  try {
    const commSess = communicationOrchestratorService.createSession('conv_clarify_flow', {
      intent: 'CALL_CONTACT',
      contactQuery: 'Rahul',
      state: 'AWAITING_CONTACT_SELECTION',
      contactCandidates: [
        { displayName: 'Rahul Sharma', phoneNumber: '+919876543210' },
        { displayName: 'Rahul Bhiya', phoneNumber: '+919876543211' },
      ],
    });
    const cont = communicationOrchestratorService.handleSessionContinuation(commSess, 'Rahul Bhiya');
    assert.strictEqual(cont.resolved, true);
    assert.strictEqual(commSess.selectedContact.displayName, 'Rahul Bhiya');
    assert.strictEqual(commSess.selectedPhoneNumber, '+919876543211');
    pass('10. Clarification continuation resolves specific contact selection.');
  } catch (err) {
    fail('10. Clarification continuation failed', err);
  }

  // ── TEST 11: Cancellation ──
  try {
    assert.ok(sessionService.isCancellation('cancel'));
    assert.ok(sessionService.isCancellation('stop'));
    assert.ok(sessionService.isCancellation('never mind'));
    assert.ok(sessionService.isCancellation('रद्द करा'));
    assert.ok(sessionService.isCancellation('रोको'));
    assert.ok(sessionService.isCancellation('रहने दो'));
    assert.ok(sessionService.isCancellation('રદ કરો'));
    pass('11. Multilingual cancellation patterns recognized correctly.');
  } catch (err) {
    fail('11. Cancellation failed', err);
  }

  // ── TEST 12: Pending Communication Continuation ──
  try {
    const smsSess = communicationOrchestratorService.createSession('conv_sms_flow', {
      intent: 'SMS_CONTACT',
      contactQuery: 'Rahul',
      selectedPhoneNumber: '+919876543210',
      state: 'AWAITING_MESSAGE',
    });
    // User says "Tell him I will reach at 7"
    const cont = communicationOrchestratorService.handleSessionContinuation(smsSess, 'Tell him I will reach at 7');
    assert.strictEqual(cont.resolved, true);
    assert.strictEqual(smsSess.message, 'I will reach at 7');
    assert.strictEqual(smsSess.state, 'VALIDATING_REQUEST');
    pass('12. Pending communication continuation strips prefixes and captures message.');
  } catch (err) {
    fail('12. Pending communication continuation failed', err);
  }

  // ── TEST 13: Unrelated New Intent Overrides Pending Task ──
  try {
    const pendSess = communicationOrchestratorService.createSession('conv_override_test', {
      intent: 'CALL_CONTACT',
      contactQuery: 'Rahul',
      state: 'AWAITING_CONTACT_SELECTION',
      contactCandidates: [{ displayName: 'Rahul 1' }, { displayName: 'Rahul 2' }],
    });
    // User asks battery level instead of answering contact selection
    const res = await communicationOrchestratorService.processCommunicationRequest({
      query: "What's my battery level?",
      conversationId: 'conv_override_test',
    });
    assert.strictEqual(res.handled, false, 'Unrelated intent must NOT be handled as contact selection');
    const checkSession = communicationOrchestratorService.getSession('conv_override_test');
    assert.strictEqual(checkSession, null, 'Pending session must be evicted for new unrelated intent');
    pass('13. Unrelated new intent overrides and evicts pending task.');
  } catch (err) {
    fail('13. Unrelated intent override failed', err);
  }

  // ── TEST 14: Context Compaction ──
  try {
    const compactService = new ConversationSessionService({ ttlMs: 60000, maxTurns: 4, maxChars: 100 });
    const s = compactService.getOrCreateSession('conv_compact');
    // Add 6 turns to trigger compaction
    for (let i = 1; i <= 6; i++) {
      compactService.addTurn('conv_compact', {
        turnId: `turn_${i}`,
        role: i % 2 === 1 ? 'user' : 'assistant',
        content: `Message turn number ${i} with extra text to exceed character limits`,
      });
    }
    assert.ok(s.recentTurns.length <= 4, 'Turns must be capped at turnsToKeep');
    assert.ok(s.contextSummary.length > 0, 'Older turns must be summarized in contextSummary');
    pass('14. Context compaction compresses older turns while preserving recent window.');
  } catch (err) {
    fail('14. Context compaction failed', err);
  }

  // ── TEST 15: Sensitive Data Redaction ──
  try {
    const raw = 'My password: superSecretKey! and pin is 4321';
    const redacted = sessionService.redactSensitiveData(raw);
    assert.ok(!redacted.includes('superSecretKey!'), 'Password must be redacted');
    assert.ok(!redacted.includes('4321'), 'PIN must be redacted');
    assert.ok(redacted.includes('[REDACTED]'));
    pass('15. Sensitive data redaction strips passwords and PINs.');
  } catch (err) {
    fail('15. Sensitive data redaction failed', err);
  }

  // ── TEST 16: No Sensitive Data in Summary ──
  try {
    const s = sessionService.getOrCreateSession('conv_sec_summary');
    sessionService.addTurn('conv_sec_summary', {
      turnId: 'sec_1',
      role: 'user',
      content: 'Here is my password: secretPassword999',
    });
    // Verify stored turn has redacted content
    const stored = s.recentTurns[0].content;
    assert.ok(!stored.includes('secretPassword999'));
    assert.ok(!s.contextSummary.includes('secretPassword999'));
    pass('16. Sensitive data never enters conversation summary.');
  } catch (err) {
    fail('16. Sensitive summary protection failed', err);
  }

  // ── TEST 17: Duplicate Turn Protection ──
  try {
    const s = sessionService.getOrCreateSession('conv_dup_turn');
    sessionService.addTurn('conv_dup_turn', {
      turnId: 'turn_unique_101',
      role: 'user',
      content: 'Turn on flashlight',
    });
    assert.strictEqual(sessionService.isTurnProcessed('conv_dup_turn', 'turn_unique_101'), true);
    assert.strictEqual(sessionService.isTurnProcessed('conv_dup_turn', 'turn_unknown_999'), false);
    pass('17. Duplicate turn protection tracks and verifies processed turn IDs.');
  } catch (err) {
    fail('17. Duplicate turn protection failed', err);
  }

  // ── TEST 18: Duplicate Tool Execution Protection ──
  try {
    const s = sessionService.getOrCreateSession('conv_dup_call');
    sessionService.addTurn('conv_dup_call', {
      turnId: 't1',
      role: 'tool',
      toolCall: { name: 'set_flashlight', callId: 'call_flashlight_unique_202' },
    });
    assert.strictEqual(sessionService.isCallProcessed('conv_dup_call', 'call_flashlight_unique_202'), true);
    assert.strictEqual(sessionService.isCallProcessed('conv_dup_call', 'call_new_303'), false);
    pass('18. Duplicate tool execution protection tracks call IDs.');
  } catch (err) {
    fail('18. Duplicate tool execution protection failed', err);
  }

  // ── TEST 19: Multilingual Context ──
  try {
    const s = sessionService.getOrCreateSession('conv_multi', { language: 'hi' });
    sessionService.addTurn('conv_multi', {
      turnId: 't_hi_1',
      role: 'user',
      content: 'फ्लैशलाइट चालू करो',
      language: 'hi',
    });
    assert.strictEqual(s.currentLanguage, 'hi');
    const promptCtx = sessionService.buildAiPromptContext('conv_multi');
    assert.ok(promptCtx.includes('Language: hi'));
    pass('19. Multilingual context preserves language preference across turns.');
  } catch (err) {
    fail('19. Multilingual context failed', err);
  }

  // ── TEST 20: Mixed-Language Context (Code-Switching) ──
  try {
    const parsed = communicationOrchestratorService.parseCommunicationIntent(
      'Rahul ko call karo and tell him main 10 minutes late hoon'
    );
    assert.ok(parsed, 'Code-switching sentence must be parsed');
    assert.strictEqual(parsed.intent, 'CALL_CONTACT');
    assert.strictEqual(parsed.contactQuery, 'Rahul');
    pass('20. Mixed-language code-switching extracts intent and recipient cleanly.');
  } catch (err) {
    fail('20. Mixed-language context failed', err);
  }

  // ── TEST 21: Response-Length Control ──
  try {
    const sysPrompt = personalityService.getSystemInstruction();
    assert.ok(sysPrompt.includes('1 to 2 short sentences'));
    assert.ok(sysPrompt.includes('Avoid markdown headings, bullet points, JSON'));
    pass('21. Response-length control enforces 1-2 sentence voice tone.');
  } catch (err) {
    fail('21. Response-length control failed', err);
  }

  // ── TEST 22: Result-Grounded Response ──
  try {
    const s = sessionService.getOrCreateSession('conv_grounded');
    sessionService.addTurn('conv_grounded', {
      turnId: 't_bat',
      role: 'tool',
      toolCall: { name: 'get_battery_status', callId: 'c_bat' },
      toolResult: { success: true, details: { level: 52, isCharging: false } },
    });
    assert.strictEqual(s.lastToolResult.level, 52);
    // User says "tell me again"
    const ref = sessionService.resolveReferences('tell me again', s);
    assert.strictEqual(ref.resolved, true);
    assert.strictEqual(ref.type, 'VERIFIED_CONTEXT_ANSWER');
    assert.strictEqual(ref.lastToolResult.level, 52);
    pass('22. Result-grounded conversation uses verified battery status without guessing.');
  } catch (err) {
    fail('22. Result-grounded response failed', err);
  }

  // ── TEST 23: Failed Tool Context ──
  try {
    const s = sessionService.getOrCreateSession('conv_failed_tool');
    sessionService.addTurn('conv_failed_tool', {
      turnId: 't_fail',
      role: 'tool',
      toolCall: { name: 'get_battery_status', callId: 'c_fail' },
      toolResult: { success: false, errorCode: 'DEVICE_UNAVAILABLE' },
    });
    assert.strictEqual(s.lastToolResult.success, false);
    assert.strictEqual(s.lastToolResult.summary, 'Action failed.');
    pass('23. Failed tool context recorded truthfully as failed.');
  } catch (err) {
    fail('23. Failed tool context failed', err);
  }

  // ── TEST 24: Stale Task Cleanup ──
  try {
    const testSess = sessionService.getOrCreateSession('conv_stale_1');
    testSess.lastActivityAt = Date.now() - 5000; // Past 1s TTL
    sessionService.sweepExpiredSessions();
    assert.strictEqual(sessionService.getSession('conv_stale_1'), null);
    pass('24. Stale task cleanup sweeps expired sessions automatically.');
  } catch (err) {
    fail('24. Stale task cleanup failed', err);
  }

  // ── TEST 25: TTS Interruption ──
  try {
    const voiceRuntime = new VoiceRuntimeService();
    voiceRuntime.transition(VOICE_RUNTIME_STATES.WAKE_DETECTED);
    voiceRuntime.startListening();
    voiceRuntime.stopListening(true);
    voiceRuntime.handleTranscriptionResult('Play greeting');
    voiceRuntime.handleAiResponse({ status: 'COMPLETED' });
    voiceRuntime.handleTtsStarted();
    assert.strictEqual(voiceRuntime.getState(), VOICE_RUNTIME_STATES.SPEAKING);

    // Cancel speech mid-playback
    voiceRuntime.cancel('Interrupted by user');
    assert.strictEqual(voiceRuntime.getState(), VOICE_RUNTIME_STATES.IDLE);
    assert.strictEqual(voiceRuntime.isTtsSpeaking(), false);
    pass('25. TTS interruption halts playback and safely resets runtime to IDLE.');
  } catch (err) {
    fail('25. TTS interruption failed', err);
  }

  // ── TEST 26: Voice State Continuity ──
  try {
    const voiceRuntime = new VoiceRuntimeService();
    assert.strictEqual(voiceRuntime.getState(), VOICE_RUNTIME_STATES.IDLE);
    voiceRuntime.handleWakeWord('Hey Shera');
    assert.strictEqual(voiceRuntime.getState(), VOICE_RUNTIME_STATES.WAKE_DETECTED);
    voiceRuntime.startListening();
    assert.strictEqual(voiceRuntime.getState(), VOICE_RUNTIME_STATES.LISTENING);
    voiceRuntime.stopListening(true);
    assert.strictEqual(voiceRuntime.getState(), VOICE_RUNTIME_STATES.TRANSCRIBING);
    voiceRuntime.handleTranscriptionResult('Check time');
    assert.strictEqual(voiceRuntime.getState(), VOICE_RUNTIME_STATES.THINKING);
    voiceRuntime.handleAiResponse({
      status: 'REQUIRES_DEVICE_EXECUTION',
      toolCall: { toolName: 'get_device_time' },
    });
    assert.strictEqual(voiceRuntime.getState(), VOICE_RUNTIME_STATES.EXECUTING);
    voiceRuntime.handleToolResult({ success: true });
    assert.strictEqual(voiceRuntime.getState(), VOICE_RUNTIME_STATES.SPEAKING);
    voiceRuntime.handleTtsDone();
    assert.strictEqual(voiceRuntime.getState(), VOICE_RUNTIME_STATES.IDLE);
    pass('26. Voice state machine executes end-to-end transitions with continuity.');
  } catch (err) {
    fail('26. Voice state continuity failed', err);
  }

  // ── TEST 27: Invalid Context Update ──
  try {
    // Calling addTurn with null or undefined arguments should not throw
    sessionService.addTurn('conv_invalid', null);
    sessionService.addTurn(null, {});
    const s = sessionService.getSession('conv_invalid');
    assert.ok(s);
    pass('27. Invalid context update handled gracefully without throwing.');
  } catch (err) {
    fail('27. Invalid context update failed', err);
  }

  // ── TEST 28: Malformed AI Context ──
  try {
    const history = conversationContextService.getHistory('non_existent_conv_999');
    assert.ok(Array.isArray(history));
    assert.strictEqual(history.length, 0);
    const diag = sessionService.getDiagnostics('non_existent_conv_999');
    assert.strictEqual(diag.exists, false);
    pass('28. Malformed/missing AI context returns safe empty structure.');
  } catch (err) {
    fail('28. Malformed AI context failed', err);
  }

  // ── TEST 29: Session Isolation ──
  try {
    const sA = sessionService.getOrCreateSession('conv_iso_A', { language: 'en' });
    const sB = sessionService.getOrCreateSession('conv_iso_B', { language: 'hi' });
    sessionService.addTurn('conv_iso_A', {
      turnId: 'tA',
      role: 'user',
      content: 'Turn on flashlight',
      mentionedEntity: 'flashlight',
    });
    sessionService.addTurn('conv_iso_B', {
      turnId: 'tB',
      role: 'user',
      content: 'What is battery?',
      mentionedEntity: 'battery',
    });
    assert.strictEqual(sA.lastMentionedEntity, 'flashlight');
    assert.strictEqual(sB.lastMentionedEntity, 'battery');
    assert.notStrictEqual(sA.recentTurns[0].content, sB.recentTurns[0].content);
    pass('29. Session isolation ensures complete separation between conversations.');
  } catch (err) {
    fail('29. Session isolation failed', err);
  }

  // ── TEST 30: No API Key Leakage ──
  try {
    const promptContext = sessionService.buildAiPromptContext('conv_iso_A');
    const diag = sessionService.getDiagnostics('conv_iso_A');
    const serialized = JSON.stringify(diag) + promptContext;
    assert.ok(!serialized.toLowerCase().includes('apikey'), 'No apiKey in diagnostics');
    assert.ok(!serialized.toLowerCase().includes('sk-'), 'No secret keys in diagnostics');
    assert.ok(!serialized.toLowerCase().includes('elevenlabs'), 'No API secrets in diagnostics');
    pass('30. No API key leakage in context or diagnostics.');
  } catch (err) {
    fail('30. API key leakage protection failed', err);
  }

  // ── TEST 31: No Phone Number Leakage ──
  try {
    const s = sessionService.getOrCreateSession('conv_mask_test');
    sessionService.addTurn('conv_mask_test', {
      turnId: 't_phone',
      role: 'tool',
      toolCall: { name: 'open_dialer', callId: 'c_phone' },
      toolResult: { success: true, details: { phoneNumber: '+919876543210' } },
    });
    assert.ok(s.lastToolResult.summary.includes('******3210'));
    assert.ok(!s.lastToolResult.summary.includes('9876543210'));
    pass('31. Phone numbers strictly masked as ******1234 in session summaries.');
  } catch (err) {
    fail('31. Phone number leakage protection failed', err);
  }

  // ── TEST 32: No Message Body Leakage ──
  try {
    const s = sessionService.getOrCreateSession('conv_msg_leak_test');
    sessionService.addTurn('conv_msg_leak_test', {
      turnId: 't_sms',
      role: 'user',
      content: 'Send otp: 994411 to mom',
    });
    const stored = s.recentTurns[0].content;
    assert.ok(!stored.includes('994411'), 'OTP must not be retained');
    assert.ok(stored.includes('[REDACTED]'));
    pass('32. Sensitive message bodies (OTPs/PINs) redacted from memory.');
  } catch (err) {
    fail('32. Message body leakage protection failed', err);
  }

  console.log('\n================================================================');
  console.log(`Phase 14C Verification Results: ${passedTests} passed, ${failedTests} failed.`);
  console.log('================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runTestSuite().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
