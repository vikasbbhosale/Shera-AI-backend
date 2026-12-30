/**
 * SHERA AI — Communication Orchestrator Service (Phase 13D)
 *
 * Sits above the existing native communication tools:
 *   - Phase 13A: Native Phone Call Foundation (open_dialer, start_phone_call)
 *   - Phase 13B: Native SMS Foundation (open_sms_composer, draft_sms, send_sms)
 *   - Phase 13C: Native Contacts Foundation (search_contacts, resolve_contact_phone)
 *
 * Architectural Flow:
 *   User Request
 *    ↓
 *   AI / NLP Intent Extraction & Normalization
 *    ↓
 *   Recipient Resolution (Direct Number vs Contacts Lookup)
 *    ↓
 *   Contact Ambiguity & Multi-Number Engine (Never Guess)
 *    ↓
 *   Phone Number & Message Validation
 *    ↓
 *   Action Gate & Sensitivity Escalation (OTP/PIN/CVV -> CRITICAL)
 *    ↓
 *   Tool Orchestrator (Existing registered tools, zero Kotlin bypass)
 *    ↓
 *   Native Execution Dispatch & Result Normalization
 *    ↓
 *   Truthful Conversational Confirmation
 *
 * STRICT GOVERNANCE & PRIVACY:
 *   - 100% on-device contacts lookup; zero cloud storage.
 *   - Full phone numbers strictly masked as "******1234" in all logs.
 *   - Message bodies stripped from diagnostic telemetry.
 *   - Composer-first model: user retains final Send/Dial control.
 *   - Emergency numbers (112, 911, 100, etc.) strictly blocked.
 *   - Short-lived in-memory task session with TTL (120s) and cancellation.
 */

const { toolRegistryService } = require('./toolRegistry.service');
const { toolOrchestratorService } = require('./toolOrchestrator.service');
const { actionGateService, RISK_TIERS } = require('./actionGate.service');
const logger = require('../utils/logger');

/**
 * Standard machine-readable workflow states for Phase 13D.
 */
const WORKFLOW_STATES = {
  IDLE: 'IDLE',
  RESOLVING_INTENT: 'RESOLVING_INTENT',
  SEARCHING_CONTACT: 'SEARCHING_CONTACT',
  AWAITING_CONTACT_SELECTION: 'AWAITING_CONTACT_SELECTION',
  AWAITING_PHONE_SELECTION: 'AWAITING_PHONE_SELECTION',
  AWAITING_MESSAGE: 'AWAITING_MESSAGE',
  VALIDATING_REQUEST: 'VALIDATING_REQUEST',
  AWAITING_AUTHORIZATION: 'AWAITING_AUTHORIZATION',
  EXECUTING: 'EXECUTING',
  WAITING_FOR_USER: 'WAITING_FOR_USER',
  SUCCESS: 'SUCCESS',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
};

/**
 * Supported communication intents.
 */
const COMMUNICATION_INTENTS = {
  CALL_CONTACT: 'CALL_CONTACT',
  SMS_CONTACT: 'SMS_CONTACT',
  CALL_NUMBER: 'CALL_NUMBER',
  SMS_NUMBER: 'SMS_NUMBER',
};

/**
 * Global and regional emergency numbers.
 */
const EMERGENCY_NUMBERS = new Set([
  '112', '911', '999', '100', '101', '102', '108', '000', '119', '993',
]);

const SESSION_TTL_MS = 120 * 1000; // 2 minutes

class CommunicationOrchestratorService {
  constructor() {
    // In-memory active pending communication sessions
    // Key: conversationId or sessionId -> task state
    this.sessions = new Map();
  }

  /**
   * Evaluate if text contains standard cancellation phrases.
   * @param {string} text
   * @returns {boolean}
   */
  isCancellationPhrase(text) {
    if (!text || typeof text !== 'string') return false;
    const lower = text.trim().toLowerCase().replace(/[?:!.,;]/g, '');
    const cancelKeywords = [
      'cancel',
      'stop',
      'never mind',
      'nevermind',
      'dont do it',
      "don't do it",
      'cancel karo',
      'band karo',
      'rehndo',
      'rehn do',
      'nako',
      'radh karo',
    ];
    return cancelKeywords.some(
      (kw) => lower === kw || lower.includes(kw)
    );
  }

  /**
   * Check if user text expresses an unrelated intent that should override pending communication.
   * @param {string} text
   * @returns {boolean}
   */
  isUnrelatedIntent(text) {
    if (!text || typeof text !== 'string') return false;
    const lower = text.trim().toLowerCase();
    const unrelatedKeywords = [
      'battery', 'flashlight', 'torch', 'volume', 'calculator', 'calc', 'timer',
      'alarm', 'clock', 'settings', 'camera', 'wifi', 'bluetooth', 'what is', "what's",
      'how much', 'time', 'date', 'device info', 'go home', 'go back',
      'बैटरी', 'टॉर्च', 'फ्लैशलाइट', 'कैलकुलेटर', 'समय', 'घड़ी', 'સેટિંગ્સ', 'બેટરી', 'ટોર્ચ'
    ];
    return unrelatedKeywords.some((kw) => lower.includes(kw));
  }

  /**
   * Mask phone number for logging and privacy.
   * @param {string} phoneNumber
   * @returns {string} Masked string (e.g. "******3210")
   */
  maskPhoneNumber(phoneNumber) {
    return toolRegistryService.maskPhoneNumber(phoneNumber);
  }

  /**
   * Parse natural language speech query into a normalized communication intent.
   * Supports English, Hindi, Hinglish, Marathi, and Gujarati.
   *
   * @param {string} rawText
   * @returns {Object|null} Normalized intent structure or null if not a communication query
   */
  parseCommunicationIntent(rawText) {
    if (!rawText || typeof rawText !== 'string') return null;
    const text = rawText.trim();
    const lower = text.toLowerCase();

    // ── 1. Check direct phone number in query ──
    const phoneMatch = text.match(/(?:^|[\s:;,])(\+?\d{1,4}[-\s]?\(?\d{2,4}\)?[-\s]?\d{3,5}[-\s]?\d{3,5}|\+?\d{3,15})(?:$|[\s:;,])/);
    const directNumber = phoneMatch && phoneMatch[1] ? phoneMatch[1].trim() : null;

    // Check if query is SMS / Message (ASCII uses \b, Devanagari/Gujarati uses direct token matching)
    const isSms =
      /(?:\b(sms|message|text|bhejo|sandesh|sandeshapathav|moklo)\b|पाठव|पाठवा|संदेश|मैसेज|भेजो|મોકલો)/i.test(
        lower
      );

    // Check if query is Call / Dial
    const isCall =
      !isSms &&
      /(?:\b(call|dial|phone|lagao|kar|karo|ring)\b|फोन|कॉल|लावा|लाव|करा|કરો|વાત)/i.test(lower);

    if (!isSms && !isCall) {
      return null;
    }

    // ── 2. Direct number workflows ──
    if (directNumber && directNumber.replace(/\D/g, '').length >= 3) {
      const digitsOnly = directNumber.replace(/\D/g, '');
      // Check emergency number
      if (EMERGENCY_NUMBERS.has(digitsOnly)) {
        return {
          intent: isCall ? COMMUNICATION_INTENTS.CALL_NUMBER : COMMUNICATION_INTENTS.SMS_NUMBER,
          phoneNumber: directNumber,
          rawNumber: directNumber,
          isEmergency: true,
          error: 'EMERGENCY_NUMBER_BLOCKED',
        };
      }

      // Check invalid short number (< 7 digits)
      if (digitsOnly.length < 7) {
        return {
          intent: isCall ? COMMUNICATION_INTENTS.CALL_NUMBER : COMMUNICATION_INTENTS.SMS_NUMBER,
          phoneNumber: directNumber,
          rawNumber: directNumber,
          isInvalidNumber: true,
          error: 'INVALID_PHONE_NUMBER',
        };
      }

      if (isCall) {
        return {
          intent: COMMUNICATION_INTENTS.CALL_NUMBER,
          contactQuery: null,
          contactName: null,
          phoneLabel: null,
          phoneNumber: directNumber,
          rawNumber: directNumber,
          message: null,
        };
      } else {
        // Extract message after the number or separator
        let message = null;
        const msgSplits = text.split(/[:;\-,\.]\s*|\bsaying\b|\bki\b|\bthat\b/i);
        if (msgSplits.length > 1) {
          message = msgSplits.slice(1).join(' ').trim();
        }
        return {
          intent: COMMUNICATION_INTENTS.SMS_NUMBER,
          contactQuery: null,
          contactName: null,
          phoneLabel: null,
          phoneNumber: directNumber,
          rawNumber: directNumber,
          message: message || null,
        };
      }
    }

    // ── 3. Contact name and label extraction ──
    let phoneLabel = null;
    if (/\b(work|office|kaam|kamacha)\b/i.test(lower)) {
      phoneLabel = 'work';
    } else if (/\b(mobile|cell|phone|personal)\b/i.test(lower)) {
      phoneLabel = 'mobile';
    } else if (/\b(home|ghar|gharcha)\b/i.test(lower)) {
      phoneLabel = 'home';
    }

    // Extract message body if present
    let message = null;
    const msgRegex = /(?:saying|ki|that|bolun|suchna|sandesh|and\s+tell\s+(?:him|her|them)|aur\s+(?:usse|use)\s+bolo|and\s+say|ani\s+(?:tyala|tila)\s+sang|ane\s+tene\s+kaho)[:\s]+(.+)/i;
    const msgMatch = text.match(msgRegex);
    if (msgMatch && msgMatch[1]) {
      message = msgMatch[1].trim();
    }

    // Extract contact name candidate
    let contactQuery = '';
    let cleanedForName = text;
    if (msgMatch) {
      cleanedForName = text.slice(0, msgMatch.index);
    }

    // Remove trigger words across languages (ASCII and Indic)
    cleanedForName = cleanedForName
      .replace(
        /(?:\b(call|dial|phone|lagao|kar|karo|sms|message|text|bhejo|sandesh|pathav|moklo|ko|la|ne|cha|chya|ke|ki|na|please|krupaya|work|office|mobile|home|number|pe|var|par|send|to|a|an|the|and|tell|him|her|them|say)\b|કરો|કોલ|કો|વાત|મોકલો|કૃપા|ફોન|फोन|कॉल|लाव|लावा|करा|करो|पाठव|पाठवा|संदेश|मैसेज|भेजो|ने|ला|को|का|की|के|સે|માટે)/gi,
        ' '
      )
      .replace(/[?:!.,;]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    // Strip trailing or attached Indic case markers
    cleanedForName = cleanedForName.replace(/(?:ને|ने|ला|को|cha|chya)$/i, '').trim();

    contactQuery = cleanedForName;

    if (!contactQuery) {
      return null;
    }

    return {
      intent: isCall ? COMMUNICATION_INTENTS.CALL_CONTACT : COMMUNICATION_INTENTS.SMS_CONTACT,
      contactQuery,
      contactName: contactQuery,
      phoneLabel,
      phoneNumber: null,
      rawNumber: directNumber || null,
      message: message || null,
    };
  }

  /**
   * Create or update a pending communication session.
   *
   * @param {string} sessionId
   * @param {Object} initialData
   * @returns {Object} Active session
   */
  createSession(sessionId, initialData = {}) {
    const session = {
      sessionId,
      state: initialData.state || WORKFLOW_STATES.IDLE,
      intent: initialData.intent || null,
      contactQuery: initialData.contactQuery || null,
      phoneLabel: initialData.phoneLabel || null,
      contactCandidates: initialData.contactCandidates || [],
      selectedContact: initialData.selectedContact || null,
      selectedPhoneNumber: initialData.selectedPhoneNumber || null,
      maskedNumber: initialData.maskedNumber || null,
      message: initialData.message || null,
      messageLength: initialData.message ? initialData.message.length : 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      expiresAt: Date.now() + SESSION_TTL_MS,
      executed: false,
    };
    this.sessions.set(sessionId, session);
    return session;
  }

  /**
   * Get an active pending session, checking for TTL expiry.
   *
   * @param {string} sessionId
   * @returns {Object|null}
   */
  getSession(sessionId) {
    if (!sessionId) return null;
    const session = this.sessions.get(sessionId);
    if (!session) return null;

    if (Date.now() > session.expiresAt) {
      logger.info(`[CommunicationOrchestrator] Session ${sessionId} expired.`);
      session.state = WORKFLOW_STATES.EXPIRED;
      this.clearSession(sessionId);
      return null;
    }

    return session;
  }

  /**
   * Clear and dispose of a session to preserve privacy.
   *
   * @param {string} sessionId
   */
  clearSession(sessionId) {
    if (sessionId && this.sessions.has(sessionId)) {
      const s = this.sessions.get(sessionId);
      // Explicitly wipe in-memory sensitive data
      s.message = null;
      s.selectedPhoneNumber = null;
      this.sessions.delete(sessionId);
    }
  }

  /**
   * Cancel an active communication session.
   *
   * @param {string} sessionId
   * @returns {Object} Cancellation result
   */
  cancelSession(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) {
      return {
        success: true,
        status: WORKFLOW_STATES.CANCELLED,
        message: 'No active communication workflow to cancel.',
      };
    }

    session.state = WORKFLOW_STATES.CANCELLED;
    this.clearSession(sessionId);
    this.logAction('CANCELLED', session.intent, session.contactQuery, session.maskedNumber);

    return {
      success: true,
      status: WORKFLOW_STATES.CANCELLED,
      message: 'Communication request cancelled.',
    };
  }

  /**
   * Continue a pending communication session.
   *
   * @param {Object} params
   * @returns {Promise<Object>}
   */
  async continueCommunicationSession({
    conversationId = 'default_comm_session',
    input = null,
    query = null,
    deviceContactsResult = null,
    authResult = null,
  }) {
    return this.processCommunicationRequest({
      query: input || query,
      conversationId,
      deviceContactsResult,
      authResult,
    });
  }

  /**
   * Main entry point: Process a communication request turn.
   *
   * @param {Object} params
   * @param {string} [params.query] - Natural language request
   * @param {Object} [params.intentData] - Pre-parsed or explicit intent object
   * @param {string} [params.conversationId] - Context session ID
   * @param {Object} [params.deviceContactsResult] - Result from search_contacts if executed on device
   * @param {Object} [params.authResult] - Voice authentication result
   * @returns {Promise<Object>} Execution decision & conversational response
   */
  async processCommunicationRequest({
    query,
    intentData = null,
    conversationId = 'default_comm_session',
    deviceContactsResult = null,
    authResult = null,
  }) {
    // ── Check Cancellation ──
    if (query && this.isCancellationPhrase(query)) {
      return this.cancelSession(conversationId);
    }

    // ── Check Existing Pending Session Continuation ──
    let session = this.getSession(conversationId);

    // ── 1. Resolve or Parse Intent ──
    let parsed = intentData;
    if (!parsed && query) {
      parsed = this.parseCommunicationIntent(query);
    }

    // If query is not a communication intent and no pending session exists, return null
    if (!parsed && !session) {
      return {
        handled: false,
        success: false,
        status: 'EXPIRED',
        message: 'Not a communication intent or session expired.',
      };
    }

    // If fresh request or new intent detected, initialize session
    if (parsed && (!session || parsed.intent)) {
      session = this.createSession(conversationId, {
        intent: parsed.intent,
        contactQuery: parsed.contactQuery,
        phoneLabel: parsed.phoneLabel,
        selectedPhoneNumber: parsed.phoneNumber,
        message: parsed.message,
        state: WORKFLOW_STATES.RESOLVING_INTENT,
      });
    }

    // ── 2a. Handle Emergency Number Invariant ──
    if (parsed && parsed.isEmergency) {
      session.state = WORKFLOW_STATES.FAILED;
      this.clearSession(conversationId);
      return {
        handled: true,
        success: false,
        status: WORKFLOW_STATES.FAILED,
        workflowState: WORKFLOW_STATES.FAILED,
        errorCode: 'EMERGENCY_NUMBER_BLOCKED',
        message:
          'Emergency numbers (112, 911, 100, etc.) cannot be dialed or messaged automatically. Please dial directly from your phone.',
      };
    }

    // ── 2b. Handle Invalid Short Phone Number Invariant ──
    if (parsed && parsed.isInvalidNumber) {
      if (session) {
        session.state = WORKFLOW_STATES.FAILED;
        this.clearSession(conversationId);
      }
      return {
        handled: true,
        success: false,
        status: WORKFLOW_STATES.FAILED,
        workflowState: WORKFLOW_STATES.FAILED,
        errorCode: 'INVALID_PHONE_NUMBER',
        message: `Invalid phone number "${parsed.phoneNumber}". A valid phone number must contain 7 to 15 digits.`,
      };
    }

    // ── 3. Handle Ongoing Pending Session Input ──
    if (session && (query || deviceContactsResult) && !parsed?.intent) {
      if (query && this.isUnrelatedIntent(query)) {
        logger.info(`[CommunicationOrchestrator] User started unrelated task: "${query}". Evicting pending session.`);
        this.clearSession(conversationId);
        return {
          handled: false,
          success: false,
          status: 'EXPIRED',
          message: 'Session cleared for unrelated intent.',
        };
      }

      const continuationResult = this.handleSessionContinuation(session, query, deviceContactsResult);
      if (continuationResult.resolved === false) {
        return continuationResult.response;
      }
    }

    // ── 4. Process Workflow According to Current State ──

    // Case A: Direct Phone Number (CALL_NUMBER / SMS_NUMBER) — ZERO Contacts Lookup
    if (
      session.intent === COMMUNICATION_INTENTS.CALL_NUMBER ||
      session.intent === COMMUNICATION_INTENTS.SMS_NUMBER
    ) {
      return this.handleDirectNumberWorkflow(session, authResult);
    }

    // Case B: Contact-Based Workflows (CALL_CONTACT / SMS_CONTACT)
    if (
      session.intent === COMMUNICATION_INTENTS.CALL_CONTACT ||
      session.intent === COMMUNICATION_INTENTS.SMS_CONTACT
    ) {
      return this.handleContactWorkflow(session, deviceContactsResult, authResult);
    }

    return {
      handled: true,
      success: false,
      status: WORKFLOW_STATES.FAILED,
      errorCode: 'UNKNOWN_INTENT',
      message: `Unsupported communication intent "${session.intent}".`,
    };
  }

  /**
   * Handle user input resuming a pending communication session.
   *
   * @param {Object} session
   * @param {string} userInput
   * @returns {{ resolved: boolean, response?: Object }}
   */
  handleSessionContinuation(session, userInput, deviceContactsResult = null) {
    const trimmed = (userInput || '').trim();

    // ── State: AWAITING_CONTACT_SELECTION ──
    if (session.state === WORKFLOW_STATES.AWAITING_CONTACT_SELECTION) {
      const candidates = session.contactCandidates || [];
      let selected = null;

      if (trimmed) {
        // Check numeric selection ("1", "2")
        const numIdx = parseInt(trimmed, 10);
        if (!isNaN(numIdx) && numIdx >= 1 && numIdx <= candidates.length) {
          selected = candidates[numIdx - 1];
        } else {
          // Name matching against candidate display names
          const lowerInput = trimmed.toLowerCase();
          selected = candidates.find(
            (c) =>
              c.displayName.toLowerCase().includes(lowerInput) ||
              lowerInput.includes(c.displayName.toLowerCase())
          );
        }
      }

      if (!selected) {
        return {
          resolved: false,
          response: {
            handled: true,
            success: false,
            status: WORKFLOW_STATES.AWAITING_CONTACT_SELECTION,
            workflowState: WORKFLOW_STATES.AWAITING_CONTACT_SELECTION,
            requiresUserAction: true,
            message: `I didn't recognize that selection. Please choose from: ${candidates.map((c, i) => `${i + 1}. ${c.displayName}`).join(', ')}`,
            candidates: candidates.map((c) => ({
              displayName: c.displayName,
              phoneCount: c.phoneCount,
            })),
          },
        };
      }

      session.selectedContact = selected;
      session.contactQuery = selected.displayName;

      // If the selected candidate has multiple phones or deviceContactsResult has phone options
      const pOpts =
        deviceContactsResult?.phoneOptions ||
        deviceContactsResult?.phoneNumbers ||
        selected.phoneNumbers ||
        [];
      if (
        pOpts.length > 1 ||
        deviceContactsResult?.status === 'MULTIPLE_PHONE_NUMBERS' ||
        (selected.phoneCount && selected.phoneCount > 1 && pOpts.length > 1)
      ) {
        session.phoneOptions = pOpts;
        session.state = WORKFLOW_STATES.AWAITING_PHONE_SELECTION;
        return {
          resolved: false,
          response: {
            handled: true,
            success: true,
            status: WORKFLOW_STATES.AWAITING_PHONE_SELECTION,
            workflowState: WORKFLOW_STATES.AWAITING_PHONE_SELECTION,
            requiresUserAction: true,
            contactName: selected.displayName,
            phoneOptions: pOpts.map((p, i) => ({
              index: i + 1,
              type: p.type || 'Phone',
              maskedNumber:
                p.maskedNumber ||
                toolRegistryService.maskPhoneNumber(p.number || p.rawNumber),
              rawNumber: p.rawNumber || p.number,
            })),
            message: `Should I use ${selected.displayName}'s ${pOpts.map((p) => p.type || 'phone').join(' or ')} number?`,
          },
        };
      }

      // Single phone on selected contact
      const phoneObj =
        pOpts.length > 0 ? pOpts[0] : selected.phoneNumbers ? selected.phoneNumbers[0] : null;
      session.selectedPhoneNumber = phoneObj
        ? phoneObj.rawNumber || phoneObj.number
        : selected.phoneNumber;
      session.maskedNumber = toolRegistryService.maskPhoneNumber(session.selectedPhoneNumber);
      session.state = WORKFLOW_STATES.VALIDATING_REQUEST;
      return { resolved: true };
    }

    // ── State: AWAITING_PHONE_SELECTION ──
    if (session.state === WORKFLOW_STATES.AWAITING_PHONE_SELECTION) {
      const contact = session.selectedContact;
      const numbers = session.phoneOptions || contact?.phoneNumbers || [];
      let matchedNumber = null;

      const lower = trimmed.toLowerCase();
      // Match by index (1-based or 0-based)
      const numIdx = parseInt(trimmed, 10);
      if (!isNaN(numIdx)) {
        if (numIdx >= 1 && numIdx <= numbers.length) {
          matchedNumber = numbers[numIdx - 1].rawNumber || numbers[numIdx - 1].number;
        } else if (numIdx >= 0 && numIdx < numbers.length) {
          matchedNumber = numbers[numIdx].rawNumber || numbers[numIdx].number;
        }
      } else {
        // Match by label (mobile, work, home)
        const match = numbers.find((p) => (p.type || '').toLowerCase().includes(lower));
        if (match) {
          matchedNumber = match.rawNumber || match.number;
        } else if (numbers.length > 0) {
          matchedNumber = numbers[0].rawNumber || numbers[0].number;
        }
      }

      if (!matchedNumber) {
        return {
          resolved: false,
          response: {
            handled: true,
            success: false,
            status: WORKFLOW_STATES.AWAITING_PHONE_SELECTION,
            workflowState: WORKFLOW_STATES.AWAITING_PHONE_SELECTION,
            requiresUserAction: true,
            message: `Please specify which number to use: ${numbers.map((p) => p.type || 'phone').join(', ')}.`,
          },
        };
      }

      session.selectedPhoneNumber = matchedNumber;
      session.maskedNumber = toolRegistryService.maskPhoneNumber(matchedNumber);
      session.state = WORKFLOW_STATES.VALIDATING_REQUEST;
      return { resolved: true };
    }

    // ── State: AWAITING_MESSAGE ──
    if (session.state === WORKFLOW_STATES.AWAITING_MESSAGE) {
      let cleanMsg = trimmed;
      // Strip conversational prefixes like "tell him", "tell her", "say that", "likho", "bhejo"
      cleanMsg = cleanMsg.replace(/^(?:tell\s+(?:him|her)|say\s+(?:that)?|message\s+(?:that)?|likho\s+ki|bhejo\s+ki|bol\s+ki)\s+/i, '');
      session.message = cleanMsg.trim();
      session.messageLength = session.message.length;
      session.state = WORKFLOW_STATES.VALIDATING_REQUEST;
      return { resolved: true };
    }

    return { resolved: true };
  }

  /**
   * Handle direct phone number call/SMS workflows (CALL_NUMBER, SMS_NUMBER).
   * ZERO Contacts lookup is performed.
   */
  async handleDirectNumberWorkflow(session, authResult) {
    const rawNumber = session.selectedPhoneNumber;
    if (!rawNumber) {
      session.state = WORKFLOW_STATES.FAILED;
      return {
        handled: true,
        success: false,
        status: WORKFLOW_STATES.FAILED,
        errorCode: 'MISSING_PHONE_NUMBER',
        message: 'A phone number is required.',
      };
    }

    // Validate phone number schema via toolRegistry
    const phoneValidation = toolRegistryService.validateToolCall('open_dialer', {
      phoneNumber: rawNumber,
    });
    if (!phoneValidation.valid) {
      session.state = WORKFLOW_STATES.FAILED;
      return {
        handled: true,
        success: false,
        status: WORKFLOW_STATES.FAILED,
        errorCode: phoneValidation.errorCode,
        message: phoneValidation.errorMessage,
      };
    }

    const validatedNumber = phoneValidation.sanitizedArgs.phoneNumber;
    session.selectedPhoneNumber = validatedNumber;
    session.maskedNumber = phoneValidation.sanitizedArgs.maskedNumber;

    // Check SMS Missing Message
    if (session.intent === COMMUNICATION_INTENTS.SMS_NUMBER && !session.message) {
      session.state = WORKFLOW_STATES.AWAITING_MESSAGE;
      return {
        handled: true,
        success: true,
        status: WORKFLOW_STATES.AWAITING_MESSAGE,
        requiresUserAction: true,
        maskedNumber: session.maskedNumber,
        message: `What message would you like to send to ${session.maskedNumber}?`,
      };
    }

    // Execute through Tool Orchestrator
    return this.dispatchToolExecution(session, authResult);
  }

  /**
   * Handle contact-based call/SMS workflows (CALL_CONTACT, SMS_CONTACT).
   */
  async handleContactWorkflow(session, deviceContactsResult, authResult) {
    // If phone number is not yet resolved, we need contact search
    if (!session.selectedPhoneNumber) {
      // If we don't have device search results yet, dispatch search_contacts to client
      if (!deviceContactsResult) {
        session.state = WORKFLOW_STATES.SEARCHING_CONTACT;
        this.logAction('SEARCHING_CONTACT', session.intent, session.contactQuery);

        return {
          handled: true,
          success: true,
          status: 'REQUIRES_DEVICE_EXECUTION',
          requiresClientExecution: true,
          state: WORKFLOW_STATES.SEARCHING_CONTACT,
          toolCall: {
            callId: `call_search_${Date.now()}`,
            toolName: 'search_contacts',
            arguments: { query: session.contactQuery },
            executionLayer: 'device_native',
            timeout: 5000,
          },
          message: `Looking up "${session.contactQuery}" in your contacts...`,
        };
      }

      // Process deviceContactsResult (from Phase 13C native ContactsControlModule)
      const {
        status,
        matches = deviceContactsResult.candidates || [],
        phoneNumbers = deviceContactsResult.phoneOptions || [],
        permissionState,
        phoneNumber,
        displayName,
      } = deviceContactsResult;

      // Handle Contacts Permission Disabled
      if (
        status === 'PERMISSION_DENIED' ||
        permissionState === 'DENIED' ||
        permissionState === 'PERMANENTLY_DENIED'
      ) {
        session.state = WORKFLOW_STATES.FAILED;
        this.clearSession(session.sessionId);
        return {
          handled: true,
          success: false,
          status: 'PERMISSION_REQUIRED',
          workflowState: WORKFLOW_STATES.FAILED,
          errorCode: 'PERMISSION_REQUIRED',
          message:
            'Contacts permission is required to find contacts. Please grant Contacts permission in Settings.',
        };
      }

      // Handle 0 Matches: NO_CONTACT_FOUND / NOT_FOUND
      if (
        status === 'NO_MATCHES' ||
        status === 'NOT_FOUND' ||
        (matches.length === 0 && !phoneNumber && !phoneNumbers.length)
      ) {
        session.state = WORKFLOW_STATES.FAILED;
        this.clearSession(session.sessionId);
        return {
          handled: true,
          success: false,
          status: WORKFLOW_STATES.FAILED,
          workflowState: WORKFLOW_STATES.FAILED,
          errorCode: 'CONTACT_NOT_FOUND',
          contactQuery: session.contactQuery,
          message: `I couldn't find a contact named "${session.contactQuery}".`,
        };
      }

      // Handle Multiple Contacts: AMBIGUOUS_CONTACT
      if (status === 'AMBIGUOUS_CONTACT' || matches.length > 1) {
        session.state = WORKFLOW_STATES.AWAITING_CONTACT_SELECTION;
        session.contactCandidates = matches;
        this.logAction('AMBIGUOUS_CONTACT', session.intent, session.contactQuery);

        return {
          handled: true,
          success: true,
          status: WORKFLOW_STATES.AWAITING_CONTACT_SELECTION,
          workflowState: WORKFLOW_STATES.AWAITING_CONTACT_SELECTION,
          requiresUserAction: true,
          contactQuery: session.contactQuery,
          matchCount: matches.length,
          candidates: matches.map((m, i) => ({
            index: i + 1,
            displayName: m.displayName,
            phoneCount: m.phoneCount || 1,
          })),
          message: `I found ${matches.length} contacts matching "${session.contactQuery}":\n${matches.map((m, i) => `${i + 1}. ${m.displayName}`).join('\n')}\nWhich one should I use?`,
        };
      }

      // Handle Single Contact Match
      const contact = matches[0] || {
        displayName: displayName || session.contactQuery,
        phoneNumber,
        phoneNumbers,
      };
      session.selectedContact = contact;
      session.contactQuery = contact.displayName;

      // Check if contact has multiple phone numbers
      const allPhones = contact.phoneNumbers || phoneNumbers || [];
      if (allPhones.length > 1 || status === 'MULTIPLE_PHONE_NUMBERS') {
        session.phoneOptions = allPhones;
        // If query had explicit label (e.g. "work" or "mobile"), try auto-resolving
        if (session.phoneLabel) {
          const matchedPhone = allPhones.find((p) =>
            (p.type || '').toLowerCase().includes(session.phoneLabel)
          );
          if (matchedPhone) {
            session.selectedPhoneNumber = matchedPhone.rawNumber || matchedPhone.number;
            session.maskedNumber = toolRegistryService.maskPhoneNumber(session.selectedPhoneNumber);
          }
        }

        if (!session.selectedPhoneNumber) {
          session.state = WORKFLOW_STATES.AWAITING_PHONE_SELECTION;
          return {
            handled: true,
            success: true,
            status: WORKFLOW_STATES.AWAITING_PHONE_SELECTION,
            workflowState: WORKFLOW_STATES.AWAITING_PHONE_SELECTION,
            requiresUserAction: true,
            contactName: contact.displayName,
            phoneOptions: allPhones.map((p, i) => ({
              index: i + 1,
              type: p.type || 'Phone',
              maskedNumber:
                p.maskedNumber ||
                toolRegistryService.maskPhoneNumber(p.rawNumber || p.number),
              rawNumber: p.rawNumber || p.number,
            })),
            message: `Should I use ${contact.displayName}'s ${allPhones.map((p) => p.type || 'phone').join(' or ')} number?`,
          };
        }
      } else if (allPhones.length === 1) {
        session.selectedPhoneNumber = allPhones[0].rawNumber || allPhones[0].number;
        session.maskedNumber = toolRegistryService.maskPhoneNumber(session.selectedPhoneNumber);
      } else if (phoneNumber || contact.phoneNumber) {
        session.selectedPhoneNumber = phoneNumber || contact.phoneNumber;
        session.maskedNumber = toolRegistryService.maskPhoneNumber(session.selectedPhoneNumber);
      }
    }

    // Check SMS Missing Message
    if (session.intent === COMMUNICATION_INTENTS.SMS_CONTACT && !session.message) {
      session.state = WORKFLOW_STATES.AWAITING_MESSAGE;
      const contactDisplayName = session.selectedContact ? session.selectedContact.displayName : session.contactQuery;
      return {
        handled: true,
        success: true,
        status: WORKFLOW_STATES.AWAITING_MESSAGE,
        requiresUserAction: true,
        contactName: contactDisplayName,
        maskedNumber: session.maskedNumber,
        message: `What message would you like to send to ${contactDisplayName}?`,
      };
    }

    // Transition to execution
    session.state = WORKFLOW_STATES.VALIDATING_REQUEST;
    return this.dispatchToolExecution(session, authResult);
  }

  /**
   * Dispatch resolved communication action through existing Tool Orchestrator.
   *
   * @param {Object} session
   * @param {Object} authResult
   * @returns {Object}
   */
  async dispatchToolExecution(session, authResult) {
    const isCall =
      session.intent === COMMUNICATION_INTENTS.CALL_CONTACT ||
      session.intent === COMMUNICATION_INTENTS.CALL_NUMBER;

    const contactName = session.selectedContact ? session.selectedContact.displayName : null;
    const phoneNumber = session.selectedPhoneNumber;
    const message = session.message;

    // Determine target tool name
    // For Calls: Default to transparent "open_dialer" (LOW risk).
    // For SMS: "open_sms_composer" (LOW risk).
    const toolName = isCall ? 'open_dialer' : 'open_sms_composer';
    const toolArgs = isCall ? { phoneNumber } : { phoneNumber, message };

    const normalizedAuthResult = authResult
      ? {
          authorized: Boolean(
            authResult.authorized ?? authResult.voicePass ?? (authResult.verdict === 'PASS')
          ),
          verdict: authResult.verdict || (authResult.voicePass ? 'PASS' : 'FAIL'),
          device2faPass: Boolean(authResult.device2faPass ?? authResult.device2faConfirmed),
          device2faConfirmed: Boolean(authResult.device2faConfirmed ?? authResult.device2faPass),
        }
      : null;

    // ── 1. Action Gate & Sensitivity Policy Evaluation ──
    const policyDecision = toolOrchestratorService.evaluateToolPolicy(
      { toolName, arguments: toolArgs },
      normalizedAuthResult
    );

    // If sensitive content escalated to CRITICAL and voice/2FA not passed:
    if (!policyDecision.authorized) {
      session.state = WORKFLOW_STATES.AWAITING_AUTHORIZATION;
      return {
        handled: true,
        success: false,
        status: WORKFLOW_STATES.AWAITING_AUTHORIZATION,
        workflowState: WORKFLOW_STATES.AWAITING_AUTHORIZATION,
        riskLevel: policyDecision.riskLevel,
        requiresAdminVoice: policyDecision.requiresAdminVoice,
        requiresDevice2FA: policyDecision.requiresDevice2FA,
        message: policyDecision.message || 'Action authorization required.',
      };
    }

    // ── 2. Mark session executing and generate normalized toolCall ──
    session.state = WORKFLOW_STATES.EXECUTING;
    session.executed = true;

    const callId = `comm_${toolName}_${Date.now()}`;
    const logMaskedNumber = toolRegistryService.maskPhoneNumber(phoneNumber);
    this.logAction(
      isCall ? 'DIALER_DISPATCH' : 'COMPOSER_DISPATCH',
      session.intent,
      contactName,
      logMaskedNumber
    );

    const clientConfirmationMessage = isCall
      ? contactName
        ? `Dialer opened for ${contactName}.`
        : `Dialer opened for ${logMaskedNumber}.`
      : contactName
      ? `SMS composer opened for ${contactName}. Review the message and tap Send.`
      : `SMS composer opened for ${logMaskedNumber}. Review the message and tap Send.`;

    // Clear session to prevent repeated execution
    this.clearSession(session.sessionId);

    return {
      handled: true,
      success: true,
      status: 'REQUIRES_DEVICE_EXECUTION',
      workflowState: WORKFLOW_STATES.EXECUTING,
      requiresClientExecution: true,
      communicationResult: {
        intent: session.intent,
        status: isCall ? 'DIALER_OPENED' : 'COMPOSER_OPENED',
        contactName,
        maskedNumber: logMaskedNumber,
        messageLength: message ? message.length : 0,
        requiresUserAction: true,
      },
      toolCall: {
        callId,
        toolName,
        arguments: toolArgs,
        executionLayer: 'device_native',
        timeout: 5000,
      },
      message: clientConfirmationMessage,
    };
  }

  /**
   * Log privacy-safe communication diagnostics.
   * Full numbers and message text are strictly excluded.
   */
  logAction(action, intent, contact = null, maskedNumber = null) {
    const contactSafe = contact ? ` contact="${contact.slice(0, 20)}"` : '';
    const numberSafe = maskedNumber ? ` number="${maskedNumber}"` : '';
    logger.info(
      `[COMMUNICATION] action=${action} intent=${intent || 'UNKNOWN'}${contactSafe}${numberSafe}`
    );
  }
}

module.exports = {
  CommunicationOrchestratorService,
  communicationOrchestratorService: new CommunicationOrchestratorService(),
  WORKFLOW_STATES,
  COMMUNICATION_INTENTS,
  EMERGENCY_NUMBERS,
};
