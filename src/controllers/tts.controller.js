/**
 * SHERA AI — TTS Controller (Phase 14B)
 *
 * Exposes endpoints for:
 *   POST /api/v1/tts/synthesize -> Synthesize speech via ElevenLabs with Android Native fallback metadata
 *   GET  /api/v1/tts/stream/:id -> Stream short-lived MP3 audio buffer
 *   GET  /api/v1/tts/status     -> Check TTS router configuration status (safe/masked)
 */

const ttsRouterService = require('../services/ttsRouter.service');
const logger = require('../utils/logger');

/**
 * POST /api/v1/tts/synthesize
 * Synthesize text into audio via ElevenLabs, or report fallback to Android Native TTS.
 */
async function synthesize(req, res) {
  try {
    const {
      text,
      language,
      mode,
      sttLanguage,
      preferredLanguage,
      previousLanguage,
      voiceId,
      modelId,
      speechRate,
      style,
      forceFallback,
      cloudPreference,
    } = req.body || {};

    if (!text || typeof text !== 'string' || !text.trim()) {
      return res.status(400).json({
        success: false,
        errorCode: 'INVALID_INPUT',
        errorMessage: 'Field "text" is required and must be non-empty.',
        fallbackToNative: true,
      });
    }

    const result = await ttsRouterService.routeSynthesis(text, {
      language,
      mode,
      sttLanguage,
      preferredLanguage,
      previousLanguage,
      voiceId,
      modelId,
      speechRate,
      style,
      forceFallback,
      cloudPreference,
    });

    return res.status(200).json(result);
  } catch (err) {
    logger.error('[TtsController] Error in synthesize:', err);
    return res.status(500).json({
      success: false,
      errorCode: 'TTS_SYNTHESIS_ERROR',
      errorMessage: err.message || 'Internal error during speech synthesis.',
      fallbackToNative: true,
    });
  }
}

/**
 * GET /api/v1/tts/stream/:id
 * Delivers single-use, short-lived MP3 stream to mobile audio player.
 */
function streamAudio(req, res) {
  try {
    const streamId = req.params.id;
    if (!streamId) {
      return res.status(400).send('Missing stream id.');
    }

    const streamItem = ttsRouterService.consumeStream(streamId);
    if (!streamItem) {
      return res.status(404).json({
        success: false,
        errorCode: 'STREAM_NOT_FOUND_OR_EXPIRED',
        errorMessage: 'Audio stream was not found or has already expired.',
      });
    }

    res.set({
      'Content-Type': streamItem.contentType || 'audio/mpeg',
      'Content-Length': streamItem.buffer.length,
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      'Pragma': 'no-cache',
      'Expires': '0',
    });

    return res.end(streamItem.buffer);
  } catch (err) {
    logger.error('[TtsController] Error in streamAudio:', err);
    return res.status(500).send('Audio streaming error.');
  }
}

/**
 * GET /api/v1/tts/status
 * Non-sensitive configuration telemetry.
 */
function getStatus(req, res) {
  const status = ttsRouterService.getStatus();
  return res.status(200).json(status);
}

/**
 * GET /api/v1/tts/voices
 * Discover available cloud Indian & account voices without exposing credentials.
 */
async function listVoices(req, res) {
  try {
    const result = await ttsRouterService.discoverCloudVoices();
    return res.status(200).json(result);
  } catch (err) {
    logger.error('[TtsController] Error in listVoices:', err);
    return res.status(500).json({
      success: false,
      errorCode: 'VOICE_DISCOVERY_ERROR',
      errorMessage: err.message || 'Failed to inspect cloud voices.',
    });
  }
}

module.exports = {
  synthesize,
  streamAudio,
  getStatus,
  listVoices,
};
