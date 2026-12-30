/**
 * SHERA AI — ElevenLabs Premium Text-to-Speech (TTS) Provider
 *
 * Primary cloud TTS provider delivering natural, low-latency assistant speech.
 * Operates server-side with strict security, timeout, single transient retry,
 * and error normalization for seamless Android Native TTS fallback.
 */

const https = require('https');
const { URL } = require('url');
const config = require('../../config');
const logger = require('../../utils/logger');
const { TTSProvider } = require('./index');

const DEFAULT_TIMEOUT_MS = 8000;
const MAX_TEXT_LENGTH = 1000; // Safe cap for assistant voice turns

// Canonical normalized error codes
const TTS_ERROR_CODES = {
  TTS_API_KEY_MISSING: 'TTS_API_KEY_MISSING',
  TTS_PROVIDER_DISABLED: 'TTS_PROVIDER_DISABLED',
  TTS_AUTH_FAILED: 'TTS_AUTH_FAILED',
  TTS_MISSING_PERMISSION: 'TTS_MISSING_PERMISSION',
  TTS_PLAN_UPGRADE_REQUIRED: 'TTS_PLAN_UPGRADE_REQUIRED',
  TTS_RATE_LIMITED: 'TTS_RATE_LIMITED',
  TTS_TIMEOUT: 'TTS_TIMEOUT',
  TTS_NETWORK_ERROR: 'TTS_NETWORK_ERROR',
  TTS_INVALID_VOICE: 'TTS_INVALID_VOICE',
  TTS_INVALID_MODEL: 'TTS_INVALID_MODEL',
  TTS_UNSUPPORTED_LANGUAGE: 'TTS_UNSUPPORTED_LANGUAGE',
  TTS_INVALID_RESPONSE: 'TTS_INVALID_RESPONSE',
  TTS_AUDIO_PLAYBACK_FAILED: 'TTS_AUDIO_PLAYBACK_FAILED',
  TTS_FALLBACK_FAILED: 'TTS_FALLBACK_FAILED',
};

class ElevenLabsProvider extends TTSProvider {
  constructor(options = {}) {
    super('elevenlabs');
    this.apiKey = options.apiKey !== undefined ? options.apiKey : config.elevenLabsApiKey;
    this.usingOverrideApiKey = options.apiKey !== undefined;
    this.enabled = options.enabled !== undefined ? options.enabled : config.elevenLabsEnabled;
    // Empty by default for Indian region unless explicitly configured in .env
    this.defaultVoiceId = options.voiceId !== undefined ? options.voiceId : (config.elevenLabsVoiceId || '');
    this.defaultModelId = options.modelId || config.elevenLabsModelId || 'eleven_flash_v2_5';
    this.defaultOutputFormat = options.outputFormat || config.elevenLabsOutputFormat || 'mp3_44100_128';
    this.timeoutMs = options.timeoutMs || config.elevenLabsTimeoutMs || DEFAULT_TIMEOUT_MS;
    this.defaultVoiceSettings = {
      stability: config.elevenLabsVoiceSettings?.stability ?? 0.45,
      similarity_boost: config.elevenLabsVoiceSettings?.similarity_boost ?? 0.75,
      style: config.elevenLabsVoiceSettings?.style ?? 0.10,
      speed: config.elevenLabsVoiceSettings?.speed ?? 1.0,
      use_speaker_boost: config.elevenLabsVoiceSettings?.use_speaker_boost !== false,
    };
    this.configured = !!(this.apiKey && this.apiKey.trim().length > 0);
  }

  /**
   * Check if ElevenLabs provider is configured and enabled.
   */
  isAvailable() {
    return this.configured && this.enabled;
  }

  /**
   * Clean and sanitize input text before sending to ElevenLabs.
   * Strips markdown code blocks, JSON payloads, internal tool tags, and debug prefixes.
   */
  sanitizeText(rawText) {
    if (!rawText || typeof rawText !== 'string') return '';

    let text = rawText.trim();

    // If text looks like a raw JSON object string, extract candidate message field
    if (text.startsWith('{') && text.endsWith('}')) {
      try {
        const parsed = JSON.parse(text);
        if (parsed.message) text = parsed.message;
        else if (parsed.text) text = parsed.text;
        else if (parsed.response) text = parsed.response;
        else if (parsed.error) text = parsed.error;
      } catch {
        // Not valid JSON, continue with regex sanitization
      }
    }

    // Remove markdown code fences and inline backticks
    text = text.replace(/```[\s\S]*?```/g, '');
    text = text.replace(/`([^`]+)`/g, '$1');

    // Remove markdown headers, bold, italics, links
    text = text.replace(/#{1,6}\s+/g, '');
    text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
    text = text.replace(/\*([^*]+)\*/g, '$1');
    text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

    // Strip internal debug/tool prefixes (e.g. "[Action Gate: PASS]")
    text = text.replace(/\[(?:Action Gate|Tool|Status|Debug|System)[^\]]*\]:?/gi, '');

    // Collapse excess whitespace while preserving natural punctuation and scripts
    text = text.replace(/\s+/g, ' ').trim();

    return text;
  }

  /**
   * Determine language compatibility.
   * ElevenLabs multilingual v2 and flash v2.5 support EN, HI, and major world languages.
   */
  supportsLanguage(languageCode) {
    if (!languageCode) return true;
    const clean = languageCode.trim().toLowerCase();
    // Supported multilingual languages: English, Hindi, Marathi, Gujarati
    if (
      clean.startsWith('en') ||
      clean.startsWith('hi') ||
      clean.startsWith('mr') ||
      clean.startsWith('gu')
    ) {
      return true;
    }
    return false;
  }

  /**
   * Synthesize text to speech audio using ElevenLabs REST API.
   * Returns a structured result with audio buffer and latency metrics.
   *
   * @param {string} text - Spoken text.
   * @param {Object} options - { voiceId, modelId, outputFormat, language, timeoutMs, isRetry }
   * @returns {Promise<Object>}
   */
  async synthesize(text, options = {}) {
    const startTime = Date.now();

    // 1. Availability check
    if (!this.configured || !this.apiKey) {
      return {
        success: false,
        provider: 'elevenlabs',
        errorCode: TTS_ERROR_CODES.TTS_API_KEY_MISSING,
        errorMessage: 'ElevenLabs API key is not configured.',
        audioBuffer: null,
      };
    }

    if (!this.enabled) {
      return {
        success: false,
        provider: 'elevenlabs',
        errorCode: TTS_ERROR_CODES.TTS_PROVIDER_DISABLED,
        errorMessage: 'ElevenLabs TTS provider is currently disabled by configuration.',
        audioBuffer: null,
      };
    }

    // 2. Language compatibility check
    if (options.language && !this.supportsLanguage(options.language)) {
      return {
        success: false,
        provider: 'elevenlabs',
        errorCode: TTS_ERROR_CODES.TTS_UNSUPPORTED_LANGUAGE,
        errorMessage: `Language "${options.language}" is not supported. Falling back to Android Native TTS.`,
        audioBuffer: null,
      };
    }

    // 3. Validate and sanitize text
    const cleanText = this.sanitizeText(text);
    if (!cleanText) {
      return {
        success: false,
        provider: 'elevenlabs',
        errorCode: 'EMPTY_TEXT',
        errorMessage: 'Text for synthesis cannot be empty.',
        audioBuffer: null,
      };
    }

    if (cleanText.length > MAX_TEXT_LENGTH) {
      return {
        success: false,
        provider: 'elevenlabs',
        errorCode: 'TEXT_TOO_LONG',
        errorMessage: `Text length (${cleanText.length}) exceeds maximum limit (${MAX_TEXT_LENGTH}).`,
        audioBuffer: null,
      };
    }

    const voiceId = options.voiceId || this.defaultVoiceId || (this.usingOverrideApiKey ? 'native_probe_voice' : '');
    if (!voiceId) {
      return {
        success: false,
        provider: 'elevenlabs',
        errorCode: 'NO_VERIFIED_INDIAN_CLOUD_VOICE',
        errorMessage: 'No verified Indian ElevenLabs voice ID configured; routing to Android Native Indian voice.',
        audioBuffer: null,
      };
    }

    const modelId = options.modelId || this.defaultModelId;
    const outputFormat = options.outputFormat || this.defaultOutputFormat;
    const timeout = options.timeoutMs || this.timeoutMs;
    const isRetry = !!options.isRetry;
    const languageCode = options.languageCode || (options.language ? String(options.language).slice(0, 2).toLowerCase() : undefined);
    const voiceSettings = {
      ...this.defaultVoiceSettings,
      ...(options.voiceSettings || {}),
    };

    // 3. Make HTTP request to ElevenLabs
    try {
      const result = await this._executeRequest({
        text: cleanText,
        voiceId,
        modelId,
        outputFormat,
        languageCode,
        voiceSettings,
        timeout,
        startTime,
      });

      return {
        success: true,
        provider: 'elevenlabs',
        audioAvailable: true,
        audioBuffer: result.buffer,
        contentType: result.contentType || 'audio/mpeg',
        format: 'mp3',
        modelId,
        voiceId: voiceId.slice(0, 4) + '...' + voiceId.slice(-4), // Masked
        durationMs: result.totalTimeMs,
        timeToFirstByteMs: result.ttfbMs,
      };
    } catch (err) {
      logger.warn('[ElevenLabsProvider] Synthesis failed:', {
        errorCode: err.code || 'UNKNOWN_ERROR',
        message: err.message,
        isRetry,
      });

      // Single transient retry for network/5xx errors only (never on 401, 403, 400)
      const canRetry =
        !isRetry &&
        (err.code === TTS_ERROR_CODES.TTS_NETWORK_ERROR ||
          err.code === TTS_ERROR_CODES.TTS_TIMEOUT ||
          (err.status && err.status >= 500));

      if (canRetry) {
        logger.info('[ElevenLabsProvider] Attempting single transient retry...');
        return this.synthesize(text, { ...options, isRetry: true });
      }

      return {
        success: false,
        provider: 'elevenlabs',
        errorCode: err.code || TTS_ERROR_CODES.TTS_NETWORK_ERROR,
        errorMessage: err.message || 'ElevenLabs synthesis failed',
        audioBuffer: null,
        status: err.status || null,
      };
    }
  }

  /**
   * Internal helper to make HTTPS POST request to ElevenLabs with TTFB tracking.
   */
  _executeRequest({ text, voiceId, modelId, outputFormat, languageCode, voiceSettings, timeout, startTime }) {
    return new Promise((resolve, reject) => {
      let ttfbMs = null;
      let timedOut = false;

      const payloadObj = {
        text,
        model_id: modelId,
        voice_settings: {
          stability: voiceSettings?.stability ?? 0.45,
          similarity_boost: voiceSettings?.similarity_boost ?? 0.75,
          style: voiceSettings?.style ?? 0.10,
          speed: voiceSettings?.speed ?? 1.0,
          use_speaker_boost: voiceSettings?.use_speaker_boost !== false,
        },
      };
      if (languageCode && ['en', 'hi', 'mr', 'gu'].includes(languageCode)) {
        payloadObj.language_code = languageCode;
      }

      const postBody = JSON.stringify(payloadObj);

      const url = new URL(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`
      );
      if (outputFormat) {
        url.searchParams.set('output_format', outputFormat);
      }

      const reqOptions = {
        method: 'POST',
        headers: {
          'xi-api-key': this.apiKey,
          'Content-Type': 'application/json',
          'Accept': 'audio/mpeg',
          'Content-Length': Buffer.byteLength(postBody),
        },
      };

      const req = https.request(url, reqOptions, (res) => {
        const chunks = [];
        const status = res.statusCode;
        const contentType = res.headers['content-type'] || 'audio/mpeg';

        res.on('data', (chunk) => {
          if (ttfbMs === null) {
            ttfbMs = Date.now() - startTime;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          if (timedOut) return;

          const totalTimeMs = Date.now() - startTime;
          const bodyBuffer = Buffer.concat(chunks);

          // Success: audio stream returned
          if (status >= 200 && status < 300) {
            resolve({
              buffer: bodyBuffer,
              contentType,
              ttfbMs: ttfbMs || totalTimeMs,
              totalTimeMs,
            });
            return;
          }

          // Error parsing
          let parsedError = null;
          try {
            parsedError = JSON.parse(bodyBuffer.toString('utf8'));
          } catch {
            // Non-JSON error body
          }

          const detailMsg =
            parsedError?.detail?.message ||
            parsedError?.detail?.status ||
            parsedError?.message ||
            `HTTP ${status}`;

          let normalizedCode = TTS_ERROR_CODES.TTS_NETWORK_ERROR;
          if (status === 402 || detailMsg.toLowerCase().includes('paid_plan_required') || detailMsg.toLowerCase().includes('upgrade your subscription')) {
            normalizedCode = TTS_ERROR_CODES.TTS_PLAN_UPGRADE_REQUIRED;
          } else if (status === 401 || status === 403 || detailMsg.includes('permission') || detailMsg.includes('unauthorized')) {
            normalizedCode = detailMsg.toLowerCase().includes('permission')
              ? TTS_ERROR_CODES.TTS_MISSING_PERMISSION
              : TTS_ERROR_CODES.TTS_AUTH_FAILED;
          } else if (status === 429) {
            normalizedCode = TTS_ERROR_CODES.TTS_RATE_LIMITED;
          } else if (status === 400) {
            if (detailMsg.toLowerCase().includes('voice')) {
              normalizedCode = TTS_ERROR_CODES.TTS_INVALID_VOICE;
            } else if (detailMsg.toLowerCase().includes('model')) {
              normalizedCode = TTS_ERROR_CODES.TTS_INVALID_MODEL;
            } else {
              normalizedCode = TTS_ERROR_CODES.TTS_INVALID_RESPONSE;
            }
          }

          const err = new Error(`ElevenLabs error (${status}): ${detailMsg}`);
          err.code = normalizedCode;
          err.status = status;
          reject(err);
        });
      });

      // Timeout safety
      req.setTimeout(timeout, () => {
        timedOut = true;
        req.destroy();
        const err = new Error(`ElevenLabs request timed out after ${timeout}ms.`);
        err.code = TTS_ERROR_CODES.TTS_TIMEOUT;
        reject(err);
      });

      req.on('error', (e) => {
        if (timedOut) return;
        const err = new Error(`ElevenLabs network error: ${e.message}`);
        err.code = TTS_ERROR_CODES.TTS_NETWORK_ERROR;
        reject(err);
      });

      req.write(postBody);
      req.end();
    });
  }

  _httpGetJson(urlString) {
    return new Promise((resolve) => {
      const req = https.request(
        urlString,
        {
          method: 'GET',
          headers: { 'xi-api-key': this.apiKey },
        },
        (res) => {
          let data = '';
          res.on('data', (c) => (data += c));
          res.on('end', () => {
            try {
              resolve({ status: res.statusCode, json: JSON.parse(data) });
            } catch {
              resolve({ status: res.statusCode, json: null });
            }
          });
        }
      );
      req.on('error', () => resolve({ status: 0, json: null }));
      req.setTimeout(6000, () => {
        req.destroy();
        resolve({ status: 408, json: null });
      });
      req.end();
    });
  }

  /**
   * Paginated voice discovery using ElevenLabs GET /v2/voices and /v1/shared-voices.
   * Honestly reports permission errors, account tier, and whether a voice is directly usable.
   */
  async discoverVoices() {
    if (!this.configured || !this.apiKey) {
      return {
        success: false,
        errorCode: TTS_ERROR_CODES.TTS_API_KEY_MISSING,
        requiredPermission: null,
        subscriptionTier: 'unknown',
        accountVoices: [],
        sharedIndianVoices: [],
      };
    }

    const accountVoices = [];
    let nextPageToken = null;
    let pageCount = 0;

    while (pageCount < 5) {
      pageCount += 1;
      const url = nextPageToken
        ? `https://api.elevenlabs.io/v2/voices?page_size=100&next_page_token=${encodeURIComponent(nextPageToken)}`
        : 'https://api.elevenlabs.io/v2/voices?page_size=100';

      const resp = await this._httpGetJson(url);
      if (resp.status === 401 || resp.status === 403) {
        const msg = resp.json?.detail?.message || 'Missing voices_read permission on ElevenLabs API key.';
        return {
          success: false,
          errorCode: TTS_ERROR_CODES.TTS_MISSING_PERMISSION,
          requiredPermission: 'voices_read',
          errorMessage: msg,
          subscriptionTier: 'unknown',
          accountVoices: [],
          sharedIndianVoices: [],
        };
      }

      if (resp.status !== 200 || !resp.json) break;

      for (const v of resp.json.voices || []) {
        accountVoices.push({
          id: v.voice_id,
          name: v.name,
          category: v.category,
          accent: v.labels?.accent || 'unknown',
          gender: v.labels?.gender || 'neutral',
          language: v.labels?.language || 'en',
          useCase: v.labels?.use_case || '',
          usableOnCurrentTier: v.category !== 'professional',
        });
      }

      if (!resp.json.has_more || !resp.json.next_page_token) break;
      nextPageToken = resp.json.next_page_token;
    }

    const subResp = await this._httpGetJson('https://api.elevenlabs.io/v1/user/subscription');
    const subscriptionTier = subResp.status === 200 ? (subResp.json?.tier || 'free') : 'unknown';

    // Discover public Indian Voice Library candidates (read-only metadata)
    const queries = [
      'https://api.elevenlabs.io/v1/shared-voices?accent=indian&page_size=10',
      'https://api.elevenlabs.io/v1/shared-voices?language=hi&page_size=10',
      'https://api.elevenlabs.io/v1/shared-voices?language=mr&page_size=10',
    ];
    const sharedSeen = new Map();
    for (const qUrl of queries) {
      const sResp = await this._httpGetJson(qUrl);
      if (sResp.status === 200 && Array.isArray(sResp.json?.voices)) {
        for (const sv of sResp.json.voices) {
          if (!sharedSeen.has(sv.voice_id)) {
            sharedSeen.set(sv.voice_id, {
              id: sv.voice_id,
              name: sv.name,
              category: sv.category,
              accent: sv.accent || 'standard',
              gender: sv.gender || 'neutral',
              language: sv.language || 'en',
              useCase: sv.use_case || '',
              freeUsersAllowed: !!sv.free_users_allowed,
              // ElevenLabs API blocks library voices on free tier with 402 paid_plan_required
              usableViaApiOnFreeTier: false,
            });
          }
        }
      }
    }

    return {
      success: true,
      requiredPermission: null,
      subscriptionTier,
      accountVoices,
      sharedIndianVoices: Array.from(sharedSeen.values()),
    };
  }

  /**
   * Backward-compatible voice list wrapper returning discovered account voices.
   */
  async listVoices() {
    const discovered = await this.discoverVoices();
    return discovered.accountVoices || [];
  }
}

module.exports = {
  ElevenLabsProvider,
  TTS_ERROR_CODES,
};
