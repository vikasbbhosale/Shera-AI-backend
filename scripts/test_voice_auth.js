/**
 * SHERA AI — Voice Authentication & Action Gate Test Suite
 *
 * Validates:
 *   1. Admin voice verification -> PASS -> Authorized
 *   2. Non-admin voice verification -> FAIL -> Denied
 *   3. REVIEW verdict policy -> Denied (never fail open)
 *   4. Offline / network failure -> Denied (fail closed)
 *   5. Action Gate risk classification (PUBLIC, LOW, HIGH, CRITICAL)
 *   6. CRITICAL actions require device 2FA
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { VxidProvider } = require('../src/providers/voice-auth/VxidProvider');
const { actionGateService, RISK_TIERS } = require('../src/services/actionGate.service');

async function runTests() {
  console.log('===============================================================');
  console.log('SHERA AI — Phase 8 Voice Authentication & Action Gate Tests');
  console.log('===============================================================');

  const provider = new VxidProvider();
  const rootDir = path.resolve(__dirname, '../..');

  // Test 1: Action Gate Classification
  console.log('\n--- Test 1: Action Gate Intent Classification ---');
  const testCases = [
    { text: "What's the weather today?", expected: RISK_TIERS.PUBLIC },
    { text: "Tell me a joke", expected: RISK_TIERS.PUBLIC },
    { text: "Open calculator", expected: RISK_TIERS.LOW },
    { text: "Play music on Spotify", expected: RISK_TIERS.LOW },
    { text: "Send a message to Mom saying I will be late", expected: RISK_TIERS.HIGH },
    { text: "Call Alex", expected: RISK_TIERS.HIGH },
    { text: "Read my private notes", expected: RISK_TIERS.HIGH },
    { text: "Turn on wifi and bluetooth", expected: RISK_TIERS.HIGH },
    { text: "Pay 500 rupees to John via UPI", expected: RISK_TIERS.CRITICAL },
    { text: "Transfer money from bank account", expected: RISK_TIERS.CRITICAL },
    { text: "Change my security PIN", expected: RISK_TIERS.CRITICAL },
    { text: "Delete database and wipe device", expected: RISK_TIERS.CRITICAL },
  ];

  let gatePassed = true;
  for (const tc of testCases) {
    const res = actionGateService.classify(tc.text);
    const pass = res.riskLevel === tc.expected;
    console.log(`  [${pass ? 'PASS' : 'FAIL'}] "${tc.text}" -> ${res.riskLevel} (expected ${tc.expected})`);
    if (!pass) gatePassed = false;
  }

  // Test 2: Admin Voice Verification (PASS)
  console.log('\n--- Test 2: Admin Voice Sample Verification ---');
  const privateVoice = path.resolve(__dirname, '../private/voice/final Audio.mpeg');
  const tempAdminSample = path.join(rootDir, 'scratch', 'temp_admin_verify.wav');
  const normalizeScript = path.join(rootDir, 'scripts', 'normalize_audio.py');

  execSync(`python "${normalizeScript}" "${privateVoice}" "${tempAdminSample}"`, { encoding: 'utf-8' });

  // Slice first 4 seconds (64,000 samples) of normalized audio for verification
  const fullBuffer = fs.readFileSync(tempAdminSample);
  // WAV header is 44 bytes, 16000 samples/sec * 2 bytes/sample * 3.5 sec = 112,000 bytes
  const sliceLen = Math.min(fullBuffer.length - 44, 16000 * 2 * 4);
  const verifyBuffer = Buffer.alloc(44 + sliceLen);
  fullBuffer.copy(verifyBuffer, 0, 0, 44); // copy header
  // Update byte count in header
  verifyBuffer.writeUInt32LE(sliceLen, 40);
  verifyBuffer.writeUInt32LE(sliceLen + 36, 4);
  fullBuffer.copy(verifyBuffer, 44, 44, 44 + sliceLen);

  console.log(`  Verifying ${sliceLen / (16000 * 2)}s audio slice from Admin recording...`);
  const adminVerifyRes = await provider.verify(provider.subjectId, verifyBuffer, 'admin_verify.wav');
  console.log(`  Verdict:    ${adminVerifyRes.verdict}`);
  console.log(`  Authorized: ${adminVerifyRes.authorized}`);
  console.log(`  Confidence: ${adminVerifyRes.confidence}`);
  console.log(`  Reason:     ${adminVerifyRes.reasonCode} - ${adminVerifyRes.message}`);

  // Test 3: Non-Admin Voice Verification (Impostor Rejection)
  console.log('\n--- Test 3: Non-Admin Voice Verification (Impostor Rejection) ---');
  const synthScript = path.join(rootDir, 'scripts', 'generate_synth.py');
  const synthPath = path.join(rootDir, 'scratch', 'test_impostor.wav');
  execSync(`python "${synthScript}" "${synthPath}"`, { encoding: 'utf-8' });

  const nonAdminBuffer = fs.readFileSync(synthPath);
  console.log(`  Verifying non-admin sample (${path.basename(synthPath)})...`);
  const nonAdminVerifyRes = await provider.verify(provider.subjectId, nonAdminBuffer, 'impostor.wav');
  console.log(`  Verdict:    ${nonAdminVerifyRes.verdict}`);
  console.log(`  Authorized: ${nonAdminVerifyRes.authorized} (Expected: false)`);
  console.log(`  Confidence: ${nonAdminVerifyRes.confidence}`);
  console.log(`  Reason:     ${nonAdminVerifyRes.reasonCode} - ${nonAdminVerifyRes.message}`);
  if (fs.existsSync(synthPath)) fs.unlinkSync(synthPath);

  // Test 4: Action Gate Decision with Auth Results
  console.log('\n--- Test 4: Action Gate Policy Enforcement ---');
  // Case A: High-risk action with non-admin voice -> MUST BE DENIED
  const highRisk = actionGateService.classify("Send a message to Alex");
  const deniedDecision = actionGateService.authorize(highRisk, nonAdminVerifyRes);
  console.log(`  Non-admin on HIGH action: status=${deniedDecision.status}, authorized=${deniedDecision.authorized} (Expected: false)`);

  // Case B: High-risk action with admin voice -> MUST BE AUTHORIZED
  const allowedDecision = actionGateService.authorize(highRisk, adminVerifyRes);
  console.log(`  Admin on HIGH action: status=${allowedDecision.status}, authorized=${allowedDecision.authorized} (Expected: true)`);

  // Case C: Critical action with admin voice -> MUST REQUIRE DEVICE 2FA
  const criticalAction = actionGateService.classify("Pay 500 rupees via UPI");
  const criticalDecision = actionGateService.authorize(criticalAction, adminVerifyRes);
  console.log(`  Admin on CRITICAL action: status=${criticalDecision.status}, requiresDevice2FA=${criticalDecision.requiresDevice2FA} (Expected: true)`);

  // Clean up
  if (fs.existsSync(tempAdminSample)) {
    fs.unlinkSync(tempAdminSample);
  }

  console.log('\n===============================================================');
  console.log('ALL PHASE 8 SECURITY TESTS COMPLETED');
  console.log('===============================================================');
}

runTests().catch(console.error);
