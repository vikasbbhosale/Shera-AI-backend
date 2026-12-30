/**
 * SHERA AI — Centralized Tool Orchestrator & Safe Execution Service
 *
 * Coordinates the full tool execution lifecycle:
 *   1. Normalizes tool calls from AI providers
 *   2. Validates against Tool Registry schemas
 *   3. Enforces Action Gate security policy
 *   4. Directs execution to device layer (Android native)
 *   5. Limits recursion & loop iterations (max 3 turns)
 *   6. Normalizes real execution results
 *
 * NEVER fakes execution. All results reflect real device state.
 */

const { toolRegistryService } = require('./toolRegistry.service');
const { actionGateService, RISK_TIERS } = require('./actionGate.service');
const logger = require('../utils/logger');

const MAX_TOOL_ITERATIONS = 3;

class ToolOrchestratorService {
  constructor() {
    this.maxIterations = MAX_TOOL_ITERATIONS;
    this.executedCallIds = new Set();
    this.maxTrackedCallIds = 500;
  }

  _trackCallId(callId) {
    if (!callId) return;
    if (this.executedCallIds.size >= this.maxTrackedCallIds) {
      const oldest = this.executedCallIds.values().next().value;
      this.executedCallIds.delete(oldest);
    }
    this.executedCallIds.add(callId);
  }

  /**
   * Evaluate a planned tool call against the Action Gate policy.
   *
   * @param {Object} toolCall - Normalized tool call { toolName, arguments, callId }
   * @param {Object} [authResult] - Voice verification result if available
   * @returns {Object} Policy decision
   */
  evaluateToolPolicy(toolCall, authResult = null) {
    const { toolName, arguments: args = {} } = toolCall;
    const tool = toolRegistryService.getTool(toolName);

    if (!tool) {
      return {
        authorized: false,
        riskLevel: RISK_TIERS.HIGH,
        status: 'UNKNOWN_TOOL',
        message: `Tool "${toolName}" is not registered.`,
      };
    }

    // Tools have intrinsic risk levels declared in the registry
    let { riskLevel, requiresAdmin, requiresDevice2FA } = tool;

    // Phase 11A Sensitivity Gate: type_text with sensitive or credential content is escalated
    if (toolName === 'type_text') {
      const textToType = String(args.text || '');
      const sensitivity = actionGateService.isSensitiveText(textToType);
      if (sensitivity.critical) {
        riskLevel = RISK_TIERS.CRITICAL;
        requiresAdmin = true;
        requiresDevice2FA = true;
      } else if (sensitivity.high) {
        riskLevel = RISK_TIERS.HIGH;
        requiresAdmin = true;
      }
    }

    // Phase 13B Sensitivity Gate: SMS messages with sensitive or credential content are escalated
    if (toolName === 'open_sms_composer' || toolName === 'draft_sms' || toolName === 'send_sms') {
      const msgText = String(args.message || '');
      const sensitivity = actionGateService.isSensitiveText(msgText);
      if (sensitivity.critical) {
        riskLevel = RISK_TIERS.CRITICAL;
        requiresAdmin = true;
        requiresDevice2FA = true;
      } else if (sensitivity.high) {
        riskLevel = RISK_TIERS.HIGH;
        requiresAdmin = true;
      }
    }

    // Check through Action Gate authorization logic using ONLY trusted server-side authResult.
    // Model-generated argument flags (e.g. args.authorized, args.adminPass, args.skipAuth) are NEVER honored.
    const trustedAuth =
      authResult && typeof authResult === 'object' && typeof authResult.verdict === 'string'
        ? {
            authorized: authResult.authorized === true && authResult.verdict === 'PASS',
            verdict: authResult.verdict,
            confidence: authResult.confidence,
            subjectId: authResult.subjectId,
            reason: authResult.reason,
            device2faConfirmed: authResult.device2faConfirmed === true,
            device2faPass: authResult.device2faPass === true,
          }
        : null;

    const gateClassification = {
      riskLevel,
      requiresAdminVoice: requiresAdmin,
      requiresDevice2FA,
      actionCategory: `TOOL_${toolName.toUpperCase()}`,
    };

    const authDecision = actionGateService.authorize(gateClassification, trustedAuth);

    if (!authDecision.authorized) {
      logger.warn(`[ToolOrchestrator] Tool "${toolName}" denied by Action Gate (${riskLevel})`);
      return {
        authorized: false,
        riskLevel,
        status: 'AUTHORIZATION_REQUIRED',
        requiresAdminVoice: requiresAdmin,
        requiresDevice2FA,
        message: authDecision.message || 'Authorization required for this action.',
      };
    }

    return {
      authorized: true,
      riskLevel,
      status: 'AUTHORIZED',
      requiresAdminVoice: requiresAdmin,
      requiresDevice2FA,
      message: 'Tool call authorized for execution.',
    };
  }

  /**
   * Process a tool call returned by the AI provider.
   *
   * @param {Object} toolCall - { toolName, arguments, callId, provider, model }
   * @param {Object} [options]
   * @param {number} [options.iteration=1] - Current iteration count
   * @param {Object} [options.authResult] - Voice authentication result if present
   * @returns {Object} Orchestration decision
   */
  processToolCall(toolCall, options = {}) {
    const { iteration = 1, authResult = null } = options;

    if (iteration > this.maxIterations) {
      logger.error(`[ToolOrchestrator] Max tool iteration limit (${this.maxIterations}) exceeded.`);
      return {
        action: 'TERMINATE',
        success: false,
        errorCode: 'MAX_ITERATIONS_EXCEEDED',
        errorMessage: 'Tool execution loop limit exceeded. Aborting to prevent infinite cycle.',
      };
    }

    if (!toolCall || !toolCall.toolName) {
      return {
        action: 'TERMINATE',
        success: false,
        errorCode: 'INVALID_TOOL_CALL',
        errorMessage: 'AI provider returned an empty or malformed tool call.',
      };
    }

    // 0. Duplicate callId prevention (prevents double execution on provider failover / late responses)
    if (toolCall.callId && this.executedCallIds.has(toolCall.callId)) {
      logger.warn(`[ToolOrchestrator] Duplicate callId suppressed: "${toolCall.callId}"`);
      return {
        action: 'DUPLICATE_SUPPRESSED',
        success: true,
        isDuplicate: true,
        callId: toolCall.callId,
        toolName: toolCall.toolName,
        errorCode: 'DUPLICATE_TOOL_CALL_IGNORED',
        errorMessage: 'This tool call has already been processed.',
      };
    }

    // 1. Validate tool against registry
    const validation = toolRegistryService.validateToolCall(toolCall.toolName, toolCall.arguments);
    if (!validation.valid) {
      logger.warn(`[ToolOrchestrator] Tool validation failed for "${toolCall.toolName}": ${validation.errorMessage}`);
      return {
        action: 'REJECTED',
        success: false,
        errorCode: validation.errorCode,
        errorMessage: validation.errorMessage,
        toolName: toolCall.toolName,
      };
    }

    const tool = validation.tool;
    const sanitizedArgs = validation.sanitizedArgs;

    // 2. Action Gate Policy Evaluation
    const policy = this.evaluateToolPolicy({ toolName: tool.name, arguments: sanitizedArgs }, authResult);
    if (!policy.authorized) {
      return {
        action: 'AUTHORIZATION_REQUIRED',
        success: false,
        toolName: tool.name,
        riskLevel: policy.riskLevel,
        requiresAdminVoice: policy.requiresAdminVoice,
        requiresDevice2FA: policy.requiresDevice2FA,
        errorCode: 'AUTHORIZATION_REQUIRED',
        errorMessage: policy.message,
      };
    }

    // 3. Delegate to execution layer
    if (tool.executionLayer === 'device_native' || tool.executionLayer === 'accessibility_service') {
      this._trackCallId(toolCall.callId);
      // Must be dispatched to the Android device native bridge / accessibility service
      return {
        action: 'DISPATCH_TO_DEVICE',
        toolName: tool.name,
        arguments: sanitizedArgs,
        callId: toolCall.callId,
        riskLevel: policy.riskLevel,
        timeout: tool.timeout,
        executionLayer: tool.executionLayer,
      };
    }

    return {
      action: 'REJECTED',
      success: false,
      errorCode: 'UNSUPPORTED_EXECUTION_LAYER',
      errorMessage: `Execution layer "${tool.executionLayer}" is not implemented in this phase.`,
    };
  }

  /**
   * Normalize an execution result returned from the native Android bridge or backend.
   *
   * @param {string} toolName
   * @param {Object} rawResult
   * @returns {Object} Normalized result
   */
  normalizeResult(toolName, rawResult = {}) {
    const success = Boolean(rawResult.success);
    const result = rawResult.result !== undefined ? rawResult.result : (rawResult.details !== undefined ? rawResult.details : null);
    const errorCode = rawResult.errorCode || (success ? null : 'EXECUTION_FAILED');
    const errorMessage = rawResult.errorMessage || (success ? null : 'Device action failed.');
    const metadata = {
      timestamp: Date.now(),
      executionLayer: 'device_native',
      ...(rawResult.metadata || {}),
    };

    return {
      success,
      toolName,
      result,
      errorCode,
      errorMessage,
      metadata,
    };
  }
}

module.exports = {
  ToolOrchestratorService,
  toolOrchestratorService: new ToolOrchestratorService(),
  MAX_TOOL_ITERATIONS,
};
