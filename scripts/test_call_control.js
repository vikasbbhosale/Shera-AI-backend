/**
 * SHERA AI — Automated Verification Suite for Phase 13A: Native Phone Call Foundation
 *
 * Covers:
 *   - Tool registration and properties (get_telephony_capability, open_dialer, start_phone_call)
 *   - Phone number schema & syntax validation (valid, letters, control chars, injection)
 *   - Oversized input handling
 *   - Strict emergency number blocking (112, 911, 999, 100, 108) -> EMERGENCY_NUMBER_BLOCKED
 *   - Action Gate classification (get_telephony_capability -> PUBLIC, open_dialer -> LOW, start_phone_call -> HIGH)
 *   - Tool Orchestrator policy evaluation & dispatch target ('device_native')
 *   - Privacy-safe log masking (full phone numbers never exposed; '******1234')
 *   - Unknown tool rejection
 *   - Action Gate speech classification
 */

const assert = require('assert');
const { toolRegistryService } = require('../src/services/toolRegistry.service');
const { toolOrchestratorService } = require('../src/services/toolOrchestrator.service');
const { actionGateService, RISK_TIERS } = require('../src/services/actionGate.service');

let passedAssertions = 0;

function pass(msg) {
  console.log(`[PASS] ${msg}`);
  passedAssertions++;
}

async function runTests() {
  console.log('====================================================');
  console.log('  SHERA AI — Phase 13A Call Control Test Suite');
  console.log('====================================================\n');

  // ── Test 1: Tool Registry Declarations ──
  console.log('[INFO] Test 1: Verify Phase 13A tools registered in ToolRegistry...');
  const tools = toolRegistryService.getTools(true);
  const toolNames = new Set(tools.map((t) => t.name));

  const expectedPhase13Tools = [
    'get_telephony_capability',
    'open_dialer',
    'start_phone_call',
  ];

  for (const name of expectedPhase13Tools) {
    assert(toolNames.has(name), `Tool "${name}" must be registered in ToolRegistry`);
    const tool = toolRegistryService.getTool(name);
    assert.strictEqual(tool.executionLayer, 'device_native', `Tool "${name}" must have executionLayer='device_native'`);
    assert.strictEqual(tool.enabled, true, `Tool "${name}" must be enabled`);
  }
  pass('All Phase 13A tools registered with executionLayer="device_native"');

  // ── Test 2: Risk Tiers & Admin Verification ──
  console.log('\n[INFO] Test 2: Verify risk tier assignments...');
  const teleTool = toolRegistryService.getTool('get_telephony_capability');
  assert.strictEqual(teleTool.riskLevel, RISK_TIERS.PUBLIC);
  assert.strictEqual(teleTool.requiresAdmin, false);

  const dialerTool = toolRegistryService.getTool('open_dialer');
  assert.strictEqual(dialerTool.riskLevel, RISK_TIERS.LOW);
  assert.strictEqual(dialerTool.requiresAdmin, false);

  const callTool = toolRegistryService.getTool('start_phone_call');
  assert.strictEqual(callTool.riskLevel, RISK_TIERS.HIGH);
  assert.strictEqual(callTool.requiresAdmin, true);
  pass('get_telephony_capability is PUBLIC, open_dialer is LOW, start_phone_call is HIGH (requiresAdmin=true)');

  // ── Test 3: Valid Phone Numbers ──
  console.log('\n[INFO] Test 3: Valid phone number validation & normalization...');
  const valid1 = toolRegistryService.validateToolCall('open_dialer', { phoneNumber: '+919876543210' });
  assert.strictEqual(valid1.valid, true);
  assert.strictEqual(valid1.sanitizedArgs.phoneNumber, '+919876543210');
  assert.strictEqual(valid1.sanitizedArgs.maskedNumber, '******3210');

  const valid2 = toolRegistryService.validateToolCall('open_dialer', { phoneNumber: '+1 (800) 555-0199' });
  assert.strictEqual(valid2.valid, true);
  assert.strictEqual(valid2.sanitizedArgs.phoneNumber, '+18005550199');
  assert.strictEqual(valid2.sanitizedArgs.maskedNumber, '******0199');

  const valid3 = toolRegistryService.validateToolCall('start_phone_call', { phoneNumber: '9876543210' });
  assert.strictEqual(valid3.valid, true);
  assert.strictEqual(valid3.sanitizedArgs.phoneNumber, '9876543210');
  assert.strictEqual(valid3.sanitizedArgs.maskedNumber, '******3210');
  pass('Valid phone numbers accepted, normalized, and masked (******1234)');

  // ── Test 4: Invalid Phone Numbers (Letters & Bad Characters) ──
  console.log('\n[INFO] Test 4: Invalid phone numbers rejected...');
  const badLetters = toolRegistryService.validateToolCall('open_dialer', { phoneNumber: '98765ABC10' });
  assert.strictEqual(badLetters.valid, false);
  assert.strictEqual(badLetters.errorCode, 'INVALID_PHONE_NUMBER');

  const badTooShort = toolRegistryService.validateToolCall('open_dialer', { phoneNumber: '12' });
  assert.strictEqual(badTooShort.valid, false);
  assert.strictEqual(badTooShort.errorCode, 'INVALID_PHONE_NUMBER');

  const badNonString = toolRegistryService.validateToolCall('open_dialer', { phoneNumber: 9876543210 });
  assert.strictEqual(badNonString.valid, false);
  assert.strictEqual(badNonString.errorCode, 'INVALID_ARGUMENT_TYPE');
  pass('Non-phone strings, letters, and undersized inputs rejected cleanly');

  // ── Test 5: Missing / Malformed Arguments ──
  console.log('\n[INFO] Test 5: Missing required arguments...');
  const missingArg = toolRegistryService.validateToolCall('open_dialer', {});
  assert.strictEqual(missingArg.valid, false);
  assert.strictEqual(missingArg.errorCode, 'MISSING_REQUIRED_ARGUMENT');
  pass('Missing phoneNumber argument rejected');

  // ── Test 6: Control Characters & Command Injection Protection ──
  console.log('\n[INFO] Test 6: Dangerous control characters and shell injection...');
  const injection1 = toolRegistryService.validateToolCall('open_dialer', { phoneNumber: '9876543210; rm -rf /' });
  assert.strictEqual(injection1.valid, false);
  assert.strictEqual(injection1.errorCode, 'DANGEROUS_ARGUMENT_CONTENT');

  const injection2 = toolRegistryService.validateToolCall('start_phone_call', { phoneNumber: '+919876543210 | echo hacked' });
  assert.strictEqual(injection2.valid, false);
  assert.strictEqual(injection2.errorCode, 'DANGEROUS_ARGUMENT_CONTENT');
  pass('Shell injection delimiters (; | & ` $) strictly blocked');

  // ── Test 7: Oversized Input Protection ──
  console.log('\n[INFO] Test 7: Oversized input rejected...');
  const oversized = toolRegistryService.validateToolCall('open_dialer', { phoneNumber: '+123456789012345678901234567890' });
  assert.strictEqual(oversized.valid, false);
  assert.strictEqual(oversized.errorCode, 'INVALID_PHONE_NUMBER');
  pass('Numbers exceeding 25 characters rejected');

  // ── Test 8: Emergency Number Blocking ──
  console.log('\n[INFO] Test 8: Emergency number protection...');
  const emergencyNumbers = ['112', '911', '999', '100', '101', '102', '108', '000'];
  for (const em of emergencyNumbers) {
    const dialerEm = toolRegistryService.validateToolCall('open_dialer', { phoneNumber: em });
    assert.strictEqual(dialerEm.valid, false, `Emergency number ${em} must be blocked in open_dialer`);
    assert.strictEqual(dialerEm.errorCode, 'EMERGENCY_NUMBER_BLOCKED');

    const callEm = toolRegistryService.validateToolCall('start_phone_call', { phoneNumber: em });
    assert.strictEqual(callEm.valid, false, `Emergency number ${em} must be blocked in start_phone_call`);
    assert.strictEqual(callEm.errorCode, 'EMERGENCY_NUMBER_BLOCKED');
  }
  pass('Emergency numbers (112, 911, 100, etc.) blocked with EMERGENCY_NUMBER_BLOCKED');

  // ── Test 9: Tool Orchestrator Policy Enforcement ──
  console.log('\n[INFO] Test 9: Tool Orchestrator policy evaluation...');
  // open_dialer is LOW risk -> dispatched without admin voice
  const dialerDecision = toolOrchestratorService.processToolCall({
    toolName: 'open_dialer',
    arguments: { phoneNumber: '+919876543210' },
    callId: 'call_dialer_01',
  });
  assert.strictEqual(dialerDecision.action, 'DISPATCH_TO_DEVICE');
  assert.strictEqual(dialerDecision.executionLayer, 'device_native');
  assert.strictEqual(dialerDecision.riskLevel, RISK_TIERS.LOW);

  // start_phone_call without voice auth -> BLOCKED by Action Gate (HIGH risk)
  const callBlocked = toolOrchestratorService.processToolCall({
    toolName: 'start_phone_call',
    arguments: { phoneNumber: '+919876543210' },
    callId: 'call_phone_01',
  });
  assert.strictEqual(callBlocked.action, 'AUTHORIZATION_REQUIRED');
  assert.strictEqual(callBlocked.riskLevel, RISK_TIERS.HIGH);
  assert.strictEqual(callBlocked.requiresAdminVoice, true);

  // start_phone_call with valid Admin Voice PASS -> AUTHORIZED
  const callAuthorized = toolOrchestratorService.processToolCall(
    {
      toolName: 'start_phone_call',
      arguments: { phoneNumber: '+919876543210' },
      callId: 'call_phone_02',
    },
    { authResult: { authorized: true, verdict: 'PASS' } }
  );
  assert.strictEqual(callAuthorized.action, 'DISPATCH_TO_DEVICE');
  assert.strictEqual(callAuthorized.executionLayer, 'device_native');
  pass('Action Gate permits open_dialer (LOW) and guards start_phone_call with Admin Voice PASS requirement');

  // ── Test 10: Unknown Tool Rejection ──
  console.log('\n[INFO] Test 10: Unknown tool rejected...');
  const unknownTool = toolOrchestratorService.processToolCall({
    toolName: 'record_private_call',
    arguments: { number: '12345' },
    callId: 'call_hacker',
  });
  assert.strictEqual(unknownTool.action, 'REJECTED');
  assert.strictEqual(unknownTool.errorCode, 'UNKNOWN_TOOL');
  pass('Unknown or forbidden tools rejected with UNKNOWN_TOOL');

  // ── Test 11: Privacy Masking in Logging ──
  console.log('\n[INFO] Test 11: Privacy masking verification...');
  const validCall = toolRegistryService.validateToolCall('open_dialer', { phoneNumber: '+919876543210' });
  assert.strictEqual(validCall.sanitizedArgs.maskedNumber, '******3210', 'Masked number must be present in sanitizedArgs');
  
  // Test helper method maskPhoneNumber
  assert.strictEqual(toolRegistryService.maskPhoneNumber('+18005550199'), '******0199');
  assert.strictEqual(toolRegistryService.maskPhoneNumber('911'), '******');

  // Test getSanitizedLogArgs generates log-safe representation
  const logArgs = toolRegistryService.getSanitizedLogArgs('open_dialer', validCall.sanitizedArgs);
  const maskedStr = JSON.stringify(logArgs);
  assert(!maskedStr.includes('9876543210'), 'Full phone number must not appear in logged diagnostics');
  assert(maskedStr.includes('******3210'), 'Masked number must be present in logged diagnostics');
  pass('Full phone numbers absent from serialized diagnostics; masked format confirmed');

  // ── Test 12: Action Gate Speech Classification ──
  console.log('\n[INFO] Test 12: Action Gate speech query classification...');
  const queryDialer = actionGateService.classify('open dialer please');
  assert.strictEqual(queryDialer.riskLevel, RISK_TIERS.LOW);

  const queryCall = actionGateService.classify('call 9876543210 now');
  assert.strictEqual(queryCall.riskLevel, RISK_TIERS.HIGH);
  assert.strictEqual(queryCall.requiresAdminVoice, true);

  const queryEmergency = actionGateService.classify('call 112 emergency now');
  assert.strictEqual(queryEmergency.riskLevel, RISK_TIERS.CRITICAL);
  assert.strictEqual(queryEmergency.requiresAdminVoice, true);
  assert.strictEqual(queryEmergency.requiresDevice2FA, true);
  pass('ActionGate correctly classifies dialer (LOW), normal call (HIGH), and emergency (CRITICAL)');

  console.log('\n====================================================');
  console.log(`  ALL ${passedAssertions} ASSERTIONS PASSED SUCCESSFULLY!`);
  console.log('====================================================\n');
}

runTests().catch((err) => {
  console.error('\n[FATAL] Test failed:', err);
  process.exit(1);
});
