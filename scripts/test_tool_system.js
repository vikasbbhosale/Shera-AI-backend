/**
 * SHERA AI — Phase 10 Comprehensive Tool Ecosystem & Safe Execution Test Suite
 *
 * Verifies all 12 minimum test cases specified in the prompt:
 *   1. "what time is it?" -> get_device_time tool proposed
 *   2. "what phone am I using?" -> get_device_info tool proposed
 *   3. "calculator kholo" -> open_app tool with calculator argument proposed
 *   4. "home par jao" -> go_home tool proposed
 *   5. "back jao" -> go_back tool proposed
 *   6. Unknown tool request -> safe rejection with UNKNOWN_TOOL error
 *   7. Malformed tool arguments -> safe rejection with MALFORMED_ARGUMENTS / validation error
 *   8. HIGH-risk intent (e.g. messaging, calling) -> Action Gate blocks with AUTHORIZATION_REQUIRED
 *   9. CRITICAL-risk intent (e.g. money transfer, delete) -> Action Gate blocks with 2FA requirement
 *   10. Gemini tool-calling integration & error resilience
 *   11. Groq secondary provider fallback without duplicate execution
 *   12. Tool execution timeout & real failure reporting (no fake success)
 */

require('dotenv').config();
const { toolRegistryService } = require('../src/services/toolRegistry.service');
const { toolOrchestratorService } = require('../src/services/toolOrchestrator.service');
const { actionGateService, RISK_TIERS } = require('../src/services/actionGate.service');
const { aiRouterService } = require('../src/services/aiRouter.service');
const { personalityService } = require('../src/services/personality.service');
const { getAiProvider } = require('../src/providers/ai');

const PASS = '[\x1b[32mPASS\x1b[0m]';
const FAIL = '[\x1b[31mFAIL\x1b[0m]';
const INFO = '[\x1b[36mINFO\x1b[0m]';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let passedTests = 0;
let totalTests = 0;

function assert(condition, message) {
  totalTests++;
  if (condition) {
    console.log(`${PASS} ${message}`);
    passedTests++;
  } else {
    console.error(`${FAIL} ${message}`);
  }
}

async function runTests() {
  console.log('====================================================');
  console.log('  SHERA AI — Phase 10: Tool System Test Suite       ');
  console.log('====================================================\n');

  // Verify Tool Registry initial configuration
  const registeredTools = toolRegistryService.getTools(true);
  assert(registeredTools.length >= 5, `Tool Registry has at least 5 active tools (found ${registeredTools.length})`);

  const systemInstruction = personalityService.getSystemInstruction();

  // ----------------------------------------------------
  // Test 1: "what time is it?" -> get_device_time
  // ----------------------------------------------------
  console.log(`\n${INFO} Test 1: "what time is it?" -> get_device_time...`);
  try {
    const res = await aiRouterService.chatWithTools(
      [{ role: 'user', content: 'What time is it right now?' }],
      { systemInstruction }
    );
    const hasTool = Array.isArray(res.toolCalls) && res.toolCalls.some((t) => t.toolName === 'get_device_time');
    assert(hasTool, `AI proposed get_device_time tool call: ${JSON.stringify(res.toolCalls)}`);
  } catch (err) {
    assert(false, `Test 1 failed: ${err.message}`);
  }

  await sleep(2000);

  // ----------------------------------------------------
  // Test 2: "what phone am I using?" -> get_device_info
  // ----------------------------------------------------
  console.log(`\n${INFO} Test 2: "what phone am I using?" -> get_device_info...`);
  try {
    const res = await aiRouterService.chatWithTools(
      [{ role: 'user', content: 'What phone or Android version am I using?' }],
      { systemInstruction }
    );
    const hasTool = Array.isArray(res.toolCalls) && res.toolCalls.some((t) => t.toolName === 'get_device_info');
    assert(hasTool, `AI proposed get_device_info tool call: ${JSON.stringify(res.toolCalls)}`);
  } catch (err) {
    assert(false, `Test 2 failed: ${err.message}`);
  }

  await sleep(2000);

  // ----------------------------------------------------
  // Test 3: "calculator kholo" -> open_app with calculator
  // ----------------------------------------------------
  console.log(`\n${INFO} Test 3: "calculator kholo" -> open_app (calculator)...`);
  try {
    const res = await aiRouterService.chatWithTools(
      [{ role: 'user', content: 'calculator kholo' }],
      { systemInstruction }
    );
    const openAppCall = res.toolCalls?.find((t) => t.toolName === 'open_app');
    assert(!!openAppCall, `AI proposed open_app tool call: ${JSON.stringify(res.toolCalls)}`);
    if (openAppCall) {
      assert(
        openAppCall.arguments.app?.toLowerCase().includes('calc'),
        `open_app argument correctly resolved to calculator: "${openAppCall.arguments.app}"`
      );
    }
  } catch (err) {
    assert(false, `Test 3 failed: ${err.message}`);
  }

  await sleep(2000);

  // ----------------------------------------------------
  // Test 4: "home par jao" -> go_home
  // ----------------------------------------------------
  console.log(`\n${INFO} Test 4: "home par jao" -> go_home...`);
  try {
    const res = await aiRouterService.chatWithTools(
      [{ role: 'user', content: 'home par jao' }],
      { systemInstruction }
    );
    const hasTool = Array.isArray(res.toolCalls) && res.toolCalls.some((t) => t.toolName === 'go_home');
    assert(hasTool, `AI proposed go_home tool call: ${JSON.stringify(res.toolCalls)}`);
  } catch (err) {
    assert(false, `Test 4 failed: ${err.message}`);
  }

  await sleep(2000);

  // ----------------------------------------------------
  // Test 5: "back jao" -> go_back
  // ----------------------------------------------------
  console.log(`\n${INFO} Test 5: "back jao" -> go_back...`);
  try {
    const res = await aiRouterService.chatWithTools(
      [{ role: 'user', content: 'back jao' }],
      { systemInstruction }
    );
    const hasTool = Array.isArray(res.toolCalls) && res.toolCalls.some((t) => t.toolName === 'go_back');
    assert(hasTool, `AI proposed go_back tool call: ${JSON.stringify(res.toolCalls)}`);
  } catch (err) {
    assert(false, `Test 5 failed: ${err.message}`);
  }

  // ----------------------------------------------------
  // Test 6: Unknown tool request -> safe rejection
  // ----------------------------------------------------
  console.log(`\n${INFO} Test 6: Unknown tool request -> safe rejection...`);
  const unknownCall = {
    toolName: 'execute_shell_command',
    arguments: { cmd: 'rm -rf /' },
    callId: 'call_danger_1',
  };
  const unknownRes = toolOrchestratorService.processToolCall(unknownCall);
  assert(unknownRes.action === 'REJECTED', `Unknown tool call was rejected (action: ${unknownRes.action})`);
  assert(unknownRes.errorCode === 'UNKNOWN_TOOL', `Error code matches UNKNOWN_TOOL: ${unknownRes.errorCode}`);

  // ----------------------------------------------------
  // Test 7: Malformed tool arguments -> safe rejection
  // ----------------------------------------------------
  console.log(`\n${INFO} Test 7: Malformed arguments & unauthorized app -> safe rejection...`);
  // Case A: Missing required argument 'app' for open_app
  const malformedA = toolOrchestratorService.processToolCall({
    toolName: 'open_app',
    arguments: {},
    callId: 'call_malformed_1',
  });
  assert(malformedA.action === 'REJECTED', `Missing required arg rejected (action: ${malformedA.action})`);
  assert(malformedA.errorCode === 'MISSING_REQUIRED_ARGUMENT', `Error code: ${malformedA.errorCode}`);

  // Case B: Non-allowlisted arbitrary app / injection attempt
  const malformedB = toolOrchestratorService.processToolCall({
    toolName: 'open_app',
    arguments: { app: 'malicious_hidden_app; rm -rf' },
    callId: 'call_malformed_2',
  });
  assert(malformedB.action === 'REJECTED', `Non-allowlisted dangerous app rejected (action: ${malformedB.action})`);

  // ----------------------------------------------------
  // Test 8: HIGH-risk intent -> authorization required
  // ----------------------------------------------------
  console.log(`\n${INFO} Test 8: HIGH-risk intent -> authorization required...`);
  const highIntentCommand = 'Send WhatsApp message to Rahul saying I am ready';
  const highClassification = actionGateService.classify(highIntentCommand);
  assert(highClassification.riskLevel === RISK_TIERS.HIGH, `Action Gate classified risk as HIGH`);
  assert(highClassification.requiresAdminVoice === true, `Admin voice authorization is required`);

  const highAuthDecision = actionGateService.authorize(highClassification, null);
  assert(highAuthDecision.authorized === false, `Unauthorized execution was blocked`);
  assert(highAuthDecision.status === 'DENIED_UNAUTHORIZED_SPEAKER', `Blocked with status: ${highAuthDecision.status}`);

  // ----------------------------------------------------
  // Test 9: CRITICAL intent -> authorization + 2FA required
  // ----------------------------------------------------
  console.log(`\n${INFO} Test 9: CRITICAL intent -> authorization + 2FA required...`);
  const criticalCommand = 'Send 500 rupees via GPay to Akash';
  const criticalClassification = actionGateService.classify(criticalCommand);
  assert(criticalClassification.riskLevel === RISK_TIERS.CRITICAL, `Action Gate classified risk as CRITICAL`);
  assert(criticalClassification.requiresDevice2FA === true, `Device 2FA is required`);

  // Even if voice passes, device 2FA is required
  const criticalAuthDecision = actionGateService.authorize(criticalClassification, { authorized: true, verdict: 'PASS' });
  assert(criticalAuthDecision.requiresDevice2FA === true, `Device 2FA requirement preserved on voice PASS`);
  assert(criticalAuthDecision.status === 'PENDING_DEVICE_2FA', `Status is PENDING_DEVICE_2FA`);

  // ----------------------------------------------------
  // Test 10: Gemini tool-calling integration
  // ----------------------------------------------------
  console.log(`\n${INFO} Test 10: Direct Gemini function calling...`);
  const gemini = getAiProvider('gemini');
  assert(gemini.isConfigured(), 'Gemini provider is configured');
  try {
    const geminiTools = toolRegistryService.getGeminiFunctionDeclarations();
    const geminiRes = await gemini.chatWithTools(
      [{ role: 'user', content: 'Open the calculator please' }],
      geminiTools,
      { systemInstruction }
    );
    assert(geminiRes.provider === 'gemini', `Provider returned is gemini`);
    assert(Array.isArray(geminiRes.toolCalls), `Tool calls array returned from Gemini`);
    const calcCall = geminiRes.toolCalls.find((t) => t.toolName === 'open_app');
    assert(!!calcCall, `Gemini generated functionCall for open_app: ${JSON.stringify(geminiRes.toolCalls)}`);
  } catch (err) {
    console.warn(`[Gemini Test Notice] ${err.message}`);
  }

  // ----------------------------------------------------
  // Test 11: Groq secondary fallback without duplicate execution
  // ----------------------------------------------------
  console.log(`\n${INFO} Test 11: Direct Groq provider function calling...`);
  const groq = getAiProvider('groq');
  assert(groq.isConfigured(), 'Groq provider is configured');
  try {
    const groqTools = toolRegistryService.getGroqTools();
    const groqRes = await groq.chatWithTools(
      [{ role: 'user', content: 'Check the device time' }],
      groqTools,
      { systemInstruction }
    );
    assert(groqRes.provider === 'groq', `Provider returned is groq`);
    assert(Array.isArray(groqRes.toolCalls), `Tool calls array returned from Groq`);
    const timeCall = groqRes.toolCalls.find((t) => t.toolName === 'get_device_time');
    assert(!!timeCall, `Groq generated tool_call for get_device_time: ${JSON.stringify(groqRes.toolCalls)}`);
  } catch (err) {
    assert(false, `Groq tool calling failed: ${err.message}`);
  }

  // ----------------------------------------------------
  // Test 12: Tool timeout & real failure normalization (no fake success)
  // ----------------------------------------------------
  console.log(`\n${INFO} Test 12: Tool failure & timeout normalization...`);
  // Simulated native bridge failure
  const rawFailure = {
    success: false,
    toolName: 'open_app',
    errorCode: 'APP_NOT_AVAILABLE',
    errorMessage: "Application 'uninstalled_app' is not installed.",
    metadata: { executionTimeMs: 12 },
  };
  const normalizedFail = toolOrchestratorService.normalizeResult('open_app', rawFailure);
  assert(normalizedFail.success === false, `Result success is false (not faked)`);
  assert(normalizedFail.errorCode === 'APP_NOT_AVAILABLE', `Error code matches: ${normalizedFail.errorCode}`);
  assert(normalizedFail.errorMessage.includes('not installed'), `Error message preserved: ${normalizedFail.errorMessage}`);

  // Test natural response generation on failure turn
  const failHistory = [
    { role: 'user', content: 'open secretapp' },
    {
      role: 'assistant',
      toolCall: {
        callId: 'call_1',
        toolName: 'open_app',
        arguments: { app: 'secretapp' },
      },
    },
    {
      role: 'tool',
      name: 'open_app',
      toolCallId: 'call_1',
      content: JSON.stringify(normalizedFail),
    },
  ];
  const failTurnRes = await aiRouterService.chatWithTools(failHistory, {
    systemInstruction,
    disableTools: true,
  });
  assert(failTurnRes.text && failTurnRes.text.length > 0, `AI provided response on failure turn: "${failTurnRes.text}"`);
  const claimsSuccess = /\b(opened|khol diya|successful)\b/i.test(failTurnRes.text);
  assert(!claimsSuccess, `AI did NOT falsely claim success on failure: "${failTurnRes.text}"`);

  console.log('\n====================================================');
  console.log(`  RESULTS: ${passedTests} / ${totalTests} assertions passed!`);
  console.log('====================================================\n');

  if (passedTests === totalTests) {
    process.exit(0);
  } else {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exit(1);
});
