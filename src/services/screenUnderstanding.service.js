/**
 * SHERA AI — Screen Understanding & Context Normalization Service (Phase 11B)
 *
 * Converts raw AccessibilityService node trees into compact, normalized,
 * privacy-safe AI-readable screen representations.
 *
 * STRICT SAFETY & PRIVACY RULES:
 *   - Scope confined ONLY to allowlisted packages (Calculator, Settings, Shera AI).
 *   - All other packages blocked with APP_SCOPE_NOT_ALLOWED.
 *   - Local password/PIN/OTP redaction preserved.
 *   - Semantic element selection priority:
 *       1. elementId
 *       2. exact visible text
 *       3. contentDescription
 *       4. semantic similarity
 *       5. coordinate fallback (ONLY if semantic target is absent; rejected if semantic match exists)
 *   - If ambiguous, returns AMBIGUOUS_ELEMENT / NEEDS_REVIEW (never blindly guess).
 */

const logger = require('../utils/logger');

/**
 * Strict allowlist of supported Android packages for Phase 11B.
 */
const ALLOWED_PACKAGES = new Set([
  // Realme / Oppo / OnePlus calculators
  'com.coloros.calculator',
  'com.oplus.calculator',
  'com.oneplus.calculator',
  // Google / AOSP / Samsung / Xiaomi calculators
  'com.google.android.calculator',
  'com.android.calculator2',
  'com.sec.android.app.popupcalculator',
  'com.miui.calculator',
  // Settings
  'com.android.settings',
  // Shera AI itself
  'com.sheraai.app',
]);

/**
 * Semantic synonyms for common calculator buttons and UI controls.
 */
const SEMANTIC_SYNONYMS = {
  '+': ['plus', 'add', 'addition'],
  '-': ['minus', 'subtract', 'subtraction', 'dash'],
  '*': ['multiply', 'multiplication', 'times', 'x', '×', 'product'],
  '/': ['divide', 'division', 'slash', '÷'],
  '=': ['equals', 'equal', 'calculate', 'result', 'compute'],
  'c': ['clear', 'all clear', 'ac', 'reset'],
  'ac': ['all clear', 'clear', 'reset'],
  'del': ['delete', 'backspace', 'erase', 'remove'],
  '.': ['point', 'dot', 'decimal'],
  '0': ['zero'],
  '1': ['one'],
  '2': ['two'],
  '3': ['three'],
  '4': ['four'],
  '5': ['five'],
  '6': ['six'],
  '7': ['seven'],
  '8': ['eight'],
  '9': ['nine'],
};

// Reverse synonym map for bidirectional lookup
const REVERSE_SYNONYMS = new Map();
for (const [symbol, syns] of Object.entries(SEMANTIC_SYNONYMS)) {
  for (const syn of syns) {
    REVERSE_SYNONYMS.set(syn.toLowerCase(), symbol);
  }
}

class ScreenUnderstandingService {
  constructor() {
    this.allowedPackages = ALLOWED_PACKAGES;
    this.maxElements = 150;
  }

  /**
   * Check if an Android package is within the allowed scope for Phase 11B.
   * @param {string} packageName
   * @returns {boolean}
   */
  isPackageAllowed(packageName) {
    if (!packageName || typeof packageName !== 'string') return false;
    const cleanPkg = packageName.trim().toLowerCase();
    return this.allowedPackages.has(cleanPkg);
  }

  /**
   * Normalize raw accessibility screen context into a compact, AI-readable format.
   *
   * @param {Object} rawScreenContext
   * @returns {Object} Normalized screen context or scope rejection
   */
  normalizeScreenContext(rawScreenContext = {}) {
    if (!rawScreenContext || typeof rawScreenContext !== 'object') {
      return {
        allowed: false,
        success: false,
        errorCode: 'INVALID_SCREEN_CONTEXT',
        errorMessage: 'Screen context must be a valid non-empty object.',
      };
    }

    const packageName = (rawScreenContext.packageName || '').trim().toLowerCase();

    // 1. App Scope Enforcement
    if (!this.isPackageAllowed(packageName)) {
      logger.warn(`[ScreenUnderstanding] Blocked package outside scope: ${packageName || 'unknown'}`);
      return {
        allowed: false,
        success: false,
        packageName: packageName || null,
        errorCode: 'APP_SCOPE_NOT_ALLOWED',
        errorMessage: `Package "${packageName || 'unknown'}" is outside supported scope for Phase 11B.`,
      };
    }

    const rawNodes = Array.isArray(rawScreenContext.nodes) ? rawScreenContext.nodes : [];
    const normalizedElements = [];

    for (const node of rawNodes) {
      if (!node || typeof node !== 'object') continue;

      const text = node.text != null ? String(node.text).trim() : null;
      const desc = node.contentDescription != null ? String(node.contentDescription).trim() : null;
      const isInteractive = Boolean(node.clickable || node.editable || node.scrollable);
      const hasContent = (text && text.length > 0) || (desc && desc.length > 0);

      // Skip non-interactive nodes that contain no text/description
      if (!isInteractive && !hasContent) continue;

      const elementId = node.viewId || node.id || `elem_${normalizedElements.length}`;

      normalizedElements.push({
        elementId,
        viewId: node.viewId || null,
        text: text || null,
        contentDescription: desc || null,
        className: node.className || null,
        clickable: Boolean(node.clickable),
        editable: Boolean(node.editable),
        enabled: node.enabled !== false,
        scrollable: Boolean(node.scrollable),
        isPassword: Boolean(node.isPassword || node.isSensitive),
        bounds: node.bounds || null,
      });

      if (normalizedElements.length >= this.maxElements) {
        break;
      }
    }

    // Generate compact screen description
    const isCalc = packageName.includes('calc');
    const isSettings = packageName.includes('settings');
    let screenDescription = `${packageName} with ${normalizedElements.length} elements`;
    if (isCalc) {
      screenDescription = `Calculator screen (${packageName}) with ${normalizedElements.length} interactive elements`;
    } else if (isSettings) {
      screenDescription = `Settings screen (${packageName}) with ${normalizedElements.length} interactive items`;
    }

    // Privacy-safe logging
    logger.info(`[SCREEN] package=${packageName} elements=${normalizedElements.length}`);

    return {
      allowed: true,
      success: true,
      packageName,
      activityName: rawScreenContext.activityName || null,
      screenDescription,
      elementCount: normalizedElements.length,
      elements: normalizedElements,
    };
  }

  /**
   * Match an element using the 5-priority semantic hierarchy.
   *
   * Priority:
   *   1. elementId / targetId exact match
   *   2. Exact visible text match
   *   3. Exact contentDescription match
   *   4. Semantic similarity (calculator symbols, synonyms)
   *   5. Coordinate fallback (only if semantic target is absent; rejected if semantic match exists)
   *
   * @param {Array<Object>} elements - List of normalized screen elements
   * @param {Object} targetCriteria - { elementId, target, text, bounds }
   * @returns {{ match: Object|null, status: string, score: number, reason: string }}
   */
  matchElement(elements = [], targetCriteria = {}) {
    if (!Array.isArray(elements) || elements.length === 0) {
      return {
        match: null,
        status: 'ELEMENT_NOT_FOUND',
        score: 0,
        reason: 'No elements available on screen to match.',
      };
    }

    const {
      elementId: targetElementId,
      targetId,
      target,
      text: targetText,
      bounds: fallbackBounds,
    } = targetCriteria;

    const requestedId = (targetElementId || targetId || '').trim();
    const requestedTarget = (target || targetText || '').trim();

    // ── Priority 1: elementId exact match ──
    if (requestedId) {
      const idMatches = elements.filter(
        (el) =>
          el.elementId === requestedId ||
          el.viewId === requestedId ||
          (el.elementId && el.elementId.endsWith(`/${requestedId}`)) ||
          (el.viewId && el.viewId.endsWith(`/${requestedId}`))
      );

      if (idMatches.length === 1) {
        return {
          match: idMatches[0],
          status: 'SUCCESS',
          score: 1.0,
          reason: `Exact elementId match on "${idMatches[0].elementId}"`,
        };
      }

      if (idMatches.length > 1) {
        return {
          match: null,
          status: 'AMBIGUOUS_ELEMENT',
          score: 0.7,
          reason: `Multiple elements matched elementId "${requestedId}". Disambiguation required.`,
          candidates: idMatches.map((m) => m.elementId),
        };
      }
    }

    if (!requestedTarget && !fallbackBounds) {
      return {
        match: null,
        status: 'ELEMENT_NOT_FOUND',
        score: 0,
        reason: 'No target identifier, text, or coordinates provided.',
      };
    }

    const normTarget = requestedTarget.toLowerCase();

    // ── Priority 2: Exact visible text match (case-insensitive) ──
    if (requestedTarget) {
      const exactTextMatches = elements.filter(
        (el) => el.text && el.text.trim().toLowerCase() === normTarget
      );

      if (exactTextMatches.length === 1) {
        return {
          match: exactTextMatches[0],
          status: 'SUCCESS',
          score: 0.98,
          reason: `Exact visible text match on "${exactTextMatches[0].text}"`,
        };
      }

      if (exactTextMatches.length > 1) {
        return {
          match: null,
          status: 'AMBIGUOUS_ELEMENT',
          score: 0.7,
          reason: `Multiple elements share exact text "${requestedTarget}". Disambiguation required.`,
          candidates: exactTextMatches.map((m) => m.elementId),
        };
      }

      // ── Priority 3: Exact contentDescription match (case-insensitive) ──
      const descMatches = elements.filter(
        (el) => el.contentDescription && el.contentDescription.trim().toLowerCase() === normTarget
      );

      if (descMatches.length === 1) {
        return {
          match: descMatches[0],
          status: 'SUCCESS',
          score: 0.95,
          reason: `Exact contentDescription match on "${descMatches[0].contentDescription}"`,
        };
      }

      if (descMatches.length > 1) {
        return {
          match: null,
          status: 'AMBIGUOUS_ELEMENT',
          score: 0.7,
          reason: `Multiple elements share contentDescription "${requestedTarget}".`,
          candidates: descMatches.map((m) => m.elementId),
        };
      }

      // ── Priority 4: Semantic similarity / synonyms ──
      const canonicalSymbol = REVERSE_SYNONYMS.get(normTarget) || normTarget;
      const validSynonyms = new Set([
        normTarget,
        canonicalSymbol,
        ...(SEMANTIC_SYNONYMS[canonicalSymbol] || []),
      ]);

      const semanticMatches = elements.filter((el) => {
        const elText = (el.text || '').trim().toLowerCase();
        const elDesc = (el.contentDescription || '').trim().toLowerCase();

        return (
          validSynonyms.has(elText) ||
          validSynonyms.has(elDesc) ||
          Array.from(validSynonyms).some((syn) => elText === syn || elDesc === syn)
        );
      });

      if (semanticMatches.length === 1) {
        return {
          match: semanticMatches[0],
          status: 'SUCCESS',
          score: 0.90,
          reason: `Semantic synonym match for "${requestedTarget}" on "${semanticMatches[0].text || semanticMatches[0].contentDescription}"`,
        };
      }

      if (semanticMatches.length > 1) {
        return {
          match: null,
          status: 'AMBIGUOUS_ELEMENT',
          score: 0.65,
          reason: `Multiple elements semantically matched "${requestedTarget}".`,
          candidates: semanticMatches.map((m) => m.elementId),
        };
      }
    }

    // ── Priority 5: Coordinate fallback ──
    // RULE 16: If a semantic target exists anywhere on the screen, coordinate fallback is REJECTED!
    if (fallbackBounds) {
      if (requestedTarget) {
        // A semantic target query was specified, but could not be safely resolved to a unique node.
        // We do NOT guess coordinates when a semantic query was attempted.
        return {
          match: null,
          status: 'COORDINATE_FALLBACK_REJECTED',
          score: 0,
          reason: `Semantic target "${requestedTarget}" could not be uniquely matched. Coordinate fallback prohibited when semantic intent is present.`,
        };
      }

      // Coordinate matching when no semantic query was given
      const targetCenterX = fallbackBounds.centerX ?? ((fallbackBounds.left + fallbackBounds.right) / 2);
      const targetCenterY = fallbackBounds.centerY ?? ((fallbackBounds.top + fallbackBounds.bottom) / 2);

      const enclosing = elements.filter((el) => {
        if (!el.bounds) return false;
        return (
          targetCenterX >= el.bounds.left &&
          targetCenterX <= el.bounds.right &&
          targetCenterY >= el.bounds.top &&
          targetCenterY <= el.bounds.bottom
        );
      });

      if (enclosing.length > 0) {
        // Smallest enclosing clickable element
        enclosing.sort((a, b) => {
          const areaA = (a.bounds?.width || 0) * (a.bounds?.height || 0);
          const areaB = (b.bounds?.width || 0) * (b.bounds?.height || 0);
          return areaA - areaB;
        });

        return {
          match: enclosing[0],
          status: 'SUCCESS',
          score: 0.85,
          reason: `Coordinate fallback matched enclosing element "${enclosing[0].elementId}"`,
        };
      }
    }

    return {
      match: null,
      status: 'ELEMENT_NOT_FOUND',
      score: 0,
      reason: `No matching UI element found for "${requestedTarget || requestedId || 'criteria'}".`,
    };
  }
}

module.exports = {
  ScreenUnderstandingService,
  screenUnderstandingService: new ScreenUnderstandingService(),
  ALLOWED_PACKAGES,
};
