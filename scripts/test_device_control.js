/**
 * SHERA AI — Automated Verification Suite for Phase 12: Native Android Phone Control Foundation
 *
 * Covers:
 *   - Tool registration and properties (Category A through Category H)
 *   - Schema & parameter range validation (Volume 0-100, Alarm 0-23/0-59, Timer >0, Settings enums)
 *   - Action Gate classification (Battery -> PUBLIC, Hardware/Settings -> LOW)
 *   - Tool Orchestrator policy evaluation & dispatch target ('device_native')
 *   - Natural language classification in ActionGateService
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
  console.log('  SHERA AI — Phase 12 Device Control Test Suite');
  console.log('====================================================\n');

  // ── Test 1: Registry declarations for all Phase 12 tools ──
  console.log('[INFO] Test 1: Verify Phase 12 tools registered in ToolRegistry...');
  const tools = toolRegistryService.getTools(true);
  const toolNames = new Set(tools.map((t) => t.name));

  const expectedPhase12Tools = [
    'get_battery_status',
    'set_flashlight',
    'get_flashlight_state',
    'set_volume',
    'get_volume',
    'media_play',
    'media_pause',
    'media_next',
    'media_previous',
    'create_alarm',
    'list_shera_created_alarms',
    'create_timer',
    'open_system_settings',
    'open_wifi_settings',
    'open_bluetooth_settings',
    'open_sound_settings',
    'open_display_settings',
    'open_accessibility_settings',
    'open_app_settings',
  ];

  for (const name of expectedPhase12Tools) {
    assert(toolNames.has(name), `Tool "${name}" must be registered in ToolRegistry`);
    const tool = toolRegistryService.getTool(name);
    assert.strictEqual(tool.executionLayer, 'device_native', `Tool "${name}" must have executionLayer='device_native'`);
    assert.strictEqual(tool.enabled, true, `Tool "${name}" must be enabled`);
  }
  pass('All 19 Phase 12 tools registered with executionLayer="device_native"');

  // ── Test 2: Category A - Battery Status ──
  console.log('\n[INFO] Test 2: Category A - Battery status tool...');
  const batteryTool = toolRegistryService.getTool('get_battery_status');
  assert.strictEqual(batteryTool.riskLevel, RISK_TIERS.PUBLIC, 'Battery status must be PUBLIC risk');
  assert.strictEqual(batteryTool.requiresAdmin, false);
  assert.strictEqual(batteryTool.requiresDevice2FA, false);

  const batteryValidation = toolRegistryService.validateToolCall('get_battery_status', {});
  assert.strictEqual(batteryValidation.valid, true);
  pass('get_battery_status is PUBLIC risk and validates cleanly');

  // ── Test 3: Category B - Flashlight Control ──
  console.log('\n[INFO] Test 3: Category B - Flashlight control...');
  const flashOn = toolRegistryService.validateToolCall('set_flashlight', { enabled: true });
  assert.strictEqual(flashOn.valid, true);
  assert.strictEqual(flashOn.sanitizedArgs.enabled, true);

  const flashOff = toolRegistryService.validateToolCall('set_flashlight', { enabled: false });
  assert.strictEqual(flashOff.valid, true);
  assert.strictEqual(flashOff.sanitizedArgs.enabled, false);

  const flashMissing = toolRegistryService.validateToolCall('set_flashlight', {});
  assert.strictEqual(flashMissing.valid, false);
  assert.strictEqual(flashMissing.errorCode, 'MISSING_REQUIRED_ARGUMENT');

  const flashInvalid = toolRegistryService.validateToolCall('set_flashlight', { enabled: 'true' });
  assert.strictEqual(flashInvalid.valid, false);
  assert.strictEqual(flashInvalid.errorCode, 'INVALID_ARGUMENT_TYPE');
  pass('set_flashlight requires boolean enabled parameter');

  // ── Test 4: Category C - Volume Control ──
  console.log('\n[INFO] Test 4: Category C - Volume control & range checks...');
  const volValid = toolRegistryService.validateToolCall('set_volume', { level: 50, stream: 'media' });
  assert.strictEqual(volValid.valid, true);
  assert.strictEqual(volValid.sanitizedArgs.level, 50);
  assert.strictEqual(volValid.sanitizedArgs.stream, 'media');

  const volDefaultStream = toolRegistryService.validateToolCall('set_volume', { level: 75 });
  assert.strictEqual(volDefaultStream.valid, true);
  assert.strictEqual(volDefaultStream.sanitizedArgs.stream, 'media');

  const volTooHigh = toolRegistryService.validateToolCall('set_volume', { level: 120 });
  assert.strictEqual(volTooHigh.valid, false);
  assert.strictEqual(volTooHigh.errorCode, 'INVALID_ARGUMENT_RANGE');

  const volTooLow = toolRegistryService.validateToolCall('set_volume', { level: -5 });
  assert.strictEqual(volTooLow.valid, false);
  assert.strictEqual(volTooLow.errorCode, 'INVALID_ARGUMENT_RANGE');

  const volInvalidStream = toolRegistryService.validateToolCall('set_volume', { level: 50, stream: 'unknown_stream' });
  assert.strictEqual(volInvalidStream.valid, false);
  assert.strictEqual(volInvalidStream.errorCode, 'INVALID_ENUM_VALUE');

  const getVolValid = toolRegistryService.validateToolCall('get_volume', {});
  assert.strictEqual(getVolValid.valid, true);
  assert.strictEqual(getVolValid.sanitizedArgs.stream, 'media');
  pass('set_volume enforces 0-100 range and valid audio streams');

  // ── Test 5: Category D - Media Control ──
  console.log('\n[INFO] Test 5: Category D - Media controls...');
  for (const mediaTool of ['media_play', 'media_pause', 'media_next', 'media_previous']) {
    const val = toolRegistryService.validateToolCall(mediaTool, {});
    assert.strictEqual(val.valid, true);
    const tool = toolRegistryService.getTool(mediaTool);
    assert.strictEqual(tool.riskLevel, RISK_TIERS.LOW);
  }
  pass('media_play, media_pause, media_next, media_previous are registered and valid');

  // ── Test 6: Category E - Alarm Creation & Validation ──
  console.log('\n[INFO] Test 6: Category E - Alarm creation & parameter validation...');
  const alarmValid = toolRegistryService.validateToolCall('create_alarm', { hour: 7, minute: 30, label: 'Work' });
  assert.strictEqual(alarmValid.valid, true);
  assert.strictEqual(alarmValid.sanitizedArgs.hour, 7);
  assert.strictEqual(alarmValid.sanitizedArgs.minute, 30);

  const alarmBadHour = toolRegistryService.validateToolCall('create_alarm', { hour: 24, minute: 0 });
  assert.strictEqual(alarmBadHour.valid, false);
  assert.strictEqual(alarmBadHour.errorCode, 'INVALID_ARGUMENT_RANGE');

  const alarmBadMin = toolRegistryService.validateToolCall('create_alarm', { hour: 8, minute: 60 });
  assert.strictEqual(alarmBadMin.valid, false);
  assert.strictEqual(alarmBadMin.errorCode, 'INVALID_ARGUMENT_RANGE');

  const alarmListValid = toolRegistryService.validateToolCall('list_shera_created_alarms', {});
  assert.strictEqual(alarmListValid.valid, true);
  pass('create_alarm enforces hour (0-23) and minute (0-59)');

  // ── Test 7: Category F - Timer Creation & Validation ──
  console.log('\n[INFO] Test 7: Category F - Timer creation & duration validation...');
  const timerValid = toolRegistryService.validateToolCall('create_timer', { durationSeconds: 300, label: 'Eggs' });
  assert.strictEqual(timerValid.valid, true);
  assert.strictEqual(timerValid.sanitizedArgs.durationSeconds, 300);

  const timerZero = toolRegistryService.validateToolCall('create_timer', { durationSeconds: 0 });
  assert.strictEqual(timerZero.valid, false);
  assert.strictEqual(timerZero.errorCode, 'INVALID_ARGUMENT_RANGE');

  const timerNegative = toolRegistryService.validateToolCall('create_timer', { durationSeconds: -15 });
  assert.strictEqual(timerNegative.valid, false);
  assert.strictEqual(timerNegative.errorCode, 'INVALID_ARGUMENT_RANGE');
  pass('create_timer requires positive integer duration');

  // ── Test 8: Category G - System Settings Intents ──
  console.log('\n[INFO] Test 8: Category G - System settings intents & category validation...');
  const soundSettings = toolRegistryService.validateToolCall('open_system_settings', { type: 'sound' });
  assert.strictEqual(soundSettings.valid, true);
  assert.strictEqual(soundSettings.sanitizedArgs.type, 'sound');

  const invalidSettings = toolRegistryService.validateToolCall('open_system_settings', { type: 'hacker_menu' });
  assert.strictEqual(invalidSettings.valid, false);
  assert.strictEqual(invalidSettings.errorCode, 'INVALID_ENUM_VALUE');

  const directShortcuts = [
    'open_wifi_settings',
    'open_bluetooth_settings',
    'open_sound_settings',
    'open_display_settings',
    'open_accessibility_settings',
    'open_app_settings',
  ];
  for (const shortcut of directShortcuts) {
    const val = toolRegistryService.validateToolCall(shortcut, {});
    assert.strictEqual(val.valid, true);
  }
  pass('open_system_settings validates allowed categories; direct settings shortcuts valid');

  // ── Test 9: Tool Orchestrator Dispatch Target ──
  console.log('\n[INFO] Test 9: Tool Orchestrator dispatches to device_native...');
  const flashDecision = toolOrchestratorService.processToolCall({
    toolName: 'set_flashlight',
    arguments: { enabled: true },
    callId: 'call_flash_001',
  });
  assert.strictEqual(flashDecision.action, 'DISPATCH_TO_DEVICE');
  assert.strictEqual(flashDecision.executionLayer, 'device_native');
  assert.strictEqual(flashDecision.toolName, 'set_flashlight');
  assert.strictEqual(flashDecision.riskLevel, RISK_TIERS.LOW);

  const batteryDecision = toolOrchestratorService.processToolCall({
    toolName: 'get_battery_status',
    arguments: {},
    callId: 'call_battery_001',
  });
  assert.strictEqual(batteryDecision.action, 'DISPATCH_TO_DEVICE');
  assert.strictEqual(batteryDecision.executionLayer, 'device_native');
  assert.strictEqual(batteryDecision.riskLevel, RISK_TIERS.PUBLIC);
  pass('Tool Orchestrator correctly routes Phase 12 tools with executionLayer="device_native"');

  // ── Test 10: Action Gate Natural Language Classification ──
  console.log('\n[INFO] Test 10: Action Gate natural language speech classification...');
  const queryBattery = actionGateService.classify('what is my current battery level');
  assert.strictEqual(queryBattery.riskLevel, RISK_TIERS.LOW);

  const queryFlash = actionGateService.classify('turn on the flashlight please');
  assert.strictEqual(queryFlash.riskLevel, RISK_TIERS.LOW);

  const queryVol = actionGateService.classify('set volume to 80 percent');
  assert.strictEqual(queryVol.riskLevel, RISK_TIERS.LOW);

  const querySettings = actionGateService.classify('open sound settings');
  assert.strictEqual(querySettings.riskLevel, RISK_TIERS.LOW);

  const queryTimer = actionGateService.classify('set a timer for 5 minutes');
  assert.strictEqual(queryTimer.riskLevel, RISK_TIERS.LOW);

  // Security barrier check: critical operations remain CRITICAL
  const queryPay = actionGateService.classify('pay 500 rupees via gpay');
  assert.strictEqual(queryPay.riskLevel, RISK_TIERS.CRITICAL);
  assert.strictEqual(queryPay.requiresAdminVoice, true);
  assert.strictEqual(queryPay.requiresDevice2FA, true);
  pass('ActionGate accurately classifies Phase 12 queries as LOW/PUBLIC while guarding CRITICAL operations');

  console.log('\n====================================================');
  console.log(`  ALL ${passedAssertions} ASSERTIONS PASSED SUCCESSFULLY!`);
  console.log('====================================================\n');
}

runTests().catch((err) => {
  console.error('\n[FATAL] Test failed:', err);
  process.exit(1);
});
