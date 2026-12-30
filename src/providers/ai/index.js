/**
 * SHERA AI — AI Provider Hub & Factory
 *
 * Implements the adapter pattern for conversational AI engines:
 *   - Google Gemini (Primary available provider)
 *   - Groq (Secondary / Fallback provider)
 *   - OpenAI (Optional future provider, disabled by default)
 */

const { AIProvider, AIProviderError } = require('./AIProvider');
const { GeminiProvider } = require('./GeminiProvider');
const { GroqProvider } = require('./GroqProvider');
const { OpenAIProvider } = require('./OpenAIProvider');

const instances = new Map();

/**
 * Get or instantiate an AI provider by name.
 *
 * @param {string} [name='gemini'] - Provider name ('gemini', 'groq', 'openai')
 * @returns {AIProvider}
 */
function getAiProvider(name = 'gemini') {
  const normalized = (name || '').toLowerCase().trim();

  if (instances.has(normalized)) {
    return instances.get(normalized);
  }

  let provider;
  switch (normalized) {
    case 'gemini':
      provider = new GeminiProvider();
      break;
    case 'groq':
      provider = new GroqProvider();
      break;
    case 'openai':
      provider = new OpenAIProvider();
      break;
    default:
      throw new AIProviderError(
        `Unknown AI provider "${name}". Supported providers: gemini, groq, openai.`,
        normalized,
        400,
        false
      );
  }

  instances.set(normalized, provider);
  return provider;
}

module.exports = {
  AIProvider,
  AIProviderError,
  GeminiProvider,
  GroqProvider,
  OpenAIProvider,
  getAiProvider,
};
