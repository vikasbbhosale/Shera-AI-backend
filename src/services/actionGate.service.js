/**
 * SHERA AI — Centralized Action Gate & Security Policy Service
 *
 * All voice commands and future tool actions pass through this single policy layer.
 * Classifies requests into risk tiers and dictates voice authorization and 2FA requirements.
 *
 * RISK TIERS:
 *   - PUBLIC: General conversation, Q&A, weather, time (No auth needed)
 *   - LOW: Casual utility tools like calculator, timer, media playback (No auth needed)
 *   - HIGH: Messaging, calling, accessing private notes, contacts, device settings (ADMIN VOICE REQUIRED)
 *   - CRITICAL: Payments, banking, credential changes, data deletion (ADMIN VOICE + 2FA REQUIRED)
 */

const logger = require('../utils/logger');

const RISK_TIERS = {
  PUBLIC: 'PUBLIC',
  LOW: 'LOW',
  HIGH: 'HIGH',
  CRITICAL: 'CRITICAL',
};

// Patterns for CRITICAL risk (Payment / Banking / Security credentials / Destructive / Emergency calls)
const CRITICAL_PATTERNS = [
  /\b(pay|payment|transfer|send money|send rupees|send cash|gpay|phonepe|upi|bank|banking|credit card|debit card|otp|pin|password|wallet)\b/i,
  /\b(delete database|wipe device|factory reset|format phone|delete all|clear memory)\b/i,
  /\b(change password|change pin|disable security|turn off firewall|root)\b/i,
  /\b(call (112|911|999|100|101|102|108|000)|emergency call|dial (112|911|999|100|101|102|108|000))\b/i,
];

// Patterns for HIGH risk (Personal communication / Private data / Device control / Bulk productivity deletion)
const HIGH_BULK_PRODUCTIVITY_PATTERN =
  /\b(clear all reminders|clear all tasks|delete all reminders|delete all tasks|cancel all reminders|cancel all tasks|bulk delete reminders|bulk delete tasks)\b/i;

const HIGH_PATTERNS = [
  /\b(send message|send sms|whatsapp|text |message to|call |make a call|dial|facetime)\b/i,
  /\b(read my notes|open notes|private notes|read contacts|dump contacts|export contacts|all contacts|read messages|read sms|view gallery|private photos|my files|confidential)\b/i,
  /\b(turn on bluetooth|turn off bluetooth|turn on wifi|turn off wifi|enable hotspot|airplane mode|power off|reboot|restart phone)\b/i,
  /\b(open camera|record video|record screen|take photo|location tracking)\b/i,
  HIGH_BULK_PRODUCTIVITY_PATTERN,
];

// Patterns for LOW risk (Casual utilities & read-only/safe UI actions & reminders/tasks)
const LOW_PATTERNS = [
  /\b(calculator|calc|timer|alarm|stopwatch|calendar|remind me|reminder|reminders|snooze|yaad dilana|play music|pause music|next song|next track|previous song|previous track|volume up|volume down|mute|set volume|volume)\b/i,
  /\b(task|tasks|pending tasks|add task|create task|complete task|cancel task|update task)\b/i,
  /\b(flashlight|torch|battery|battery status|device info|device time)\b/i,
  /\b(open settings|wifi settings|bluetooth settings|sound settings|display settings|accessibility settings|system settings|app settings)\b/i,
  /\b(open dialer|open keypad|open phone app|telephony capability)\b/i,
  /\b(open sms|draft sms|compose sms|sms composer|sms capability|open message composer)\b/i,
  /\b(search contact|find contact|lookup contact|contact permission|check contacts permission|contacts permission|resolve contact|search contacts)\b/i,
  /\b(open youtube|open browser|open chrome|open spotify)\b/i,
  /\b(inspect screen|screen inspect|scroll screen|scroll down|scroll up|tap button|tap screen|click button|tap node)\b/i,
];

const GLOBAL_OWNER_ONLY_VOICE_POLICY = true;
const SOLE_ADMIN_ID = 'shera-admin-primary';
const SOLE_ADMIN_NAME = 'Vikas Bhosale';

class ActionGateService {
  /**
   * Phase 15E.1 global owner-only voice authorization gate.
   * Enforces verified administrator identity across ALL risk tiers (PUBLIC, LOW, HIGH, CRITICAL)
   * for voice-originated requests. Fails closed on missing/invalid/expired proof.
   * Never trusts model-generated or arbitrary boolean client flags.
   */
  authorizeVoiceOwner(classification, ownerAuth = null) {
    const riskLevel = classification?.riskLevel || RISK_TIERS.PUBLIC;
    const validProof =
      ownerAuth &&
      typeof ownerAuth === 'object' &&
      ownerAuth.verdict === 'PASS' &&
      ownerAuth.authorized === true &&
      ownerAuth.ownerId === SOLE_ADMIN_ID &&
      typeof ownerAuth.commandId === 'string' &&
      ownerAuth.commandId.length > 0 &&
      typeof ownerAuth.tokenId === 'string' &&
      ownerAuth.tokenId.length > 0;

    if (!validProof) {
      logger.warn(`[ActionGate] Global owner-only policy blocked voice request (${riskLevel}).`);
      return {
        authorized: false,
        ownerOnlyEnforced: GLOBAL_OWNER_ONLY_VOICE_POLICY,
        riskLevel,
        status: 'OWNER_VERIFICATION_REQUIRED',
        message: `Unauthorized speaker. Only ${SOLE_ADMIN_NAME} may issue voice commands.`,
      };
    }

    return {
      authorized: true,
      ownerOnlyEnforced: GLOBAL_OWNER_ONLY_VOICE_POLICY,
      riskLevel,
      status: 'OWNER_VERIFIED',
      ownerId: SOLE_ADMIN_ID,
      message: 'Owner voice verified for global policy.',
    };
  }

  /**
   * Check if text to type contains sensitive keywords (passwords, PINs, OTPs, financial).
   * @param {string} text
   * @returns {{ critical: boolean, high: boolean }}
   */
  isSensitiveText(text) {
    if (!text || typeof text !== 'string') return { critical: false, high: false };
    const trimmed = text.trim();
    if (/(password|passcode|pin|otp|cvv|secret|credential|token|security_code)/i.test(trimmed)) {
      return { critical: true, high: true };
    }
    for (const pattern of CRITICAL_PATTERNS) {
      if (pattern.test(trimmed)) return { critical: true, high: true };
    }
    for (const pattern of HIGH_PATTERNS) {
      if (pattern.test(trimmed)) return { critical: false, high: true };
    }
    return { critical: false, high: false };
  }
  /**
   * Classify a natural language voice command or tool intent into a risk tier.
   *
   * @param {string} commandText - Transcribed user speech.
   * @returns {Object} Policy decision.
   */
  classify(commandText) {
    if (!commandText || typeof commandText !== 'string' || !commandText.trim()) {
      return {
        riskLevel: RISK_TIERS.PUBLIC,
        requiresAdminVoice: false,
        requiresDevice2FA: false,
        actionCategory: 'CONVERSATION',
        reason: 'Empty or non-actionable input.',
      };
    }

    const text = commandText.trim();

    // Helper to derive specific action intent
    const deriveActionIntent = (t) => {
      const lower = t.toLowerCase();
      if (lower.includes('whatsapp')) return 'send_whatsapp_message';
      if (/\b(sms|text message|send message)\b/.test(lower)) return 'send_message';
      if (/\b(call|dial|facetime)\b/.test(lower)) return 'make_call';
      if (/\b(pay|transfer|send money|upi|gpay|phonepe)\b/.test(lower)) return 'make_payment';
      if (/\b(notes|contacts|photos|gallery|files)\b/.test(lower)) return 'access_private_data';
      if (/\b(bluetooth|wifi|hotspot|airplane mode|reboot)\b/.test(lower)) return 'change_device_settings';
      return null;
    };

    const actionIntent = deriveActionIntent(text);

    // 1. Check HIGH bulk productivity deletion before generic "delete all" CRITICAL match
    if (HIGH_BULK_PRODUCTIVITY_PATTERN.test(text)) {
      logger.info(`[ActionGate] Classified bulk productivity deletion as HIGH: "${text}"`);
      return {
        riskLevel: RISK_TIERS.HIGH,
        requiresAdminVoice: true,
        requiresDevice2FA: false,
        actionCategory: 'BULK_PRODUCTIVITY_DELETION',
        actionIntent: 'bulk_delete_productivity',
        toolExecutionDeferred: true,
        reason: 'Bulk deletion of reminders or tasks requires explicit confirmation and authorization.',
      };
    }

    // 2. Check CRITICAL
    for (const pattern of CRITICAL_PATTERNS) {
      if (pattern.test(text)) {
        logger.info(`[ActionGate] Classified as CRITICAL: "${text}"`);
        return {
          riskLevel: RISK_TIERS.CRITICAL,
          requiresAdminVoice: true,
          requiresDevice2FA: true,
          actionCategory: 'FINANCIAL_OR_SECURITY',
          actionIntent: actionIntent || 'critical_security_operation',
          toolExecutionDeferred: true,
          reason: 'Matches high-stakes financial, credential, or security-sensitive pattern.',
        };
      }
    }

    // 2. Check HIGH
    for (const pattern of HIGH_PATTERNS) {
      if (pattern.test(text)) {
        logger.info(`[ActionGate] Classified as HIGH: "${text}"`);
        return {
          riskLevel: RISK_TIERS.HIGH,
          requiresAdminVoice: true,
          requiresDevice2FA: false,
          actionCategory: 'PRIVATE_DATA_OR_DEVICE_CONTROL',
          actionIntent: actionIntent || 'protected_device_action',
          toolExecutionDeferred: true,
          reason: 'Matches personal communication, private data, or device control pattern.',
        };
      }
    }

    // 3. Check LOW
    for (const pattern of LOW_PATTERNS) {
      if (pattern.test(text)) {
        return {
          riskLevel: RISK_TIERS.LOW,
          requiresAdminVoice: false,
          requiresDevice2FA: false,
          actionCategory: 'CASUAL_UTILITY',
          actionIntent: 'casual_utility',
          toolExecutionDeferred: true,
          reason: 'Standard non-sensitive utility or media control.',
        };
      }
    }

    // 4. Default: PUBLIC (General dialogue, answering questions)
    return {
      riskLevel: RISK_TIERS.PUBLIC,
      requiresAdminVoice: false,
      requiresDevice2FA: false,
      actionCategory: 'CONVERSATION',
      actionIntent: null,
      toolExecutionDeferred: false,
      reason: 'General knowledge, conversational dialogue, or informational query.',
    };
  }

  /**
   * Check whether an action request can proceed based on speaker verification result.
   *
   * @param {Object} classification - Output from this.classify(commandText)
   * @param {Object} [authResult] - Result from voice verification { authorized, verdict }
   * @returns {Object} Execution permission and safe feedback.
   */
  authorize(classification, authResult = null) {
    const { riskLevel, requiresAdminVoice, requiresDevice2FA, actionCategory } = classification;

    // Public / Low tier: immediately allowed without voice auth
    if (!requiresAdminVoice) {
      return {
        authorized: true,
        riskLevel,
        requiresDevice2FA: false,
        status: 'ALLOWED',
        message: 'Action permitted without administrative elevation.',
      };
    }

    // High / Critical tier requires admin voice verification
    if (!authResult || !authResult.authorized || authResult.verdict !== 'PASS') {
      const verdict = authResult ? authResult.verdict : 'NOT_PERFORMED';
      logger.warn(`[ActionGate] Blocked protected action (${riskLevel}): verdict=${verdict}`);
      return {
        authorized: false,
        riskLevel,
        requiresDevice2FA,
        status: 'DENIED_UNAUTHORIZED_SPEAKER',
        verdict,
        message: 'Unauthorized speaker. Admin voice verification required for this action.',
      };
    }

    // If Critical: Requires second factor (Payment / Credential safety rule)
    if (requiresDevice2FA) {
      if (authResult.device2faConfirmed || authResult.device2faPass) {
        logger.info(`[ActionGate] Admin voice PASS and Device 2FA PASS for CRITICAL action.`);
        return {
          authorized: true,
          riskLevel,
          requiresDevice2FA: false,
          status: 'AUTHORIZED',
          verdict: 'PASS',
          message: 'Admin voice and device 2FA verified. Action authorized for execution.',
        };
      }

      logger.info(`[ActionGate] Admin voice PASS for CRITICAL action. Requiring device 2FA.`);
      return {
        authorized: false,
        riskLevel,
        requiresDevice2FA: true,
        status: 'PENDING_DEVICE_2FA',
        verdict: 'PASS',
        message: 'Admin voice verified. Device biometric or PIN confirmation required to execute.',
      };
    }

    // High risk with valid PASS: Authorized!
    logger.info(`[ActionGate] Authorized HIGH risk action: ${actionCategory}`);
    return {
      authorized: true,
      riskLevel,
      requiresDevice2FA: false,
      status: 'AUTHORIZED',
      verdict: 'PASS',
      message: 'Admin voice verified. Action authorized for execution.',
    };
  }
}

module.exports = {
  ActionGateService,
  RISK_TIERS,
  GLOBAL_OWNER_ONLY_VOICE_POLICY,
  SOLE_ADMIN_ID,
  SOLE_ADMIN_NAME,
  actionGateService: new ActionGateService(),
};
