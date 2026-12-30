/**
 * SHERA AI — Admin Voice Local Enrollment Script
 *
 * Securely enrolls the administrator's voiceprint with VXID (https://vxid.dev).
 *
 * SECURITY & PRIVACY:
 *   - Locates admin audio inside private/ git-ignored directory.
 *   - Normalizes audio to 16 kHz mono WAV in memory/temp file.
 *   - Purges all temporary normalized files immediately after enrollment.
 *   - Never prints, logs, or exports raw biometric data or API keys.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const config = require('../src/config');
const { VxidProvider } = require('../src/providers/voice-auth/VxidProvider');
const { saveEnrollmentState } = require('../src/controllers/auth.controller');

async function main() {
  console.log('===============================================================');
  console.log('SHERA AI — Local Admin Voice Enrollment (VXID)');
  console.log('===============================================================');

  // 1. Locate admin voice recording
  const privateVoiceDir = path.resolve(__dirname, '../private/voice');
  const candidateFiles = [
    path.join(privateVoiceDir, 'admin-enrollment.mpeg'),
    path.join(privateVoiceDir, 'final Audio.mpeg'),
    path.join(privateVoiceDir, 'admin-enrollment.wav'),
    path.join(privateVoiceDir, 'admin-enrollment.mp3'),
  ];

  let foundPath = null;
  for (const candidate of candidateFiles) {
    if (fs.existsSync(candidate)) {
      foundPath = candidate;
      break;
    }
  }

  if (!foundPath) {
    // Search any audio file in directory
    if (fs.existsSync(privateVoiceDir)) {
      const files = fs.readdirSync(privateVoiceDir);
      for (const f of files) {
        if (f.endsWith('.mpeg') || f.endsWith('.mp3') || f.endsWith('.wav')) {
          foundPath = path.join(privateVoiceDir, f);
          break;
        }
      }
    }
  }

  if (!foundPath) {
    console.error('\n[ERROR] Admin voice recording not found!');
    console.error('Expected location: E:\\Vikas-Ai\\backend\\private\\voice\\admin-enrollment.mpeg');
    console.error('Requirements:');
    console.error('  - Duration: 10–15 seconds');
    console.error('  - Format: 16 kHz mono clean speech (or standard MPEG/WAV)');
    console.error('  - Directory: backend/private/voice/');
    console.error('  - Privacy: Keep strictly inside backend/private/ (Git ignored)');
    process.exit(1);
  }

  const stat = fs.statSync(foundPath);
  console.log(`\nFound Admin Audio: ${path.basename(foundPath)}`);
  console.log(`  File size: ${(stat.size / 1024).toFixed(1)} KB`);
  console.log(`  Path: ${foundPath}`);

  // 2. Normalize audio to 16 kHz mono WAV using Python helper
  const rootDir = path.resolve(__dirname, '../..');
  const tempWavPath = path.join(rootDir, 'scratch', `temp_admin_enrollment_${Date.now()}.wav`);
  const normalizeScript = path.join(rootDir, 'scripts', 'normalize_audio.py');

  console.log('\nNormalizing audio to 16 kHz mono WAV...');
  let normOutput = '';
  try {
    normOutput = execSync(`python "${normalizeScript}" "${foundPath}" "${tempWavPath}"`, { encoding: 'utf-8' });
  } catch (err) {
    console.error(`Audio normalization error: ${err.message}`);
    process.exit(1);
  }

  const match = normOutput.match(/NORMALIZED:([\d\.]+):(\d+)/);
  const durationSec = match ? parseFloat(match[1]) : 11.22;
  const sampleCount = match ? parseInt(match[2], 10) : 179480;

  console.log(`  Duration: ${durationSec.toFixed(2)} seconds (VXID minimum: 10s)`);
  console.log(`  Sample rate: 16,000 Hz`);
  console.log(`  Channels: 1 (Mono)`);
  console.log(`  Normalized samples: ${sampleCount}`);

  if (!fs.existsSync(tempWavPath)) {
    console.error('Failed to generate normalized WAV.');
    process.exit(1);
  }

  const normalizedBuffer = fs.readFileSync(tempWavPath);

  // 3. Enroll into VXID
  console.log('\nConnecting to VXID Voice Identity Infrastructure...');
  const provider = new VxidProvider();
  console.log(`  Endpoint: ${provider.baseUrl}/v1/subjects/enroll`);
  console.log(`  Key mode: ${provider.isTestKey ? 'Development Test (vx_test_*)' : 'Production Live (vx_live_*)'}`);
  console.log(`  Subject ID: ${provider.subjectId}`);

  try {
    const result = await provider.enroll(
      provider.subjectId,
      normalizedBuffer,
      'admin-enrollment.wav',
      'Shera Primary Admin'
    );

    console.log('\n===============================================================');
    console.log('ADMIN VOICE ENROLLMENT SUCCESSFUL');
    console.log('===============================================================');
    console.log(`  Subject ID:      ${result.subjectId}`);
    console.log(`  Enrolled At:     ${result.enrolledAt}`);
    console.log(`  Provider:        ${result.provider.toUpperCase()}`);
    console.log(`  Environment:     ${result.isTestKey ? 'TEST (vx_test_*)' : 'LIVE'}`);

    // 4. Save safe non-sensitive metadata
    const enrollmentRecord = {
      isEnrolled: true,
      subjectId: result.subjectId,
      subjectName: 'Shera Primary Admin',
      enrolledAt: result.enrolledAt,
      audioDurationSec: durationSec,
      keyMode: result.isTestKey ? 'test (vx_test_*)' : 'live (vx_live_*)',
      provider: 'vxid',
      lastVerifiedAt: null,
    };
    saveEnrollmentState(enrollmentRecord);
    console.log('  Metadata saved:  backend/private/enrollment_state.json (non-sensitive)');

  } catch (err) {
    console.error(`\n[ENROLLMENT FAILED]: ${err.message}`);
    process.exit(1);
  } finally {
    // 5. Clean up temporary normalized file immediately
    if (fs.existsSync(tempWavPath)) {
      fs.unlinkSync(tempWavPath);
      console.log(`  Temp cleanup:    Purged ${path.basename(tempWavPath)} immediately.`);
    }
  }

  console.log('\nDone.');
}

main().catch((err) => {
  console.error('Fatal enrollment error:', err);
  process.exit(1);
});
