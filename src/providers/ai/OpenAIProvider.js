/**
 * SHERA AI — OpenAI AI Provider (Optional Future Provider)
 *
 * Implements the standard AIProvider interface for OpenAI models (e.g. gpt-4o-mini).
 * NOTE: In Phase 9, OpenAI remains disabled by default so no credits are consumed.
 * Only invoked if explicitly configured as primary or fallback.
 */

const config = require('../../config');
const logger = require('../../utils/logger');
const { AIProvider, AIProviderError } = require('./AIProvider');

class OpenAIProvider extends AIProvider {
  constructor() {
    super('openai');
    this.apiKey = config.openaiApiKey;
    this.modelName = config.openaiLlmModel || 'gpt-4o-mini';
    this.configured = !!this.apiKey;
    this.client = null;
  }

  _getClient() {
    if (!this.client && this.configured) {
      const OpenAI = require('openai');
      this.client = new OpenAI({ apiKey: this.apiKey });
    }
    return this.client;
  }

  async chat(messages, options = {}) {
    if (!this.configured) {
      throw new AIProviderError(
        'OpenAI provider is disabled/unconfigured. Missing OPENAI_API_KEY.',
        'openai',
        500,
        false
      );
    }

    const {
      systemInstruction = '',
      temperature = 0.7,
      maxTokens = 600,
    } = options;

    const payloadMessages = [];
    if (systemInstruction && systemInstruction.trim()) {
      payloadMessages.push({ role: 'system', content: systemInstruction.trim() });
    }
    for (const msg of messages) {
      payloadMessages.push({ role: msg.role, content: msg.content || '' });
    }

    try {
      logger.debug(`[OpenAIProvider] Calling ${this.modelName}`);
      const client = this._getClient();
      const completion = await client.chat.completions.create({
        model: this.modelName,
        messages: payloadMessages,
        temperature,
        max_tokens: maxTokens,
      });

      const choice = completion.choices?.[0];
      const text = choice?.message?.content?.trim() || '';

      return {
        provider: 'openai',
        model: this.modelName,
        text,
        usage: {
          promptTokens: completion.usage?.prompt_tokens || 0,
          completionTokens: completion.usage?.completion_tokens || 0,
          totalTokens: completion.usage?.total_tokens || 0,
        },
        requestId: completion.id || `openai_${Date.now()}`,
        finishReason: choice?.finish_reason || 'stop',
      };
    } catch (err) {
      const status = err.status || 500;
      const isRetryable = status === 429 || status >= 500;
      throw new AIProviderError(err.message, 'openai', status, isRetryable, err);
    }
  }
}

module.exports = {
  OpenAIProvider,
};
