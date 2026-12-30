/**
 * SHERA AI — Centralized Configuration
 *
 * All environment variables are read here and exported as a single config object.
 * No other file should read process.env directly.
 *
 * SECURITY: Never log or expose secret values.
 */

const path = require('path');
const dotenv = require('dotenv');
const logger = require('../utils/logger');

// Load .env from backend root
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

// ── Parse CORS origins from comma-separated env var ──
function parseCorsOrigins() {
  const raw = process.env.CORS_ORIGINS || '';
  if (!raw.trim()) return [];
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

const config = {
  // Server
  port: parseInt(process.env.PORT, 10) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  backendPublicUrl: process.env.BACKEND_PUBLIC_URL || 'http://localhost:3000',

  // CORS
  corsOrigins: parseCorsOrigins(),

  // Database
  mongodbUri: process.env.MONGODB_URI || '',

  // AI Providers & Router
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiConfigured: !!process.env.GEMINI_API_KEY,
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',

  groqLlmModel: process.env.GROQ_LLM_MODEL || 'qwen/qwen3.8-27b',
  primaryAiProvider: (process.env.PRIMARY_AI_PROVIDER || 'gemini').toLowerCase(),
  fallbackAiProvider: (process.env.FALLBACK_AI_PROVIDER || 'groq').toLowerCase(),
  aiPrimaryTimeoutMs: parseInt(process.env.AI_PRIMARY_TIMEOUT_MS, 10) || 4500,
  aiFallbackTimeoutMs: parseInt(process.env.AI_FALLBACK_TIMEOUT_MS, 10) || 6000,
  aiCircuitBreakerThreshold: parseInt(process.env.AI_CIRCUIT_BREAKER_THRESHOLD, 10) || 2,
  aiCircuitBreakerCooldownMs: parseInt(process.env.AI_CIRCUIT_BREAKER_COOLDOWN_MS, 10) || 60000,

  openaiApiKey: process.env.OPENAI_API_KEY || '',
  openaiConfigured: !!process.env.OPENAI_API_KEY,
  openaiLlmModel: process.env.OPENAI_LLM_MODEL || 'gpt-4o-mini',

  // Speech-to-Text (STT) Configuration
  groqApiKey: process.env.GROQ_API_KEY || '',
  groqConfigured: !!process.env.GROQ_API_KEY,
  sttProvider: (process.env.STT_PROVIDER || 'groq').toLowerCase(),

  // Voice Authentication (VXID)
  vxidApiKey: process.env.VXID_API_KEY || '',
  vxidConfigured: !!process.env.VXID_API_KEY,
  vxidBaseUrl: process.env.VXID_BASE_URL || 'https://vxid.dev',
  vxidSubjectId: process.env.VXID_ADMIN_SUBJECT_ID || 'shera-admin-primary',
  vxidIsTestKey: (process.env.VXID_API_KEY || '').startsWith('vx_test_'),

  // Text-To-Speech (TTS) — Phase 14C.2 Indian Voice Routing + ElevenLabs + Android Native Fallback
  sheraVoiceRegion: (process.env.SHERA_VOICE_REGION || 'IN').toUpperCase(),
  sheraVoiceStyle: (process.env.SHERA_VOICE_STYLE || 'natural').toLowerCase(),
  sheraDefaultLanguage: (process.env.SHERA_DEFAULT_LANGUAGE || 'auto').toLowerCase(),
  sheraAllowUsFallback: process.env.SHERA_ALLOW_US_FALLBACK === 'true',

  elevenLabsApiKey: process.env.ELEVENLABS_API_KEY || '',
  elevenLabsConfigured: !!process.env.ELEVENLABS_API_KEY,
  elevenLabsEnabled: process.env.ELEVENLABS_ENABLED !== 'false',
  // Legacy single voiceId supported ONLY when explicitly configured or SHERA_ALLOW_US_FALLBACK=true
  elevenLabsVoiceId: process.env.ELEVENLABS_VOICE_ID || '',
  elevenLabsHindiVoiceId: process.env.ELEVENLABS_HINDI_VOICE_ID || '',
  elevenLabsIndianEnglishVoiceId: process.env.ELEVENLABS_INDIAN_ENGLISH_VOICE_ID || '',
  elevenLabsMarathiVoiceId: process.env.ELEVENLABS_MARATHI_VOICE_ID || '',
  elevenLabsHinglishVoiceId: process.env.ELEVENLABS_HINGLISH_VOICE_ID || '',
  elevenLabsGujaratiVoiceId: process.env.ELEVENLABS_GUJARATI_VOICE_ID || '',
  elevenLabsModelId: process.env.ELEVENLABS_MODEL_ID || 'eleven_flash_v2_5',
  elevenLabsHindiModel: process.env.ELEVENLABS_HINDI_MODEL || 'eleven_flash_v2_5',
  elevenLabsEnglishModel: process.env.ELEVENLABS_ENGLISH_MODEL || 'eleven_flash_v2_5',
  elevenLabsMarathiModel: process.env.ELEVENLABS_MARATHI_MODEL || 'eleven_v3',
  elevenLabsOutputFormat: process.env.ELEVENLABS_OUTPUT_FORMAT || 'mp3_44100_128',
  elevenLabsTimeoutMs: parseInt(process.env.ELEVENLABS_TIMEOUT_MS, 10) || 8000,
  elevenLabsVoiceSettings: {
    stability: parseFloat(process.env.ELEVENLABS_STABILITY || '0.45'),
    similarity_boost: parseFloat(process.env.ELEVENLABS_SIMILARITY_BOOST || '0.75'),
    style: parseFloat(process.env.ELEVENLABS_STYLE || '0.10'),
    speed: parseFloat(process.env.ELEVENLABS_SPEED || '1.0'),
    use_speaker_boost: process.env.ELEVENLABS_SPEAKER_BOOST !== 'false',
  },

  // Communication (presence only)
  twilioConfigured: !!(
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_PHONE_NUMBER
  ),

  // External Services (presence only)
  googleMapsConfigured: !!process.env.GOOGLE_MAPS_API_KEY,
  weatherConfigured: !!process.env.WEATHER_API_KEY,
  searchConfigured: !!process.env.SEARCH_API_KEY,
};

// ── Helpers ──

function isDev() {
  return config.nodeEnv === 'development';
}

function isProd() {
  return config.nodeEnv === 'production';
}

function isTest() {
  return config.nodeEnv === 'test';
}

// ── Configuration Validation ──

/**
 * Validate configuration.
 * - In production: throws on missing required vars (fail-fast).
 * - In development: warns but allows startup.
 *
 * @throws {Error} if production config is invalid.
 */
function validate() {
  const errors = [];
  const warnings = [];

  // NODE_ENV must be a known value
  const validEnvs = ['development', 'test', 'production'];
  if (!validEnvs.includes(config.nodeEnv)) {
    errors.push(
      `NODE_ENV must be one of: ${validEnvs.join(', ')}. Got: "${config.nodeEnv}"`
    );
  }

  // PORT must be a valid number
  if (isNaN(config.port) || config.port < 1 || config.port > 65535) {
    errors.push(
      `PORT must be a number between 1 and 65535. Got: "${process.env.PORT}"`
    );
  }

  // Production-only checks
  if (isProd()) {
    if (!config.mongodbUri) {
      errors.push(
        'MONGODB_URI is required in production. Set it in your .env file.'
      );
    }
    if (
      !config.backendPublicUrl ||
      config.backendPublicUrl === 'http://localhost:3000'
    ) {
      warnings.push(
        'BACKEND_PUBLIC_URL is set to localhost default. Consider setting a production URL.'
      );
    }
    if (config.corsOrigins.length === 0) {
      warnings.push(
        'CORS_ORIGINS is empty in production. No external origins will be allowed.'
      );
    }
  }

  // Development-only warnings
  if (isDev()) {
    if (!config.mongodbUri) {
      warnings.push(
        'MONGODB_URI is not set. Database features will be unavailable.'
      );
    }
    if (config.sttProvider === 'groq' && !config.groqConfigured) {
      warnings.push(
        'GROQ_API_KEY is not set. Primary speech-to-text (Groq) will be unavailable.'
      );
    } else if ((config.sttProvider === 'whisper' || config.sttProvider === 'openai') && !config.openaiConfigured) {
      warnings.push(
        'OPENAI_API_KEY is not set. Speech-to-text (Whisper) will be unavailable.'
      );
    }
    if (!config.vxidConfigured) {
      warnings.push(
        'VXID_API_KEY is not set. Voice authentication will be unavailable.'
      );
    }
  }

  // Log warnings
  for (const w of warnings) {
    logger.warn(`Config warning: ${w}`);
  }

  // Throw on errors (always fatal regardless of environment)
  if (errors.length > 0) {
    const msg = `Configuration validation failed:\n  - ${errors.join('\n  - ')}`;
    logger.error(msg);
    throw new Error(msg);
  }

  logger.info('Configuration validated successfully.', {
    environment: config.nodeEnv,
    port: config.port,
    databaseConfigured: !!config.mongodbUri,
    sttProvider: config.sttProvider,
    vxidConfigured: config.vxidConfigured,
    vxidKeyMode: config.vxidIsTestKey ? 'test (vx_test_*)' : (config.vxidConfigured ? 'live (vx_live_*)' : 'unconfigured'),
    primaryAiProvider: config.primaryAiProvider,
    geminiConfigured: config.geminiConfigured,
    geminiModel: config.geminiModel,
    groqConfigured: config.groqConfigured,
    groqLlmModel: config.groqLlmModel,
    elevenLabsConfigured: config.elevenLabsConfigured,
    elevenLabsEnabled: config.elevenLabsEnabled,
    elevenLabsModel: config.elevenLabsModelId,
    corsOrigins: config.corsOrigins.length > 0
      ? `${config.corsOrigins.length} origin(s)`
      : 'default (development permissive)',
  });
}

config.isDev = isDev;
config.isProd = isProd;
config.isTest = isTest;
config.validate = validate;

module.exports = config;
