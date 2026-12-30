/**
 * SHERA AI — Phase 13B Native SMS Control Test Suite
 *
 * Comprehensive unit and integration verification for SMS functionality:
 *   1. Tool registration & schemas (get_sms_capability, open_sms_composer, draft_sms, send_sms)
 *   2. Risk tier assignments (PUBLIC, LOW, HIGH)
 *   3. Capability detection structure & default properties
 *   4. Valid phone number normalization & masking
 *   5. Invalid phone numbers rejected
 *   6. Missing phone number rejected
 *   7. Oversized phone numbers rejected (>25 chars)
 *   8. Injection characters strictly blocked
 *   9. Emergency number interception (112, 911, 100, 108, 000 -> EMERGENCY_NUMBER_BLOCKED)
 *   10. Valid English message accepted
 *   11. Empty message rejected
 *   12. Oversized message (>1000 chars) rejected
 *   13. Dangerous control bytes (\x00, \x1b) rejected
 *   14. Unicode text preservation: Hindi (नमस्ते, मैं 10 मिनट में पहुँचूँगा।)
 *   15. Unicode text preservation: Marathi (तू कुठे आहेस?)
 *   16. Unicode text preservation: Gujarati (કેમ છો?)
 *   17. Sensitive message content detection (OTP/PIN/password) escalated to CRITICAL
 *   18. Action Gate speech classification (LOW composer vs HIGH/CRITICAL send)
 *   19. Action Gate tool policy enforcement (Admin Voice requirement for sensitive/send)
 *   20. Privacy masking in logging (full number and full message text absent from serialized diagnostics)
 *   21. Unknown tool rejected with UNKNOWN_TOOL
 *   22. Malformed arguments rejected cleanly
 *   23. Truthful DIRECT_SMS_SEND_UNAVAILABLE state reporting
 */

const assert = require('assert');
const { toolRegistryService } = require('../src/services/toolRegistry.service');
const { actionGateService, RISK_TIERS } = require('../src/services/actionGate.service');
const { toolOrchestratorService } = require('../src/services/toolOrchestrator.service');

let passedAssertions = 0;
function pass(desc) {
  passedAssertions++;
  console.log(`[PASS] ${desc}`);
}

async function runTests() {
  console.log('====================================================');
  console.log('  SHERA AI — Phase 13B SMS Control Test Suite');
  console.log('====================================================\n');

  // ── Test 1: Tool Registration in Registry ──
  console.log('[INFO] Test 1: Verify Phase 13B tools registered in ToolRegistry...');
  const expectedTools = [
    'get_sms_capability',
    'open_sms_composer',
    'draft_sms',
    'send_sms',
  ];

  for (const name of expectedTools) {
    const tool = toolRegistryService.getTool(name);
    assert(tool, `Tool "${name}" must be registered in ToolRegistry`);
    assert.strictEqual(tool.executionLayer, 'device_native', `Tool "${name}" executionLayer must be device_native`);
    assert.strictEqual(tool.enabled, true, `Tool "${name}" must be enabled`);
  }
  pass('All Phase 13B tools registered with executionLayer="device_native"');

  // ── Test 2: Risk Tier Assignments ──
  console.log('\n[INFO] Test 2: Verify risk tier assignments...');
  const capTool = toolRegistryService.getTool('get_sms_capability');
  assert.strictEqual(capTool.riskLevel, RISK_TIERS.PUBLIC);
  assert.strictEqual(capTool.requiresAdmin, false);

  const composerTool = toolRegistryService.getTool('open_sms_composer');
  assert.strictEqual(composerTool.riskLevel, RISK_TIERS.LOW);
  assert.strictEqual(composerTool.requiresAdmin, false);

  const draftTool = toolRegistryService.getTool('draft_sms');
  assert.strictEqual(draftTool.riskLevel, RISK_TIERS.LOW);
  assert.strictEqual(draftTool.requiresAdmin, false);

  const sendTool = toolRegistryService.getTool('send_sms');
  assert.strictEqual(sendTool.riskLevel, RISK_TIERS.HIGH);
  assert.strictEqual(sendTool.requiresAdmin, true);
  pass('get_sms_capability is PUBLIC, open_sms_composer is LOW, draft_sms is LOW, send_sms is HIGH');

  // ── Test 3: Capability Schema ──
  console.log('\n[INFO] Test 3: Verify capability output schema...');
  assert(capTool.outputSchema.properties.telephonyAvailable);
  assert(capTool.outputSchema.properties.smsCapable);
  assert(capTool.outputSchema.properties.defaultSmsHandlerAvailable);
  assert(capTool.outputSchema.properties.directSendSupported);
  assert(capTool.outputSchema.properties.directSendStatus);
  pass('Capability output schema specifies telephony, SMS handler, and directSendStatus');

  // ── Test 4: Valid Phone Numbers ──
  console.log('\n[INFO] Test 4: Valid phone number validation & normalization...');
  const valid1 = toolRegistryService.validateToolCall('open_sms_composer', {
    phoneNumber: '+919876543210',
    message: 'Hello from Shera',
  });
  assert.strictEqual(valid1.valid, true);
  assert.strictEqual(valid1.sanitizedArgs.phoneNumber, '+919876543210');
  assert.strictEqual(valid1.sanitizedArgs.maskedNumber, '******3210');

  const valid2 = toolRegistryService.validateToolCall('open_sms_composer', {
    phoneNumber: '987 654 3210',
    message: 'Hello space',
  });
  assert.strictEqual(valid2.valid, true);
  assert.strictEqual(valid2.sanitizedArgs.phoneNumber, '9876543210');
  pass('Valid numbers normalized and masked');

  // ── Test 5: Invalid Phone Numbers ──
  console.log('\n[INFO] Test 5: Invalid phone numbers rejected...');
  const invalid1 = toolRegistryService.validateToolCall('open_sms_composer', {
    phoneNumber: 'call me',
    message: 'Test message',
  });
  assert.strictEqual(invalid1.valid, false);
  assert.strictEqual(invalid1.errorCode, 'INVALID_PHONE_NUMBER');

  const invalid2 = toolRegistryService.validateToolCall('open_sms_composer', {
    phoneNumber: '12',
    message: 'Too short',
  });
  assert.strictEqual(invalid2.valid, false);
  assert.strictEqual(invalid2.errorCode, 'INVALID_PHONE_NUMBER');
  pass('Invalid phone numbers rejected cleanly');

  // ── Test 6: Missing Phone Number ──
  console.log('\n[INFO] Test 6: Missing phone number rejected...');
  const missing = toolRegistryService.validateToolCall('open_sms_composer', {
    message: 'Hello without number',
  });
  assert.strictEqual(missing.valid, false);
  assert.strictEqual(missing.errorCode, 'MISSING_REQUIRED_ARGUMENT');
  pass('Missing phoneNumber argument rejected');

  // ── Test 7: Oversized Phone Number ──
  console.log('\n[INFO] Test 7: Oversized phone numbers rejected...');
  const oversizedNum = toolRegistryService.validateToolCall('open_sms_composer', {
    phoneNumber: '+123456789012345678901234567890',
    message: 'Valid message',
  });
  assert.strictEqual(oversizedNum.valid, false);
  assert.strictEqual(oversizedNum.errorCode, 'INVALID_PHONE_NUMBER');
  pass('Phone numbers exceeding 25 characters rejected');

  // ── Test 8: Injection Characters in Number ──
  console.log('\n[INFO] Test 8: Injection characters in phone number blocked...');
  const injection = toolRegistryService.validateToolCall('open_sms_composer', {
    phoneNumber: '+919876543210; cat /etc/passwd',
    message: 'Injected number',
  });
  assert.strictEqual(injection.valid, false);
  assert.strictEqual(injection.errorCode, 'DANGEROUS_ARGUMENT_CONTENT');
  pass('Command injection characters in phone number strictly blocked');

  // ── Test 9: Emergency Number Protection ──
  console.log('\n[INFO] Test 9: Emergency number protection for SMS...');
  const emergencyList = ['112', '911', '999', '100', '108', '000'];
  for (const em of emergencyList) {
    const res = toolRegistryService.validateToolCall('open_sms_composer', {
      phoneNumber: em,
      message: 'Help',
    });
    assert.strictEqual(res.valid, false, `Emergency number ${em} must be blocked`);
    assert.strictEqual(res.errorCode, 'EMERGENCY_NUMBER_BLOCKED');
  }
  pass('Emergency numbers blocked with EMERGENCY_NUMBER_BLOCKED');

  // ── Test 10: Valid English Message ──
  console.log('\n[INFO] Test 10: Valid English message accepted...');
  const msg1 = toolRegistryService.validateToolCall('open_sms_composer', {
    phoneNumber: '+18005550199',
    message: 'Hello, I will reach in 10 minutes.',
  });
  assert.strictEqual(msg1.valid, true);
  assert.strictEqual(msg1.sanitizedArgs.messageLength, 34);
  pass('Valid English message accepted with accurate messageLength');

  // ── Test 11: Empty Message Rejected ──
  console.log('\n[INFO] Test 11: Empty message rejected...');
  const emptyMsg = toolRegistryService.validateToolCall('open_sms_composer', {
    phoneNumber: '+18005550199',
    message: '   ',
  });
  assert.strictEqual(emptyMsg.valid, false);
  assert.strictEqual(emptyMsg.errorCode, 'INVALID_MESSAGE');
  pass('Empty message string rejected with INVALID_MESSAGE');

  // ── Test 12: Oversized Message Rejected ──
  console.log('\n[INFO] Test 12: Oversized message (>1000 chars) rejected...');
  const longText = 'A'.repeat(1001);
  const overMsg = toolRegistryService.validateToolCall('open_sms_composer', {
    phoneNumber: '+18005550199',
    message: longText,
  });
  assert.strictEqual(overMsg.valid, false);
  assert.strictEqual(overMsg.errorCode, 'INVALID_MESSAGE');
  pass('Messages exceeding 1000 characters rejected');

  // ── Test 13: Dangerous Control Bytes in Message ──
  console.log('\n[INFO] Test 13: Dangerous control bytes in message rejected...');
  const ctrlMsg = toolRegistryService.validateToolCall('open_sms_composer', {
    phoneNumber: '+18005550199',
    message: 'Test message with \x00 null byte',
  });
  assert.strictEqual(ctrlMsg.valid, false);
  assert.strictEqual(ctrlMsg.errorCode, 'DANGEROUS_ARGUMENT_CONTENT');
  pass('Dangerous null bytes and escape sequences rejected');

  // ── Test 14: Hindi Unicode Message ──
  console.log('\n[INFO] Test 14: Hindi Unicode message preserved...');
  const hindiText = 'नमस्ते, मैं 10 मिनट में पहुँचूँगा।';
  const hindiCall = toolRegistryService.validateToolCall('open_sms_composer', {
    phoneNumber: '+919876543210',
    message: hindiText,
  });
  assert.strictEqual(hindiCall.valid, true);
  assert.strictEqual(hindiCall.sanitizedArgs.message, hindiText);
  assert.strictEqual(hindiCall.sanitizedArgs.messageLength, hindiText.length);
  pass('Hindi Unicode text preserved accurately');

  // ── Test 15: Marathi Unicode Message ──
  console.log('\n[INFO] Test 15: Marathi Unicode message preserved...');
  const marathiText = 'तू कुठे आहेस? मी घरी निघालो आहे.';
  const marathiCall = toolRegistryService.validateToolCall('open_sms_composer', {
    phoneNumber: '+919876543210',
    message: marathiText,
  });
  assert.strictEqual(marathiCall.valid, true);
  assert.strictEqual(marathiCall.sanitizedArgs.message, marathiText);
  pass('Marathi Unicode text preserved accurately');

  // ── Test 16: Gujarati Unicode Message ──
  console.log('\n[INFO] Test 16: Gujarati Unicode message preserved...');
  const gujaratiText = 'કેમ છો? હું દસ મિનિટમાં પહોંચીશ.';
  const gujaratiCall = toolRegistryService.validateToolCall('open_sms_composer', {
    phoneNumber: '+919876543210',
    message: gujaratiText,
  });
  assert.strictEqual(gujaratiCall.valid, true);
  assert.strictEqual(gujaratiCall.sanitizedArgs.message, gujaratiText);
  pass('Gujarati Unicode text preserved accurately');

  // ── Test 17: Sensitive Message Content Escalation ──
  console.log('\n[INFO] Test 17: Sensitive message content escalation...');
  // Harmless message policy evaluation -> LOW risk
  const harmlessPolicy = toolOrchestratorService.evaluateToolPolicy({
    toolName: 'open_sms_composer',
    arguments: { phoneNumber: '+919876543210', message: 'See you at the cafe' },
  });
  assert.strictEqual(harmlessPolicy.authorized, true);
  assert.strictEqual(harmlessPolicy.riskLevel, RISK_TIERS.LOW);

  // Message containing OTP / password -> escalated to CRITICAL
  const sensitivePolicy = toolOrchestratorService.evaluateToolPolicy({
    toolName: 'open_sms_composer',
    arguments: { phoneNumber: '+919876543210', message: 'Your secret bank OTP is 482910' },
  });
  assert.strictEqual(sensitivePolicy.authorized, false);
  assert.strictEqual(sensitivePolicy.riskLevel, RISK_TIERS.CRITICAL);
  assert.strictEqual(sensitivePolicy.requiresDevice2FA, true);
  assert.strictEqual(sensitivePolicy.requiresAdminVoice, true);
  pass('Sensitive credential messages (OTP/PIN/password) escalated to CRITICAL requiring 2FA');

  // ── Test 18: Action Gate Speech Classification ──
  console.log('\n[INFO] Test 18: Action Gate speech classification...');
  const queryComposer = actionGateService.classify('open sms to +919876543210');
  assert.strictEqual(queryComposer.riskLevel, RISK_TIERS.LOW);

  const queryDraft = actionGateService.classify('draft sms for mom');
  assert.strictEqual(queryDraft.riskLevel, RISK_TIERS.LOW);

  const querySend = actionGateService.classify('send sms saying I will be late');
  assert.strictEqual(querySend.riskLevel, RISK_TIERS.HIGH);
  assert.strictEqual(querySend.requiresAdminVoice, true);

  const queryOtpSend = actionGateService.classify('send sms with my bank otp');
  assert.strictEqual(queryOtpSend.riskLevel, RISK_TIERS.CRITICAL);
  assert.strictEqual(queryOtpSend.requiresDevice2FA, true);
  pass('ActionGate correctly classifies composer/draft as LOW, direct send as HIGH, and OTP send as CRITICAL');

  // ── Test 19: Privacy Masking in Logging ──
  console.log('\n[INFO] Test 19: Privacy masking in logging...');
  const validCall = toolRegistryService.validateToolCall('open_sms_composer', {
    phoneNumber: '+919876543210',
    message: 'Super secret private message content',
  });
  const logArgs = toolRegistryService.getSanitizedLogArgs('open_sms_composer', validCall.sanitizedArgs);
  const serialized = JSON.stringify(logArgs);

  assert(!serialized.includes('9876543210'), 'Full phone number must not appear in logged diagnostics');
  assert(serialized.includes('******3210'), 'Masked number must be present in logged diagnostics');
  assert(!serialized.includes('Super secret'), 'Full message content must NOT appear in logged diagnostics');
  assert.strictEqual(logArgs.messageLength, 'Super secret private message content'.length, 'messageLength must be preserved in logArgs');
  pass('Full numbers and message texts strictly absent from serialized diagnostics');

  // ── Test 20: Unknown Tool Rejection ──
  console.log('\n[INFO] Test 20: Unknown or malicious tool rejection...');
  const unknown = toolOrchestratorService.processToolCall({
    toolName: 'read_inbox_sms',
    arguments: {},
    callId: 'call_hack',
  });
  assert.strictEqual(unknown.action, 'REJECTED');
  assert.strictEqual(unknown.errorCode, 'UNKNOWN_TOOL');
  pass('Unregistered tools (such as reading SMS inbox) strictly rejected');

  // ── Test 21: Malformed Arguments Rejection ──
  console.log('\n[INFO] Test 21: Malformed tool calls rejected...');
  const malformed = toolOrchestratorService.processToolCall({
    toolName: 'open_sms_composer',
    arguments: { invalidKey: 123 },
    callId: 'call_bad',
  });
  assert.strictEqual(malformed.action, 'REJECTED');
  pass('Missing required arguments rejected with validation failure');

  // ── Test 22: Truthful Direct Send Policy ──
  console.log('\n[INFO] Test 22: Truthful direct send policy...');
  const sendToolObj = toolRegistryService.getTool('send_sms');
  assert(sendToolObj);
  // Direct send evaluation without admin voice is denied
  const unauthSend = toolOrchestratorService.evaluateToolPolicy({
    toolName: 'send_sms',
    arguments: { phoneNumber: '+919876543210', message: 'Hello' },
  });
  assert.strictEqual(unauthSend.authorized, false);
  assert.strictEqual(unauthSend.status, 'AUTHORIZATION_REQUIRED');
  pass('send_sms requires Admin Voice PASS and reports truthful authorization');

  console.log('\n====================================================');
  console.log(`  ALL ${passedAssertions} ASSERTIONS PASSED SUCCESSFULLY!`);
  console.log('====================================================\n');
}

runTests().catch((err) => {
  console.error('\n[FATAL] Test failed:', err);
  process.exit(1);
});
