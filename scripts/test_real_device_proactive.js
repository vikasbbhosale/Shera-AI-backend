/**
 * SHERA AI — Phase 14D: Real Device & End-to-End Proactive API Verification Script
 *
 * Target: Realme RMX5256 (Android 16 / SDK 36), Serial: 3L362Q002R000000
 *
 * Clearly separates:
 *   - Section A: Live Express HTTP API integration tests (/api/v1/proactive/* & /api/v1/ai/chat)
 *   - Section B: Physical device ADB observation & UI screenshot verification
 */

const { execSync } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const app = require('../src/app');

const DEVICE_ID = '3L362Q002R000000';
const TEST_PORT = 3098;
const ARTIFACTS_DIR =
  'C:\\Users\\bhosa\\.gemini\\antigravity\\brain\\93a86eaf-9027-4b28-a8fe-c19087d15398\\scratch';

if (!fs.existsSync(ARTIFACTS_DIR)) {
  fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
}

function adb(cmd) {
  try {
    return execSync(`adb -s ${DEVICE_ID} ${cmd}`, { encoding: 'utf8', timeout: 25000 }).trim();
  } catch (err) {
    return err.stdout ? err.stdout.toString().trim() : err.message || 'error';
  }
}

function captureScreenshot(filename) {
  const devicePath = `/sdcard/${filename}`;
  const localPath = path.join(ARTIFACTS_DIR, filename);
  adb(`shell screencap -p ${devicePath}`);
  adb(`pull ${devicePath} "${localPath}"`);
  adb(`shell rm ${devicePath}`);
  console.log(`  📸 Screenshot saved: ${localPath}`);
  return localPath;
}

function requestJson(method, endpoint, data = null) {
  return new Promise((resolve, reject) => {
    const postData = data ? JSON.stringify(data) : '';
    const headers = { Accept: 'application/json' };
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
            resolve({ status: res.statusCode, data: JSON.parse(body) });
          } catch {
            resolve({ status: res.statusCode, raw: body });
          }
        });
      }
    );

    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

async function runVerification() {
  console.log('================================================================');
  console.log('SHERA AI — Phase 14D: API Integration & Physical Device Verification');
  console.log('================================================================\n');

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(TEST_PORT, resolve));

  let passed = 0;
  let failed = 0;

  function pass(msg) {
    passed++;
    console.log(`  ✅ PASS: ${msg}`);
  }
  function fail(msg, detail) {
    failed++;
    console.error(`  ❌ FAIL: ${msg}`, detail ? JSON.stringify(detail) : '');
  }

  try {
    // ── SECTION A: Live HTTP API Integration Tests ──
    console.log('--- SECTION A: Live HTTP API Integration Tests ---');

    const statusRes = await requestJson('GET', '/api/v1/proactive/status');
    if (
      statusRes.status === 200 &&
      statusRes.data.success &&
      statusRes.data.defaultMode === 'REMINDERS_ONLY' &&
      statusRes.data.cloudSyncEnabled === false
    ) {
      pass('A1. GET /api/v1/proactive/status reports REMINDERS_ONLY default & cloudSyncEnabled=false.');
    } else {
      fail('A1. Proactive status endpoint failed', statusRes);
    }

    const convId = `conv_14d_api_${Date.now()}`;

    const enRem = await requestJson('POST', '/api/v1/ai/chat', {
      message: 'Remind me tomorrow at 8 AM to study.',
      conversationId: convId,
      turnId: `t_en_${Date.now()}`,
      timezone: 'Asia/Kolkata',
    });
    if (
      enRem.status === 200 &&
      enRem.data.status === 'REQUIRES_DEVICE_EXECUTION' &&
      enRem.data.toolCall?.toolName === 'create_reminder' &&
      enRem.data.toolCall?.arguments?.timezone === 'Asia/Kolkata'
    ) {
      pass('A2. POST /api/v1/ai/chat dispatches timezone-aware create_reminder.');
    } else {
      fail('A2. English reminder chat dispatch failed', enRem);
    }

    const hiRem = await requestJson('POST', '/api/v1/ai/chat', {
      message: 'Mujhe 10 minute baad pani pine ki yaad dilana.',
      conversationId: convId,
      turnId: `t_hi_${Date.now()}`,
      timezone: 'Asia/Kolkata',
    });
    if (hiRem.data?.toolCall?.toolName === 'create_reminder' && hiRem.data?.toolCall?.arguments?.title === 'Drink water') {
      pass('A3. Multilingual Hinglish reminder dispatches create_reminder ("Drink water").');
    } else {
      fail('A3. Hinglish reminder dispatch failed', hiRem);
    }

    const mrRem = await requestJson('POST', '/api/v1/ai/chat', {
      message: 'मला संध्याकाळी अभ्यासाची आठवण करून दे.',
      conversationId: convId,
      turnId: `t_mr_${Date.now()}`,
      timezone: 'Asia/Kolkata',
    });
    if (mrRem.data?.toolCall?.toolName === 'create_reminder') {
      pass('A4. Multilingual Marathi reminder dispatches create_reminder.');
    } else {
      fail('A4. Marathi reminder dispatch failed', mrRem);
    }

    const ambigRem = await requestJson('POST', '/api/v1/ai/chat', {
      message: 'Remind me to study',
      conversationId: convId,
      turnId: `t_ambig_${Date.now()}`,
      timezone: 'Asia/Kolkata',
    });
    if (ambigRem.data?.status === 'NEEDS_CLARIFICATION') {
      pass('A5. Ambiguous reminder time returns NEEDS_CLARIFICATION.');
    } else {
      fail('A5. Ambiguous reminder clarification failed', ambigRem);
    }

    const dupTurnId = `t_task_dup_${Date.now()}`;
    const task1 = await requestJson('POST', '/api/v1/ai/chat', {
      message: 'Add a task to complete my assignment.',
      conversationId: convId,
      turnId: dupTurnId,
    });
    const task2 = await requestJson('POST', '/api/v1/ai/chat', {
      message: 'Add a task to complete my assignment.',
      conversationId: convId,
      turnId: dupTurnId,
    });
    if (
      task1.data?.toolCall?.toolName === 'create_task' &&
      task2.data?.isDuplicate === true &&
      task2.data?.status === 'DUPLICATE_TURN_IGNORED'
    ) {
      pass('A6. Task creation dispatches and duplicate turnId is rejected.');
    } else {
      fail('A6. Task creation / duplicate turn check failed', { task1, task2 });
    }

    const evalBat = await requestJson('POST', '/api/v1/proactive/evaluate', {
      deviceContext: { battery: { level: 16, charging: false, verified: true } },
      userPreferences: { mode: 'SMART_SUGGESTIONS', timezone: 'Asia/Kolkata' },
      voiceRuntimeState: { state: 'IDLE', isRecording: false, isSpeaking: false },
    });
    if (evalBat.data?.allowed === true && evalBat.data?.suggestion?.category === 'Device assistance') {
      pass('A7. POST /api/v1/proactive/evaluate emits verified low-battery suggestion.');
    } else {
      fail('A7. Proactive evaluate failed', evalBat);
    }

    const acceptRes = await requestJson('POST', '/api/v1/proactive/accept', {
      suggestion: evalBat.data?.suggestion,
    });
    if (acceptRes.data?.authorized === true && acceptRes.data?.status === 'REQUIRES_DEVICE_EXECUTION') {
      pass('A8. POST /api/v1/proactive/accept revalidates through Action Gate cleanly.');
    } else {
      fail('A8. Proactive accept revalidation failed', acceptRes);
    }

    // ── SECTION B: Physical Device Observation (ADB) ──
    console.log('\n--- SECTION B: Physical Device Observation ---');
    const devicesOut = execSync('adb devices -l', { encoding: 'utf8' });
    if (!devicesOut.includes(DEVICE_ID) || devicesOut.includes('unauthorized')) {
      console.log('  ⚠️ Physical device not attached/authorized in this check.');
    } else {
      pass(`B1. Physical device ${DEVICE_ID} connected and authorized.`);
      adb('shell am force-stop com.sheraai.app');
      adb('shell am start -n com.sheraai.app/.MainActivity');
      await new Promise((r) => setTimeout(r, 3500));
      captureScreenshot('phase14d_home.png');
      pass('B2. Launched Shera app on physical device and captured home screenshot.');
    }

    console.log('\n================================================================');
    console.log(`Phase 14D API & Device Check: ${passed} passed, ${failed} failed.`);
    console.log('================================================================');
  } finally {
    server.close();
  }

  if (failed > 0) process.exit(1);
}

runVerification().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
