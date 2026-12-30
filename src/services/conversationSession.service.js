/**
 * SHERA AI — Conversational Session & Intelligence Service (Phase 14C)
 *
 * Implements short-lived conversational memory, reference resolution,
 * pending-task tracking, tool-result grounding, duplicate execution protection,
 * and context compaction without persistent long-term storage.
 *
 * STRICT GOVERNANCE & PRIVACY:
 *   - In-memory only with configurable TTL (default 5 minutes).
 *   - ZERO permanent user profiling or history in this phase.
 *   - Passwords, PINs, OTPs, CVVs, and auth tokens are strictly redacted.
 *   - Phone numbers are masked as "******1234" in summaries and diagnostics.
 *   - Full message bodies and raw audio are never retained.
 */

const logger = require('../utils/logger');
const { toolRegistryService } = require('./toolRegistry.service');

const DEFAULT_SESSION_TTL_MS = 5 * 60 * 1000; // 5 minutes of conversational inactivity
const MAX_RECENT_TURNS = 10; // 5 user + 5 assistant turns in sliding window
const MAX_CONTEXT_CHARS = 2500; // Character limit before compaction

// Multilingual cancellation regexes (EN, HI, MR, GU)
const CANCELLATION_PATTERNS = [
  /^\s*(cancel|stop|never\s*mind|abort|halt|quiet|shut\s*up|forget\s*it|don't\s*do\s*it|dont\s*do\s*it)\b/i,
  /(रद्द\s*करो|रद्द\s*करा|रोको|बंद\s*करो|बंद\s*करा|रहने\s*दो|थांबा|नको)/,
  /(રદ\s*કરો|રોકો|બંધ\s*કરો|રહેવા\s*દો)/,
];

// Sensitive terms to redact
const SENSITIVE_PATTERN = /\b(password|pin|otp|cvv|secret|token|security_code|credential)\b/i;

class ConversationSessionService {
  constructor(options = {}) {
    this.ttlMs = options.ttlMs || DEFAULT_SESSION_TTL_MS;
    this.maxTurns = options.maxTurns || MAX_RECENT_TURNS;
    this.maxChars = options.maxChars || MAX_CONTEXT_CHARS;

    /**
     * Map of active sessions: conversationId -> SessionData
     * @type {Map<string, Object>}
     */
    this.sessions = new Map();

    // Periodic sweep of expired sessions every 60 seconds
    this.sweepInterval = setInterval(() => {
      this.sweepExpiredSessions();
    }, 60 * 1000);

    if (this.sweepInterval.unref) {
      this.sweepInterval.unref();
    }
  }

  /**
   * Get an existing session or return null if not found or expired.
   *
   * @param {string} conversationId
   * @returns {Object|null}
   */
  getSession(conversationId) {
    if (!conversationId) return null;
    const session = this.sessions.get(conversationId);
    if (!session) return null;

    const now = Date.now();
    if (now - session.lastActivityAt > this.ttlMs) {
      logger.info(`[ConversationSession] Session ${conversationId} expired (TTL exceeded).`);
      this.sessions.delete(conversationId);
      return null;
    }

    session.lastActivityAt = now;
    return session;
  }

  /**
   * Get or create a conversational session.
   *
   * @param {string} conversationId
   * @param {Object} [initialData]
   * @returns {Object} Active session
   */
  getOrCreateSession(conversationId, initialData = {}) {
    if (!conversationId) {
      conversationId = `conv_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    }

    let session = this.getSession(conversationId);
    if (!session) {
      const now = Date.now();
      session = {
        conversationId,
        sessionState: 'ACTIVE',
        currentLanguage: initialData.language || 'auto',
        currentMode: initialData.mode || 'auto',
        recentTurns: [],
        lastUserIntent: null,
        lastAssistantResponse: null,
        lastTool: null,
        lastToolResult: null,
        lastResolvedContact: null,
        currentPendingTask: null,
        pendingCommunicationTask: null,
        lastMentionedEntity: null,
        sessionStartedAt: now,
        lastActivityAt: now,
        contextSummary: '',
        processedTurnIds: new Set(),
        processedCallIds: new Set(),
      };
      this.sessions.set(conversationId, session);
      logger.info(`[ConversationSession] Created new session: ${conversationId}`);
    }

    if (initialData.language && initialData.language !== 'auto') {
      session.currentLanguage = initialData.language;
    }

    return session;
  }

  /**
   * Record a turn and update conversational memory.
   *
   * @param {string} conversationId
   * @param {Object} turnData
   * @param {string} [turnData.turnId]
   * @param {string} [turnData.role] - 'user' | 'assistant' | 'tool'
   * @param {string} [turnData.content]
   * @param {string} [turnData.language]
   * @param {Object} [turnData.toolCall]
   * @param {Object} [turnData.toolResult]
   * @param {Object} [turnData.pendingTask]
   * @param {string} [turnData.intent]
   * @param {string} [turnData.mentionedEntity]
   */
  addTurn(conversationId, turnData = {}) {
    turnData = turnData || {};
    const session = this.getOrCreateSession(conversationId);
    const now = Date.now();
    session.lastActivityAt = now;

    if (turnData.turnId) {
      session.processedTurnIds.add(turnData.turnId);
    }

    if (turnData.language && turnData.language !== 'auto') {
      session.currentLanguage = turnData.language;
    }

    if (turnData.intent) {
      session.lastUserIntent = turnData.intent;
    }

    if (turnData.mentionedEntity) {
      session.lastMentionedEntity = turnData.mentionedEntity;
    }

    // Handle tool call and result tracking
    if (turnData.toolCall) {
      session.lastTool = turnData.toolCall.name || turnData.toolCall.toolName;
    }

    if (turnData.toolResult || turnData.role === 'tool') {
      const resolvedCallId = turnData.toolResult?.callId || turnData.toolCall?.callId;
      if (resolvedCallId) {
        session.processedCallIds.add(resolvedCallId);
      }
    }

    if (turnData.toolResult) {
      const normalizedSummary = this.normalizeToolResultSummary(
        session.lastTool || turnData.toolResult.toolName,
        turnData.toolResult
      );
      session.lastToolResult = normalizedSummary;
      if (normalizedSummary.entity) {
        session.lastMentionedEntity = normalizedSummary.entity;
      }
    }

    if (turnData.pendingTask !== undefined) {
      session.currentPendingTask = turnData.pendingTask;
    }

    // Redact sensitive data from message content
    const sanitizedContent = this.redactSensitiveData(turnData.content || '');

    if (sanitizedContent || turnData.toolCall) {
      session.recentTurns.push({
        turnId: turnData.turnId || `turn_${now}`,
        role: turnData.role || (turnData.toolCall ? 'assistant' : 'user'),
        content: sanitizedContent,
        toolCall: turnData.toolCall || null,
        timestamp: now,
      });

      if (turnData.role === 'assistant' && sanitizedContent) {
        session.lastAssistantResponse = sanitizedContent;
      }
    }

    // Apply sliding window and context compaction
    this.compactContextIfNeeded(session);

    return session;
  }

  /**
   * Check if a turnId was already processed in this session.
   *
   * @param {string} conversationId
   * @param {string} turnId
   * @returns {boolean}
   */
  isTurnProcessed(conversationId, turnId) {
    if (!turnId) return false;
    const session = this.getSession(conversationId);
    if (!session) return false;
    return session.processedTurnIds.has(turnId);
  }

  /**
   * Check if a tool callId was already processed in this session.
   *
   * @param {string} conversationId
   * @param {string} callId
   * @returns {boolean}
   */
  isCallProcessed(conversationId, callId) {
    if (!callId) return false;
    const session = this.getSession(conversationId);
    if (!session) return false;
    return session.processedCallIds.has(callId);
  }

  /**
   * Normalize raw tool execution output into a compact verified summary.
   *
   * @param {string} toolName
   * @param {Object} rawResult
   * @returns {Object} Normalized compact summary
   */
  normalizeToolResultSummary(toolName, rawResult) {
    if (!rawResult || typeof rawResult !== 'object') {
      return { tool: toolName || 'unknown', success: false, summary: 'Action failed.' };
    }

    const isSuccess = !!(rawResult.success !== false && !rawResult.errorCode);
    if (!isSuccess) {
      return {
        tool: toolName || 'unknown',
        success: false,
        summary: 'Action failed.',
        errorCode: rawResult.errorCode || 'EXECUTION_FAILED',
      };
    }

    const details = rawResult.result || rawResult.details || {};

    let summaryText = 'Action completed successfully.';
    let entity = null;

    switch (toolName) {
      case 'set_flashlight': {
        const enabled = details.enabled !== undefined ? !!details.enabled : !!rawResult.enabled;
        summaryText = enabled ? 'flashlight turned on' : 'flashlight turned off';
        entity = 'flashlight';
        return {
          tool: 'set_flashlight',
          success: isSuccess,
          enabled,
          entity,
          summary: summaryText,
        };
      }

      case 'get_battery_status': {
        const level = details.level !== undefined ? details.level : rawResult.level;
        const isCharging = details.isCharging !== undefined ? details.isCharging : rawResult.isCharging;
        summaryText = level !== undefined ? `battery level is ${level}%${isCharging ? ' (charging)' : ''}` : 'battery status retrieved';
        entity = 'battery';
        return {
          tool: 'get_battery_status',
          success: isSuccess,
          level,
          isCharging,
          entity,
          summary: summaryText,
        };
      }

      case 'set_volume': {
        const stream = details.stream || rawResult.stream || 'media';
        const level = details.level !== undefined ? details.level : rawResult.level;
        summaryText = `${stream} volume set to ${level}`;
        entity = 'volume';
        return {
          tool: 'set_volume',
          success: isSuccess,
          stream,
          level,
          entity,
          summary: summaryText,
        };
      }

      case 'open_app': {
        const appName = details.appName || rawResult.appName || rawResult.packageId || 'app';
        summaryText = `opened ${appName}`;
        entity = appName;
        return {
          tool: 'open_app',
          success: isSuccess,
          appName,
          entity,
          summary: summaryText,
        };
      }

      case 'open_dialer': {
        const masked = rawResult.maskedNumber || (details.phoneNumber ? toolRegistryService.maskPhoneNumber(details.phoneNumber) : 'number');
        summaryText = `dialer opened for ${masked}`;
        entity = 'phone';
        return {
          tool: 'open_dialer',
          success: isSuccess,
          maskedNumber: masked,
          entity,
          summary: summaryText,
        };
      }

      case 'open_sms_composer': {
        const masked = rawResult.maskedNumber || (details.phoneNumber ? toolRegistryService.maskPhoneNumber(details.phoneNumber) : 'recipient');
        summaryText = `SMS composer opened for ${masked}`;
        entity = 'sms';
        return {
          tool: 'open_sms_composer',
          success: isSuccess,
          maskedNumber: masked,
          entity,
          summary: summaryText,
        };
      }

      case 'create_reminder':
      case 'update_reminder':
      case 'cancel_reminder':
      case 'complete_reminder':
      case 'snooze_reminder': {
        const title = details.title || rawResult.title || 'reminder';
        const status = details.status || rawResult.status || 'UPDATED';
        const scheduledAt = details.scheduledAt || rawResult.scheduledAt || null;
        summaryText = `${toolName.replace('_', ' ')}: "${title}" (${status})`;
        entity = 'reminder';
        return {
          tool: toolName,
          success: isSuccess,
          title,
          status,
          scheduledAt,
          entity,
          summary: summaryText,
        };
      }

      case 'list_reminders': {
        const count = details.count !== undefined ? details.count : Array.isArray(details.reminders) ? details.reminders.length : 0;
        summaryText = `${count} reminder(s) listed`;
        entity = 'reminder';
        return {
          tool: 'list_reminders',
          success: isSuccess,
          count,
          entity,
          summary: summaryText,
        };
      }

      case 'create_task':
      case 'update_task':
      case 'complete_task':
      case 'cancel_task': {
        const title = details.title || rawResult.title || 'task';
        const status = details.status || rawResult.status || 'UPDATED';
        summaryText = `${toolName.replace('_', ' ')}: "${title}" (${status})`;
        entity = 'task';
        return {
          tool: toolName,
          success: isSuccess,
          title,
          status,
          entity,
          summary: summaryText,
        };
      }

      case 'list_tasks': {
        const count = details.count !== undefined ? details.count : Array.isArray(details.tasks) ? details.tasks.length : 0;
        summaryText = `${count} task(s) listed`;
        entity = 'task';
        return {
          tool: 'list_tasks',
          success: isSuccess,
          count,
          entity,
          summary: summaryText,
        };
      }

      default:
        return {
          tool: toolName || 'unknown',
          success: isSuccess,
          summary: summaryText,
          entity: entity || toolName,
        };
    }
  }

  /**
   * Reference resolution engine: Resolves pronouns and contextual follow-ups.
   *
   * Examples:
   *   "Turn it off" -> { resolved: true, action: 'set_flashlight', args: { enabled: false } }
   *   "Tell me again" -> { resolved: true, useLastResult: true }
   *   "Don't call him" -> { resolved: true, cancelCommunication: true }
   *   "Change the message to 7:30" -> { resolved: true, updateMessage: '7:30' }
   *
   * @param {string} utterance
   * @param {Object} session
   * @returns {Object} Resolution outcome
   */
  resolveReferences(utterance, session) {
    if (!utterance || typeof utterance !== 'string' || !session) {
      return { resolved: false };
    }

    const clean = utterance.trim().toLowerCase();

    // ── 1. Flashlight context resolution ("turn it off", "now off", "band karo use") ──
    const isOffCommand =
      /^(now\s+)?(turn\s+it\s+off|off\s+it|switch\s+it\s+off|turn\s+off|now\s+off|off|band\s+karo|band\s+kar|बंद\s+करा|बंद\s+કરો|તેને\s+બંધ\s+કરો)/i.test(clean);
    const isOnCommand =
      /^(now\s+)?(turn\s+it\s+on|on\s+it|switch\s+it\s+on|turn\s+on|now\s+on|on|chalu\s+karo|shuru\s+karo|चालू\s+करा|चालू\s+કરો|તેને\s+ચાલુ\s+કરો)/i.test(clean);

    if (
      (isOffCommand || isOnCommand) &&
      (session.lastMentionedEntity === 'flashlight' || session.lastTool === 'set_flashlight')
    ) {
      const enabled = isOnCommand;
      return {
        resolved: true,
        type: 'TOOL_CALL',
        toolName: 'set_flashlight',
        arguments: { enabled },
        targetEntity: 'flashlight',
      };
    }

    // ── 2. Battery / Repetition context resolution ("tell me again", "repeat that", "what was it") ──
    const isRepeatCommand =
      /^(tell\s+me\s+again|what\s+was\s+it|repeat\s+that|again|fir\s+se\s+batao|punha\s+sanga|ફરીથી\s+કહો)/i.test(clean);

    if (isRepeatCommand && session.lastToolResult) {
      return {
        resolved: true,
        type: 'VERIFIED_CONTEXT_ANSWER',
        lastToolResult: session.lastToolResult,
        targetEntity: session.lastMentionedEntity,
      };
    }

    // ── 3. Communication cancellation ("don't call him", "actually don't message her", " रहने दो उसे फोन मत करो") ──
    const isNegativeComm =
      /(don't|dont|do\s+not|never\s+mind|actually\s+don't|cancel\s+the\s+call|cancel\s+the\s+message|call\s+mat\s+karo|message\s+mat\s+bhejo|फोन\s+नको|कॉल\s+नको)/i.test(clean);
    if (isNegativeComm && (session.pendingCommunicationTask || session.lastResolvedContact || session.lastTool === 'open_dialer' || session.lastTool === 'open_sms_composer')) {
      return {
        resolved: true,
        type: 'CANCEL_COMMUNICATION',
        targetEntity: session.lastResolvedContact?.displayName || 'pending_communication',
      };
    }

    // ── 4. SMS message modification ("change the message to...", "message me likho...") ──
    const messageChangeMatch = clean.match(/(?:change\s+(?:the\s+)?message\s+to|message\s+badal\s+ke|message\s+likho|make\s+it)\s+(.+)/i);
    if (messageChangeMatch && (session.pendingCommunicationTask || session.lastTool === 'open_sms_composer')) {
      return {
        resolved: true,
        type: 'UPDATE_SMS_MESSAGE',
        newMessage: messageChangeMatch[1].trim(),
        targetEntity: 'sms',
      };
    }

    // ── 5. Ambiguity detection: Utterance has pronoun ("it", "him", "her", "that") without clear context ──
    const hasAmbiguousPronoun = /\b(it|him|her|them|that|use|uska|uski)\b/i.test(clean);
    if (hasAmbiguousPronoun && !session.lastMentionedEntity && !session.lastTool) {
      return {
        resolved: false,
        needsClarification: true,
        reason: 'PRONOUN_WITHOUT_REFERENT',
      };
    }

    return { resolved: false };
  }

  /**
   * Check if user utterance is a general cancellation phrase.
   *
   * @param {string} text
   * @returns {boolean}
   */
  isCancellation(text) {
    if (!text || typeof text !== 'string') return false;
    const clean = text.trim();
    return CANCELLATION_PATTERNS.some((pattern) => pattern.test(clean));
  }

  /**
   * Redact sensitive tokens, passwords, PINs, OTPs, CVVs from conversational strings.
   *
   * @param {string} text
   * @returns {string}
   */
  redactSensitiveData(text) {
    if (!text || typeof text !== 'string') return '';
    return text.replace(
      /\b(password|pin|otp|cvv|secret|token|security_code)\s*(?:[:=]|\bis\b)?\s*([0-9a-zA-Z!@#$%^&*()_+]{3,})/gi,
      '$1 [REDACTED]'
    );
  }

  /**
   * Compact conversation context when limits are exceeded.
   * Compresses older turns into a verified factual summary.
   *
   * @param {Object} session
   */
  compactContextIfNeeded(session) {
    if (!session || !Array.isArray(session.recentTurns)) return;

    let totalChars = session.recentTurns.reduce((acc, t) => acc + (t.content ? t.content.length : 0), 0);

    if (session.recentTurns.length <= this.maxTurns && totalChars <= this.maxChars) {
      return;
    }

    // Compact older turns while keeping the latest 4 turns intact
    const turnsToKeep = 4;
    if (session.recentTurns.length > turnsToKeep) {
      const olderTurns = session.recentTurns.slice(0, session.recentTurns.length - turnsToKeep);
      const recentTurns = session.recentTurns.slice(session.recentTurns.length - turnsToKeep);

      const summarySnippets = [];
      for (const turn of olderTurns) {
        if (turn.role === 'user' && turn.content) {
          const redacted = this.redactSensitiveData(turn.content);
          summarySnippets.push(`User asked: "${redacted.slice(0, 60)}"`);
        } else if (turn.toolCall) {
          summarySnippets.push(`Action executed: ${turn.toolCall.name || turn.toolCall.toolName}`);
        } else if (turn.role === 'assistant' && turn.content) {
          const redacted = this.redactSensitiveData(turn.content);
          summarySnippets.push(`Shera replied: "${redacted.slice(0, 60)}"`);
        }
      }

      if (summarySnippets.length > 0) {
        const newSummary = summarySnippets.slice(-6).join('; ');
        session.contextSummary = session.contextSummary
          ? `${session.contextSummary} | ${newSummary}`.slice(-400)
          : newSummary;
      }

      session.recentTurns = recentTurns;
      logger.info(
        `[ConversationSession] Compacted session ${session.conversationId}. Retained ${recentTurns.length} recent turns.`
      );
    }
  }

  /**
   * Clear session context manually or on cancellation.
   *
   * @param {string} conversationId
   */
  clearSession(conversationId) {
    if (conversationId) {
      this.sessions.delete(conversationId);
      logger.info(`[ConversationSession] Cleared session ${conversationId}.`);
    }
  }

  /**
   * Reset pending tasks without erasing conversational memory.
   *
   * @param {string} conversationId
   */
  clearPendingTasks(conversationId) {
    const session = this.getSession(conversationId);
    if (session) {
      session.currentPendingTask = null;
      session.pendingCommunicationTask = null;
      session.sessionState = 'ACTIVE';
    }
  }

  /**
   * Build compact context block for AI prompt injection.
   *
   * @param {string} conversationId
   * @returns {string} Compact prompt context section
   */
  buildAiPromptContext(conversationId) {
    const session = this.getSession(conversationId);
    if (!session) return '';

    const lines = [];
    lines.push('[CURRENT SESSION CONTEXT]');
    lines.push(`Language: ${session.currentLanguage || 'auto'}`);

    if (session.lastMentionedEntity) {
      lines.push(`Active Target Entity: ${session.lastMentionedEntity}`);
    }

    if (session.lastToolResult) {
      lines.push(
        `LAST VERIFIED TOOL RESULT: ${session.lastToolResult.tool} (success=${session.lastToolResult.success}, summary="${session.lastToolResult.summary}")`
      );
    }

    if (session.currentPendingTask) {
      lines.push(`PENDING TASK: ${JSON.stringify(session.currentPendingTask)}`);
    }

    if (session.contextSummary) {
      lines.push(`PREVIOUS CONTEXT SUMMARY: ${session.contextSummary}`);
    }

    return lines.join('\n');
  }

  /**
   * Get diagnostic snapshot for developer monitoring.
   *
   * @param {string} conversationId
   * @returns {Object} Safe diagnostic metadata
   */
  getDiagnostics(conversationId) {
    const session = this.getSession(conversationId);
    if (!session) {
      return {
        exists: false,
        activeSessionCount: this.sessions.size,
      };
    }

    const now = Date.now();
    return {
      exists: true,
      conversationId: session.conversationId.length > 12 ? `${session.conversationId.slice(0, 10)}...` : session.conversationId,
      sessionState: session.sessionState,
      currentLanguage: session.currentLanguage,
      sessionAgeSeconds: Math.floor((now - session.sessionStartedAt) / 1000),
      inactiveAgeSeconds: Math.floor((now - session.lastActivityAt) / 1000),
      ttlRemainingSeconds: Math.max(0, Math.floor((this.ttlMs - (now - session.lastActivityAt)) / 1000)),
      turnsCount: session.recentTurns.length,
      lastTool: session.lastTool || null,
      lastToolResultSummary: session.lastToolResult ? session.lastToolResult.summary : null,
      lastMentionedEntity: session.lastMentionedEntity || null,
      hasPendingTask: !!session.currentPendingTask || !!session.pendingCommunicationTask,
      hasContextSummary: !!session.contextSummary,
    };
  }

  /**
   * Periodic sweep of expired sessions.
   */
  sweepExpiredSessions() {
    const now = Date.now();
    let swept = 0;
    for (const [id, session] of this.sessions.entries()) {
      if (now - session.lastActivityAt > this.ttlMs) {
        this.sessions.delete(id);
        swept++;
      }
    }
    if (swept > 0) {
      logger.info(`[ConversationSession] Swept ${swept} expired session(s).`);
    }
  }
}

const conversationSessionService = new ConversationSessionService();

module.exports = {
  ConversationSessionService,
  conversationSessionService,
  DEFAULT_SESSION_TTL_MS,
  MAX_RECENT_TURNS,
  MAX_CONTEXT_CHARS,
};
