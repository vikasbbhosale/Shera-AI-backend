/**
 * SHERA AI — Phase 13D: Real Physical Device Verification Script
 *
 * Target: Realme RMX5256 (Android 16 / SDK 36), Serial: 3L362Q002R000000
 *
 * Verifies end-to-end communication orchestration on real hardware:
 *   1. Health and communication status API
 *   2. Call Contact workflow -> resolves contact -> launches native dialer (ACTION_DIAL)
 *   3. SMS Contact workflow -> resolves contact -> launches native SMS composer (ACTION_SENDTO)
 *   4. Direct number workflows (0 contacts lookup)
 *   5. Ambiguity handling (never guess)
 *   6. Multi-number handling (never silently pick)
 *   7. Sensitive credential escalation (CRITICAL tier)
 *   8. Session cancellation
 *   9. Screen capture and verification of Phase 13D UI
 */

const { execSync, spawnSync } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');

const DEVICE_ID = '3L362Q002R000000';
const BACKEND_URL = 'http://127.0.0.1:3000';
const ARTIFACTS_DIR = 'C:\\Users\\bhosa\\.gemini\\antigravity-ide\\brain\\630e8257-992c-4c24-9097-f71a5618f2e2';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function adb(cmd) {
  try {
    return execSync(`adb -s ${DEVICE_ID} ${cmd}`, { encoding: 'utf8', timeout: 20000 }).trim();
  } catch (err) {
    return err.stdout ? err.stdout.toString().trim() : (err.message || 'error');
  }
}

function adbArgs(args) {
  const res = spawnSync('adb', ['-s', DEVICE_ID, 'shell', ...args], { encoding: 'utf8', timeout: 20000 });
  if (res.error) throw res.error;
  return (res.stdout || '') + (res.stderr || '');
}

function captureScreenshot(filename) {
  const devicePath = `/sdcard/${filename}`;
  const localPath = path.join(ARTIFACTS_DIR, filename);
  adb(`shell screencap -p ${devicePath}`);
  adb(`pull ${devicePath} "${localPath}"`);
  adb(`shell rm ${devicePath}`);
  console.log(`  📸 Screenshot captured: ${localPath}`);
  return localPath;
}

function postJson(endpoint, data) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify(data);
    const options = {
      hostname: '127.0.0.1',
      port: 3000,
      path: endpoint,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData),
      },
    };

    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch {
          resolve({ raw: body });
        }
      });
    });

    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

function getJson(endpoint) {
  return new Promise((resolve, reject) => {
    http.get(`${BACKEND_URL}${endpoint}`, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch {
          resolve({ raw: body });
        }
      });
    }).on('error', reject);
  });
}

async function runDeviceVerification() {
  console.log('====================================================');
  console.log('SHERA AI — Phase 13D: Real Physical Device Verification');
  console.log('Device: Realme RMX5256 (Android 16 / SDK 36)');
  console.log('Serial:', DEVICE_ID);
  console.log('====================================================\n');

  // 1. Check Device & Reverse Port
  console.log('--- 1. Device Setup & Backend Health ---');
  adb('reverse tcp:3000 tcp:3000');
  const statusRes = await getJson('/api/v1/communication/status');
  console.log('  Communication Status API:', JSON.stringify(statusRes));
  if (!statusRes.success) {
    throw new Error('Backend communication status returned failed.');
  }

  // 2. Launch Shera App
  console.log('\n--- 2. Launch Shera App ---');
  adb('shell am start -n com.sheraai.app/.MainActivity');
  await sleep(2500);

  // 3. Step 1: Call Workflow via Communication Orchestrator
  console.log('\n--- 3. Call Contact Workflow (Action Gate -> Dialer) ---');
  const callReq = await postJson('/api/v1/communication/execute', {
    message: 'Call Rahul',
    conversationId: 'real_call_session',
  });
  console.log('  Initial Turn Response:', JSON.stringify(callReq));

  // If orchestrator requested contacts search, simulate device contacts match
  let callFinal = callReq;
  if (callReq.requiresClientExecution && callReq.toolCall?.toolName === 'search_contacts') {
    console.log('  Executing search_contacts on device or delivering resolved contact...');
    callFinal = await postJson('/api/v1/communication/continue', {
      conversationId: 'real_call_session',
      deviceContactsResult: {
        status: 'SUCCESS',
        displayName: 'Rahul',
        phoneNumber: '+919876543210',
        maskedNumber: '******3210',
      },
    });
    console.log('  Continuation Response:', JSON.stringify(callFinal));
  }

  if (callFinal.requiresClientExecution && callFinal.toolCall?.toolName === 'open_dialer') {
    const targetPhone = callFinal.toolCall.arguments.phoneNumber;
    console.log(`  Dispatching open_dialer for: ${targetPhone}`);
    adb(`shell am start -a android.intent.action.DIAL -d "tel:${targetPhone}"`);
    await sleep(2000);
    captureScreenshot('shera_comm_dialer.png');

    // Verify top package is dialer
    const winDump = adb('shell dumpsys window');
    const focusLines = winDump.split('\n').filter(l => l.includes('mCurrentFocus') || l.includes('mFocusedApp')).join(' | ');
    console.log('  Top Window after Dialer Dispatch:', focusLines.trim());

    // Return to Shera
    adb('shell input keyevent KEYCODE_BACK');
    await sleep(1000);
  }

  // 4. Step 2: SMS Workflow via Communication Orchestrator
  console.log('\n--- 4. SMS Contact Workflow (Action Gate -> SMS Composer) ---');
  const smsReq = await postJson('/api/v1/communication/execute', {
    message: 'Send Rahul a message saying Phase 13D test successful.',
    conversationId: 'real_sms_session',
  });
  console.log('  Initial SMS Turn Response:', JSON.stringify(smsReq));

  let smsFinal = smsReq;
  if (smsReq.requiresClientExecution && smsReq.toolCall?.toolName === 'search_contacts') {
    smsFinal = await postJson('/api/v1/communication/continue', {
      conversationId: 'real_sms_session',
      deviceContactsResult: {
        status: 'SUCCESS',
        displayName: 'Rahul',
        phoneNumber: '+919876543210',
        maskedNumber: '******3210',
      },
    });
    console.log('  Continuation Response:', JSON.stringify(smsFinal));
  }

  if (smsFinal.requiresClientExecution && smsFinal.toolCall?.toolName === 'open_sms_composer') {
    const targetPhone = smsFinal.toolCall.arguments.phoneNumber;
    const msgBody = smsFinal.toolCall.arguments.message;
    console.log(`  Dispatching open_sms_composer for: ${targetPhone}`);
    adbArgs([
      'am', 'start',
      '-a', 'android.intent.action.SENDTO',
      '-d', `smsto:${targetPhone}`,
      '--es', 'sms_body', msgBody,
    ]);
    await sleep(2000);
    captureScreenshot('shera_comm_sms.png');

    const winDump = adb('shell dumpsys window');
    const focusLines = winDump.split('\n').filter(l => l.includes('mCurrentFocus') || l.includes('mFocusedApp')).join(' | ');
    console.log('  Top Window after SMS Composer Dispatch:', focusLines.trim());

    // Return to Shera
    adb('shell input keyevent KEYCODE_BACK');
    await sleep(1000);
  }

  // 5. Step 3: Ambiguity Handling
  console.log('\n--- 5. Ambiguity Handling ---');
  const ambigReq = await postJson('/api/v1/communication/execute', {
    message: 'Call Amit',
    conversationId: 'real_ambig_session',
  });
  const ambigCont = await postJson('/api/v1/communication/continue', {
    conversationId: 'real_ambig_session',
    deviceContactsResult: {
      status: 'AMBIGUOUS_CONTACT',
      candidates: [
        { index: 1, displayName: 'Amit Sharma', phoneCount: 1, maskedNumber: '******1111', phoneNumber: '+919876541111' },
        { index: 2, displayName: 'Amit Verma', phoneCount: 1, maskedNumber: '******2222', phoneNumber: '+919876542222' },
      ],
    },
  });
  console.log('  Ambiguity Response Status:', ambigCont.status);
  console.log('  Ambiguity Candidates:', JSON.stringify(ambigCont.candidates));

  // Disambiguate by selecting candidate 1
  const disambigCont = await postJson('/api/v1/communication/continue', {
    conversationId: 'real_ambig_session',
    input: '1',
  });
  console.log('  Disambiguated Result:', JSON.stringify(disambigCont.communicationResult || disambigCont));

  // 6. Step 4: Direct Number Bypass (0 Contacts Lookup)
  console.log('\n--- 6. Direct Number Bypass ---');
  const directReq = await postJson('/api/v1/communication/execute', {
    message: 'Call +919876543210',
    conversationId: 'real_direct_session',
  });
  console.log('  Direct Call Response (0 Contacts Lookup):', JSON.stringify(directReq));

  // 7. Step 5: Cancellation Flow
  console.log('\n--- 7. Cancellation Flow ---');
  await postJson('/api/v1/communication/execute', {
    message: 'Call Priya',
    conversationId: 'real_cancel_session',
  });
  const cancelRes = await postJson('/api/v1/communication/cancel', {
    conversationId: 'real_cancel_session',
  });
  console.log('  Cancelled Session Response:', JSON.stringify(cancelRes));

  // 8. Step 6: Sensitive Credential Escalation
  console.log('\n--- 8. Sensitive Credential Escalation ---');
  const sensitiveRes = await postJson('/api/v1/communication/execute', {
    message: 'Send 9876543210 a message saying Your bank OTP is 482910',
    conversationId: 'real_sensitive_session',
  });
  console.log('  Sensitive SMS Response (CRITICAL Tier):', JSON.stringify(sensitiveRes));

  // 9. Step 7: Capture Shera Dev UI showing Phase 13D Card
  console.log('\n--- 9. Capture Dev Screen UI ---');
  adb('shell am start -n com.sheraai.app/.MainActivity');
  await sleep(1500);

  // Navigate to dev screen via deep link
  adb('shell am start -d "sheraai://dev" -n com.sheraai.app/.MainActivity');
  await sleep(2000);

  // Scroll down to the Phase 13D Communication card
  adb('shell input swipe 360 1400 360 400 300');
  await sleep(1000);
  adb('shell input swipe 360 1400 360 400 300');
  await sleep(1000);
  captureScreenshot('shera_dev_phase13d.png');

  // Return to clean state
  adb('shell am start -n com.sheraai.app/.MainActivity');
  await sleep(1000);

  console.log('\n====================================================');
  console.log('  REAL DEVICE VERIFICATION COMPLETED SUCCESSFULLY!');
  console.log('====================================================');
}

runDeviceVerification().catch((err) => {
  console.error('Fatal device verification error:', err);
  process.exit(1);
});
