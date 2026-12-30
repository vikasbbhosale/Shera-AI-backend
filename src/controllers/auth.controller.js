/**
 * SHERA AI — Voice Authentication & Action Authorization Controller
 *
 * Exposes endpoints for:
 *   - POST /api/v1/auth/voice/enroll   (Admin voice enrollment)
 *   - POST /api/v1/auth/voice/verify   (Speaker verification)
 *   - POST /api/v1/auth/action/evaluate (Action gate intent classification)
 *   - GET  /api/v1/auth/voice/status   (Safe provider and enrollment status)
 *
 * SECURITY:
 *   - Never logs or exposes raw audio, API keys, or biometric embeddings.
 *   - Temporary files are purged immediately.
 *   - Fails closed on error.
 */

const fs = require('fs');
const path = require('path');
const config = require('../config');
const logger = require('../utils/logger');
const { getVoiceAuthProvider } = require('../providers/voice-auth');
const { actionGateService } = require('../services/actionGate.service');

// Safe local enrollment metadata file (located in gitignored backend/private/)
const ENROLLMENT_STATE_FILE = path.resolve(__dirname, '../../private/enrollment_state.json');

/**
 * Read non-sensitive enrollment metadata from disk.
 */
function getEnrollmentState() {
  try {
    if (fs.existsSync(ENROLLMENT_STATE_FILE)) {
      const data = fs.readFileSync(ENROLLMENT_STATE_FILE, 'utf-8');
      return JSON.parse(data);
    }
  } catch (err) {
    logger.warn(`[AuthController] Could not read enrollment state: ${err.message}`);
  }
  return {
    isEnrolled: false,
    subjectId: config.vxidSubjectId || 'shera-admin-primary',
    enrolledAt: null,
  };
}

/**
 * Save safe non-sensitive enrollment metadata to disk.
 */
function saveEnrollmentState(state) {
  try {
    const dir = path.dirname(ENROLLMENT_STATE_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(ENROLLMENT_STATE_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch (err) {
    logger.error(`[AuthController] Failed to persist enrollment state: ${err.message}`);
  }
}

/**
 * Helper to delete a temporary file safely.
 */
function cleanupFile(filePath) {
  if (filePath && fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
    } catch (_) {}
  }
}

/**
 * POST /api/v1/auth/voice/enroll
 * Enroll the primary admin speaker voiceprint.
 */
async function enrollAdminVoice(req, res) {
  const provider = getVoiceAuthProvider();
  let tempFilePath = null;

  try {
    let audioBuffer = null;
    let filename = 'admin-enrollment.wav';

    if (req.file) {
      tempFilePath = req.file.path;
      audioBuffer = req.file.buffer || fs.readFileSync(req.file.path);
      filename = req.file.originalname || filename;
    } else if (req.body && req.body.audioBase64) {
      audioBuffer = Buffer.from(req.body.audioBase64, 'base64');
      filename = req.body.filename || 'admin-enrollment.wav';
    } else {
      return res.status(400).json({
        success: false,
        error: 'Missing enrollment audio. Provide multipart file or audioBase64 string.',
      });
    }

    if (!audioBuffer || audioBuffer.length < 1000) {
      cleanupFile(tempFilePath);
      return res.status(400).json({
        success: false,
        error: 'Invalid or empty audio sample.',
      });
    }

    const subjectId = req.body.subjectId || config.vxidSubjectId || 'shera-admin-primary';
    const subjectName = req.body.subjectName || 'Shera Admin';

    // Call VXID enrollment
    const result = await provider.enroll(subjectId, audioBuffer, filename, subjectName);

    // Persist safe non-sensitive metadata
    const enrollmentRecord = {
      isEnrolled: true,
      subjectId,
      subjectName,
      enrolledAt: result.enrolledAt || new Date().toISOString(),
      keyMode: config.vxidIsTestKey ? 'test (vx_test_*)' : 'live (vx_live_*)',
      provider: 'vxid',
    };
    saveEnrollmentState(enrollmentRecord);

    // Clean up temporary files immediately
    cleanupFile(tempFilePath);

    return res.status(200).json({
      success: true,
      message: 'Admin voice enrolled successfully.',
      data: enrollmentRecord,
    });
  } catch (err) {
    cleanupFile(tempFilePath);
    logger.error(`[AuthController] Admin voice enrollment failed: ${err.message}`);
    return res.status(500).json({
      success: false,
      error: err.message || 'Voice enrollment failed.',
    });
  }
}

/**
 * POST /api/v1/auth/voice/verify
 * Verify a speaker sample against the enrolled admin voiceprint.
 */
async function verifyAdminVoice(req, res) {
  const provider = getVoiceAuthProvider();
  let tempFilePath = null;

  try {
    let audioBuffer = null;
    let filename = 'verify.wav';

    if (req.file) {
      tempFilePath = req.file.path;
      audioBuffer = req.file.buffer || fs.readFileSync(req.file.path);
      filename = req.file.originalname || filename;
    } else if (req.body && req.body.audioBase64) {
      audioBuffer = Buffer.from(req.body.audioBase64, 'base64');
      filename = req.body.filename || 'verify.wav';
    } else {
      return res.status(400).json({
        authorized: false,
        verdict: 'FAIL',
        error: 'Missing verification audio. Provide multipart file or audioBase64 string.',
      });
    }

    if (!audioBuffer || audioBuffer.length < 500) {
      cleanupFile(tempFilePath);
      return res.status(400).json({
        authorized: false,
        verdict: 'FAIL',
        error: 'Invalid or empty audio sample.',
      });
    }

    const subjectId = req.body.subjectId || config.vxidSubjectId || 'shera-admin-primary';

    // Verify against VXID
    const authResult = await provider.verify(subjectId, audioBuffer, filename);

    // Clean up temporary files immediately
    cleanupFile(tempFilePath);

    // If an action command was passed, evaluate authorization through the Action Gate
    let actionDecision = null;
    if (req.body.commandText) {
      const classification = actionGateService.classify(req.body.commandText);
      actionDecision = actionGateService.authorize(classification, authResult);
    }

    return res.status(200).json({
      success: true,
      authorized: authResult.authorized,
      verdict: authResult.verdict,
      confidence: authResult.confidence,
      reasonCode: authResult.reasonCode,
      message: authResult.message,
      isTestKey: authResult.isTestKey,
      actionDecision,
    });
  } catch (err) {
    cleanupFile(tempFilePath);
    logger.error(`[AuthController] Speaker verification failed: ${err.message}`);
    return res.status(500).json({
      authorized: false,
      verdict: 'FAIL',
      reasonCode: 'SERVER_ERROR',
      error: 'Voice verification processing failed.',
    });
  }
}

/**
 * POST /api/v1/auth/action/evaluate
 * Evaluate command text against the Shera Action Gate to determine risk tier.
 */
async function evaluateAction(req, res) {
  try {
    const command = req.body?.commandText || req.body?.text || '';
    const classification = actionGateService.classify(command);
    return res.status(200).json({
      success: true,
      commandText: command,
      classification,
    });
  } catch (err) {
    logger.error(`[AuthController] Action evaluation error: ${err.message}`);
    return res.status(500).json({
      success: false,
      error: 'Failed to evaluate action policy.',
    });
  }
}

/**
 * GET /api/v1/auth/voice/status
 * Return non-sensitive provider and admin enrollment status.
 */
async function getVoiceAuthStatus(req, res) {
  try {
    const state = getEnrollmentState();
    return res.status(200).json({
      success: true,
      provider: 'vxid',
      configured: config.vxidConfigured,
      keyMode: config.vxidIsTestKey ? 'test (vx_test_*)' : (config.vxidConfigured ? 'live (vx_live_*)' : 'unconfigured'),
      isEnrolled: state.isEnrolled,
      subjectId: state.subjectId,
      enrolledAt: state.enrolledAt,
      actionGateActive: true,
      riskTiers: ['PUBLIC', 'LOW', 'HIGH', 'CRITICAL'],
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: 'Failed to retrieve voice auth status.',
    });
  }
}

module.exports = {
  enrollAdminVoice,
  verifyAdminVoice,
  evaluateAction,
  getVoiceAuthStatus,
  getEnrollmentState,
  saveEnrollmentState,
};
