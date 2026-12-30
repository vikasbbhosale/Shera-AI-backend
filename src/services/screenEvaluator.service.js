/**
 * SHERA AI — Screen Result Evaluator Service (Phase 11B)
 *
 * Evaluates screen state changes after an action is executed.
 * Inspects real accessibility tree nodes (e.g. Calculator display/result/formula)
 * to determine whether the screen updated truthfully and whether the goal was satisfied.
 *
 * CRITICAL RULE:
 *   Never fakes execution or returns hardcoded results.
 *   All evaluation is computed directly from actual normalized screen nodes.
 */

const logger = require('../utils/logger');

class ScreenEvaluatorService {
  /**
   * Extract current calculator output values (result, formula, display).
   *
   * @param {Object} normalizedScreen - Normalized screen context
   * @returns {{ displayValue: string|null, formulaValue: string|null, fullText: string }}
   */
  extractCalculatorState(normalizedScreen = {}) {
    const elements = Array.isArray(normalizedScreen.elements) ? normalizedScreen.elements : [];
    let displayValue = null;
    let formulaValue = null;

    // View IDs and patterns common to OEM & Google calculators
    for (const el of elements) {
      const id = (el.elementId || el.viewId || '').toLowerCase();
      const text = (el.text || '').trim();

      if (!text) continue;

      if (id.includes('result') || id.includes('calc_result') || id.includes('preview')) {
        displayValue = text;
      } else if (id.includes('formula') || id.includes('expression') || id.includes('input')) {
        formulaValue = text;
      }
    }

    // Fallback: If no explicit ID matched, look for editable or display TextViews
    if (!displayValue && elements.length > 0) {
      for (const el of elements) {
        const text = (el.text || '').trim();
        // Look for digit/math sequences like "15", "7 + 8", "55"
        if (/^[\d\s\+\-\*\/\=\.\,\(\)]+$/.test(text) && text.length > 0) {
          if (!displayValue) {
            displayValue = text;
          } else if (!formulaValue) {
            formulaValue = text;
          }
        }
      }
    }

    return {
      displayValue,
      formulaValue,
      fullText: [formulaValue, displayValue].filter(Boolean).join(' = '),
    };
  }

  /**
   * Evaluate the transition from previousScreen to currentScreen against an expected goal.
   *
   * @param {Object} previousScreen - Normalized screen before action
   * @param {Object} currentScreen - Normalized screen after action
   * @param {string} [expectedGoal] - Optional goal description or target value
   * @returns {Object} Machine-readable evaluation result
   */
  evaluateTransition(previousScreen, currentScreen, expectedGoal = null) {
    if (!currentScreen || !currentScreen.allowed) {
      return {
        success: false,
        evaluated: false,
        screenChanged: false,
        isComplete: false,
        errorCode: currentScreen?.errorCode || 'INVALID_SCREEN',
        errorMessage: currentScreen?.errorMessage || 'Cannot evaluate invalid screen.',
      };
    }

    const prevCalc = this.extractCalculatorState(previousScreen || {});
    const currCalc = this.extractCalculatorState(currentScreen || {});

    // Determine if screen text or interactive element state changed
    const prevCount = previousScreen?.elementCount || 0;
    const currCount = currentScreen?.elementCount || 0;
    const textChanged =
      currCalc.displayValue !== prevCalc.displayValue ||
      currCalc.formulaValue !== prevCalc.formulaValue;
    const structureChanged = prevCount !== currCount;
    const screenChanged = textChanged || structureChanged;

    let isComplete = false;
    let goalMatchReason = 'Evaluation ongoing';

    if (expectedGoal && typeof expectedGoal === 'string') {
      const cleanGoal = expectedGoal.trim().toLowerCase();

      // Check if displayValue matches expected number or target exactly
      if (currCalc.displayValue) {
        const disp = currCalc.displayValue.trim().toLowerCase();
        // Exact equality (e.g. goal="15", display="15")
        if (disp === cleanGoal) {
          isComplete = true;
          goalMatchReason = `Current display "${currCalc.displayValue}" matches expected goal.`;
        } else {
          // If goal specifies target result like "equals 15" or "= 15" or "result: 15"
          const match = cleanGoal.match(/(?:equals?|=|\bis\b|result\s*:?)\s*([\d\.]+)/i);
          if (match && match[1] === disp) {
            isComplete = true;
            goalMatchReason = `Current display "${currCalc.displayValue}" matches expected result "${match[1]}".`;
          }
        }
      }
    }

    logger.info(
      `[EVALUATION] package=${currentScreen.packageName} display=${currCalc.displayValue || 'none'} changed=${screenChanged} complete=${isComplete}`
    );

    return {
      success: true,
      evaluated: true,
      screenChanged,
      packageName: currentScreen.packageName,
      displayValue: currCalc.displayValue,
      formulaValue: currCalc.formulaValue,
      isComplete,
      summary: currCalc.displayValue
        ? `Display shows "${currCalc.displayValue}"`
        : `Screen updated with ${currCount} elements.`,
      goalMatchReason,
    };
  }
}

module.exports = {
  ScreenEvaluatorService,
  screenEvaluatorService: new ScreenEvaluatorService(),
};
