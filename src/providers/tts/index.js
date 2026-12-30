/**
 * SHERA AI — Text-to-Speech (TTS) Provider Interface
 *
 * Adapter pattern for TTS providers (ElevenLabs, Google TTS, etc.).
 *
 * STATUS: Not implemented in this phase.
 */

class TTSProvider {
  constructor(providerName) {
    this.providerName = providerName;
    this.configured = false;
  }

  /**
   * Synthesize text to speech audio.
   * @param {string} text - Text to convert to speech.
   * @param {Object} options - { voice, language, speed, format, etc. }
   * @returns {Promise<Buffer>} - Audio data buffer.
   */
  async synthesize(text, options = {}) {
    throw new Error(
      `TTS Provider "${this.providerName}" not implemented in this phase.`
    );
  }

  /**
   * List available voices.
   * @returns {Promise<Array>} - Array of { id, name, language, preview_url }
   */
  async listVoices() {
    throw new Error(
      `TTS Provider "${this.providerName}" voice listing not implemented in this phase.`
    );
  }
}

// Lazy provider instance cache
let _elevenLabsInstance = null;

function getTtsProvider(providerName = 'elevenlabs', options = {}) {
  const name = (providerName || 'elevenlabs').toLowerCase();
  if (name === 'elevenlabs') {
    if (!_elevenLabsInstance || Object.keys(options).length > 0) {
      const { ElevenLabsProvider } = require('./ElevenLabsProvider');
      _elevenLabsInstance = new ElevenLabsProvider(options);
    }
    return _elevenLabsInstance;
  }
  throw new Error(`Unknown TTS provider: "${providerName}"`);
}

module.exports = {
  TTSProvider,
  getTtsProvider,
  get ElevenLabsProvider() {
    return require('./ElevenLabsProvider').ElevenLabsProvider;
  },
  get TTS_ERROR_CODES() {
    return require('./ElevenLabsProvider').TTS_ERROR_CODES;
  },
};

