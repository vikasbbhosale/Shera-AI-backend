/**
 * SHERA AI — Groq Conversational & Tool Calling AI Provider
 *
 * Implements conversational generation and tool/function calling via Groq's high-speed API.
 * Uses GROQ_LLM_MODEL (distinct from STT Whisper model).
 *
 * SECURITY: Never logs or returns API keys or internal secrets.
 */

const config = require('../../config');
const logger = require('../../utils/logger');
const { AIProvider, AIProviderError } = require('./AIProvider');

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';

class GroqProvider extends AIProvider {
  constructor() {
    super('groq');
    this.apiKey = config.groqApiKey;
    this.modelName = config.groqLlmModel || 'openai/gpt-oss-20b';
    this.configured = !!this.apiKey;
  }

  /**
   * Send a standard chat completion request to Groq.
   *
   * @param {Array<{ role: string, content: string }>} messages
   * @param {Object} [options]
   */
  async chat(messages, options = {}) {
    const result = await this.chatWithTools(messages, [], options);
    return {
      provider: result.provider,
      model: result.model,
      text: result.text || '',
      usage: result.usage,
      requestId: result.requestId,
      finishReason: result.finishReason,
    };
  }

  /**
   * Send a chat completion request with structured tool declarations to Groq.
   *
   * @param {Array<{ role: string, content?: string, toolCallId?: string, name?: string, toolCall?: Object }>} messages
   * @param {Array<Object>} tools - Tools formatted in OpenAI-compatible function calling format
   * @param {Object} [options]
   * @param {string} [options.systemInstruction]
   * @param {number} [options.temperature=0.7]
   * @param {number} [options.maxTokens=600]
   * @param {number} [options.timeoutMs=30000]
   */
  async chatWithTools(messages, tools = [], options = {}) {
    if (!this.configured) {
      throw new AIProviderError(
        'Groq provider is not configured. Missing GROQ_API_KEY.',
        'groq',
        500,
        false
      );
    }

    const {
      systemInstruction = '',
      temperature = 0.7,
      maxTokens = 600,
      timeoutMs = 30000,
    } = options;

    const payloadMessages = [];

    // Prepend system instruction if provided
    if (systemInstruction && systemInstruction.trim()) {
      payloadMessages.push({
        role: 'system',
        content: systemInstruction.trim(),
      });
    }

    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      if (msg.role === 'tool') {
        // Groq/OpenAI requires the previous message to be assistant with matching tool_calls
        const prev = payloadMessages[payloadMessages.length - 1];
        const callId = msg.toolCallId || msg.callId || 'call_default';
        const toolName = msg.name || 'tool_result';

        if (!prev || prev.role !== 'assistant' || !prev.tool_calls) {
          payloadMessages.push({
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                id: callId,
                type: 'function',
                function: {
                  name: toolName,
                  arguments: '{}',
                },
              },
            ],
          });
        }

        payloadMessages.push({
          role: 'tool',
          tool_call_id: callId,
          name: toolName,
          content: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content || {}),
        });
      } else if (msg.role === 'assistant' && msg.toolCall) {
        payloadMessages.push({
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: msg.toolCall.callId || `call_${Date.now()}`,
              type: 'function',
              function: {
                name: msg.toolCall.toolName || msg.toolCall.name || 'tool_call',
                arguments: JSON.stringify(msg.toolCall.arguments || {}),
              },
            },
          ],
        });
      } else {
        payloadMessages.push({
          role: msg.role,
          content: msg.content || '',
        });
      }
    }

    const requestBody = {
      model: this.modelName,
      messages: payloadMessages,
      temperature,
      max_tokens: maxTokens,
    };

    if (Array.isArray(tools) && tools.length > 0) {
      requestBody.tools = tools;
      requestBody.tool_choice = options.toolChoice || 'auto';
    }

    const controller = new AbortController();
    const timeoutTimer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      logger.debug(
        `[GroqProvider] Calling ${this.modelName} with ${payloadMessages.length} message(s) and ${tools.length} tool(s)`
      );

      const response = await fetch(GROQ_API_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const status = response.status;
        const errorMsg =
          errorData.error?.message || `HTTP ${status}: ${response.statusText}`;

        const isRetryable =
          status === 429 || status === 500 || status === 502 || status === 503 || status === 504;

        logger.warn(`[GroqProvider] Request failed (${status}): ${errorMsg}`);
        throw new AIProviderError(errorMsg, 'groq', status, isRetryable);
      }

      const data = await response.json();
      const choice = data.choices?.[0];

      if (!choice || !choice.message) {
        throw new AIProviderError(
          'Groq returned an empty choice or message.',
          'groq',
          502,
          true
        );
      }

      const messageObj = choice.message;
      const text = messageObj.content ? messageObj.content.trim() : null;
      const toolCalls = [];

      if (Array.isArray(messageObj.tool_calls)) {
        for (const tc of messageObj.tool_calls) {
          if (tc.type === 'function' && tc.function) {
            let parsedArgs = {};
            try {
              parsedArgs = JSON.parse(tc.function.arguments || '{}');
            } catch (parseErr) {
              logger.warn(`[GroqProvider] Failed to parse tool arguments: ${parseErr.message}`);
              parsedArgs = {};
            }
            toolCalls.push({
              toolName: tc.function.name,
              arguments: parsedArgs,
              provider: 'groq',
              model: this.modelName,
              callId: tc.id || `groq_call_${Date.now()}`,
            });
          }
        }
      }

      if (Array.isArray(tools) && tools.length > 0 && toolCalls.length === 0 && !text) {
        logger.warn(
          `[GroqProvider] Returned empty toolCalls and empty text (finishReason=${choice.finish_reason || 'unknown'}). Handling truthfully with zero fabricated execution.`
        );
      }

      return {
        provider: 'groq',
        model: this.modelName,
        text: text || (toolCalls.length > 0 ? null : ''),
        toolCalls,
        usage: {
          promptTokens: data.usage?.prompt_tokens || 0,
          completionTokens: data.usage?.completion_tokens || 0,
          totalTokens: data.usage?.total_tokens || 0,
        },
        requestId: data.id || `groq_${Date.now()}`,
        finishReason: choice.finish_reason || 'stop',
      };
    } catch (err) {
      if (err instanceof AIProviderError) throw err;

      if (err.name === 'AbortError') {
        throw new AIProviderError(
          `Groq request timed out after ${timeoutMs}ms.`,
          'groq',
          504,
          true,
          err
        );
      }

      throw new AIProviderError(
        err.message || 'Unknown network error communicating with Groq.',
        'groq',
        null,
        true,
        err
      );
    } finally {
      clearTimeout(timeoutTimer);
    }
  }
}

module.exports = {
  GroqProvider,
};
