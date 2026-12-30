/**
 * SHERA AI — Short-Term Conversation Context Service (Phase 14C)
 *
 * Maintains sliding-window conversation history per conversationId in-memory.
 * Interoperates with ConversationSessionService to provide seamless conversational intelligence.
 *
 * NOTE: Full persistent long-term memory belongs to a future phase.
 */

const logger = require('../utils/logger');
const {
  conversationSessionService,
  DEFAULT_SESSION_TTL_MS,
  MAX_RECENT_TURNS,
} = require('./conversationSession.service');

class ConversationContextService {
  constructor() {
    this.sessionService = conversationSessionService;
  }

  /**
   * Get formatted message history for a conversation.
   *
   * @param {string} conversationId
   * @returns {Array<{ role: string, content: string, toolCall?: object }>}
   */
  getHistory(conversationId) {
    if (!conversationId) return [];

    const session = this.sessionService.getSession(conversationId);
    if (!session) return [];

    return session.recentTurns.map((m) => {
      const msg = {
        role: m.role,
        content: m.content || '',
      };
      if (m.toolCall) {
        msg.toolCall = m.toolCall;
      }
      return msg;
    });
  }

  /**
   * Append a user turn and assistant reply to the conversation context.
   *
   * @param {string} conversationId
   * @param {string} userMessage
   * @param {string} [assistantReply]
   * @param {object} [metadata]
   * @param {object} [metadata.toolCall]
   */
  addTurn(conversationId, userMessage, assistantReply, metadata = {}) {
    if (!conversationId) return;

    const session = this.sessionService.getOrCreateSession(conversationId);

    if (userMessage && userMessage.trim()) {
      this.sessionService.addTurn(conversationId, {
        role: 'user',
        content: userMessage.trim(),
        turnId: metadata.turnId,
        language: metadata.language,
        intent: metadata.intent,
        mentionedEntity: metadata.mentionedEntity,
      });
    }

    if (metadata && metadata.toolCall) {
      this.sessionService.addTurn(conversationId, {
        role: 'assistant',
        content: '',
        toolCall: metadata.toolCall,
      });
    } else if (assistantReply && assistantReply.trim()) {
      this.sessionService.addTurn(conversationId, {
        role: 'assistant',
        content: assistantReply.trim(),
      });
    }
  }

  /**
   * Clear context for a specific conversation.
   * @param {string} conversationId
   */
  clear(conversationId) {
    if (conversationId) {
      this.sessionService.clearSession(conversationId);
    }
  }

  /**
   * Get count of active sessions.
   * @returns {number}
   */
  getActiveSessionCount() {
    return this.sessionService.sessions.size;
  }

  /**
   * Sweep sessions older than TTL.
   */
  sweepExpiredSessions() {
    this.sessionService.sweepExpiredSessions();
  }
}

module.exports = {
  ConversationContextService,
  conversationContextService: new ConversationContextService(),
};
