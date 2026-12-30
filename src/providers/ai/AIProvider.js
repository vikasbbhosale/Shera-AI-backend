/**
 * SHERA AI — Base AI Provider Interface
 *
 * All LLM providers (Gemini, Groq, OpenAI) must implement this interface.
 * Enforces standardized request normalization, error handling, and safe field isolation.
 */

class AIProviderError extends Error {
  constructor(message, providerName, statusCode = null, isRetryable = false, cause = null) {
    super(message);
    this.name = 'AIProviderError';
    this.providerName = providerName;
    this.statusCode = statusCode;
    this.isRetryable = isRetryable;
    this.cause = cause;
  }
}

class AIProvider {
  constructor(providerName) {
    this.providerName = providerName;
    this.configured = false;
    this.modelName = '';
  }

  /**
   * Check whether this provider has a valid API key and model configured.
   * @returns {boolean}
   */
  isConfigured() {
    return this.configured;
  }

  /**
   * Send a chat completion request.
   * @param {Array<{ role: 'system'|'user'|'assistant', content: string }>} messages
   * @param {Object} [options] - Generation options (temperature, maxTokens, systemInstruction)
   * @returns {Promise<{
   *   provider: string,
   *   model: string,
   *   text: string,
   *   usage: { promptTokens: number, completionTokens: number, totalTokens: number },
   *   requestId: string,
   *   finishReason: string
   * }>}
   */
  async chat(messages, options = {}) {
    throw new Error(
      `AI Provider "${this.providerName}" does not implement chat().`
    );
  }

  /**
   * Send a streaming chat completion request.
   * Interface placeholder for future streaming phases.
   * @param {Array} messages
   * @param {Object} [options]
   * @returns {AsyncIterable<string>}
   */
  async *chatStream(messages, options = {}) {
    throw new Error(
      `AI Provider "${this.providerName}" does not implement chatStream().`
    );
  }

  /**
   * Send a chat completion request with structured tool declarations.
   *
   * @param {Array<{ role: 'system'|'user'|'assistant'|'tool', content?: string, toolCallId?: string, name?: string }>} messages
   * @param {Array<Object>} tools - Tool declarations
   * @param {Object} [options] - Generation options (systemInstruction, temperature, maxTokens)
   * @returns {Promise<{
   *   provider: string,
   *   model: string,
   *   text: string | null,
   *   toolCalls: Array<{
   *     toolName: string,
   *     arguments: Object,
   *     provider: string,
   *     model: string,
   *     callId: string
   *   }>,
   *   usage: { promptTokens: number, completionTokens: number, totalTokens: number },
   *   requestId: string,
   *   finishReason: string
   * }>}
   */
  async chatWithTools(messages, tools = [], options = {}) {
    throw new Error(
      `AI Provider "${this.providerName}" does not implement chatWithTools().`
    );
  }

  /**
   * Execute a tool/function calling request (alias/legacy).
   */
  async toolCall(messages, tools, options = {}) {
    return this.chatWithTools(messages, tools, options);
  }
}

module.exports = {
  AIProvider,
  AIProviderError,
};
