/**
 * SHERA AI — Google Gemini AI Provider
 *
 * Implements conversational generation and tool/function calling via Google's official Generative Language API.
 * Configurable with models such as gemini-2.5-flash.
 *
 * SECURITY: Never logs or returns API keys or internal secrets.
 */

const config = require('../../config');
const logger = require('../../utils/logger');
const { AIProvider, AIProviderError } = require('./AIProvider');

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

class GeminiProvider extends AIProvider {
  constructor() {
    super('gemini');
    this.apiKey = config.geminiApiKey;
    this.modelName = config.geminiModel || 'gemini-2.5-flash';
    this.configured = !!this.apiKey;
  }

  /**
   * Send a standard chat completion request.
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
   * Send a chat completion request with structured tool declarations.
   *
   * @param {Array<{ role: string, content?: string, toolCallId?: string, name?: string, toolCall?: Object }>} messages
   * @param {Array<Object>} tools - Registered tools in Gemini functionDeclarations format
   * @param {Object} [options]
   * @param {string} [options.systemInstruction]
   * @param {number} [options.temperature=0.7]
   * @param {number} [options.maxTokens=600]
   * @param {number} [options.timeoutMs=30000]
   */
  async chatWithTools(messages, tools = [], options = {}) {
    if (!this.configured) {
      throw new AIProviderError(
        'Gemini provider is not configured. Missing GEMINI_API_KEY.',
        'gemini',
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

    // Convert messages to Gemini contents structure
    const contents = [];
    let effectiveSystemInstruction = systemInstruction;

    for (const msg of messages) {
      if (msg.role === 'system') {
        effectiveSystemInstruction = effectiveSystemInstruction
          ? `${effectiveSystemInstruction}\n\n${msg.content}`
          : msg.content;
      } else if (msg.role === 'tool' || msg.role === 'function') {
        // Tool execution result returned to Gemini
        const toolName = msg.name || 'tool_result';
        const outputStr = typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content || {});
        const prev = contents[contents.length - 1];
        const prevHasSignedCall =
          prev &&
          prev.role === 'model' &&
          Array.isArray(prev.parts) &&
          prev.parts.some((p) => p.functionCall && p.thoughtSignature);

        if (prevHasSignedCall) {
          contents.push({
            role: 'user',
            parts: [
              {
                functionResponse: {
                  name: toolName,
                  response: { output: outputStr },
                },
              },
            ],
          });
        } else {
          // Synthetic / client-reported tool result without thought_signature
          contents.push({
            role: 'user',
            parts: [{ text: `Tool "${toolName}" execution result: ${outputStr}` }],
          });
        }
      } else if (msg.role === 'assistant' && msg.toolCall) {
        if (msg.toolCall.thoughtSignature) {
          const fnPart = {
            functionCall: {
              name: msg.toolCall.name || msg.toolCall.toolName,
              args: msg.toolCall.arguments || msg.toolCall.args || {},
            },
            thoughtSignature: msg.toolCall.thoughtSignature,
          };
          contents.push({
            role: 'model',
            parts: [fnPart],
          });
        } else {
          const tName = msg.toolCall.name || msg.toolCall.toolName;
          const tArgs = JSON.stringify(msg.toolCall.arguments || msg.toolCall.args || {});
          contents.push({
            role: 'model',
            parts: [{ text: `Calling tool ${tName} with arguments ${tArgs}` }],
          });
        }
      } else {
        const geminiRole = msg.role === 'assistant' ? 'model' : 'user';
        contents.push({
          role: geminiRole,
          parts: [{ text: msg.content || '' }],
        });
      }
    }

    // Ensure the first content item is always 'user' (Gemini API strict requirement)
    if (contents.length > 0 && contents[0].role !== 'user') {
      contents.unshift({
        role: 'user',
        parts: [{ text: 'Please execute the requested action.' }],
      });
    }

    // Ensure at least one content item exists
    if (contents.length === 0) {
      contents.push({
        role: 'user',
        parts: [{ text: 'Hello' }],
      });
    }

    const requestBody = {
      contents,
      generationConfig: {
        temperature,
        maxOutputTokens: maxTokens,
      },
    };

    if (effectiveSystemInstruction && effectiveSystemInstruction.trim()) {
      requestBody.systemInstruction = {
        parts: [{ text: effectiveSystemInstruction.trim() }],
      };
    }

    // Attach function declarations if tools are provided
    if (Array.isArray(tools) && tools.length > 0) {
      requestBody.tools = [
        {
          functionDeclarations: tools,
        },
      ];
    }

    const url = `${GEMINI_API_BASE}/models/${this.modelName}:generateContent`;
    const controller = new AbortController();
    const timeoutTimer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      logger.debug(
        `[GeminiProvider] Calling ${this.modelName} with ${contents.length} turn(s) and ${tools.length} tool(s)`
      );

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const status = response.status;
        const errorMsg = errorData.error?.message || `HTTP ${status}: ${response.statusText}`;

        // Classify retryability: 429, 500, 502, 503, 504 are retryable
        const isRetryable =
          status === 429 || status === 500 || status === 502 || status === 503 || status === 504;

        logger.warn(`[GeminiProvider] Request failed (${status}): ${errorMsg}`);
        throw new AIProviderError(errorMsg, 'gemini', status, isRetryable);
      }

      const data = await response.json();
      const candidate = data.candidates?.[0];

      if (!candidate || !candidate.content?.parts) {
        throw new AIProviderError(
          'Gemini returned an empty candidate or content part.',
          'gemini',
          502,
          true
        );
      }

      const parts = candidate.content.parts;
      const toolCalls = [];
      const textParts = [];

      for (const part of parts) {
        if (part.functionCall) {
          toolCalls.push({
            toolName: part.functionCall.name,
            arguments: part.functionCall.args || {},
            thoughtSignature: part.thoughtSignature || undefined,
            provider: 'gemini',
            model: this.modelName,
            callId: `gemini_call_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
          });
        } else if (!part.thought && part.text) {
          textParts.push(part.text);
        }
      }

      const rawText = textParts.join('').trim();

      return {
        provider: 'gemini',
        model: this.modelName,
        text: rawText || (toolCalls.length > 0 ? null : ''),
        toolCalls,
        usage: {
          promptTokens: data.usageMetadata?.promptTokenCount || 0,
          completionTokens: data.usageMetadata?.candidatesTokenCount || 0,
          totalTokens: data.usageMetadata?.totalTokenCount || 0,
        },
        requestId: data.responseId || `gemini_${Date.now()}`,
        finishReason: candidate.finishReason || 'STOP',
      };
    } catch (err) {
      if (err instanceof AIProviderError) throw err;

      if (err.name === 'AbortError') {
        throw new AIProviderError(
          `Gemini request timed out after ${timeoutMs}ms.`,
          'gemini',
          504,
          true,
          err
        );
      }

      throw new AIProviderError(
        err.message || 'Unknown network error communicating with Gemini.',
        'gemini',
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
  GeminiProvider,
};
