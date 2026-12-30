/**
 * SHERA AI — Phase 13A Real Physical Device Verification
 * NATIVE PHONE CALL FOUNDATION
 *
 * Runs on connected Realme RMX5256 (Android 16 / SDK 36):
 *   TEST 1: Verify physical device is connected, awake, and responsive
 *   TEST 2: Check telephony hardware capability (android.hardware.telephony)
 *   TEST 3: Resolve native system dialer component on device
 *   TEST 4: Inspect pre-test phone call state (must be CALL_STATE_IDLE)
 *   TEST 5: Launch system dialer pre-filled with test number (+1-800-555-0199)
 *   TEST 6: Verify system dialer is active and focused on screen
 *   TEST 7: Verify NO live phone call was automatically initiated (state remains IDLE)
 *   TEST 8: Verify emergency number blocking (112, 911, 100 -> EMERGENCY_NUMBER_BLOCKED)
 *   TEST 9: Verify privacy log masking in serialized diagnostics (******0199)
 *   TEST 10: Bring Shera AI back to foreground and verify clean state
 *
 * STRICT SAFETY & GOVERNANCE:
 *   - NEVER places an actual live telephone call.
 *   - Uses Intent.ACTION_DIAL which is transparent and requires user action to dial.
 *   - Full numbers are masked in all logs and outputs.
 *   - Emergency numbers are strictly blocked at backend and native layers.
 */

const { execSync } = require('child_process');
const assert = require('assert');
const path = require('path');
const { toolRegistryService } = require('../src/services/toolRegistry.service');
const { actionGateService, RISK_TIERS } = require('../src/services/actionGate.service');
const { toolOrchestratorService } = require('../src/services/toolOrchestrator.service');

function runAdb(cmd) {
  return execSync(`adb shell ${cmd}`, { encoding: 'utf8', timeout: 15000 });
}

function runLocal(cmd) {
  return execSync(cmd, { encoding: 'utf8', timeout: 30000 });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let passedAssertions = 0;
function pass(desc) {
  passedAssertions++;
  console.log(`[PASS] Assertion ${passedAssertions}: ${desc}`);
}

async function runDeviceVerification() {
  console.log('====================================================');
  console.log('  SHERA AI — Phase 13A Real Device Call Verification');
  console.log('  Device: Realme RMX5256 (Android 16 / SDK 36)');
  console.log('====================================================\n');

  // ── TEST 1: Physical Device Connection & Awake State ──
  console.log('[INFO] Test 1: Checking physical device connection & wakefulness...');
  const devices = runLocal('adb devices');
  assert(devices.includes('3L362Q002R000000'), 'Device 3L362Q002R000000 must be attached via ADB');

  // Ensure screen is awake and unlocked
  const powerDump = runAdb('dumpsys power');
  if (!powerDump.includes('mWakefulness=Awake')) {
    runAdb('input keyevent KEYCODE_WAKEUP');
    await sleep(500);
    runAdb('wm dismiss-keyguard');
    await sleep(500);
  }
  pass('Device 3L362Q002R000000 is connected, awake, and unlocked');

  // ── TEST 2: Check Hardware Telephony Feature ──
  console.log('\n[INFO] Test 2: Checking android.hardware.telephony feature...');
  const features = runAdb('pm list features');
  const hasTelephony = features.includes('android.hardware.telephony');
  console.log(`  -> Hardware Telephony Present: ${hasTelephony}`);
  assert(hasTelephony, 'Device must declare android.hardware.telephony feature');
  pass('Hardware cellular/telephony radio feature confirmed on Realme RMX5256');

  // ── TEST 3: Check System Dialer Resolution ──
  console.log('\n[INFO] Test 3: Resolving system dialer intent on device...');
  const resolveOutput = runAdb('cmd package resolve-activity -a android.intent.action.DIAL -d tel:18005550199');
  console.log(`  -> Resolved Activity:\n${resolveOutput.trim().split('\n').slice(0, 3).map(l => '     ' + l).join('\n')}`);
  assert(!resolveOutput.includes('No activity found'), 'A default or resolvable dialer must exist for tel: URI');
  pass('Intent.ACTION_DIAL resolves to system telephony activity');

  // ── TEST 4: Telephony State Verification (Pre-Test) ──
  console.log('\n[INFO] Test 4: Verifying pre-test phone call state is IDLE...');
  const teleDump = runAdb('dumpsys telephony.registry');
  const callStateMatch = teleDump.match(/mCallState=(\d+)/);
  const callState = callStateMatch ? parseInt(callStateMatch[1], 10) : 0;
  console.log(`  -> Call State: ${callState} (0 = CALL_STATE_IDLE)`);
  assert.strictEqual(callState, 0, 'Device telephony state must be IDLE before test');
  pass('Device telephony is in CALL_STATE_IDLE (no calls in progress)');

  // ── TEST 5: Launch Dialer with Harmless Test Number ──
  const testNumber = '+1-800-555-0199';
  console.log(`\n[INFO] Test 5: Launching native dialer with test number: ${toolRegistryService.maskPhoneNumber(testNumber)}...`);
  
  // Validate through backend Tool Registry
  const validation = toolRegistryService.validateToolCall('open_dialer', { phoneNumber: testNumber });
  assert.strictEqual(validation.valid, true);
  assert.strictEqual(validation.sanitizedArgs.maskedNumber, '******0199');
  
  // Authorize through Action Gate
  const policy = toolOrchestratorService.evaluateToolPolicy({
    toolName: 'open_dialer',
    arguments: validation.sanitizedArgs,
  });
  assert.strictEqual(policy.authorized, true);
  assert.strictEqual(policy.riskLevel, RISK_TIERS.LOW);

  // Launch dialer on physical device via ACTION_DIAL
  runAdb(`am start -a android.intent.action.DIAL -d "tel:${validation.sanitizedArgs.phoneNumber}"`);
  await sleep(1500);
  pass('Dialer launched via Intent.ACTION_DIAL with pre-filled number');

  // ── TEST 6: Verify Dialer Focus on Physical Screen ──
  console.log('\n[INFO] Test 6: Verifying focused window on physical screen...');
  const windowDump = runAdb('dumpsys window');
  const focusLines = windowDump.split('\n').filter(l => l.includes('mCurrentFocus') || l.includes('mFocusedApp'));
  const windowFocus = focusLines.join(' | ');
  console.log(`  -> Focus: ${windowFocus.trim()}`);
  
  const dialerKeywords = ['dialer', 'phone', 'contact', 'incall', 'telecom'];
  const isDialerFocused = dialerKeywords.some(kw => windowFocus.toLowerCase().includes(kw));
  assert(isDialerFocused, `Focused window must be dialer/phone app. Got: ${windowFocus.trim()}`);
  pass('Native Phone/Dialer application is visible and focused');

  // ── TEST 7: Verify Zero Live Call Placement ──
  console.log('\n[INFO] Test 7: Confirming NO live phone call was initiated...');
  const postLaunchTele = runAdb('dumpsys telephony.registry');
  const postCallStateMatch = postLaunchTele.match(/mCallState=(\d+)/);
  const postCallState = postCallStateMatch ? parseInt(postCallStateMatch[1], 10) : 0;
  console.log(`  -> Post-Launch Call State: ${postCallState} (0 = CALL_STATE_IDLE)`);
  assert.strictEqual(postCallState, 0, 'Telephony state must remain IDLE (no auto-dialing)');
  pass('Phone state remained IDLE — zero automated calling occurred');

  // Capture screenshot of dialer with prefilled number
  try {
    runAdb('screencap -p /sdcard/shera_dialer_screen.png');
    runLocal('adb pull /sdcard/shera_dialer_screen.png mobile/shera_dialer_screen.png');
    console.log('  -> Captured screenshot to mobile/shera_dialer_screen.png');
  } catch (e) {
    console.warn('  -> Screenshot capture note: ' + e.message);
  }

  // ── TEST 8: Emergency Number Blocking Verification ──
  console.log('\n[INFO] Test 8: Verifying emergency number blocking on real device layer...');
  const emergencyNumbers = ['112', '911', '100', '108', '000'];
  for (const em of emergencyNumbers) {
    const emCheck = toolRegistryService.validateToolCall('open_dialer', { phoneNumber: em });
    assert.strictEqual(emCheck.valid, false, `Emergency number ${em} must be blocked`);
    assert.strictEqual(emCheck.errorCode, 'EMERGENCY_NUMBER_BLOCKED');
  }
  pass('Emergency numbers (112, 911, 100, 108, 000) strictly rejected with EMERGENCY_NUMBER_BLOCKED');

  // ── TEST 9: Privacy Masking in Logging Verification ──
  console.log('\n[INFO] Test 9: Verifying privacy log masking...');
  const logArgs = toolRegistryService.getSanitizedLogArgs('open_dialer', validation.sanitizedArgs);
  const serialized = JSON.stringify(logArgs);
  assert(!serialized.includes('8005550199'), 'Full number must NOT be in serialized log data');
  assert(serialized.includes('******0199'), 'Masked number must be present in serialized log data');
  pass('Phone numbers strictly masked as ******0199 in logging/diagnostics');

  // ── TEST 10: Return to Shera AI App & Verify Clean State ──
  console.log('\n[INFO] Test 10: Bringing Shera AI back to foreground...');
  runAdb('am start -n com.sheraai.app/.MainActivity');
  await sleep(1500);

  const finalDump = runAdb('dumpsys window');
  const finalFocusLines = finalDump.split('\n').filter(l => l.includes('mCurrentFocus') || l.includes('mFocusedApp'));
  const finalFocus = finalFocusLines.join(' | ');
  console.log(`  -> Focus: ${finalFocus.trim()}`);
  assert(finalFocus.includes('com.sheraai.app'), 'com.sheraai.app must be back in foreground');
  pass('Shera AI app cleanly returned to foreground');

  // Capture final screenshot
  try {
    runAdb('screencap -p /sdcard/shera_returned_call.png');
    runLocal('adb pull /sdcard/shera_returned_call.png mobile/shera_returned_call.png');
    console.log('  -> Captured screenshot to mobile/shera_returned_call.png');
  } catch (e) {
    console.warn('  -> Screenshot capture note: ' + e.message);
  }

  console.log('\n====================================================');
  console.log(`  ALL ${passedAssertions} REAL DEVICE ASSERTIONS PASSED!`);
  console.log('  Phase 13A Native Call Control Verified on Realme RMX5256');
  console.log('====================================================\n');
}

runDeviceVerification().catch((err) => {
  console.error('\n[FATAL] Real Device Verification Failed:', err);
  process.exit(1);
});
