/**
 * SHERA AI — Voice Runtime Service (Phase 14A)
 *
 * Central coordinator and state machine for end-to-end voice runtime:
 *   IDLE -> WAKE_DETECTED -> LISTENING -> TRANSCRIBING -> THINKING -> EXECUTING -> SPEAKING -> IDLE
 *
 * Enforces:
 *   - Strict explicit state transitions
 *   - Mutual exclusion across wake-word, microphone recording, and TTS playback
 *   - Timeout handling and cancellation (voice & manual)
 *   - Privacy-safe metadata logging (zero sensitive data, zero API keys, zero audio retention)
 */

const logger = require('../utils/logger');

const VOICE_RUNTIME_STATES = {
  IDLE: 'IDLE',
  WAKE_DETECTED: 'WAKE_DETECTED',
  AUTHENTICATING: 'AUTHENTICATING',
  LISTENING: 'LISTENING',
  TRANSCRIBING: 'TRANSCRIBING',
  THINKING: 'THINKING',
  EXECUTING: 'EXECUTING',
  SPEAKING: 'SPEAKING',
  SUCCESS: 'SUCCESS',
  ERROR: 'ERROR',
  CANCELLED: 'CANCELLED',
};

const VOICE_RUNTIME_ERRORS = {
  WAKE_WORD_ERROR: 'WAKE_WORD_ERROR',
  MIC_PERMISSION_REQUIRED: 'MIC_PERMISSION_REQUIRED',
  MICROPHONE_BUSY: 'MICROPHONE_BUSY',
  NO_SPEECH_DETECTED: 'NO_SPEECH_DETECTED',
  RECORDING_TIMEOUT: 'RECORDING_TIMEOUT',
  STT_FAILED: 'STT_FAILED',
  STT_TIMEOUT: 'STT_TIMEOUT',
  AI_FAILED: 'AI_FAILED',
  TOOL_FAILED: 'TOOL_FAILED',
  ACTION_DENIED: 'ACTION_DENIED',
  TTS_UNAVAILABLE: 'TTS_UNAVAILABLE',
  TTS_FAILED: 'TTS_FAILED',
  RUNTIME_TIMEOUT: 'RUNTIME_TIMEOUT',
  CANCELLED: 'CANCELLED',
};

const ALLOWED_TRANSITIONS = {
  IDLE: ['WAKE_DETECTED', 'LISTENING', 'ERROR'],
  WAKE_DETECTED: ['LISTENING', 'CANCELLED', 'ERROR', 'IDLE'],
  LISTENING: ['TRANSCRIBING', 'CANCELLED', 'ERROR', 'IDLE'],
  TRANSCRIBING: ['THINKING', 'CANCELLED', 'ERROR', 'IDLE'],
  THINKING: ['AUTHENTICATING', 'EXECUTING', 'SPEAKING', 'CANCELLED', 'ERROR', 'IDLE'],
  AUTHENTICATING: ['EXECUTING', 'SPEAKING', 'ERROR', 'CANCELLED', 'IDLE'],
  EXECUTING: ['SPEAKING', 'ERROR', 'CANCELLED', 'IDLE'],
  SPEAKING: ['SUCCESS', 'IDLE', 'CANCELLED', 'ERROR'],
  SUCCESS: ['IDLE'],
  ERROR: ['IDLE'],
  CANCELLED: ['IDLE'],
};

// Multilingual cancellation regexes (EN, HI, MR, GU)
const CANCELLATION_PATTERNS = [
  /^\s*(cancel|stop|never\s*mind|abort|halt|quiet|shut\s*up)\b/i,
  /(रद्द\s*करो|रद्द\s*करा|रोको|बंद\s*करो|रहने\s*दो|थांबा|नको)/,
  /(રદ\s*કરો|રોકો|બંધ\s*કરો|રહેવા\s*દો)/,
];

class VoiceRuntimeService {
  constructor() {
    this.state = VOICE_RUNTIME_STATES.IDLE;
    this.lastErrorCode = null;
    this.lastErrorMessage = null;
    this.isRecording = false;
    this.isSpeaking = false;
    this.wakeWordPaused = false;
    this.sessionContext = null;
    this.stateHistory = [];
  }

  getState() {
    return this.state;
  }

  getErrorCode() {
    return this.lastErrorCode;
  }

  isMicBusy() {
    return this.isRecording;
  }

  isTtsSpeaking() {
    return this.isSpeaking;
  }

  /**
   * Safe transition method enforcing state machine invariants.
   */
  transition(nextState, context = {}) {
    const currentState = this.state;

    if (!VOICE_RUNTIME_STATES[nextState]) {
      const err = new Error(`Invalid target state: "${nextState}".`);
      err.code = 'INVALID_STATE';
      throw err;
    }

    const allowedNext = ALLOWED_TRANSITIONS[currentState] || [];
    if (!allowedNext.includes(nextState)) {
      const err = new Error(
        `Illegal transition from "${currentState}" to "${nextState}". Allowed: [${allowedNext.join(', ')}]`
      );
      err.code = 'INVALID_TRANSITION';
      throw err;
    }

    this.state = nextState;
    this.stateHistory.push({
      from: currentState,
      to: nextState,
      timestamp: Date.now(),
    });

    if (context.errorCode) {
      this.lastErrorCode = context.errorCode;
      this.lastErrorMessage = context.errorMessage || null;
    } else if (nextState === VOICE_RUNTIME_STATES.IDLE) {
      this.lastErrorCode = null;
      this.lastErrorMessage = null;
    }

    this.logPrivacySafeState(currentState, nextState, context);
    return true;
  }

  /**
   * Handle wake-word detection event.
   */
  handleWakeWord(wakeWord = 'Hey Shera', probability = 0.95) {
    if (this.isSpeaking) {
      // Loop protection: suppress wake-word triggers during TTS output
      this.logPrivacySafe('[VOICE] Wake suppressed during TTS playback.');
      return false;
    }

    if (this.state !== VOICE_RUNTIME_STATES.IDLE) {
      // Duplicate wake suppression
      this.logPrivacySafe(`[VOICE] Duplicate wake suppressed. Current state=${this.state}`);
      return false;
    }

    this.transition(VOICE_RUNTIME_STATES.WAKE_DETECTED, { wakeWord, probability });
    return true;
  }

  /**
   * Start listening for speech.
   */
  startListening() {
    if (this.isRecording) {
      const err = new Error('Microphone busy: recording already in progress.');
      err.code = VOICE_RUNTIME_ERRORS.MICROPHONE_BUSY;
      throw err;
    }

    if (this.isSpeaking) {
      const err = new Error('Microphone mutual exclusion: cannot record while TTS is speaking.');
      err.code = VOICE_RUNTIME_ERRORS.MICROPHONE_BUSY;
      throw err;
    }

    if (this.state === VOICE_RUNTIME_STATES.IDLE) {
      this.transition(VOICE_RUNTIME_STATES.LISTENING);
    } else if (this.state === VOICE_RUNTIME_STATES.WAKE_DETECTED) {
      this.transition(VOICE_RUNTIME_STATES.LISTENING);
    } else {
      throw new Error(`Cannot start listening from state "${this.state}"`);
    }

    this.isRecording = true;
    this.wakeWordPaused = true;
    return true;
  }

  /**
   * Stop listening and move to transcription.
   */
  stopListening(hasAudio = true) {
    if (!this.isRecording) {
      return false;
    }

    this.isRecording = false;

    if (!hasAudio) {
      this.transition(VOICE_RUNTIME_STATES.ERROR, {
        errorCode: VOICE_RUNTIME_ERRORS.NO_SPEECH_DETECTED,
        errorMessage: 'No speech detected.',
      });
      return false;
    }

    this.transition(VOICE_RUNTIME_STATES.TRANSCRIBING);
    return true;
  }

  /**
   * Check if transcript indicates cancellation.
   */
  isCancellationPhrase(text) {
    if (!text || typeof text !== 'string') return false;
    const clean = text.trim();
    return CANCELLATION_PATTERNS.some((pattern) => pattern.test(clean));
  }

  /**
   * Process transcription result.
   */
  handleTranscriptionResult(transcriptText) {
    if (!transcriptText || transcriptText.trim().length === 0) {
      this.transition(VOICE_RUNTIME_STATES.ERROR, {
        errorCode: VOICE_RUNTIME_ERRORS.NO_SPEECH_DETECTED,
        errorMessage: 'Empty transcription result.',
      });
      return { cancelled: false, success: false };
    }

    const clean = transcriptText.trim();

    if (this.isCancellationPhrase(clean)) {
      this.cancel('User requested cancellation.');
      return { cancelled: true, success: true };
    }

    this.transition(VOICE_RUNTIME_STATES.THINKING, { transcriptLength: clean.length });
    return { cancelled: false, success: true, transcript: clean };
  }

  /**
   * Transition to EXECUTING or SPEAKING based on AI response.
   */
  handleAiResponse(aiResponse) {
    if (!aiResponse) {
      this.transition(VOICE_RUNTIME_STATES.ERROR, {
        errorCode: VOICE_RUNTIME_ERRORS.AI_FAILED,
        errorMessage: 'Missing AI response.',
      });
      return false;
    }

    if (aiResponse.status === 'AUTHORIZATION_REQUIRED' || aiResponse.status === 'TOOL_REJECTED') {
      this.transition(VOICE_RUNTIME_STATES.ERROR, {
        errorCode: VOICE_RUNTIME_ERRORS.ACTION_DENIED,
        errorMessage: aiResponse.message || 'Action denied by Action Gate policy.',
      });
      return false;
    }

    if (aiResponse.status === 'REQUIRES_DEVICE_EXECUTION' && aiResponse.toolCall) {
      this.transition(VOICE_RUNTIME_STATES.EXECUTING, {
        toolName: aiResponse.toolCall.toolName,
      });
      return true;
    }

    // Pure conversational reply -> go to SPEAKING
    this.transition(VOICE_RUNTIME_STATES.SPEAKING, {
      responseReady: true,
    });
    return true;
  }

  /**
   * Tool execution completed.
   */
  handleToolResult(nativeResult) {
    // After tool execution, transition to SPEAKING with synthesized response
    this.transition(VOICE_RUNTIME_STATES.SPEAKING, {
      toolResultSuccess: !!nativeResult?.success,
    });
    return true;
  }

  /**
   * TTS output started.
   */
  handleTtsStarted() {
    this.isSpeaking = true;
    this.wakeWordPaused = true;
    this.logPrivacySafe('[TTS] status=SPEAKING_STARTED');
  }

  /**
   * TTS output finished.
   */
  handleTtsDone() {
    this.isSpeaking = false;
    this.wakeWordPaused = false;
    this.logPrivacySafe('[TTS] status=SPEAKING_COMPLETED');

    if (this.state === VOICE_RUNTIME_STATES.SPEAKING) {
      this.transition(VOICE_RUNTIME_STATES.SUCCESS);
      this.transition(VOICE_RUNTIME_STATES.IDLE);
    }
  }

  /**
   * Cancel the current voice operation.
   */
  cancel(reason = 'Cancelled by user') {
    this.isRecording = false;
    this.isSpeaking = false;
    this.wakeWordPaused = false;

    if (this.state !== VOICE_RUNTIME_STATES.IDLE && this.state !== VOICE_RUNTIME_STATES.CANCELLED) {
      this.transition(VOICE_RUNTIME_STATES.CANCELLED, { reason });
      this.transition(VOICE_RUNTIME_STATES.IDLE);
    }
  }

  /**
   * Reset runtime to IDLE.
   */
  reset() {
    this.state = VOICE_RUNTIME_STATES.IDLE;
    this.lastErrorCode = null;
    this.lastErrorMessage = null;
    this.isRecording = false;
    this.isSpeaking = false;
    this.wakeWordPaused = false;
    this.sessionContext = null;
    this.stateHistory = [];
  }

  /**
   * Privacy-safe logging utility.
   * Strips all passwords, API keys, tokens, audio data, and full sensitive transcripts.
   */
  sanitizeForLogging(data) {
    if (!data || typeof data !== 'object') return data;
    const sanitized = {};

    for (const [k, v] of Object.entries(data)) {
      const lower = k.toLowerCase();
      if (
        lower.includes('key') ||
        lower.includes('token') ||
        lower.includes('secret') ||
        lower.includes('password') ||
        lower.includes('audio') ||
        lower.includes('base64') ||
        lower.includes('pin') ||
        lower.includes('otp') ||
        lower.includes('cvv')
      ) {
        sanitized[k] = '[REDACTED]';
      } else if (lower.includes('transcript') && typeof v === 'string') {
        sanitized[k] = `[LENGTH_${v.length}]`;
      } else if (typeof v === 'object' && v !== null) {
        sanitized[k] = this.sanitizeForLogging(v);
      } else {
        sanitized[k] = v;
      }
    }
    return sanitized;
  }

  logPrivacySafeState(fromState, toState, context) {
    const cleanContext = this.sanitizeForLogging(context);
    logger.info(`[VOICE_RUNTIME] ${fromState} -> ${toState}`, cleanContext);
  }

  logPrivacySafe(message) {
    logger.info(message);
  }
}

const voiceRuntimeService = new VoiceRuntimeService();

module.exports = {
  VoiceRuntimeService,
  voiceRuntimeService,
  VOICE_RUNTIME_STATES,
  VOICE_RUNTIME_ERRORS,
  ALLOWED_TRANSITIONS,
};
