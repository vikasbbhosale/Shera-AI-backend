/**
 * SHERA AI — Speech Controller
 *
 * Handles speech-to-text API requests.
 * Validates uploaded audio, routes to the active SpeechProvider (Groq primary / OpenAI fallback),
 * and returns transcription with detected language and duration.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const logger = require('../utils/logger');
const { getSpeechProvider } = require('../providers/speech');
const { actionGateService } = require('../services/actionGate.service');

/**
 * POST /api/v1/speech/transcribe
 *
 * Accepts:
 *   1. Multipart form-data with file field "audio"
 *   2. JSON body with { audioBase64: string, format?: string }
 *
 * Response: { success, data: { text, language, duration, provider } }
 */
async function transcribe(req, res) {
  let tempFilePath = null;
  let shouldCleanup = false;

  try {
    let filePath;
    let size = 0;
    let filename = 'audio.m4a';

    if (req.body?.audioBase64 || (typeof req.body?.audio === 'string' && req.body.audio.length > 50)) {
      const base64Data = req.body.audioBase64 || req.body.audio;
      const cleanBase64 = base64Data.replace(/^data:audio\/\w+;base64,/, '');
      const buffer = Buffer.from(cleanBase64, 'base64');
      size = buffer.length;

      const format = req.body?.format || 'm4a';
      filename = `upload_${Date.now()}.${format}`;
      tempFilePath = path.join(os.tmpdir(), filename);
      fs.writeFileSync(tempFilePath, buffer);
      filePath = tempFilePath;
      shouldCleanup = true;

      logger.info('Speech transcription request received (base64).', {
        filename,
        sizeBytes: size,
      });
    } else if (req.file) {
      filePath = req.file.path;
      size = req.file.size;
      filename = req.file.originalname;
      shouldCleanup = true;

      logger.info('Speech transcription request received (multipart).', {
        filename,
        mimetype: req.file.mimetype,
        sizeBytes: size,
      });
    } else {
      return res.status(400).json({
        success: false,
        error: { message: 'No audio provided. Send audioBase64 or multipart audio file with field "audio".' },
      });
    }

    // Validate empty file
    if (size === 0) {
      if (shouldCleanup) cleanupFile(filePath);
      return res.status(400).json({
        success: false,
        error: { message: 'Audio file is empty (0 bytes).' },
      });
    }

    // Validate file size (max 25 MB)
    const MAX_SIZE = 25 * 1024 * 1024;
    if (size > MAX_SIZE) {
      if (shouldCleanup) cleanupFile(filePath);
      return res.status(413).json({
        success: false,
        error: { message: `File too large. Maximum size is 25 MB. Got ${(size / 1024 / 1024).toFixed(1)} MB.` },
      });
    }

    // Phase 15E.1: Enforce global owner-only voice policy when request originates from voice
    if (req.body?.origin === 'voice' || req.body?.enforceOwnerVoice === true) {
      const ownerGate = actionGateService.authorizeVoiceOwner(
        { riskLevel: 'PUBLIC' },
        req.body?.ownerVerificationProof || null
      );
      if (!ownerGate.authorized) {
        if (shouldCleanup) cleanupFile(filePath);
        return res.status(403).json({
          success: false,
          status: 'OWNER_VERIFICATION_REQUIRED',
          error: { code: 'OWNER_VERIFICATION_REQUIRED', message: ownerGate.message },
        });
      }
    }

    // Transcribe via active SpeechProvider
    const provider = getSpeechProvider();

    if (!provider.configured) {
      if (shouldCleanup) cleanupFile(filePath);
      return res.status(503).json({
        success: false,
        error: { message: 'Speech-to-text service is not configured. Missing API credentials (GROQ_API_KEY).' },
      });
    }

    const result = await provider.transcribe(filePath, {
      language: req.body?.language || undefined,
    });

    // Clean up uploaded file
    if (shouldCleanup) cleanupFile(filePath);

    return res.json({
      success: true,
      data: {
        text: result.text,
        language: result.language,
        duration: result.duration,
        provider: result.provider || 'groq',
      },
    });
  } catch (error) {
    logger.error('Speech transcription controller error.', { message: error.message, status: error.status });

    // Ensure temp files are cleaned up on error
    if (shouldCleanup && tempFilePath) {
      cleanupFile(tempFilePath);
    }
    if (req.file?.path) {
      cleanupFile(req.file.path);
    }

    const statusCode = error.status || 500;
    return res.status(statusCode).json({
      success: false,
      error: { message: error.message || 'Transcription failed.' },
    });
  }
}

/**
 * Safely remove an uploaded file.
 */
function cleanupFile(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (err) {
    logger.warn('Failed to clean up uploaded file.', { path: filePath, error: err.message });
  }
}

module.exports = { transcribe };
