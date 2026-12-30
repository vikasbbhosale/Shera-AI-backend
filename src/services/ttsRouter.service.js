/**
 * SHERA AI — TTS Router Service (Phase 14B)
 *
 * Implements the server-side Voice Router:
 *   AI RESPONSE
 *        ↓
 *   TTS ROUTER
 *        ↓
 *   ┌─────────────────────────────┐
 *   │ ElevenLabs Premium TTS      │
 *   │ Primary                     │
 *   └──────────────┬──────────────┘
 *                  │ failure / unavailable / timeout
 *                  ↓
 *   ┌─────────────────────────────┐
 *   │ Android Native TTS          │
 *   │ Fallback                    │
 *   └─────────────────────────────┘
 *
 * Manages short-lived private in-memory audio buffers (TTL 60s) for streaming
 * to mobile clients without permanent storage or privacy leakage.
 */

const crypto = require('crypto');
const config = require('../config');
const logger = require('../utils/logger');
const { getTtsProvider, TTS_ERROR_CODES } = require('../providers/tts');
const indianVoiceRouter = require('./indianVoiceRouter.service');
const speechNormalizer = require('./speechNormalizer.service');

const STREAM_TTL_MS = 60 * 1000; // 60 seconds TTL
const MAX_STREAMS = 20; // Bounded in-memory queue

class TtsRouterService {
  constructor() {
    this.streams = new Map(); // streamId -> { buffer, contentType, expiresAt, createdAt }
    this.cleanupTimer = setInterval(() => this.cleanupExpiredStreams(), 15000);
    if (this.cleanupTimer.unref) this.cleanupTimer.unref();
  }

  /**
   * Store temporary audio buffer for streaming.
   * @param {Buffer} buffer - MP3 audio data
   * @param {string} contentType - 'audio/mpeg'
   * @returns {string} streamId
   */
  storeStream(buffer, contentType = 'audio/mpeg') {
    // Evict oldest if capacity reached
    if (this.streams.size >= MAX_STREAMS) {
      const oldestKey = this.streams.keys().next().value;
      if (oldestKey) this.streams.delete(oldestKey);
    }

    const streamId = `stream_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    this.streams.set(streamId, {
      buffer,
      contentType,
      createdAt: Date.now(),
      expiresAt: Date.now() + STREAM_TTL_MS,
    });
    return streamId;
  }

  /**
   * Retrieve audio stream buffer by ID and immediately consume/delete.
   * @param {string} streamId
   * @returns {{ buffer: Buffer, contentType: string } | null}
   */
  consumeStream(streamId) {
    if (!this.streams.has(streamId)) {
      return null;
    }
    const item = this.streams.get(streamId);
    if (Date.now() > item.expiresAt) {
      this.streams.delete(streamId);
      return null;
    }
    // Delete after single consumption for strict privacy
    this.streams.delete(streamId);
    return {
      buffer: item.buffer,
      contentType: item.contentType,
    };
  }

  /**
   * Clean up expired in-memory streams.
   */
  cleanupExpiredStreams() {
    const now = Date.now();
    for (const [id, item] of this.streams.entries()) {
      if (now > item.expiresAt) {
        this.streams.delete(id);
      }
    }
  }

  /**
   * Route and synthesize text using Indian language detection, speech normalization,
   * ElevenLabs primary (when verified Indian voice exists), and Android Native Indian fallback.
   *
   * @param {string} text - Response text
   * @param {Object} options
   * @returns {Promise<Object>} Synthesis routing result
   */
  async routeSynthesis(text, options = {}) {
    const startTime = Date.now();
    const elevenLabs = getTtsProvider('elevenlabs');

    // 1. Detect target Indian locale & mixed mode
    const detection = indianVoiceRouter.detectLanguageAndMode({
      text,
      sttLanguage: options.sttLanguage,
      preferredLanguage: options.preferredLanguage || options.language,
      previousLanguage: options.previousLanguage,
      contextLanguage: options.contextLanguage,
    });

    // 2. Normalize text for Indian pronunciation (never mutates displayText)
    const { displayText, spokenText } = speechNormalizer.normalizeForSpeech(text, {
      locale: detection.locale,
      mode: detection.mode,
    });

    // 3. Resolve appropriate model & Indian voice ID
    const resolvedVoice = indianVoiceRouter.resolveVoiceAndModel({
      locale: detection.locale,
      mode: detection.mode,
      requestedVoiceId: options.voiceId,
      requestedModelId: options.modelId,
    });

    // 4. Honor offline-only / forced fallback / missing verified Indian cloud voice
    if (options.forceFallback || options.cloudPreference === 'offline_only') {
      const reason = options.cloudPreference === 'offline_only' ? 'OFFLINE_PREFERENCE_SELECTED' : 'FORCED_FALLBACK';
      return {
        success: false,
        provider: 'elevenlabs',
        fallbackProvider: 'android_native',
        fallbackToNative: true,
        errorCode: reason,
        errorMessage: 'Using Android Native Indian TTS voice.',
        audioAvailable: false,
        detectedLocale: detection.locale,
        detectedMode: detection.mode,
        displayText,
        spokenText,
        modelId: resolvedVoice.modelId,
        durationMs: Date.now() - startTime,
      };
    }

    if (!elevenLabs.isAvailable()) {
      const reason = !elevenLabs.configured
        ? TTS_ERROR_CODES.TTS_API_KEY_MISSING
        : TTS_ERROR_CODES.TTS_PROVIDER_DISABLED;

      logger.info(`[TtsRouter] ElevenLabs unavailable (${reason}), selecting Android Native Indian fallback.`);
      return {
        success: false,
        provider: 'elevenlabs',
        fallbackProvider: 'android_native',
        fallbackToNative: true,
        errorCode: reason,
        errorMessage: 'ElevenLabs not available, falling back to Android Native Indian TTS.',
        audioAvailable: false,
        detectedLocale: detection.locale,
        detectedMode: detection.mode,
        displayText,
        spokenText,
        modelId: resolvedVoice.modelId,
        durationMs: Date.now() - startTime,
      };
    }

    if (!resolvedVoice.cloudEligible) {
      logger.info(
        `[TtsRouter] No verified Indian ElevenLabs voice (${resolvedVoice.reason}) for ${detection.locale}; routing to Android Native Indian TTS instead of Sarah.`
      );
      return {
        success: false,
        provider: 'elevenlabs',
        fallbackProvider: 'android_native',
        fallbackToNative: true,
        errorCode: resolvedVoice.reason,
        errorMessage: 'No verified Indian cloud voice configured; routing cleanly to Android Native Indian voice.',
        audioAvailable: false,
        detectedLocale: detection.locale,
        detectedMode: detection.mode,
        displayText,
        spokenText,
        modelId: resolvedVoice.modelId,
        durationMs: Date.now() - startTime,
      };
    }

    // 5. Attempt cloud synthesis via ElevenLabs with verified Indian voice
    try {
      const speed = typeof options.speechRate === 'number'
        ? Math.min(1.2, Math.max(0.7, options.speechRate))
        : config.elevenLabsVoiceSettings?.speed ?? 1.0;

      const result = await elevenLabs.synthesize(spokenText || text, {
        ...options,
        voiceId: resolvedVoice.voiceId,
        modelId: resolvedVoice.modelId,
        language: resolvedVoice.locale,
        languageCode: resolvedVoice.languageCode,
        voiceSettings: {
          ...config.elevenLabsVoiceSettings,
          speed,
        },
      });

      if (result.success && result.audioBuffer) {
        const streamId = this.storeStream(result.audioBuffer, result.contentType);
        const durationMs = Date.now() - startTime;

        return {
          success: true,
          provider: 'elevenlabs',
          fallbackToNative: false,
          audioAvailable: true,
          audioStreamId: streamId,
          audioUrl: `/api/v1/tts/stream/${streamId}`,
          contentType: result.contentType,
          format: result.format || 'mp3',
          modelId: result.modelId,
          voiceId: result.voiceId,
          voiceSource: resolvedVoice.voiceSource,
          detectedLocale: detection.locale,
          detectedMode: detection.mode,
          displayText,
          spokenText,
          timeToFirstByteMs: result.timeToFirstByteMs,
          durationMs,
        };
      }

      logger.warn(`[TtsRouter] ElevenLabs synthesis failed (${result.errorCode}). Routing to Android Native Indian fallback.`);
      return {
        success: false,
        provider: 'elevenlabs',
        fallbackProvider: 'android_native',
        fallbackToNative: true,
        errorCode: result.errorCode || TTS_ERROR_CODES.TTS_NETWORK_ERROR,
        errorMessage: result.errorMessage || 'ElevenLabs synthesis failed',
        audioAvailable: false,
        detectedLocale: detection.locale,
        detectedMode: detection.mode,
        displayText,
        spokenText,
        modelId: resolvedVoice.modelId,
        durationMs: Date.now() - startTime,
      };
    } catch (err) {
      logger.error('[TtsRouter] Unexpected exception in routeSynthesis:', err);
      return {
        success: false,
        provider: 'elevenlabs',
        fallbackProvider: 'android_native',
        fallbackToNative: true,
        errorCode: TTS_ERROR_CODES.TTS_NETWORK_ERROR,
        errorMessage: err.message || 'Unexpected synthesis error',
        audioAvailable: false,
        detectedLocale: detection.locale,
        detectedMode: detection.mode,
        displayText,
        spokenText,
        modelId: resolvedVoice.modelId,
        durationMs: Date.now() - startTime,
      };
    }
  }

  /**
   * Discover available cloud voices cleanly without leaking secrets.
   */
  async discoverCloudVoices() {
    const elevenLabs = getTtsProvider('elevenlabs');
    const discovered = await elevenLabs.discoverVoices();
    return {
      ...discovered,
      region: config.sheraVoiceRegion,
      allowUsFallback: config.sheraAllowUsFallback,
      modelsByLanguage: {
        'hi-IN': config.elevenLabsHindiModel || 'eleven_flash_v2_5',
        'en-IN': config.elevenLabsEnglishModel || 'eleven_flash_v2_5',
        'mr-IN': config.elevenLabsMarathiModel || 'eleven_v3',
        'gu-IN': config.elevenLabsMarathiModel || 'eleven_v3',
      },
      modelLanguageSupport: indianVoiceRouter.MODEL_LANGUAGE_SUPPORT,
    };
  }

  /**
   * Get non-sensitive status of TTS router and providers.
   */
  getStatus() {
    const elevenLabs = getTtsProvider('elevenlabs');
    const mask = (v) => (v ? `${v.slice(0, 4)}...${v.slice(-4)}` : 'none');
    const hasCustomIndianVoice = !!(
      config.elevenLabsHindiVoiceId ||
      config.elevenLabsIndianEnglishVoiceId ||
      config.elevenLabsMarathiVoiceId ||
      config.elevenLabsHinglishVoiceId ||
      (config.elevenLabsVoiceId && !indianVoiceRouter.isNonIndianDefaultVoice(config.elevenLabsVoiceId))
    );

    return {
      success: true,
      configured: elevenLabs.configured,
      enabled: elevenLabs.enabled,
      primaryProvider: 'elevenlabs',
      fallbackProvider: 'android_native',
      voiceRegion: config.sheraVoiceRegion,
      voiceStyle: config.sheraVoiceStyle,
      allowUsFallback: config.sheraAllowUsFallback,
      indianCloudVoiceConfigured: hasCustomIndianVoice,
      modelId: config.elevenLabsModelId || 'eleven_flash_v2_5',
      models: {
        hindi: config.elevenLabsHindiModel || 'eleven_flash_v2_5',
        englishIndia: config.elevenLabsEnglishModel || 'eleven_flash_v2_5',
        marathi: config.elevenLabsMarathiModel || 'eleven_v3',
      },
      voiceId: hasCustomIndianVoice ? mask(config.elevenLabsHindiVoiceId || config.elevenLabsIndianEnglishVoiceId || config.elevenLabsVoiceId) : 'nati...dian',
      outputFormat: config.elevenLabsOutputFormat || 'mp3_44100_128',
      timeoutMs: config.elevenLabsTimeoutMs || 8000,
      activeStreamsCount: this.streams.size,
    };
  }
}

// Singleton
const ttsRouterService = new TtsRouterService();

module.exports = ttsRouterService;
