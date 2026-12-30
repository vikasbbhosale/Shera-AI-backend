/**
 * SHERA AI — Screen Orchestrator & Controlled Execution Loop Service (Phase 11B)
 *
 * Implements the controlled single-action loop:
 *   INSPECT → PLAN ONE ACTION → ACTION GATE → EXECUTE → INSPECT AGAIN → EVALUATE
 *
 * STRICT GOVERNANCE & SAFETY:
 *   - Maximum 3 iterations per user interaction.
 *   - Terminates on:
 *       1. Task complete (SUCCESS)
 *       2. Action Gate denial (ACTION_DENIED)
 *       3. Low confidence (ACTION_DENIED)
 *       4. Ambiguous element (AMBIGUOUS_ELEMENT)
 *       5. Element not found (ELEMENT_NOT_FOUND)
 *       6. App leaves supported scope (APP_SCOPE_NOT_ALLOWED)
 *       7. Service disabled (SERVICE_DISABLED)
 *       8. Sensitive action blocked (SENSITIVE_ACTION_BLOCKED)
 *       9. Max iterations reached (MAX_ITERATIONS_REACHED)
 *       10. Execution timeout (EXECUTION_TIMEOUT)
 *   - Privacy-safe logging only:
 *       [SCREEN] package=... elements=...
 *       [PLAN] action=... confidence=...
 *       [EXECUTION] result=...
 */

const { screenUnderstandingService } = require('./screenUnderstanding.service');
const { screenActionPlannerService } = require('./screenActionPlanner.service');
const { screenEvaluatorService } = require('./screenEvaluator.service');
const { aiRouterService } = require('./aiRouter.service');
const logger = require('../utils/logger');

const MAX_SCREEN_ITERATIONS = 3;

/**
 * Standard machine-readable status codes required for Phase 11B.
 */
const STATUS_CODES = {
  SUCCESS: 'SUCCESS',
  ACTION_DENIED: 'ACTION_DENIED',
  NEEDS_REVIEW: 'NEEDS_REVIEW',
  APP_SCOPE_NOT_ALLOWED: 'APP_SCOPE_NOT_ALLOWED',
  SERVICE_DISABLED: 'SERVICE_DISABLED',
  ELEMENT_NOT_FOUND: 'ELEMENT_NOT_FOUND',
  AMBIGUOUS_ELEMENT: 'AMBIGUOUS_ELEMENT',
  EXECUTION_FAILED: 'EXECUTION_FAILED',
  EXECUTION_TIMEOUT: 'EXECUTION_TIMEOUT',
  MAX_ITERATIONS_REACHED: 'MAX_ITERATIONS_REACHED',
  SENSITIVE_ACTION_BLOCKED: 'SENSITIVE_ACTION_BLOCKED',
  REQUIRES_DEVICE_EXECUTION: 'REQUIRES_DEVICE_EXECUTION',
};

class ScreenOrchestratorService {
  constructor() {
    this.maxIterations = MAX_SCREEN_ITERATIONS;
  }

  /**
   * Process a single controlled step in the screen understanding & execution loop.
   *
   * @param {Object} params
   * @param {string} params.goal - High-level user goal (e.g. "Calculate 7 + 8")
   * @param {Object} params.screenContext - Inspected accessibility screen data
   * @param {number} [params.iteration=1] - Current iteration number
   * @param {Object} [params.previousScreen] - Previous normalized screen if available
   * @param {Object} [params.actionPlanOverride] - Pre-planned action (for testing/direct plans)
   * @param {Object} [params.authResult] - Voice authentication result
   * @param {boolean} [params.accessibilityEnabled=true] - System service status
   * @param {boolean} [params.timedOut=false] - Execution timeout flag
   * @returns {Promise<Object>} Step decision
   */
  async processControlledStep(params = {}) {
    const {
      goal,
      screenContext,
      iteration = 1,
      previousScreen = null,
      actionPlanOverride = null,
      authResult = null,
      accessibilityEnabled = true,
      timedOut = false,
    } = params;

    // 1. Service Disabled Check
    if (accessibilityEnabled === false) {
      logger.warn('[ScreenOrchestrator] Step aborted: Accessibility service is disabled.');
      return {
        success: false,
        status: STATUS_CODES.SERVICE_DISABLED,
        errorCode: STATUS_CODES.SERVICE_DISABLED,
        errorMessage: 'Shera Accessibility Service is disabled in Android settings.',
        iteration,
      };
    }

    // 2. Timeout Check
    if (timedOut) {
      logger.warn('[ScreenOrchestrator] Step aborted: Execution timeout occurred.');
      return {
        success: false,
        status: STATUS_CODES.EXECUTION_TIMEOUT,
        errorCode: STATUS_CODES.EXECUTION_TIMEOUT,
        errorMessage: 'Execution timed out waiting for device response.',
        iteration,
      };
    }

    // 3. Iteration Limit Enforcement (Hard limit: 3)
    if (iteration > this.maxIterations) {
      logger.warn(`[ScreenOrchestrator] Loop terminated: Max iterations (${this.maxIterations}) reached.`);
      return {
        success: false,
        status: STATUS_CODES.MAX_ITERATIONS_REACHED,
        errorCode: STATUS_CODES.MAX_ITERATIONS_REACHED,
        errorMessage: `Maximum ${this.maxIterations} controlled interaction iterations reached. Stopping to prevent infinite loop.`,
        iteration,
      };
    }

    // 4. Normalize Screen Context & App Scope Check
    const normalizedScreen = screenUnderstandingService.normalizeScreenContext(screenContext);
    if (!normalizedScreen.allowed) {
      return {
        success: false,
        status: STATUS_CODES.APP_SCOPE_NOT_ALLOWED,
        errorCode: normalizedScreen.errorCode || STATUS_CODES.APP_SCOPE_NOT_ALLOWED,
        errorMessage: normalizedScreen.errorMessage || 'App is outside supported scope.',
        iteration,
      };
    }

    // 5. Evaluate Previous State Transition if available
    if (previousScreen) {
      const evaluation = screenEvaluatorService.evaluateTransition(
        previousScreen,
        normalizedScreen,
        goal
      );

      if (evaluation.isComplete) {
        logger.info(`[EXECUTION] result=SUCCESS (Goal satisfied: ${evaluation.displayValue || 'done'})`);
        return {
          success: true,
          status: STATUS_CODES.SUCCESS,
          isComplete: true,
          evaluation,
          iteration,
          message: evaluation.summary,
        };
      }
    }

    // 6. Plan Next Single Action
    let candidateAction = actionPlanOverride;

    if (!candidateAction) {
      candidateAction = await this.askAiForNextAction(goal, normalizedScreen, iteration);
    }

    if (!candidateAction) {
      return {
        success: false,
        status: STATUS_CODES.ACTION_DENIED,
        errorCode: 'MALFORMED_AI_OUTPUT',
        errorMessage: 'AI model did not produce a valid structured action plan.',
        iteration,
      };
    }

    // 7. Validate Action Plan against Action Gate & Screen
    const planDecision = screenActionPlannerService.evaluateActionPlan(
      candidateAction,
      normalizedScreen,
      authResult
    );

    if (!planDecision.valid) {
      return {
        success: false,
        status: planDecision.status,
        errorCode: planDecision.errorCode,
        errorMessage: planDecision.errorMessage,
        iteration,
        candidates: planDecision.candidates || [],
      };
    }

    // 8. Return Decision for Device Execution
    return {
      success: true,
      status: STATUS_CODES.REQUIRES_DEVICE_EXECUTION,
      iteration,
      actionPlan: planDecision.actionPlan,
      targetElement: planDecision.targetElement,
      riskLevel: planDecision.riskLevel,
      normalizedScreen: {
        packageName: normalizedScreen.packageName,
        elementCount: normalizedScreen.elementCount,
        screenDescription: normalizedScreen.screenDescription,
      },
    };
  }

  /**
   * Ask the AI model to plan exactly ONE next UI action given the goal and screen elements.
   *
   * @param {string} goal
   * @param {Object} normalizedScreen
   * @param {number} iteration
   * @returns {Promise<Object|null>} Structured action plan or null
   */
  async askAiForNextAction(goal, normalizedScreen, iteration) {
    try {
      // Build a compact list of visible interactive elements for the model
      const compactElements = (normalizedScreen.elements || []).map((el) => ({
        elementId: el.elementId,
        text: el.text,
        contentDescription: el.contentDescription,
        clickable: el.clickable,
      }));

      const systemPrompt = `You are SHERA AI Screen Understanding Engine.
You examine the current Android screen elements and plan exactly ONE next safe UI action to accomplish the user's goal.

ALLOWED ACTIONS ONLY:
- tap_ui_element (requires elementId or target)
- type_text (requires text and optional elementId/target)
- scroll_screen (requires direction: "up"|"down"|"forward"|"backward")
- go_back
- go_home
- inspect_current_screen

STRICT RULES:
1. Return ONLY a single raw JSON object. No markdown fences, no explanation text.
2. Confidence score must be a number between 0.0 and 1.0 (>= 0.85 for high confidence).
3. Do NOT invent elements that are not in the list.
4. Target exactly ONE element per turn.

JSON SCHEMA:
{
  "action": "tap_ui_element",
  "elementId": "string or null",
  "target": "visible text or null",
  "text": "text to type or null",
  "direction": "up|down or null",
  "reason": "Brief explanation of why this single action is chosen",
  "confidence": 0.95
}`;

      const userMessage = `User Goal: "${goal || 'Perform calculation'}"
Current App: ${normalizedScreen.packageName}
Iteration: ${iteration} of ${this.maxIterations}
Screen Elements (${compactElements.length}):
${JSON.stringify(compactElements.slice(0, 30), null, 2)}

Plan the ONE next action now:`;

      const response = await aiRouterService.chatWithTools(
        [
          { role: 'user', content: userMessage },
        ],
        {
          systemInstruction: systemPrompt,
          temperature: 0.2, // Low temperature for deterministic planning
          maxTokens: 300,
          disableTools: true,
        }
      );

      const rawText = (response.text || '').trim();
      
      // Clean up markdown block if model wrapped it
      let jsonString = rawText;
      if (jsonString.startsWith('```')) {
        jsonString = jsonString.replace(/^```(json)?\n?/, '').replace(/\n?```$/, '').trim();
      }

      const parsed = JSON.parse(jsonString);
      return parsed;
    } catch (err) {
      logger.warn(`[ScreenOrchestrator] AI action planning parsing failed: ${err.message}`);
      return null;
    }
  }
}

module.exports = {
  ScreenOrchestratorService,
  screenOrchestratorService: new ScreenOrchestratorService(),
  STATUS_CODES,
  MAX_SCREEN_ITERATIONS,
};
