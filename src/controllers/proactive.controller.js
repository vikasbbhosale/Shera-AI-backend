/**
 * SHERA AI — Proactive Intelligence Controller (Phase 14D)
 *
 * Exposes endpoints for context-aware proactive suggestion evaluation,
 * Action Gate revalidation on suggestion acceptance, and reminder/task parsing.
 */

const {
  proactiveIntelligenceService,
  PROACTIVE_MODES,
  SUGGESTION_CATEGORIES,
  resolveTimezone,
} = require('../services/proactiveIntelligence.service');
const { conversationSessionService } = require('../services/conversationSession.service');
const logger = require('../utils/logger');

/**
 * Evaluate verified device, conversation, reminder, and task context for proactive suggestions.
 * POST /api/v1/proactive/evaluate
 */
async function evaluate(req, res) {
  try {
    const {
      conversationId,
      deviceContext = {},
      conversationContext = {},
      userPreferences = {},
      activeReminders = [],
      pendingTasks = [],
      voiceRuntimeState = {},
      historyState = {},
      useAiWording = false,
      isExplicitReminder = false,
      requireDeviceContext = false,
    } = req.body || {};

    let mergedConvContext = { ...conversationContext };
    if (conversationId) {
      const session = conversationSessionService.getSession(conversationId);
      if (session) {
        if (!mergedConvContext.language) {
          mergedConvContext.language = session.currentLanguage;
        }
        if (!mergedConvContext.lastToolResult && session.lastToolResult) {
          mergedConvContext.lastToolResult = session.lastToolResult;
        }
        if (!mergedConvContext.lastUserMessage && session.recentTurns.length > 0) {
          const lastUserTurn = [...session.recentTurns].reverse().find((t) => t.role === 'user');
          if (lastUserTurn) mergedConvContext.lastUserMessage = lastUserTurn.content;
        }
      }
    }

    const evaluation = proactiveIntelligenceService.evaluateWithPolicy({
      deviceContext,
      conversationContext: mergedConvContext,
      userPreferences: {
        ...userPreferences,
        timezone: resolveTimezone(userPreferences.timezone),
      },
      activeReminders,
      pendingTasks,
      voiceRuntimeState,
      historyState,
      isExplicitReminder,
      requireDeviceContext,
    });

    if (evaluation.allowed && evaluation.suggestion && useAiWording) {
      evaluation.suggestion = await proactiveIntelligenceService.optionallyRefineWording(
        evaluation.suggestion,
        {
          useAiWording: true,
          language: mergedConvContext.language,
        }
      );
    }

    return res.status(200).json({
      success: true,
      ...evaluation,
    });
  } catch (err) {
    logger.error(`[ProactiveController] Evaluate error: ${err.message}`);
    return res.status(500).json({
      success: false,
      errorCode: 'PROACTIVE_EVALUATE_ERROR',
      message: err.message,
    });
  }
}

/**
 * Revalidate an accepted proactive suggestion through Tool Registry + Action Gate.
 * POST /api/v1/proactive/accept
 */
function acceptSuggestion(req, res) {
  try {
    const { suggestion, authResult = null } = req.body || {};
    const decision = proactiveIntelligenceService.revalidateAcceptedSuggestion(
      suggestion,
      authResult
    );

    return res.status(200).json({
      success: decision.authorized && decision.accepted,
      ...decision,
    });
  } catch (err) {
    logger.error(`[ProactiveController] Accept error: ${err.message}`);
    return res.status(500).json({
      success: false,
      errorCode: 'PROACTIVE_ACCEPT_ERROR',
      message: err.message,
    });
  }
}

/**
 * Parse a natural-language reminder request with timezone awareness.
 * POST /api/v1/proactive/parse-reminder
 */
function parseReminder(req, res) {
  try {
    const { text, utterance, timezone, turnId } = req.body || {};
    const parsed = proactiveIntelligenceService.parseReminderCommand(text || utterance, {
      timezone,
      turnId,
    });
    return res.status(200).json({
      success: !parsed.invalid,
      ...parsed,
    });
  } catch (err) {
    logger.error(`[ProactiveController] Parse reminder error: ${err.message}`);
    return res.status(500).json({
      success: false,
      errorCode: 'PARSE_REMINDER_ERROR',
      message: err.message,
    });
  }
}

/**
 * Parse a natural-language personal task request.
 * POST /api/v1/proactive/parse-task
 */
function parseTask(req, res) {
  try {
    const { text, utterance, turnId } = req.body || {};
    const parsed = proactiveIntelligenceService.parseTaskCommand(text || utterance, { turnId });
    return res.status(200).json({
      success: true,
      ...parsed,
    });
  } catch (err) {
    logger.error(`[ProactiveController] Parse task error: ${err.message}`);
    return res.status(500).json({
      success: false,
      errorCode: 'PARSE_TASK_ERROR',
      message: err.message,
    });
  }
}

/**
 * Get proactive assistant engine status and capabilities.
 * GET /api/v1/proactive/status
 */
function getStatus(req, res) {
  return res.status(200).json({
    success: true,
    service: 'shera-proactive-intelligence',
    phase: '14D',
    supportedModes: Object.values(PROACTIVE_MODES),
    defaultMode: PROACTIVE_MODES.REMINDERS_ONLY,
    supportedCategories: Object.values(SUGGESTION_CATEGORIES),
    actionGateEnforced: true,
    cloudSyncEnabled: false,
    permanentMemoryEnabled: false,
  });
}

module.exports = {
  evaluate,
  acceptSuggestion,
  parseReminder,
  parseTask,
  getStatus,
};
