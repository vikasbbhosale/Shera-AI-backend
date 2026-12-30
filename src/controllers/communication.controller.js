/**
 * SHERA AI — Communication Controller (Phase 13D)
 *
 * Exposes endpoints for communication orchestration:
 *   - POST /api/v1/communication/execute : Process communication speech or explicit intent
 *   - POST /api/v1/communication/continue: Resume pending communication session
 *   - POST /api/v1/communication/cancel  : Cancel active pending communication workflow
 *   - GET  /api/v1/communication/status  : Retrieve active sessions and orchestrator health
 */

const { communicationOrchestratorService } = require('../services/communicationOrchestrator.service');
const logger = require('../utils/logger');

/**
 * Execute communication turn.
 * POST /api/v1/communication/execute
 */
async function execute(req, res) {
  try {
    const {
      query,
      message,
      intentData,
      conversationId = 'default_comm_session',
      deviceContactsResult = null,
      authResult = null,
    } = req.body || {};

    const effectiveQuery = query || message;

    const result = await communicationOrchestratorService.processCommunicationRequest({
      query: effectiveQuery,
      intentData,
      conversationId,
      deviceContactsResult,
      authResult,
    });

    return res.status(200).json(result);
  } catch (err) {
    logger.error(`[CommunicationController] Execute error: ${err.message}`);
    return res.status(500).json({
      success: false,
      status: 'FAILED',
      errorCode: 'ORCHESTRATION_ERROR',
      message: err.message,
    });
  }
}

/**
 * Continue pending communication session.
 * POST /api/v1/communication/continue
 */
async function continueSession(req, res) {
  try {
    const {
      conversationId = 'default_comm_session',
      input,
      deviceContactsResult = null,
      authResult = null,
    } = req.body || {};

    if (!input && !deviceContactsResult && !authResult) {
      return res.status(400).json({
        success: false,
        errorCode: 'INVALID_INPUT',
        message: 'Either "input", "deviceContactsResult", or "authResult" is required to continue communication session.',
      });
    }

    const result = await communicationOrchestratorService.processCommunicationRequest({
      query: typeof input === 'string' ? input : '',
      conversationId,
      deviceContactsResult,
      authResult,
    });

    return res.status(200).json(result);
  } catch (err) {
    logger.error(`[CommunicationController] Continue error: ${err.message}`);
    return res.status(500).json({
      success: false,
      status: 'FAILED',
      errorCode: 'ORCHESTRATION_ERROR',
      message: err.message,
    });
  }
}

/**
 * Cancel active pending communication session.
 * POST /api/v1/communication/cancel
 */
function cancelSession(req, res) {
  try {
    const { conversationId = 'default_comm_session' } = req.body || {};
    const result = communicationOrchestratorService.cancelSession(conversationId);
    return res.status(200).json(result);
  } catch (err) {
    logger.error(`[CommunicationController] Cancel error: ${err.message}`);
    return res.status(500).json({
      success: false,
      errorCode: 'CANCEL_ERROR',
      message: err.message,
    });
  }
}

/**
 * Get communication orchestrator diagnostic status.
 * GET /api/v1/communication/status
 */
function getStatus(req, res) {
  try {
    const activeCount = communicationOrchestratorService.sessions.size;
    return res.status(200).json({
      success: true,
      service: 'shera-communication-orchestrator',
      phase: '13D',
      activePendingSessions: activeCount,
      supportedIntents: ['CALL_CONTACT', 'SMS_CONTACT', 'CALL_NUMBER', 'SMS_NUMBER'],
    });
  } catch (err) {
    logger.error(`[CommunicationController] Status error: ${err.message}`);
    return res.status(500).json({
      success: false,
      errorCode: 'STATUS_ERROR',
      message: err.message,
    });
  }
}

module.exports = {
  execute,
  continueSession,
  cancelSession,
  getStatus,
};
