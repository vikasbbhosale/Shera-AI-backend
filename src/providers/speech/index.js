/**
 * SHERA AI — Speech-to-Text (STT) Provider
 *
 * Adapter pattern for STT providers.
 * Implements:
 *   - GroqSpeechProvider (Groq Whisper API — primary, multilingual whisper-large-v3-turbo)
 *   - WhisperProvider (OpenAI Whisper API — optional fallback)
 *
 * Configurable via STT_PROVIDER env var ('groq' | 'whisper' | 'openai').
 * SECURITY: Secret keys are strictly backend-only and never logged or exposed.
 */

const fs = require('fs');
const path = require('path');
const OpenAI = require('openai');
const config = require('../../config');
const logger = require('../../utils/logger');

// ── Base Provider ──

class SpeechProvider {
  constructor(providerName) {
    this.providerName = providerName;
    this.configured = false;
  }

  /**
   * Transcribe audio to text.
   * @param {string} filePath - Path to the audio file on disk.
   * @param {Object} options - { language, format, etc. }
   * @returns {Promise<{ text: string, language: string, duration: number, provider?: string }>}
   */
  async transcribe(filePath, options = {}) {
    throw new Error(
      `Speech Provider "${this.providerName}" transcribe() not implemented.`
    );
  }
}

// ── Groq STT Provider (Primary) ──

class GroqSpeechProvider extends SpeechProvider {
  constructor() {
    super('groq');

    if (!config.groqApiKey) {
      logger.warn('GroqSpeechProvider: GROQ_API_KEY not configured. STT will fail.');
      this.configured = false;
      this.client = null;
      return;
    }

    this.model = 'whisper-large-v3-turbo';
    this.client = new OpenAI({
      apiKey: config.groqApiKey,
      baseURL: 'https://api.groq.com/openai/v1',
      timeout: 30000,
    });
    this.configured = true;
    logger.info(`GroqSpeechProvider initialized with model: ${this.model}.`);
  }

  /**
   * Transcribe audio file using Groq Whisper API (whisper-large-v3-turbo).
   *
   * @param {string} filePath - Absolute path to the audio file.
   * @param {Object} options - { language?: string }
   * @returns {Promise<{ text: string, language: string, duration: number, provider: string }>}
   */
  async transcribe(filePath, options = {}) {
    if (!this.configured || !this.client) {
      throw new Error('GroqSpeechProvider is not configured. Set GROQ_API_KEY.');
    }

    if (!fs.existsSync(filePath)) {
      throw new Error(`Audio file not found: ${filePath}`);
    }

    const stats = fs.statSync(filePath);
    if (stats.size === 0) {
      const err = new Error('Audio file is empty (0 bytes).');
      err.status = 400;
      throw err;
    }

    const startTime = Date.now();

    try {
      const transcription = await this.client.audio.transcriptions.create({
        file: fs.createReadStream(filePath),
        model: this.model,
        language: options.language || undefined,
        response_format: 'verbose_json',
      });

      const elapsed = (Date.now() - startTime) / 1000;

      logger.info('Groq STT transcription completed.', {
        provider: 'groq',
        model: this.model,
        textLength: transcription.text?.length || 0,
        language: transcription.language || 'unknown',
        apiDuration: `${elapsed.toFixed(2)}s`,
      });

      return {
        text: (transcription.text || '').trim(),
        language: transcription.language || 'en',
        duration: transcription.duration || 0,
        provider: 'groq',
      };
    } catch (error) {
      logger.error('Groq STT transcription failed.', {
        provider: 'groq',
        message: error.message,
        status: error.status,
        code: error.code,
      });

      // Authentication failure
      if (error.status === 401) {
        const err = new Error('Groq authentication failed: Invalid or expired API key.');
        err.status = 401;
        throw err;
      }

      // Rate limit
      if (error.status === 429) {
        const err = new Error('Groq rate limit exceeded. Try again later.');
        err.status = 429;
        throw err;
      }

      // Bad request / invalid or unsupported audio
      if (error.status === 400) {
        const err = new Error(`Invalid or unsupported audio file: ${error.message}`);
        err.status = 400;
        throw err;
      }

      // Timeout
      if (error.name === 'APIConnectionTimeoutError' || error.code === 'ETIMEDOUT') {
        const err = new Error('Groq STT request timed out.');
        err.status = 504;
        throw err;
      }

      // Provider unavailable / connection error
      if (
        error.name === 'APIConnectionError' ||
        error.code === 'ECONNREFUSED' ||
        error.code === 'ENOTFOUND' ||
        (error.status >= 500 && error.status <= 504)
      ) {
        const err = new Error('Groq STT provider is currently unavailable.');
        err.status = 503;
        throw err;
      }

      const err = new Error(`Transcription failed: ${error.message}`);
      err.status = error.status || 500;
      throw err;
    }
  }
}

// ── Whisper Provider (OpenAI) ──

class WhisperProvider extends SpeechProvider {
  constructor() {
    super('whisper');

    if (!config.openaiApiKey) {
      logger.warn('WhisperProvider: OPENAI_API_KEY not configured. STT will fail.');
      this.configured = false;
      this.client = null;
      return;
    }

    this.client = new OpenAI({ apiKey: config.openaiApiKey });
    this.configured = true;
    logger.info('WhisperProvider initialized.');
  }

  /**
   * Transcribe audio file using OpenAI Whisper API.
   *
   * @param {string} filePath - Absolute path to the uploaded audio file.
   * @param {Object} options - { language?: string }
   * @returns {Promise<{ text: string, language: string, duration: number, provider: string }>}
   */
  async transcribe(filePath, options = {}) {
    if (!this.configured || !this.client) {
      throw new Error('WhisperProvider is not configured. Set OPENAI_API_KEY.');
    }

    if (!fs.existsSync(filePath)) {
      throw new Error(`Audio file not found: ${filePath}`);
    }

    const stats = fs.statSync(filePath);
    if (stats.size === 0) {
      const err = new Error('Audio file is empty (0 bytes).');
      err.status = 400;
      throw err;
    }

    const startTime = Date.now();

    try {
      const transcription = await this.client.audio.transcriptions.create({
        file: fs.createReadStream(filePath),
        model: 'whisper-1',
        language: options.language || undefined,
        response_format: 'verbose_json',
      });

      const elapsed = (Date.now() - startTime) / 1000;

      logger.info('Whisper transcription completed.', {
        provider: 'whisper',
        textLength: transcription.text?.length || 0,
        language: transcription.language || 'unknown',
        apiDuration: `${elapsed.toFixed(2)}s`,
      });

      return {
        text: (transcription.text || '').trim(),
        language: transcription.language || 'en',
        duration: transcription.duration || 0,
        provider: 'whisper',
      };
    } catch (error) {
      logger.error('Whisper transcription failed.', {
        provider: 'whisper',
        message: error.message,
        status: error.status,
      });

      if (error.status === 401) {
        const err = new Error('OpenAI API key is invalid or expired.');
        err.status = 401;
        throw err;
      }
      if (error.status === 429) {
        const err = new Error('OpenAI rate limit exceeded. Try again later.');
        err.status = 429;
        throw err;
      }
      if (error.status === 400) {
        const err = new Error(`Invalid or unsupported audio file: ${error.message}`);
        err.status = 400;
        throw err;
      }

      const err = new Error(`Transcription failed: ${error.message}`);
      err.status = error.status || 500;
      throw err;
    }
  }
}

// ── Composite / Fallback Provider ──

class SpeechProviderRouter extends SpeechProvider {
  constructor() {
    super('router');
    this.groqProvider = getGroqProvider();
    this.whisperProvider = getWhisperProvider();
  }

  get configured() {
    const configuredProvider = config.sttProvider;
    if (configuredProvider === 'whisper' || configuredProvider === 'openai') {
      return this.whisperProvider.configured;
    }
    // Default to groq; also check if fallback whisper is configured
    return this.groqProvider.configured || this.whisperProvider.configured;
  }

  set configured(_val) {
    // Allows base constructor initialization
  }

  /**
   * Transcribe using configured STT provider, with fallback if primary fails.
   * OpenAI is NEVER called when Groq succeeds.
   */
  async transcribe(filePath, options = {}) {
    const primary = (config.sttProvider || 'groq').toLowerCase();

    if (primary === 'whisper' || primary === 'openai') {
      return this.whisperProvider.transcribe(filePath, options);
    }

    // Default primary: Groq
    if (this.groqProvider.configured) {
      try {
        const result = await this.groqProvider.transcribe(filePath, options);
        return result; // Groq succeeded — OpenAI is NEVER called
      } catch (groqError) {
        const status = groqError.status || 500;
        const allowOpenAiFallback =
          String(process.env.ALLOW_OPENAI_STT_FALLBACK || 'false').toLowerCase() === 'true';

        // Never fall back to paid OpenAI on 401/403 authentication failures
        // or unless explicitly opted in via ALLOW_OPENAI_STT_FALLBACK=true
        if (status === 401 || status === 403 || status === 400) {
          throw groqError;
        }

        const isTransient = status === 429 || status === 503 || status === 504 || status >= 500;
        if (allowOpenAiFallback && isTransient && this.whisperProvider.configured) {
          logger.warn(
            'Groq transcription hit transient error. Attempting opted-in fallback to OpenAI Whisper...',
            { status, error: groqError.message }
          );
          try {
            return await this.whisperProvider.transcribe(filePath, options);
          } catch (fallbackError) {
            logger.error('OpenAI Whisper fallback also failed.', {
              fallbackError: fallbackError.message,
            });
            throw groqError;
          }
        }
        throw groqError;
      }
    }

    // If Groq is not configured, only use OpenAI when explicitly opted in
    const allowOpenAi =
      String(process.env.ALLOW_OPENAI_STT_FALLBACK || 'false').toLowerCase() === 'true';
    if (allowOpenAi && this.whisperProvider.configured) {
      logger.warn('Groq STT is not configured; using opted-in OpenAI Whisper fallback.');
      return this.whisperProvider.transcribe(filePath, options);
    }

    const err = new Error('Groq STT is not configured. Set GROQ_API_KEY (or explicitly enable ALLOW_OPENAI_STT_FALLBACK=true).');
    err.status = 503;
    throw err;
  }
}

// ── Singleton instances ──

let groqInstance = null;
let whisperInstance = null;
let routerInstance = null;

function getGroqProvider() {
  if (!groqInstance) {
    groqInstance = new GroqSpeechProvider();
  }
  return groqInstance;
}

function getWhisperProvider() {
  if (!whisperInstance) {
    whisperInstance = new WhisperProvider();
  }
  return whisperInstance;
}

function getSpeechProvider() {
  if (!routerInstance) {
    routerInstance = new SpeechProviderRouter();
  }
  return routerInstance;
}

module.exports = {
  SpeechProvider,
  GroqSpeechProvider,
  WhisperProvider,
  SpeechProviderRouter,
  getSpeechProvider,
  getGroqProvider,
  getWhisperProvider,
};
