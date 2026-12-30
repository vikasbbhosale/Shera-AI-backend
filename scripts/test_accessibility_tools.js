/**
 * SHERA AI — Automated Verification Suite for Phase 11A: Accessibility Tools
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
  console.log('  SHERA AI — Phase 11A Accessibility Tools Test Suite');
  console.log('====================================================\n');

  // ── Test 1: Registry declarations ──
  console.log('[INFO] Test 1: Verify Phase 11A tools registered...');
  const tools = toolRegistryService.getTools(true);
  const toolNames = tools.map((t) => t.name);

  assert(toolNames.includes('inspect_current_screen'), 'inspect_current_screen should be registered');
  pass('inspect_current_screen registered in ToolRegistry');

  assert(toolNames.includes('tap_ui_element'), 'tap_ui_element should be registered');
  pass('tap_ui_element registered in ToolRegistry');

  assert(toolNames.includes('type_text'), 'type_text should be registered');
  pass('type_text registered in ToolRegistry');

  assert(toolNames.includes('scroll_screen'), 'scroll_screen should be registered');
  pass('scroll_screen registered in ToolRegistry');

  const inspectTool = toolRegistryService.getTool('inspect_current_screen');
  assert.strictEqual(inspectTool.executionLayer, 'accessibility_service');
  assert.strictEqual(inspectTool.experimental, true);
  pass('inspect_current_screen executionLayer is accessibility_service and experimental=true');

  // ── Test 2: Input schema validation ──
  console.log('\n[INFO] Test 2: Schema validation for accessibility tools...');
  const tapValidation = toolRegistryService.validateToolCall('tap_ui_element', { target: 'Submit' });
  assert.strictEqual(tapValidation.valid, true);
  pass('tap_ui_element valid with target="Submit"');

  const tapInvalid = toolRegistryService.validateToolCall('tap_ui_element', {});
  assert.strictEqual(tapInvalid.valid, false);
  assert.strictEqual(tapInvalid.errorCode, 'MISSING_REQUIRED_ARGUMENT');
  pass('tap_ui_element invalid without required target argument');

  const scrollValid = toolRegistryService.validateToolCall('scroll_screen', { direction: 'down' });
  assert.strictEqual(scrollValid.valid, true);
  pass('scroll_screen valid with direction="down"');

  const scrollInvalid = toolRegistryService.validateToolCall('scroll_screen', { direction: 'diagonal' });
  assert.strictEqual(scrollInvalid.valid, false);
  pass('scroll_screen rejects non-enum direction');

  // ── Test 3: Action Gate policy for LOW-risk accessibility actions ──
  console.log('\n[INFO] Test 3: Action Gate allows LOW-risk accessibility actions...');
  const inspectDecision = toolOrchestratorService.processToolCall({
    toolName: 'inspect_current_screen',
    arguments: {},
    callId: 'call_test_inspect',
  });
  assert.strictEqual(inspectDecision.action, 'DISPATCH_TO_DEVICE');
  assert.strictEqual(inspectDecision.riskLevel, RISK_TIERS.LOW);
  pass('inspect_current_screen auto-dispatched to device (LOW risk)');

  const tapDecision = toolOrchestratorService.processToolCall({
    toolName: 'tap_ui_element',
    arguments: { target: 'Calculator 7' },
    callId: 'call_test_tap',
  });
  assert.strictEqual(tapDecision.action, 'DISPATCH_TO_DEVICE');
  assert.strictEqual(tapDecision.riskLevel, RISK_TIERS.LOW);
  pass('tap_ui_element auto-dispatched to device (LOW risk)');

  // ── Test 4: Harmless vs Sensitive type_text gating ──
  console.log('\n[INFO] Test 4: type_text sensitivity escalation...');
  const harmlessTypeDecision = toolOrchestratorService.processToolCall({
    toolName: 'type_text',
    arguments: { text: 'Hello Shera' },
    callId: 'call_test_type_harmless',
  });
  assert.strictEqual(harmlessTypeDecision.action, 'DISPATCH_TO_DEVICE');
  assert.strictEqual(harmlessTypeDecision.riskLevel, RISK_TIERS.LOW);
  pass('Harmless type_text is LOW risk and dispatched');

  // Sensitive password typing must be escalated to HIGH
  const sensitiveTypeDecision = toolOrchestratorService.processToolCall({
    toolName: 'type_text',
    arguments: { text: 'mySecretPassword99' },
    callId: 'call_test_type_sensitive',
  });
  assert.strictEqual(sensitiveTypeDecision.action, 'AUTHORIZATION_REQUIRED');
  assert.strictEqual(sensitiveTypeDecision.riskLevel, RISK_TIERS.CRITICAL);
  assert.strictEqual(sensitiveTypeDecision.requiresAdminVoice, true);
  pass('Password text input is escalated to CRITICAL and blocked without voice auth');

  // Banking / PIN input must require 2FA
  const bankingTypeDecision = toolOrchestratorService.processToolCall({
    toolName: 'type_text',
    arguments: { text: 'my pin is 1234 for bank payment' },
    callId: 'call_test_type_bank',
  });
  assert.strictEqual(bankingTypeDecision.action, 'AUTHORIZATION_REQUIRED');
  assert.strictEqual(bankingTypeDecision.riskLevel, RISK_TIERS.CRITICAL);
  assert.strictEqual(bankingTypeDecision.requiresDevice2FA, true);
  pass('Banking / PIN input requires Device 2FA');

  // ── Test 5: Result normalization for accessibility error codes ──
  console.log('\n[INFO] Test 5: Result normalization for accessibility errors...');
  const normalizedDisabled = toolOrchestratorService.normalizeResult('inspect_current_screen', {
    success: false,
    errorCode: 'ACCESSIBILITY_DISABLED',
    errorMessage: 'Shera Accessibility Service is disabled in Android settings.',
  });
  assert.strictEqual(normalizedDisabled.success, false);
  assert.strictEqual(normalizedDisabled.errorCode, 'ACCESSIBILITY_DISABLED');
  pass('ACCESSIBILITY_DISABLED normalized correctly');

  const normalizedNotFound = toolOrchestratorService.normalizeResult('tap_ui_element', {
    success: false,
    errorCode: 'NODE_NOT_FOUND',
    errorMessage: 'Target node not found on active window.',
  });
  assert.strictEqual(normalizedNotFound.success, false);
  assert.strictEqual(normalizedNotFound.errorCode, 'NODE_NOT_FOUND');
  pass('NODE_NOT_FOUND normalized correctly');

  console.log('\n====================================================');
  console.log(`  RESULTS: ${passedAssertions} assertions passed!`);
  console.log('====================================================\n');
}

runTests().catch((err) => {
  console.error('\n❌ Accessibility tools test suite failed:', err);
  process.exit(1);
});
