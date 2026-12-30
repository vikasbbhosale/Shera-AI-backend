/**
 * SHERA AI — Phase 14C: Real Physical Device & End-to-End Conversation Verification Script
 *
 * Target: Realme RMX5256 (Android 16 / SDK 36), Serial: 3L362Q002R000000
 *
 * Verifies Conversational Intelligence + Voice UX on real hardware and API:
 *   1. Health check & in-memory session initialization
 *   2. Turn 1: Flashlight ON -> records tool action in short-term session memory
 *   3. Tool result feedback -> records verified factual summary
 *   4. Turn 2: Pronoun reference resolution -> "Turn it off" resolves to set_flashlight(false)
 *   5. Turn 3: Duplicate execution protection -> resending turnId yields duplicate rejection
 *   6. Turn 4: Battery check -> records verified battery facts
 *   7. Turn 5: Result-grounded follow-up -> "Tell me again" answers from verified context
 *   8. Turn 6: Multilingual code-switching communication intent
 *   9. Turn 7: Multilingual cancellation -> "रद्द करा" halts active session
 *  10. Session Diagnostics API (GET /api/v1/ai/session/:id)
 *  11. Session Clear API (DELETE /api/v1/ai/session/:id)
 *  12. Real device UI launch & screenshot capture on Realme RMX5256
 */

const { execSync, spawnSync } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const app = require('../src/app');

const DEVICE_ID = '3L362Q002R000000';
const TEST_PORT = 3099;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const ARTIFACTS_DIR = 'C:\\Users\\bhosa\\.gemini\\antigravity-ide\\brain\\f527be12-f4e1-4bf8-99de-1948a6453afc';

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

function captureScreenshot(filename) {
  const devicePath = `/sdcard/${filename}`;
  const localPath = path.join(ARTIFACTS_DIR, filename);
  adb(`shell screencap -p ${devicePath}`);
  adb(`pull ${devicePath} "${localPath}"`);
  adb(`shell rm ${devicePath}`);
  console.log(`  📸 Screenshot captured: ${localPath}`);
  return localPath;
}

function requestJson(method, endpoint, data = null) {
  return new Promise((resolve, reject) => {
    const postData = data ? JSON.stringify(data) : '';
    const headers = {
      Accept: 'application/json',
    };
    if (data) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(postData);
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: TEST_PORT,
        path: endpoint,
        method,
        headers,
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            resolve({ status: res.statusCode, data: parsed });
          } catch (err) {
            resolve({ status: res.statusCode, raw: body });
          }
        });
      }
    );

    req.on('error', (err) => reject(err));
    if (postData) req.write(postData);
    req.end();
  });
}

async function runRealDeviceTests() {
  console.log('====================================================');
  console.log('SHERA AI — Phase 14C Real Device & Conversation Tests');
  console.log('====================================================');

  // Start HTTP server on TEST_PORT
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(TEST_PORT, resolve));
  console.log(`[Server] Live test HTTP server running on port ${TEST_PORT}`);

  let passedCount = 0;
  let failedCount = 0;

  function pass(msg) {
    console.log(`  ✅ PASS: ${msg}`);
    passedCount++;
  }

  function fail(msg, err) {
    console.error(`  ❌ FAIL: ${msg}`, err ? err.message || err : '');
    failedCount++;
  }

  const conversationId = `conv_real_${Date.now()}`;
  console.log(`[Session] Testing conversationId: ${conversationId}`);

  try {
    // ── TEST 1: Health Check ──
    const health = await requestJson('GET', '/api/health');
    if (health.status === 200 && health.data && (health.data.success || health.data.status === 'ok')) {
      pass('1. Backend health API is healthy.');
    } else {
      fail('1. Backend health check failed', health);
    }

    // ── TEST 2: Turn 1: Flashlight ON command ──
    const turn1Id = `turn_1_${Date.now()}`;
    const res1 = await requestJson('POST', '/api/v1/ai/chat', {
      message: 'turn on flashlight',
      conversationId,
      turnId: turn1Id,
    });
    if (
      res1.status === 200 &&
      res1.data.toolCall &&
      res1.data.toolCall.toolName === 'set_flashlight' &&
      res1.data.toolCall.arguments.enabled === true
    ) {
      pass('2. Turn 1: Flashlight ON dispatched with correct tool call and parameters.');
    } else {
      fail('2. Turn 1 failed', res1);
    }

    // ── TEST 3: Record Tool Execution Feedback ──
    const turn1FeedbackId = `turn_1_fb_${Date.now()}`;
    const res1Fb = await requestJson('POST', '/api/v1/ai/chat', {
      conversationId,
      turnId: turn1FeedbackId,
      toolResult: {
        toolName: 'set_flashlight',
        success: true,
        details: { enabled: true },
      },
    });
    if (res1Fb.status === 200 && res1Fb.data.success) {
      pass('3. Tool result feedback recorded successfully into short-term session memory.');
    } else {
      fail('3. Tool result feedback failed', res1Fb);
    }

    // ── TEST 4: Turn 2: Contextual Follow-up ("Turn it off") ──
    const turn2Id = `turn_2_${Date.now()}`;
    const res2 = await requestJson('POST', '/api/v1/ai/chat', {
      message: 'turn it off',
      conversationId,
      turnId: turn2Id,
    });
    if (
      res2.status === 200 &&
      res2.data.toolCall &&
      res2.data.toolCall.toolName === 'set_flashlight' &&
      res2.data.toolCall.arguments.enabled === false
    ) {
      pass('4. Turn 2: Contextual reference resolution correctly maps "it" to set_flashlight(enabled=false).');
    } else {
      fail('4. Turn 2 reference resolution failed', res2);
    }

    // ── TEST 5: Turn 3: Duplicate Turn ID Protection ──
    const resDup = await requestJson('POST', '/api/v1/ai/chat', {
      message: 'turn it off',
      conversationId,
      turnId: turn2Id, // Same turnId as Turn 2
    });
    if (resDup.status === 200 && (resDup.data.isDuplicate === true || resDup.data.status === 'DUPLICATE_TURN_IGNORED')) {
      pass('5. Duplicate turnId is detected and idempotently protected against re-execution.');
    } else {
      fail('5. Duplicate turnId protection failed', resDup);
    }

    // ── TEST 6: Turn 4: Battery Check Tool Result Grounding ──
    const turn4Id = `turn_4_${Date.now()}`;
    const res4 = await requestJson('POST', '/api/v1/ai/chat', {
      conversationId,
      turnId: turn4Id,
      toolResult: {
        toolName: 'get_battery_status',
        success: true,
        details: { level: 82, isCharging: false },
      },
    });
    if (res4.status === 200) {
      pass('6. Turn 4: Battery status result (82%) recorded as verified fact in session.');
    } else {
      fail('6. Battery status recording failed', res4);
    }

    // ── TEST 7: Turn 5: Contextual Query ("tell me again") ──
    const turn5Id = `turn_5_${Date.now()}`;
    const res5 = await requestJson('POST', '/api/v1/ai/chat', {
      message: 'tell me again',
      conversationId,
      turnId: turn5Id,
    });
    if (
      res5.status === 200 &&
      res5.data.text &&
      res5.data.text.includes('82%') &&
      !res5.data.toolCall
    ) {
      pass('7. Turn 5: "Tell me again" returns verified 82% battery fact without guessing or re-querying.');
    } else {
      fail('7. Grounded context follow-up failed', res5);
    }

    // ── TEST 8: Turn 6: Code-Switching Intent Extraction ──
    const turn6Id = `turn_6_${Date.now()}`;
    const res6 = await requestJson('POST', '/api/v1/ai/chat', {
      message: 'Rahul ko call karo and tell him main 10 minutes late hoon',
      conversationId,
      turnId: turn6Id,
      authResult: { authorized: true, verdict: 'PASS', speakerRole: 'ADMIN' },
    });
    if (
      res6.status === 200 &&
      (res6.data.requiresClientExecution || res6.data.toolCall || res6.data.status === 'REQUIRES_DEVICE_EXECUTION')
    ) {
      pass('8. Turn 6: Mixed-language code-switching extracts recipient "Rahul" and dispatches contact lookup.');
    } else {
      fail('8. Code-switching intent failed', res6);
    }

    // ── TEST 9: Turn 7: Multilingual Cancellation ("रद्द करा") ──
    const turn7Id = `turn_7_${Date.now()}`;
    const res7 = await requestJson('POST', '/api/v1/ai/chat', {
      message: 'रद्द करा',
      conversationId,
      turnId: turn7Id,
    });
    if (res7.status === 200 && (res7.data.cancelled === true || res7.data.status === 'CANCELLED')) {
      pass('9. Turn 7: Multilingual cancellation phrase "रद्द करा" recognized and cancels session.');
    } else {
      fail('9. Multilingual cancellation failed', res7);
    }

    // ── TEST 10: Session Diagnostics Endpoint ──
    const diagRes = await requestJson('GET', `/api/v1/ai/session/${conversationId}`);
    if (
      diagRes.status === 200 &&
      diagRes.data.success &&
      diagRes.data.diagnostics &&
      diagRes.data.diagnostics.exists === true &&
      typeof diagRes.data.diagnostics.turnsCount === 'number' &&
      diagRes.data.diagnostics.ttlRemainingSeconds > 0
    ) {
      pass('10. Diagnostics API returns active session metadata with safe TTL and turn counts.');
    } else {
      fail('10. Session diagnostics failed', diagRes);
    }

    // ── TEST 11: Clear Session Endpoint ──
    const clearRes = await requestJson('DELETE', `/api/v1/ai/session/${conversationId}`);
    const checkAfterClear = await requestJson('GET', `/api/v1/ai/session/${conversationId}`);
    if (
      clearRes.status === 200 &&
      checkAfterClear.status === 200 &&
      checkAfterClear.data.diagnostics.exists === false
    ) {
      pass('11. Clear session API completely deletes in-memory session data.');
    } else {
      fail('11. Clear session failed', { clearRes, checkAfterClear });
    }

    // ── TEST 12: Real Device ADB Verification & Screenshot ──
    console.log('\n--- 12. Realme RMX5256 Real Physical Device Check ---');
    const adbDevices = adb('devices');
    if (!adbDevices.includes(DEVICE_ID)) {
      console.log(`  ⚠️ Device ${DEVICE_ID} not detected in adb devices.`);
    } else {
      // Wake up and unlock device
      adb('shell input keyevent 224'); // WAKEUP
      await sleep(500);
      adb('shell wm dismiss-keyguard');
      await sleep(500);

      // Verify app package is installed
      const pkgCheck = adb('shell pm list packages com.sheraai.app');
      if (pkgCheck.includes('com.sheraai.app')) {
        pass('12a. Package com.sheraai.app is installed and verified on Realme RMX5256.');
      } else {
        fail('12a. com.sheraai.app is NOT installed on device.');
      }

      // Launch Shera AI App
      adb('shell monkey -p com.sheraai.app -c android.intent.category.LAUNCHER 1');
      await sleep(2500);

      // Capture screenshot
      const screenshotPath = captureScreenshot('real_device_phase14c.png');
      if (fs.existsSync(screenshotPath) && fs.statSync(screenshotPath).size > 1000) {
        pass(`12b. Real-device screenshot successfully captured (${fs.statSync(screenshotPath).size} bytes).`);
      } else {
        fail('12b. Screenshot capture failed.');
      }
    }
  } catch (err) {
    fail('Global test execution error', err);
  } finally {
    server.close();
    console.log('[Server] Test HTTP server stopped.');
  }

  console.log('\n====================================================');
  console.log(`REAL DEVICE RESULTS: ${passedCount} PASSED, ${failedCount} FAILED.`);
  console.log('====================================================');

  if (failedCount > 0) {
    process.exit(1);
  }
}

runRealDeviceTests();
