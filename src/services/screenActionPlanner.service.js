/**
 * SHERA AI — Screen Action Planner Service (Phase 11B)
 *
 * Formulates and validates structured single-step UI action plans:
 *   - Constrains AI actions strictly to:
 *       inspect_current_screen, tap_ui_element, type_text, scroll_screen, go_back, go_home.
 *   - Enforces action confidence thresholds:
 *       confidence >= 0.85 -> Eligible for LOW-risk execution
 *       0.60 <= confidence < 0.85 -> NEEDS_REVIEW
 *       confidence < 0.60 -> ACTION_DENIED (Confidence too low)
 *   - Enforces Action Gate risk policies & sensitive text detection.
 *   - Validates semantic element resolution (priority 1–5).
 *   - Prevents malicious control characters and injection.
 *   - Produces privacy-safe logs: [PLAN] action=... confidence=...
 */

const { actionGateService, RISK_TIERS } = require('./actionGate.service');
const { screenUnderstandingService } = require('./screenUnderstanding.service');
const logger = require('../utils/logger');

/**
 * Strict allowlist of allowed UI actions in Phase 11B.
 */
const ALLOWED_UI_ACTIONS = new Set([
  'inspect_current_screen',
  'tap_ui_element',
  'type_text',
  'scroll_screen',
  'go_back',
  'go_home',
]);

/**
 * Regex preventing dangerous control characters and shell meta-characters.
 */
const SAFE_TEXT_REGEX = /^[a-zA-Z0-9_\-\s\+\*\/\=\.\,\(\)\?%#@!:]+$/;

class ScreenActionPlannerService {
  constructor() {
    this.allowedActions = ALLOWED_UI_ACTIONS;
    this.confidenceThresholds = {
      high: 0.85,
      review: 0.60,
    };
  }

  /**
   * Validate and plan a single structured UI action against the current screen context.
   *
   * @param {Object} rawActionPlan - { action, elementId, target, text, direction, reason, confidence, bounds }
   * @param {Object} normalizedScreen - Output of screenUnderstandingService.normalizeScreenContext()
   * @param {Object} [authResult] - Admin voice authentication verification result
   * @returns {Object} Structured execution decision
   */
  evaluateActionPlan(rawActionPlan, normalizedScreen, authResult = null) {
    if (!rawActionPlan || typeof rawActionPlan !== 'object') {
      return {
        valid: false,
        status: 'ACTION_DENIED',
        errorCode: 'INVALID_ACTION_PLAN',
        errorMessage: 'Action plan must be a non-empty object.',
      };
    }

    const {
      action,
      elementId,
      target,
      text,
      direction,
      reason = 'No reason provided',
      confidence: rawConfidence = 0.9,
      bounds,
    } = rawActionPlan;

    // 1. Action Name Validation
    if (!action || typeof action !== 'string' || !this.allowedActions.has(action.trim().toLowerCase())) {
      return {
        valid: false,
        status: 'ACTION_DENIED',
        errorCode: 'INVALID_ACTION',
        errorMessage: `Action "${action}" is not allowed. Supported actions: ${Array.from(this.allowedActions).join(', ')}.`,
      };
    }

    const normAction = action.trim().toLowerCase();

    // 2. Confidence Tier Evaluation
    const confidence = Number(rawConfidence) || 0;
    if (confidence < this.confidenceThresholds.review) {
      logger.warn(`[PLAN] action=${normAction} confidence=${confidence.toFixed(2)} [DENIED_LOW_CONFIDENCE]`);
      return {
        valid: false,
        status: 'ACTION_DENIED',
        confidence,
        errorCode: 'CONFIDENCE_TOO_LOW',
        errorMessage: `Action confidence (${confidence.toFixed(2)}) is below safety threshold (${this.confidenceThresholds.review}).`,
      };
    }

    if (confidence < this.confidenceThresholds.high) {
      logger.info(`[PLAN] action=${normAction} confidence=${confidence.toFixed(2)} [NEEDS_REVIEW]`);
      return {
        valid: false,
        status: 'NEEDS_REVIEW',
        confidence,
        action: normAction,
        reason,
        errorCode: 'NEEDS_REVIEW',
        errorMessage: `Action confidence (${confidence.toFixed(2)}) requires confirmation before execution.`,
      };
    }

    // 3. App Scope Enforcement
    if (!normalizedScreen || !normalizedScreen.allowed) {
      return {
        valid: false,
        status: 'APP_SCOPE_NOT_ALLOWED',
        errorCode: 'APP_SCOPE_NOT_ALLOWED',
        errorMessage: normalizedScreen?.errorMessage || 'Screen is outside the allowed application scope.',
      };
    }

    // 4. Element Resolution for Target-Based Actions
    let matchedElement = null;
    if (normAction === 'tap_ui_element' || normAction === 'type_text') {
      const matchResult = screenUnderstandingService.matchElement(normalizedScreen.elements || [], {
        elementId,
        target,
        text,
        bounds,
      });

      if (matchResult.status === 'AMBIGUOUS_ELEMENT') {
        return {
          valid: false,
          status: 'AMBIGUOUS_ELEMENT',
          action: normAction,
          candidates: matchResult.candidates || [],
          errorCode: 'AMBIGUOUS_ELEMENT',
          errorMessage: matchResult.reason,
        };
      }

      if (matchResult.status === 'COORDINATE_FALLBACK_REJECTED') {
        return {
          valid: false,
          status: 'ACTION_DENIED',
          errorCode: 'COORDINATE_FALLBACK_REJECTED',
          errorMessage: matchResult.reason,
        };
      }

      if (matchResult.status === 'ELEMENT_NOT_FOUND') {
        return {
          valid: false,
          status: 'ELEMENT_NOT_FOUND',
          errorCode: 'ELEMENT_NOT_FOUND',
          errorMessage: matchResult.reason,
        };
      }

      matchedElement = matchResult.match;
    }

    // 5. Input Sanitization & Sensitive Text / Typing Checks
    let textToType = null;
    if (normAction === 'type_text') {
      textToType = String(text || '').trim();
      if (!textToType) {
        return {
          valid: false,
          status: 'ACTION_DENIED',
          errorCode: 'MISSING_TEXT',
          errorMessage: 'type_text requires non-empty "text" parameter.',
        };
      }

      // Check malicious control characters
      if (!SAFE_TEXT_REGEX.test(textToType)) {
        return {
          valid: false,
          status: 'ACTION_DENIED',
          errorCode: 'MALICIOUS_INPUT',
          errorMessage: 'Text contains illegal control characters or injection sequences.',
        };
      }

      // Check sensitive credential patterns (passwords, PINs, OTPs, CVVs)
      const sensitivity = actionGateService.isSensitiveText(textToType);
      if (sensitivity.critical || sensitivity.high) {
        logger.warn(`[ScreenActionPlanner] Sensitive text detected in type_text. Escalating risk.`);
        
        // Evaluate through Action Gate
        const gateCheck = actionGateService.authorize(
          {
            riskLevel: sensitivity.critical ? RISK_TIERS.CRITICAL : RISK_TIERS.HIGH,
            requiresAdminVoice: true,
            requiresDevice2FA: sensitivity.critical,
            actionCategory: 'TOOL_TYPE_TEXT',
          },
          authResult
        );

        if (!gateCheck.authorized) {
          return {
            valid: false,
            status: 'SENSITIVE_ACTION_BLOCKED',
            riskLevel: sensitivity.critical ? RISK_TIERS.CRITICAL : RISK_TIERS.HIGH,
            requiresAdminVoice: true,
            requiresDevice2FA: sensitivity.critical,
            errorCode: 'SENSITIVE_ACTION_BLOCKED',
            errorMessage: 'Entering passwords, PINs, OTPs, or secrets is restricted by security policy.',
          };
        }
      }
    }

    // 6. Action Gate Policy Evaluation (AUTHORITATIVE)
    let baseRiskLevel = RISK_TIERS.LOW;
    let requiresAdminVoice = false;
    let requiresDevice2FA = false;

    if (normAction === 'type_text') {
      baseRiskLevel = RISK_TIERS.LOW;
    }

    const gateClassification = {
      riskLevel: baseRiskLevel,
      requiresAdminVoice,
      requiresDevice2FA,
      actionCategory: `UI_ACTION_${normAction.toUpperCase()}`,
    };

    const gateDecision = actionGateService.authorize(gateClassification, authResult);
    if (!gateDecision.authorized) {
      return {
        valid: false,
        status: 'ACTION_DENIED',
        riskLevel: baseRiskLevel,
        errorCode: 'ACTION_GATE_DENIED',
        errorMessage: gateDecision.message || 'Action Gate authorization failed.',
      };
    }

    // Privacy-safe plan log
    logger.info(`[PLAN] action=${normAction} confidence=${confidence.toFixed(2)}`);

    return {
      valid: true,
      status: 'SUCCESS',
      confidence,
      actionPlan: {
        action: normAction,
        elementId: matchedElement?.elementId || elementId || null,
        target: target || matchedElement?.text || null,
        text: textToType,
        direction: direction || null,
        reason,
        confidence,
        bounds: matchedElement?.bounds || bounds || null,
      },
      riskLevel: baseRiskLevel,
      targetElement: matchedElement,
    };
  }
}

module.exports = {
  ScreenActionPlannerService,
  screenActionPlannerService: new ScreenActionPlannerService(),
  ALLOWED_UI_ACTIONS,
};
