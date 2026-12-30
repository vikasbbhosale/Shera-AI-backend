/**
 * SHERA AI — Phase 15E.1 Verification Suite
 * Global Admin-Only Voice Authentication & Follow-Up Disablement Checks
 */

const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const { actionGateService, GLOBAL_OWNER_ONLY_VOICE_POLICY, SOLE_ADMIN_ID, SOLE_ADMIN_NAME } = require('../src/services/actionGate.service');

const ROOT = path.resolve(__dirname, '../..');
let passed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}: ${err.message}`);
    process.exitCode = 1;
  }
}

console.log('\n=== SHERA Phase 15E.1 Owner-Only Voice Auth Verification ===');

test('1. Global owner-only policy enforces Vikas Bhosale across ALL risk tiers', () => {
  assert.strictEqual(GLOBAL_OWNER_ONLY_VOICE_POLICY, true);
  assert.strictEqual(SOLE_ADMIN_ID, 'shera-admin-primary');
  assert.strictEqual(SOLE_ADMIN_NAME, 'Vikas Bhosale');
  for (const tier of ['PUBLIC', 'LOW', 'HIGH', 'CRITICAL']) {
    const denied = actionGateService.authorizeVoiceOwner({ riskLevel: tier }, null);
    assert.strictEqual(denied.authorized, false);
    assert.strictEqual(denied.status, 'OWNER_VERIFICATION_REQUIRED');

    const spoofed = actionGateService.authorizeVoiceOwner({ riskLevel: tier }, { authorized: true, verdict: 'REVIEW' });
    assert.strictEqual(spoofed.authorized, false);

    const wrongOwner = actionGateService.authorizeVoiceOwner(
      { riskLevel: tier },
      { authorized: true, verdict: 'PASS', ownerId: 'attacker', commandId: 'cmd_1', tokenId: 'tok_1' }
    );
    assert.strictEqual(wrongOwner.authorized, false);

    const ok = actionGateService.authorizeVoiceOwner(
      { riskLevel: tier },
      { authorized: true, verdict: 'PASS', ownerId: SOLE_ADMIN_ID, commandId: 'cmd_1', tokenId: 'tok_1' }
    );
    assert.strictEqual(ok.authorized, true);
  }
});

test('2. Backend speech & AI controllers gate origin="voice" before STT/fast-paths/AI', () => {
  const speechSrc = fs.readFileSync(path.join(ROOT, 'backend/src/controllers/speech.controller.js'), 'utf8');
  assert.ok(speechSrc.includes('authorizeVoiceOwner'), 'speech.controller must enforce authorizeVoiceOwner');
  assert.ok(speechSrc.includes('OWNER_VERIFICATION_REQUIRED'), 'speech.controller must return OWNER_VERIFICATION_REQUIRED');

  const aiSrc = fs.readFileSync(path.join(ROOT, 'backend/src/controllers/ai.controller.js'), 'utf8');
  assert.ok(aiSrc.includes('authorizeVoiceOwner'), 'ai.controller must enforce authorizeVoiceOwner');
  assert.ok(aiSrc.indexOf('authorizeVoiceOwner') < aiSrc.indexOf('resolveDeterministicDeviceCommand'), 'Owner gate must run BEFORE fast-path commands');
});

test('3. VoiceRuntimeService disables unrestricted follow-up and gates STT/AI/Tool with native tokens', () => {
  const rtSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/services/VoiceRuntimeService.ts'), 'utf8');
  assert.ok(rtSrc.includes('stopAndVerifyCommand'), 'Must run native speaker verification before STT');
  assert.ok(rtSrc.includes("consumeVoiceAuthToken(cmdId, 'CLOUD_STT')"), 'Must consume CLOUD_STT token');
  assert.ok(rtSrc.includes("consumeVoiceAuthToken(cmdId, 'AI_UNDERSTANDING')"), 'Must consume AI_UNDERSTANDING token');
  assert.ok(rtSrc.includes("consumeVoiceAuthToken(cmdId, 'DEVICE_EXECUTION')"), 'Must consume DEVICE_EXECUTION token');
  assert.ok(rtSrc.includes('private readonly followUpEnabled: boolean = false'), 'followUpEnabled must be permanently false');
  assert.ok(!rtSrc.includes('void this.startListening()'), 'Automatic follow-up restart must be removed');
});

test('4. CompanionPanel UI disables follow-up listening switch', () => {
  const cpSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/components/shera/CompanionPanel.tsx'), 'utf8');
  assert.ok(cpSrc.includes('Follow-Up Listening (Disabled)'), 'CompanionPanel must show disabled label');
  assert.ok(cpSrc.includes('value={false}') && cpSrc.includes('disabled'), 'Switch must be locked OFF');
});

test('5. Backup exclusions cover shera_admin_voice.db', () => {
  const b1 = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/res/xml/backup_rules.xml'), 'utf8');
  const b2 = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/res/xml/data_extraction_rules.xml'), 'utf8');
  assert.ok(b1.includes('shera_admin_voice.db'), 'backup_rules.xml must exclude shera_admin_voice.db');
  assert.ok(b2.includes('shera_admin_voice.db'), 'data_extraction_rules.xml must exclude shera_admin_voice.db');
});

test('6. Bundled official CAM++ ONNX model matches verified SHA-256 and size', () => {
  const modelPath = path.join(ROOT, 'mobile/android/app/src/main/assets/campplus_sv_zh_en_16k.onnx');
  assert.ok(fs.existsSync(modelPath), 'CAM++ ONNX asset must exist');
  const buf = fs.readFileSync(modelPath);
  assert.strictEqual(buf.length, 28281165, 'Exact asset size mismatch');
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  assert.strictEqual(sha, '53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b', 'SHA-256 mismatch');
});

test('7. Kotlin modules protect embeddings and enforce BiometricPrompt on mutations', () => {
  const repoSrc = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/voiceauth/AdminVoiceRepository.kt'), 'utf8');
  assert.ok(repoSrc.includes('AES/GCM/NoPadding'), 'Repository must use AES-256-GCM');
  assert.ok(repoSrc.includes('AndroidKeyStore'), 'Repository must use AndroidKeyStore');

  const modSrc = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/modules/AdminVoiceModule.kt'), 'utf8');
  assert.ok(modSrc.includes('FLAG_SECURE'), 'Module must enforce FLAG_SECURE');
  assert.ok(modSrc.includes('isProtectedMemoryScreenActive'), 'Module must activate accessibility guard');
  assert.ok(modSrc.includes('hasValidAdminBiometricGrant'), 'Enrollment/deletion must require BiometricPrompt grant');

  const pkgSrc = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/modules/SheraPackage.kt'), 'utf8');
  assert.ok(pkgSrc.includes('AdminVoiceModule(reactContext)'), 'AdminVoiceModule must be registered in SheraPackage');
});

test('8. Phase 15E.1.1 enrollment recovery, dedicated 30m/10m timeouts, and unchanged vault timeout', () => {
  const polSrc = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/voiceauth/VoiceSecurityPolicy.kt'), 'utf8');
  assert.ok(polSrc.includes('ENROLLMENT_SESSION_TIMEOUT_MS = 1_800_000L'));
  assert.ok(polSrc.includes('ENROLLMENT_IDLE_TIMEOUT_MS = 600_000L'));
  assert.ok(polSrc.includes('VOICE_TEST_SESSION_TIMEOUT_MS = 1_800_000L'));
  assert.ok(polSrc.includes('TOKEN_TTL_MS = 15_000L'));
  assert.ok(polSrc.includes('ADMIN_BIOMETRIC_GRANT_MS = 30_000L'));

  const repoSrc = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/voiceauth/AdminVoiceRepository.kt'), 'utf8');
  const verMatch = repoSrc.match(/DATABASE_VERSION\s*=\s*(\d+)/);
  assert.ok(verMatch && Number(verMatch[1]) >= 4, 'AdminVoiceRepository DATABASE_VERSION must be >= 4');
  assert.ok(repoSrc.includes('enrollment_checkpoints'));
  assert.ok(repoSrc.includes('voice_calibration_results'));
  assert.ok(repoSrc.includes('supplemental_voice_templates'));

  const modSrc = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/modules/AdminVoiceModule.kt'), 'utf8');
  assert.ok(modSrc.includes('pauseAndScrubRam()'));
  assert.ok(modSrc.includes('authenticateForEnrollment'));
  assert.ok(modSrc.includes('authenticateForVoiceTest'));

  const uiSrc = fs.readFileSync(path.join(ROOT, 'mobile/src/app/admin-voice.tsx'), 'utf8');
  assert.ok(uiSrc.includes('Pause Enrollment'));
  assert.ok(uiSrc.includes('Resume Enrollment'));
  assert.ok(uiSrc.includes('Retry Current'));
  assert.ok(uiSrc.includes('Continue Saved Enrollment'));
  assert.ok(uiSrc.includes('Restart Enrollment'));

  // Personal Memory Vault 30s timeout MUST remain completely unchanged!
  const memMod = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/modules/SheraMemoryModule.kt'), 'utf8');
  assert.ok(memMod.includes('UNLOCK_SESSION_MS = 30_000L'));
  const memCrypto = fs.readFileSync(path.join(ROOT, 'mobile/android/app/src/main/java/com/sheraai/app/memory/SheraMemoryCrypto.kt'), 'utf8');
  assert.ok(memCrypto.includes('AUTH_VALIDITY_SECONDS = 30'));
});

console.log(`\nPhase 15E.1 suite result: ${passed}/8 passed.\n`);
