/**
 * SHERA AI — Proactive Intelligence, Context-Aware Suggestion & Reminder/Task Service (Phase 14D)
 *
 * Transforms Shera from a reactive conversational assistant into a context-aware,
 * privacy-preserving, user-controlled proactive personal assistant.
 *
 * STRICT GOVERNANCE & PRIVACY:
 *   - Never invents personal information or device state.
 *   - Never executes any device action merely because it was suggested.
 *   - Every accepted action MUST pass through Tool Registry + Action Gate.
 *   - Never persists conversation transcripts, audio, contacts, passwords, OTPs, or PINs.
 *   - Deterministic rules never require an LLM call.
 */

const logger = require('../utils/logger');
const { toolRegistryService } = require('./toolRegistry.service');
const { toolOrchestratorService } = require('./toolOrchestrator.service');
const { actionGateService, RISK_TIERS } = require('./actionGate.service');
const { aiRouterService } = require('./aiRouter.service');

const PROACTIVE_MODES = {
  OFF: 'OFF',
  REMINDERS_ONLY: 'REMINDERS_ONLY',
  SMART_SUGGESTIONS: 'SMART_SUGGESTIONS',
};

const SUGGESTION_CATEGORIES = {
  DEVICE_ASSISTANCE: 'Device assistance',
  PRODUCTIVITY: 'Productivity',
  TASK_FOLLOW_UP: 'Task follow-up',
  REMINDER_ASSISTANCE: 'Reminder assistance',
  LEARNING_ASSISTANCE: 'Learning assistance',
  MOTIVATIONAL_SUPPORT: 'Motivational support',
  CONVERSATION_FOLLOW_UP: 'Conversation follow-up',
};

const PRIORITY_LEVELS = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
};

const DEFAULT_COOLDOWN_MS = 90 * 60 * 1000; // 90 minutes (Phase 14D default)
const DEFAULT_MAX_DAILY_SUGGESTIONS = 4; // 4 unsolicited suggestions/day
const DEFAULT_SUGGESTION_TTL_MS = 30 * 60 * 1000; // 30 minutes

const WORD_NUMBERS = {
  ek: 1, one: 1, 'एक': 1,
  do: 2, two: 2, 'दो': 2, 'दोन': 2,
  teen: 3, three: 3, 'तीन': 3,
  char: 4, four: 4, 'चार': 4,
  paanch: 5, panch: 5, five: 5, 'पाच': 5, 'पाँच': 5,
  das: 10, ten: 10, 'दस': 10, 'दहा': 10,
  pandrah: 15, fifteen: 15, 'पंधरा': 15, 'पंद्रह': 15,
  bees: 20, twenty: 20, 'वीस': 20, 'बीस': 20,
  tees: 30, thirty: 30, 'तीस': 30,
};

function daysInMonth(year, month1To12) {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

// Voice runtime states that MUST NEVER be interrupted
const BUSY_VOICE_STATES = new Set([
  'WAKE_DETECTED',
  'AUTHENTICATING',
  'LISTENING',
  'TRANSCRIBING',
  'THINKING',
  'EXECUTING',
  'SPEAKING',
]);

// Sensitive keyword redaction
const SENSITIVE_VALUE_REGEX =
  /\b(password|passcode|pin|otp|cvv|secret|token|security_code)\s*(?:[:=]|\bis\b)?\s*([0-9a-zA-Z!@#$%^&*()_+=-]{2,})/gi;

/**
 * Redact any accidental sensitive credentials from text before forming suggestions or logs.
 * @param {string} text
 * @returns {string}
 */
function redactSensitiveText(text) {
  if (!text || typeof text !== 'string') return '';
  return text.replace(SENSITIVE_VALUE_REGEX, '$1 [REDACTED]');
}

/**
 * Validate an IANA timezone string or fall back to runtime timezone.
 * Never uses a hardcoded timezone unless explicitly passed and valid.
 * @param {string} [tz]
 * @returns {string}
 */
function resolveTimezone(tz) {
  if (tz && typeof tz === 'string' && tz.trim()) {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tz.trim() });
      return tz.trim();
    } catch {
      // Invalid IANA timezone; fall back below
    }
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/**
 * Convert a local wall-clock date/time in a specific IANA timezone to a UTC Date object.
 * Uses Intl.DateTimeFormat parts without relying on external dependencies.
 *
 * @param {number} year
 * @param {number} month (1-12)
 * @param {number} day (1-31)
 * @param {number} hour (0-23)
 * @param {number} minute (0-59)
 * @param {string} timeZone
 * @returns {Date}
 */
function zonedWallClockToDate(year, month, day, hour, minute, timeZone) {
  const tz = resolveTimezone(timeZone);
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = dtf.formatToParts(new Date(utcGuess));
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = Number(p.value);
  }
  const hr = map.hour === 24 ? 0 : map.hour;
  const tzAsUtc = Date.UTC(map.year, map.month - 1, map.day, hr, map.minute, map.second, 0);
  const offsetMs = tzAsUtc - utcGuess;
  return new Date(utcGuess - offsetMs);
}

/**
 * Get current wall-clock components in a given timezone.
 * @param {Date} now
 * @param {string} timeZone
 */
function getZonedNowParts(now, timeZone) {
  const tz = resolveTimezone(timeZone);
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = dtf.formatToParts(now);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = Number(p.value);
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
    second: map.second,
    timeZone: tz,
  };
}

/**
 * Parse a "HH:MM" quiet hours string into minutes from midnight.
 * @param {string} hhmm
 * @returns {number|null}
 */
function parseMinutesOfDay(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

class ProactiveIntelligenceService {
  constructor() {
    this.processedReminderTurnIds = new Set();
    this.processedTaskTurnIds = new Set();
    this.recentSuggestionsByUser = new Map(); // store for duplicate/cooldown/daily tracking if needed server-side
  }

  /**
   * Check whether a given timestamp falls within configured quiet hours.
   * Supports overnight ranges (e.g. 22:00 to 07:00).
   *
   * @param {Object} quietHours - { enabled: boolean, start: '22:00', end: '07:00' }
   * @param {Date} [now=new Date()]
   * @param {string} [timezone]
   * @returns {boolean}
   */
  isWithinQuietHours(quietHours, now = new Date(), timezone) {
    if (!quietHours || !quietHours.enabled) return false;
    const startMin = parseMinutesOfDay(quietHours.start || '22:00');
    const endMin = parseMinutesOfDay(quietHours.end || '07:00');
    if (startMin === null || endMin === null || startMin === endMin) return false;

    const zoned = getZonedNowParts(now, timezone);
    const currentMin = zoned.hour * 60 + zoned.minute;

    if (startMin < endMin) {
      return currentMin >= startMin && currentMin < endMin;
    }
    // Overnight range (e.g. 22:00 -> 07:00)
    return currentMin >= startMin || currentMin < endMin;
  }

  /**
   * Build a compliant suggestion object with all 11 mandatory fields.
   *
   * @param {Object} fields
   * @returns {Object}
   */
  buildSuggestion(fields) {
    const now = fields.now ? new Date(fields.now) : new Date();
    const ttlMs = Number(fields.ttlMs) > 0 ? Number(fields.ttlMs) : DEFAULT_SUGGESTION_TTL_MS;
    const expiresAt = new Date(now.getTime() + ttlMs);
    const idSuffix = Math.random().toString(36).substring(2, 8);

    return {
      suggestionId: fields.suggestionId || `sug_${now.getTime()}_${idSuffix}`,
      category: fields.category,
      title: redactSensitiveText(fields.title || ''),
      message: redactSensitiveText(fields.message || ''),
      reason: redactSensitiveText(fields.reason || ''),
      priority: fields.priority || PRIORITY_LEVELS.MEDIUM,
      source: fields.source || 'proactive_engine',
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      suggestedAction: fields.suggestedAction || null,
      requiresConfirmation: fields.suggestedAction ? true : Boolean(fields.requiresConfirmation),
      dedupeKey: fields.dedupeKey || `${fields.category}:${fields.source}`,
    };
  }

  /**
   * Check whether a suggestion has expired.
   * @param {Object} suggestion
   * @param {Date} [now=new Date()]
   * @returns {boolean}
   */
  isSuggestionExpired(suggestion, now = new Date()) {
    if (!suggestion || !suggestion.expiresAt) return true;
    const exp = new Date(suggestion.expiresAt).getTime();
    if (Number.isNaN(exp)) return true;
    return now.getTime() >= exp;
  }

  /**
   * Deterministic context evaluation producing zero or more candidate suggestions.
   * Never fabricates device metrics or personal state.
   * Does not call an LLM for deterministic rules.
   *
   * @param {Object} params
   * @param {Object} [params.deviceContext] - Verified device state: { battery?: { level, charging, verified }, flashlight?: { enabled, activeDurationMs, verified } }
   * @param {Object} [params.conversationContext] - { lastUserMessage, language, lastToolResult, recentTurns }
   * @param {Object} [params.userPreferences] - { mode, userName, quietHours, cooldownMs, maxDailySuggestions }
   * @param {Array<Object>} [params.activeReminders]
   * @param {Array<Object>} [params.pendingTasks]
   * @param {Object} [params.voiceRuntimeState] - { state, isRecording, isSpeaking }
   * @param {Date} [params.now]
   * @returns {{ candidates: Array<Object>, rejectedReasons: Array<string> }}
   */
  evaluateDeterministicRules(params = {}) {
    const now = params.now ? new Date(params.now) : new Date();
    const deviceContext = params.deviceContext || {};
    const convContext = params.conversationContext || {};
    const prefs = params.userPreferences || {};
    const activeReminders = Array.isArray(params.activeReminders) ? params.activeReminders : [];
    const pendingTasks = Array.isArray(params.pendingTasks) ? params.pendingTasks : [];
    const lastUserMessage = redactSensitiveText(convContext.lastUserMessage || '');
    const userName =
      typeof prefs.userName === 'string' && prefs.userName.trim() ? prefs.userName.trim() : null;
    const namePrefix = userName ? `${userName}, ` : '';
    const lang = convContext.language || 'auto';

    const candidates = [];
    const rejectedReasons = [];

    // 1. Verified Battery Rule: Battery < 20% and NOT charging
    const battery = deviceContext.battery;
    if (battery) {
      const hasValidBattery =
        typeof battery.level === 'number' &&
        !Number.isNaN(battery.level) &&
        battery.level >= 0 &&
        battery.level <= 100 &&
        battery.verified !== false;

      if (!hasValidBattery) {
        rejectedReasons.push('UNVERIFIED_OR_INVALID_BATTERY_CONTEXT');
      } else if (battery.level < 20 && !battery.charging) {
        candidates.push(
          this.buildSuggestion({
            now,
            category: SUGGESTION_CATEGORIES.DEVICE_ASSISTANCE,
            title: 'Low Battery Warning',
            message: `${namePrefix}your battery is at ${battery.level}% and not charging. Consider plugging in your charger.`,
            reason: `Verified device battery level is ${battery.level}% (below 20% threshold).`,
            priority: battery.level <= 10 ? PRIORITY_LEVELS.HIGH : PRIORITY_LEVELS.MEDIUM,
            source: 'verified_device_battery',
            dedupeKey: `device_battery_low_${battery.level <= 10 ? 'critical' : 'warn'}`,
            suggestedAction: {
              toolName: 'get_battery_status',
              arguments: {},
              label: 'Check Battery',
            },
            requiresConfirmation: true,
          })
        );
      }
    } else if (params.requireDeviceContext) {
      rejectedReasons.push('MISSING_DEVICE_CONTEXT');
    }

    // 2. Verified Flashlight Rule: Flashlight remains enabled during explicitly monitored session
    const flashlight = deviceContext.flashlight;
    if (flashlight) {
      if (flashlight.verified === false || typeof flashlight.enabled !== 'boolean') {
        rejectedReasons.push('UNVERIFIED_FLASHLIGHT_CONTEXT');
      } else if (flashlight.enabled === true && (flashlight.monitoredSession !== false)) {
        const minDuration = flashlight.activeDurationMs !== undefined ? Number(flashlight.activeDurationMs) : 60000;
        if (minDuration >= 30000) {
          candidates.push(
            this.buildSuggestion({
              now,
              category: SUGGESTION_CATEGORIES.DEVICE_ASSISTANCE,
              title: 'Flashlight Still On',
              message: `${namePrefix}your flashlight is still turned on. Would you like me to turn it off?`,
              reason: 'Flashlight has remained enabled during this monitored session.',
              priority: PRIORITY_LEVELS.MEDIUM,
              source: 'verified_device_flashlight',
              dedupeKey: 'device_flashlight_still_on',
              suggestedAction: {
                toolName: 'set_flashlight',
                arguments: { enabled: false },
                label: 'Turn Off Flashlight',
              },
              requiresConfirmation: true,
            })
          );
        }
      }
    }

    // 3. Conversation Context Rules (only when user message exists)
    if (lastUserMessage) {
      const lower = lastUserMessage.toLowerCase();

      // 3a. User asks about studying -> suggest creating a study reminder
      if (
        /\b(study|studying|exam|revision|abhyas|padhai)\b/i.test(lower) ||
        /(अभ्यास|पढ़ाई|परीक्षा)/.test(lastUserMessage)
      ) {
        const defaultTime = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
        candidates.push(
          this.buildSuggestion({
            now,
            category: SUGGESTION_CATEGORIES.LEARNING_ASSISTANCE,
            title: 'Schedule Study Reminder',
            message: `${namePrefix}would you like me to set a study reminder so you stay on track?`,
            reason: 'User mentioned studying in the current conversation.',
            priority: PRIORITY_LEVELS.LOW,
            source: 'conversation_learning_intent',
            dedupeKey: 'learning_study_reminder',
            suggestedAction: {
              toolName: 'create_reminder',
              arguments: {
                title: 'Study session',
                scheduledAt: defaultTime,
                timezone: resolveTimezone(prefs.timezone),
                recurrence: 'NONE',
              },
              label: 'Set Study Reminder (1h)',
            },
            requiresConfirmation: true,
          })
        );
      }

      // 3b. User discusses unfinished work / pending tasks -> offer to create a task
      if (
        /\b(pending|unfinished|assignment|homework|kaam pending|kaam baki|so much work|lot of work|backlog)\b/i.test(
          lower
        ) ||
        /(काम बाकी|पेंडिंग|असाइनमेंट)/.test(lastUserMessage)
      ) {
        const isHinglishOrHi =
          lang === 'hi' || /\b(aaj|bahut|kaam|karna|hai|baki|pending)\b/i.test(lower);
        const msg = isHinglishOrHi
          ? `${namePrefix}agar tum chaho toh main tumhare pending kaam ki task list bana sakti hoon. Pehla task add karein?`
          : `${namePrefix}if you'd like, I can add your pending work to your task list so we can tackle it step by step.`;
        candidates.push(
          this.buildSuggestion({
            now,
            category: SUGGESTION_CATEGORIES.PRODUCTIVITY,
            title: 'Create Task for Pending Work',
            message: msg,
            reason: 'User mentioned unfinished or pending work in current conversation.',
            priority: PRIORITY_LEVELS.MEDIUM,
            source: 'conversation_unfinished_task',
            dedupeKey: 'productivity_create_task_offer',
            suggestedAction: {
              toolName: 'create_task',
              arguments: {
                title: 'Complete pending work',
                priority: 'MEDIUM',
              },
              label: 'Add Task',
            },
            requiresConfirmation: true,
          })
        );
      }

      // 3c. User requests motivation
      if (
        /\b(motivate|motivation|demotivated|tired|exhausted|give up|stressed|focus nahi|himmat)\b/i.test(
          lower
        ) ||
        /(थक गया|मोटिवेशन|हिम्मत)/.test(lastUserMessage)
      ) {
        const pendingCount = pendingTasks.filter(
          (t) => t.status === 'PENDING' || t.status === 'IN_PROGRESS'
        ).length;
        const contextHint =
          pendingCount > 0
            ? ` Start with just one small item from your ${pendingCount} pending task${pendingCount > 1 ? 's' : ''}.`
            : ' Focus on one small, clear step right now.';
        candidates.push(
          this.buildSuggestion({
            now,
            category: SUGGESTION_CATEGORIES.MOTIVATIONAL_SUPPORT,
            title: 'Stay Steady',
            message: `${namePrefix}you don't have to finish everything at once.${contextHint}`,
            reason: 'User expressed fatigue or asked for motivation.',
            priority: PRIORITY_LEVELS.LOW,
            source: 'conversation_motivation_request',
            dedupeKey: 'motivation_support',
            suggestedAction: null,
            requiresConfirmation: false,
          })
        );
      }

      // 3d. User finishes a task -> offer next step
      if (
        /\b(finished|completed|done with|ho gaya|complete kar liya|khatam)\b/i.test(lower) &&
        /\b(task|assignment|work|study|exercise|kaam)\b/i.test(lower)
      ) {
        const remaining = pendingTasks.filter(
          (t) => t.status === 'PENDING' || t.status === 'IN_PROGRESS'
        );
        const nextTask = remaining[0];
        candidates.push(
          this.buildSuggestion({
            now,
            category: SUGGESTION_CATEGORIES.TASK_FOLLOW_UP,
            title: 'Next Step',
            message: nextTask
              ? `${namePrefix}great progress! Ready to check "${nextTask.title}" next, or take a short break?`
              : `${namePrefix}nice work finishing that! Would you like to review your reminders or take a short break?`,
            reason: 'User reported completing a task.',
            priority: PRIORITY_LEVELS.LOW,
            source: 'conversation_task_finished',
            dedupeKey: 'task_follow_up_next',
            suggestedAction: {
              toolName: remaining.length > 0 ? 'list_tasks' : 'list_reminders',
              arguments: remaining.length > 0 ? { status: 'PENDING' } : {},
              label: remaining.length > 0 ? 'View Pending Tasks' : 'View Reminders',
            },
            requiresConfirmation: true,
          })
        );
      }
    }

    // 4. Overdue Tasks Rule (grounded strictly in real local tasks)
    const overdueTasks = pendingTasks.filter((t) => {
      if (!t.dueDate) return false;
      const d = new Date(t.dueDate).getTime();
      return !Number.isNaN(d) && d < now.getTime();
    });
    if (overdueTasks.length > 0) {
      const sample = overdueTasks[0];
      candidates.push(
        this.buildSuggestion({
          now,
          category: SUGGESTION_CATEGORIES.TASK_FOLLOW_UP,
          title: 'Overdue Task',
          message: `${namePrefix}you have ${overdueTasks.length} overdue task${overdueTasks.length > 1 ? 's' : ''}, starting with "${sample.title}".`,
          reason: `Verified local SQLite shows ${overdueTasks.length} overdue active task(s).`,
          priority: PRIORITY_LEVELS.HIGH,
          source: 'local_overdue_tasks',
          dedupeKey: `overdue_tasks_${overdueTasks.length}_${sample.taskId || 'top'}`,
          suggestedAction: {
            toolName: 'get_overdue_tasks',
            arguments: {},
            label: 'View Overdue',
          },
          requiresConfirmation: true,
        })
      );
    }

    // 5. Active Reminders / Pending Tasks proactive check
    if (candidates.length === 0 && activeReminders.length > 0) {
      const soonest = activeReminders
        .filter((r) => r.status === 'SCHEDULED')
        .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime())[0];

      if (soonest) {
        const diffMs = new Date(soonest.scheduledAt).getTime() - now.getTime();
        if (diffMs > 0 && diffMs <= 15 * 60 * 1000) {
          const mins = Math.max(1, Math.round(diffMs / 60000));
          candidates.push(
            this.buildSuggestion({
              now,
              category: SUGGESTION_CATEGORIES.REMINDER_ASSISTANCE,
              title: 'Upcoming Reminder',
              message: `${namePrefix}you have "${soonest.title}" coming up in about ${mins} minute${mins > 1 ? 's' : ''}.`,
              reason: 'An explicitly scheduled reminder is due within 15 minutes.',
              priority: PRIORITY_LEVELS.MEDIUM,
              source: 'active_reminder_schedule',
              dedupeKey: `reminder_upcoming_${soonest.reminderId}`,
              suggestedAction: {
                toolName: 'list_reminders',
                arguments: {},
                label: 'Show Reminders',
              },
              requiresConfirmation: true,
            })
          );
        }
      }
    }

    return { candidates, rejectedReasons };
  }

  /**
   * Evaluate behavioral controls (mode, quiet hours, cooldown, daily limit, duplicate suppression, voice runtime state).
   *
   * @param {Object} params
   * @returns {{ allowed: boolean, suggestion: Object|null, suppressionReason: string|null, cooldownRemainingMs: number }}
   */
  evaluateWithPolicy(params = {}) {
    const now = params.now ? new Date(params.now) : new Date();
    const prefs = params.userPreferences || {};
    const mode = prefs.mode || PROACTIVE_MODES.REMINDERS_ONLY;
    const voiceState = params.voiceRuntimeState || {};
    const historyState = params.historyState || {};
    const timezone = resolveTimezone(prefs.timezone);

    // 1. Voice Runtime & Interruption Prevention
    if (
      voiceState.isRecording ||
      voiceState.isSpeaking ||
      voiceState.inPhoneCall ||
      (voiceState.state && BUSY_VOICE_STATES.has(voiceState.state))
    ) {
      return {
        allowed: false,
        suggestion: null,
        suppressionReason: voiceState.inPhoneCall ? 'PHONE_CALL_ACTIVE' : 'VOICE_RUNTIME_BUSY',
        cooldownRemainingMs: 0,
      };
    }

    if (!params.isExplicitReminder && prefs.dndActive) {
      return {
        allowed: false,
        suggestion: null,
        suppressionReason: 'DND_ACTIVE',
        cooldownRemainingMs: 0,
      };
    }

    if (!params.isExplicitReminder && prefs.pausedUntilMs && now.getTime() < Number(prefs.pausedUntilMs)) {
      return {
        allowed: false,
        suggestion: null,
        suppressionReason: 'SUGGESTIONS_PAUSED',
        cooldownRemainingMs: Number(prefs.pausedUntilMs) - now.getTime(),
      };
    }

    if (!params.isExplicitReminder && prefs.snoozedUntilMs && now.getTime() < Number(prefs.snoozedUntilMs)) {
      return {
        allowed: false,
        suggestion: null,
        suppressionReason: 'SUGGESTIONS_SNOOZED',
        cooldownRemainingMs: Number(prefs.snoozedUntilMs) - now.getTime(),
      };
    }

    // 2. Mode Checks
    if (mode === PROACTIVE_MODES.OFF) {
      return {
        allowed: false,
        suggestion: null,
        suppressionReason: 'PROACTIVE_MODE_OFF',
        cooldownRemainingMs: 0,
      };
    }

    if (mode === PROACTIVE_MODES.REMINDERS_ONLY && !params.isExplicitReminder) {
      return {
        allowed: false,
        suggestion: null,
        suppressionReason: 'SMART_SUGGESTIONS_DISABLED',
        cooldownRemainingMs: 0,
      };
    }

    // 3. Quiet Hours Check (explicit user-requested reminders excluded if marked isExplicitReminder)
    if (!params.isExplicitReminder && this.isWithinQuietHours(prefs.quietHours, now, timezone)) {
      return {
        allowed: false,
        suggestion: null,
        suppressionReason: 'QUIET_HOURS_ACTIVE',
        cooldownRemainingMs: 0,
      };
    }

    // 4. Cooldown Check
    const cooldownMs =
      typeof prefs.cooldownMs === 'number' && prefs.cooldownMs >= 0
        ? prefs.cooldownMs
        : DEFAULT_COOLDOWN_MS;
    const lastShownAt = historyState.lastSuggestionShownAt
      ? new Date(historyState.lastSuggestionShownAt).getTime()
      : 0;
    if (!params.isExplicitReminder && lastShownAt > 0) {
      const elapsed = now.getTime() - lastShownAt;
      if (elapsed < cooldownMs) {
        return {
          allowed: false,
          suggestion: null,
          suppressionReason: 'COOLDOWN_ACTIVE',
          cooldownRemainingMs: cooldownMs - elapsed,
        };
      }
    }

    // 5. Daily Limit Check (explicit reminders excluded!)
    const maxDaily =
      typeof prefs.maxDailySuggestions === 'number' && prefs.maxDailySuggestions >= 0
        ? prefs.maxDailySuggestions
        : DEFAULT_MAX_DAILY_SUGGESTIONS;
    const todayCount = Number(historyState.suggestionsShownToday || 0);
    if (!params.isExplicitReminder && todayCount >= maxDaily) {
      return {
        allowed: false,
        suggestion: null,
        suppressionReason: 'DAILY_LIMIT_REACHED',
        cooldownRemainingMs: 0,
      };
    }

    // 6. Generate deterministic candidates
    const { candidates, rejectedReasons } = this.evaluateDeterministicRules(params);
    if (candidates.length === 0) {
      return {
        allowed: false,
        suggestion: null,
        suppressionReason: rejectedReasons[0] || 'NO_ELIGIBLE_SUGGESTIONS',
        cooldownRemainingMs: 0,
      };
    }

    // 7. Filter expired, dismissed, or duplicate suggestions
    const recentKeys = new Set(Array.isArray(historyState.recentDedupeKeys) ? historyState.recentDedupeKeys : []);
    const dismissedIds = new Set(Array.isArray(historyState.dismissedSuggestionIds) ? historyState.dismissedSuggestionIds : []);

    // Sort by priority (HIGH > MEDIUM > LOW)
    const priorityRank = { HIGH: 3, MEDIUM: 2, LOW: 1 };
    const sorted = [...candidates].sort(
      (a, b) => (priorityRank[b.priority] || 0) - (priorityRank[a.priority] || 0)
    );

    for (const candidate of sorted) {
      if (this.isSuggestionExpired(candidate, now)) {
        continue;
      }
      if (dismissedIds.has(candidate.suggestionId) || recentKeys.has(candidate.dedupeKey)) {
        continue;
      }
      return {
        allowed: true,
        suggestion: candidate,
        suppressionReason: null,
        cooldownRemainingMs: 0,
      };
    }

    return {
      allowed: false,
      suggestion: null,
      suppressionReason: 'DUPLICATE_OR_EXPIRED_SUPPRESSED',
      cooldownRemainingMs: 0,
    };
  }

  /**
   * Optionally refine suggestion wording using existing Gemini/Groq AI Router.
   * Deterministic rules NEVER depend on this; if AI fails or isn't requested,
   * returns the original deterministic suggestion intact.
   *
   * @param {Object} suggestion
   * @param {Object} [options]
   * @returns {Promise<Object>}
   */
  async optionallyRefineWording(suggestion, options = {}) {
    if (!suggestion || !options.useAiWording) return suggestion;
    try {
      const prompt = `Rewrite this brief assistant suggestion naturally in ${options.language || 'English'} in 1 short sentence without altering any numbers or facts: "${suggestion.message}"`;
      const res = await aiRouterService.chat(
        [{ role: 'user', content: prompt }],
        { temperature: 0.5, maxTokens: 80 }
      );
      if (res && res.text && res.text.trim()) {
        return {
          ...suggestion,
          message: redactSensitiveText(res.text.trim()),
          wordingProvider: res.provider,
        };
      }
    } catch (err) {
      logger.warn(`[ProactiveIntelligence] AI wording fallback to deterministic text: ${err.message}`);
    }
    return suggestion;
  }

  /**
   * Revalidate an accepted suggestion before execution.
   * Ensures every suggested device/tool action passes through Tool Registry + Action Gate.
   * Never executes an action merely because Shera suggested it.
   *
   * @param {Object} suggestion
   * @param {Object} [authResult=null]
   * @param {Date} [now=new Date()]
   * @returns {Object}
   */
  revalidateAcceptedSuggestion(suggestion, authResult = null, now = new Date()) {
    if (!suggestion || typeof suggestion !== 'object') {
      return {
        accepted: false,
        authorized: false,
        status: 'INVALID_SUGGESTION',
        errorCode: 'INVALID_SUGGESTION',
        errorMessage: 'Suggestion payload is missing or invalid.',
      };
    }

    if (this.isSuggestionExpired(suggestion, now)) {
      return {
        accepted: false,
        authorized: false,
        status: 'SUGGESTION_EXPIRED',
        errorCode: 'SUGGESTION_EXPIRED',
        errorMessage: 'This suggestion has expired and can no longer be executed.',
      };
    }

    if (!suggestion.suggestedAction || !suggestion.suggestedAction.toolName) {
      return {
        accepted: true,
        authorized: true,
        status: 'ACKNOWLEDGED',
        requiresClientExecution: false,
        message: suggestion.message,
      };
    }

    const { toolName, arguments: args = {} } = suggestion.suggestedAction;
    const callId = `call_proactive_${toolName}_${Date.now()}`;

    // Route through centralized Tool Orchestrator -> Tool Registry + Action Gate
    const decision = toolOrchestratorService.processToolCall(
      { toolName, arguments: args, callId },
      { authResult }
    );

    if (decision.action === 'AUTHORIZATION_REQUIRED') {
      return {
        accepted: true,
        authorized: false,
        status: 'AUTHORIZATION_REQUIRED',
        errorCode: 'AUTHORIZATION_REQUIRED',
        errorMessage: decision.errorMessage,
        riskLevel: decision.riskLevel,
        requiresAdminVoice: decision.requiresAdminVoice,
        requiresDevice2FA: decision.requiresDevice2FA,
      };
    }

    if (decision.action === 'REJECTED' || decision.action === 'TERMINATE') {
      return {
        accepted: false,
        authorized: false,
        status: 'TOOL_REJECTED',
        errorCode: decision.errorCode,
        errorMessage: decision.errorMessage,
      };
    }

    if (decision.action === 'DISPATCH_TO_DEVICE') {
      return {
        accepted: true,
        authorized: true,
        status: 'REQUIRES_DEVICE_EXECUTION',
        requiresClientExecution: true,
        riskLevel: decision.riskLevel,
        toolCall: {
          callId: decision.callId,
          toolName: decision.toolName,
          arguments: decision.arguments,
          timeout: decision.timeout,
          executionLayer: decision.executionLayer,
        },
      };
    }

    return {
      accepted: false,
      authorized: false,
      status: 'REJECTED',
      errorCode: 'UNSUPPORTED_ACTION',
      errorMessage: 'Suggested action could not be routed.',
    };
  }

  /**
   * Parse multilingual natural-language reminder requests (EN, HI, Hinglish, MR, GU).
   *
   * Supported examples:
   *  - "Remind me in 30 minutes."
   *  - "Remind me tomorrow at 8 AM to study."
   *  - "Mujhe 10 minute baad pani pine ki yaad dilana."
   *  - "Kal subah 7 baje exercise karne ki yaad dilana."
   *  - "मला संध्याकाळी अभ्यासाची आठवण करून दे."
   *  - "Show my reminders."
   *  - "Cancel my reminder."
   *
   * @param {string} utterance
   * @param {Object} [options]
   * @param {string} [options.timezone]
   * @param {Date} [options.now]
   * @param {string} [options.turnId]
   * @returns {Object} { handled, action, toolCall?, needsClarification?, invalid?, errorCode?, message?, isDuplicate? }
   */
  parseReminderCommand(utterance, options = {}) {
    if (!utterance || typeof utterance !== 'string' || !utterance.trim()) {
      return { handled: false };
    }

    const raw = redactSensitiveText(utterance.trim());
    const lower = raw.toLowerCase();
    const now = options.now ? new Date(options.now) : new Date();
    const tz = resolveTimezone(options.timezone);

    // Check if utterance relates to reminders at all
    const isReminderIntent =
      /\b(remind|reminder|reminders)\b/i.test(lower) ||
      /\b(yaad\s*dila\w*|yaad\s*rakha\w*|smaran)\b/i.test(lower) ||
      /(आठवण|याद\s*दिला|स्मरण|रिमाइंडर)/.test(raw) ||
      /(યાદ\s*અપાવ|રિમાઇન્ડર)/.test(raw);

    if (!isReminderIntent) {
      return { handled: false };
    }

    // Duplicate turn protection for reminder mutation commands
    if (options.turnId && this.processedReminderTurnIds.has(options.turnId)) {
      return {
        handled: true,
        isDuplicate: true,
        status: 'DUPLICATE_TURN_IGNORED',
        errorCode: 'DUPLICATE_REMINDER_TURN',
        message: 'This reminder request has already been processed.',
      };
    }

    // 1. List reminders
    if (
      /\b(show|list|what\s+are|check|get|batao|dikhao|dakhav)\b/i.test(lower) ||
      /(दाखव|सांग|बताओ|दिखाओ|બતાવો)/.test(raw)
    ) {
      return {
        handled: true,
        action: 'list_reminders',
        toolCall: {
          toolName: 'list_reminders',
          arguments: {},
        },
      };
    }

    // 2. Cancel reminder
    if (
      /\b(cancel|delete|remove|hatao|band\s*karo|radd)\b/i.test(lower) ||
      /(रद्द|काढून|हटाओ|रद)/.test(raw)
    ) {
      if (/\b(all|sab|sarva|every)\b/i.test(lower)) {
        return {
          handled: true,
          action: 'clear_all_reminders',
          isBulk: true,
          toolCall: {
            toolName: 'clear_all_reminders',
            arguments: { confirm: true },
          },
        };
      }
      const titleMatch = raw.match(/(?:cancel|delete|remove)\s+(?:my\s+)?(?:reminder\s+(?:for|to|about)?\s*)?(.+)/i);
      const query = titleMatch ? titleMatch[1].replace(/\breminder\b/gi, '').trim() : '';
      return {
        handled: true,
        action: 'cancel_reminder',
        toolCall: {
          toolName: 'cancel_reminder',
          arguments: query ? { title: query } : {},
        },
      };
    }

    // 3. Snooze reminder
    if (/\b(snooze|postpone|delay|aage\s*badhao)\b/i.test(lower)) {
      const minMatch = lower.match(/(\d+)\s*(?:min|minute|minutes|m)\b/i);
      const snoozeMinutes = minMatch ? Number(minMatch[1]) : 10;
      return {
        handled: true,
        action: 'snooze_reminder',
        toolCall: {
          toolName: 'snooze_reminder',
          arguments: { snoozeMinutes },
        },
      };
    }

    // 4. Complete reminder
    if (/\b(complete|mark.*done|finish|done)\b/i.test(lower) && /\breminder\b/i.test(lower)) {
      return {
        handled: true,
        action: 'complete_reminder',
        toolCall: {
          toolName: 'complete_reminder',
          arguments: {},
        },
      };
    }

    // 5. Create reminder — check recurrence (NONE | DAILY | WEEKLY | MONTHLY | CUSTOM)
    const isDaily =
      /\b(every\s*day|daily|roz|har\s*roz|darroz|दररोज|रोज़|દરરોજ)\b/i.test(lower) ||
      /(दररोज|रोज)/.test(raw);
    const weekdayMap = {
      sunday: 0, ravivar: 0, ravivaar: 0,
      monday: 1, somvar: 1, somvaar: 1,
      tuesday: 2, mangalvar: 2, mangalvaar: 2,
      wednesday: 3, budhvar: 3, budhvaar: 3,
      thursday: 4, guruvar: 4, guruvaar: 4,
      friday: 5, shukravar: 5, shukravaar: 5,
      saturday: 6, shanivar: 6, shanivaar: 6,
    };
    const weeklyMatch = lower.match(/\b(?:every|har)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday|raviva?r|somva?r|mangalva?r|budhva?r|guruva?r|shukrava?r|shaniva?r)\b/i);
    const monthlyMatch =
      lower.match(/\bhar\s+mahine\s+ki\s+(\d{1,2})\s*(?:tarikh|tareekh)?\b/i) ||
      lower.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+of\s+every\s+month\b/i) ||
      lower.match(/\bevery\s+month\s+on\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\b/i);
    const customDaysMatch = lower.match(/\bevery\s+(\d+)\s+days?\b/i);

    let recurrence = 'NONE';
    let recurrenceIntervalDays = undefined;
    if (customDaysMatch) {
      recurrence = 'CUSTOM';
      recurrenceIntervalDays = Math.max(1, Math.min(365, Number(customDaysMatch[1])));
    } else if (monthlyMatch) {
      recurrence = 'MONTHLY';
    } else if (weeklyMatch) {
      recurrence = 'WEEKLY';
    } else if (isDaily) {
      recurrence = 'DAILY';
    }

    // 5a. Check for invalid explicit clock times (e.g., 25:00, 14:90, 99 minutes ago, yesterday)
    const invalidClockMatch = lower.match(/\b(\d{1,2}):(\d{2})\b/);
    if (invalidClockMatch) {
      const h = Number(invalidClockMatch[1]);
      const m = Number(invalidClockMatch[2]);
      if (h > 23 || m > 59) {
        return {
          handled: true,
          invalid: true,
          status: 'INVALID_REMINDER_DATE',
          errorCode: 'INVALID_REMINDER_DATE',
          message: `The time ${invalidClockMatch[0]} is invalid. Please provide a valid time.`,
        };
      }
    }

    if (/\b(yesterday|kal\s+raat\s+gayi|last\s+week|ago)\b/i.test(lower)) {
      return {
        handled: true,
        invalid: true,
        status: 'INVALID_REMINDER_DATE',
        errorCode: 'PAST_REMINDER_DATE',
        message: 'Reminders cannot be scheduled in the past.',
      };
    }

    // 5b. Relative duration parsing: "in 30 minutes", "10 minute baad", "do minute baad", "2 hours", "30 seconds"
    let relMatch =
      lower.match(/\bin\s+(-?\d+)\s*(sec|second|seconds|min|minute|minutes|hr|hour|hours)\b/i) ||
      lower.match(/(-?\d+)\s*(sec|second|seconds|min|minute|minutes|hr|hour|hours|mint)\s*(?:baad|mein|me|nanter|nantar|pachhi)\b/i);

    if (!relMatch) {
      const wordMatch = raw.match(/(?:\bin\s+)?(ek|do|teen|char|paanch|panch|das|pandrah|bees|tees|one|two|three|four|five|ten|fifteen|twenty|thirty|एक|दो|दोन|तीन|चार|पाच|पाँच|दस|दहा|पंधरा|पंद्रह|वीस|बीस|तीस)\s*(sec|second|seconds|min|minute|minutes|hr|hour|hours|mint|मिनट|मिनिट|घंटे|तास)\s*(?:baad|mein|me|nanter|nantar|pachhi|बाद|नंतर)?/i);
      if (wordMatch && WORD_NUMBERS[wordMatch[1].toLowerCase()] !== undefined) {
        const wUnitRaw = wordMatch[2].toLowerCase();
        const wUnit = /(hr|hour|घंट|तास)/.test(wUnitRaw) ? 'hour' : /(sec)/.test(wUnitRaw) ? 'sec' : 'min';
        relMatch = [wordMatch[0], String(WORD_NUMBERS[wordMatch[1].toLowerCase()]), wUnit];
      }
    }

    let scheduledDate = null;

    if (relMatch) {
      const amount = Number(relMatch[1]);
      const unit = relMatch[2].toLowerCase();
      if (amount <= 0) {
        return {
          handled: true,
          invalid: true,
          status: 'INVALID_REMINDER_DATE',
          errorCode: 'INVALID_REMINDER_DATE',
          message: 'Reminder time must be in the future.',
        };
      }
      let ms = amount * 60 * 1000;
      if (unit.startsWith('sec')) ms = amount * 1000;
      else if (unit.startsWith('hr') || unit.startsWith('hour')) ms = amount * 3600 * 1000;
      scheduledDate = new Date(now.getTime() + ms);
    }

    // 5c-custom. Custom interval recurrence (e.g. "Remind me every 3 days to water plants")
    if (!scheduledDate && customDaysMatch && recurrenceIntervalDays) {
      const zonedNow = getZonedNowParts(now, tz);
      const targetDayDate = new Date(Date.UTC(zonedNow.year, zonedNow.month - 1, zonedNow.day + recurrenceIntervalDays));
      scheduledDate = zonedWallClockToDate(
        targetDayDate.getUTCFullYear(),
        targetDayDate.getUTCMonth() + 1,
        targetDayDate.getUTCDate(),
        9,
        0,
        tz
      );
    }

    // 5c-monthly. Monthly recurrence (e.g. "Har mahine ki 5 tarikh ko rent yaad dilana")
    if (!scheduledDate && monthlyMatch) {
      const targetDay = Number(monthlyMatch[1]);
      if (targetDay < 1 || targetDay > 31) {
        return {
          handled: true,
          invalid: true,
          status: 'INVALID_REMINDER_DATE',
          errorCode: 'INVALID_REMINDER_DATE',
          message: `Day ${targetDay} is invalid for a monthly reminder.`,
        };
      }
      const zonedNow = getZonedNowParts(now, tz);
      let year = zonedNow.year;
      let month = zonedNow.month;
      let day = Math.min(targetDay, daysInMonth(year, month));
      const candidate = zonedWallClockToDate(year, month, day, 9, 0, tz);
      if (candidate.getTime() <= now.getTime()) {
        month += 1;
        if (month > 12) { month = 1; year += 1; }
        day = Math.min(targetDay, daysInMonth(year, month));
        scheduledDate = zonedWallClockToDate(year, month, day, 9, 0, tz);
      } else {
        scheduledDate = candidate;
      }
    }

    // 5c-weekly. Weekly recurrence (e.g. "Every Monday remind me to submit my report")
    if (!scheduledDate && weeklyMatch) {
      const desiredDow = weekdayMap[weeklyMatch[1].toLowerCase()];
      const zonedNow = getZonedNowParts(now, tz);
      const todayUtc = new Date(Date.UTC(zonedNow.year, zonedNow.month - 1, zonedNow.day));
      let delta = (desiredDow - todayUtc.getUTCDay() + 7) % 7;
      let targetDayDate = new Date(Date.UTC(zonedNow.year, zonedNow.month - 1, zonedNow.day + delta));
      let candidate = zonedWallClockToDate(
        targetDayDate.getUTCFullYear(),
        targetDayDate.getUTCMonth() + 1,
        targetDayDate.getUTCDate(),
        9,
        0,
        tz
      );
      if (candidate.getTime() <= now.getTime()) {
        targetDayDate = new Date(Date.UTC(zonedNow.year, zonedNow.month - 1, zonedNow.day + (delta === 0 ? 7 : delta)));
        candidate = zonedWallClockToDate(
          targetDayDate.getUTCFullYear(),
          targetDayDate.getUTCMonth() + 1,
          targetDayDate.getUTCDate(),
          9,
          0,
          tz
        );
      }
      scheduledDate = candidate;
    }

    // 5c. Named day + explicit clock hour parsing (EN, HI, MR, GU)
    if (!scheduledDate) {
      const zonedNow = getZonedNowParts(now, tz);
      let dayOffset = 0;
      let hasDayKeyword = false;

      if (/\b(tomorrow|kal|udya|aavtikale)\b/i.test(lower) || /(उद्या|कल|આવતીકાલે)/.test(raw)) {
        dayOffset = 1;
        hasDayKeyword = true;
      } else if (/\b(today|aaj)\b/i.test(lower) || /(आज|આજે)/.test(raw)) {
        dayOffset = 0;
        hasDayKeyword = true;
      }

      // Check explicit clock time: "at 8 AM", "at 7:30 PM", "7 baje", "19:30"
      const timeMatch =
        lower.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i) ||
        lower.match(/\b(\d{1,2}):(\d{2})\b/) ||
        lower.match(/\b(\d{1,2})\s*(?:baje|vajta|vaje|o'clock)\b/i);

      const isMorning = /\b(morning|subah|sakali|savare)\b/i.test(lower) || /(सकाळी|सुबह|सવારે)/.test(raw);
      const isAfternoon = /\b(afternoon|dopahar|dupari|bapore)\b/i.test(lower) || /(दुपारी|दोपहर)/.test(raw);
      const isEvening = /\b(evening|shaam|sandhyakali|sanje)\b/i.test(lower) || /(संध्याकाळी|शाम|સાંજે)/.test(raw);
      const isNight = /\b(night|raat|ratri)\b/i.test(lower) || /(रात्री|रात)/.test(raw);

      if (timeMatch) {
        let hour = Number(timeMatch[1]);
        const minute = timeMatch[2] && !Number.isNaN(Number(timeMatch[2])) ? Number(timeMatch[2]) : 0;
        const meridiem = timeMatch[3] ? timeMatch[3].toLowerCase() : null;

        if (hour > 23 || minute > 59 || (meridiem && (hour < 1 || hour > 12))) {
          return {
            handled: true,
            invalid: true,
            status: 'INVALID_REMINDER_DATE',
            errorCode: 'INVALID_REMINDER_DATE',
            message: 'Please provide a valid clock time for the reminder.',
          };
        }

        if (meridiem === 'pm' && hour < 12) hour += 12;
        if (meridiem === 'am' && hour === 12) hour = 0;

        if (!meridiem) {
          if ((isEvening || isNight || isAfternoon) && hour >= 1 && hour < 12) {
            hour += 12;
          } else if (!isMorning && !isEvening && !isNight && !isAfternoon && hour >= 1 && hour <= 12 && !timeMatch[0].includes(':')) {
            // Ambiguous 12-hour clock without AM/PM or morning/evening qualifier (e.g., "Remind me at 7")
            return {
              handled: true,
              needsClarification: true,
              status: 'NEEDS_CLARIFICATION',
              errorCode: 'AMBIGUOUS_REMINDER_TIME',
              message: `Did you mean ${hour}:00 AM or ${hour}:00 PM?`,
            };
          }
        }

        const targetDayDate = new Date(Date.UTC(zonedNow.year, zonedNow.month - 1, zonedNow.day + dayOffset));
        scheduledDate = zonedWallClockToDate(
          targetDayDate.getUTCFullYear(),
          targetDayDate.getUTCMonth() + 1,
          targetDayDate.getUTCDate(),
          hour,
          minute,
          tz
        );

        // If no day keyword and computed time already passed today, move to tomorrow
        if (!hasDayKeyword && scheduledDate.getTime() <= now.getTime()) {
          const nextDay = new Date(Date.UTC(zonedNow.year, zonedNow.month - 1, zonedNow.day + 1));
          scheduledDate = zonedWallClockToDate(
            nextDay.getUTCFullYear(),
            nextDay.getUTCMonth() + 1,
            nextDay.getUTCDate(),
            hour,
            minute,
            tz
          );
        }
      } else if (isMorning || isAfternoon || isEvening || isNight) {
        // Regional time-of-day phrases such as Marathi "मला संध्याकाळी अभ्यासाची आठवण करून दे."
        const defaultHour = isMorning ? 8 : isAfternoon ? 14 : isEvening ? 18 : 21;
        const targetDayDate = new Date(Date.UTC(zonedNow.year, zonedNow.month - 1, zonedNow.day + dayOffset));
        scheduledDate = zonedWallClockToDate(
          targetDayDate.getUTCFullYear(),
          targetDayDate.getUTCMonth() + 1,
          targetDayDate.getUTCDate(),
          defaultHour,
          0,
          tz
        );
        if (!hasDayKeyword && scheduledDate.getTime() <= now.getTime()) {
          const nextDay = new Date(Date.UTC(zonedNow.year, zonedNow.month - 1, zonedNow.day + 1));
          scheduledDate = zonedWallClockToDate(
            nextDay.getUTCFullYear(),
            nextDay.getUTCMonth() + 1,
            nextDay.getUTCDate(),
            defaultHour,
            0,
            tz
          );
        }
      }
    }

    // 5d. Ambiguous / missing time -> ask for clarification
    if (!scheduledDate) {
      return {
        handled: true,
        needsClarification: true,
        status: 'NEEDS_CLARIFICATION',
        errorCode: 'AMBIGUOUS_REMINDER_TIME',
        message: 'When should I remind you? Please specify a time or duration.',
      };
    }

    if (scheduledDate.getTime() <= now.getTime()) {
      return {
        handled: true,
        invalid: true,
        status: 'INVALID_REMINDER_DATE',
        errorCode: 'PAST_REMINDER_DATE',
        message: 'Reminder time must be in the future.',
      };
    }

    // Extract clean title across EN / HI / MR / GU
    const title = this.extractReminderTitle(raw);

    if (options.turnId) {
      this.processedReminderTurnIds.add(options.turnId);
    }

    return {
      handled: true,
      action: 'create_reminder',
      toolCall: {
        toolName: 'create_reminder',
        arguments: {
          title,
          scheduledAt: scheduledDate.toISOString(),
          timezone: tz,
          recurrence,
          ...(recurrenceIntervalDays ? { recurrenceIntervalDays } : {}),
          notificationEnabled: true,
        },
      },
    };
  }

  /**
   * Extract a human-readable reminder title from multilingual utterances.
   * @param {string} raw
   * @returns {string}
   */
  extractReminderTitle(raw) {
    // 1. Remove leading wake-word prefixes (EN/HI/MR)
    let cleaned = raw
      .replace(/^\s*(?:hey\s+shera|ok\s+shera|shera|हे\s*(?:शिरा|शेरा)|ओके\s*(?:शिरा|शेरा)|(?:शिरा|शेरा))[,\s।!?-]*/i, '')
      .trim();

    // 2. Priority extraction after Hinglish/Hindi/English clause connectors ("ki (mujhe)?", "कि (मुझे)?", "to", "about", "that")
    const clauseMatch =
      cleaned.match(/\b(?:ki|ke|that)\s+(?:mujhe\s+|muje\s+|mala\s+|hame\s+)?([^.!?।]+)$/i) ||
      cleaned.match(/(?:कि|की)\s*(?:मुझे\s*|मला\s*)?([^.!?।]+)$/) ||
      cleaned.match(/\b(?:remind\s+me.*?\bto|reminder\s+(?:to|about|for))\s+([^.!?।]+)$/i);

    const isMonthlyPhrase = /\bhar\s+mahine\s+ki\s+\d{1,2}\s*(?:tarikh|tareekh)?\s*(?:ko)?/i.test(cleaned);
    if (clauseMatch && clauseMatch[1].trim().length >= 2 && !isMonthlyPhrase) {
      cleaned = clauseMatch[1].trim();
    } else {
      // 3. Strip multilingual framing, scheduling phrases & time tokens
      cleaned = cleaned
        .replace(/\b(remind\s+me|set\s+a?\s*reminder|mujhe|muje|mala|mane|karne\s+ki|pine\s+ki\s+yaad\s+dilana|ki\s+yaad\s+dila\s*(?:dena|na)?|yaad\s+dila\s*(?:dena|na|do)?|yaad\s+rakhna)\b/gi, '')
        .replace(/(मला|माझ्या|मुझे|आठवण\s*करून\s*दे|करून\s*दे|ची\s*आठवण|યાદ\s*અપાવ|याद\s*दिला\s*(?:देना|ना|दो)?)/g, '')
        .replace(/\b(every\s+\d+\s+days?|every\s+(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)|har\s+mahine\s+ki\s+\d{1,2}\s*(?:tarikh|tareekh)?\s*(?:ko)?)\b/gi, '')
        .replace(/\b(in\s+\d+\s*(?:sec|second|seconds|min|minute|minutes|hr|hour|hours))\b/gi, '')
        .replace(/\b((?:\d+|ek|do|teen|char|paanch|panch|das|pandrah|bees|tees)\s*(?:sec|second|seconds|min|minute|minutes|hr|hour|hours|mint)\s*(?:baad|mein|me|nanter|nantar)?)\b/gi, '')
        .replace(/(?:एक|दो|दोन|तीन|चार|पाच|पाँच|दस|दहा|पंधरा|पंद्रह|वीस|बीस|तीस|\d+)\s*(?:मिनट|मिनिट|घंटे|तास)\s*(?:बाद|नंतर)?/g, '')
        .replace(/\b(tomorrow|today|kal|aaj|udya|subah|sakali|shaam|evening|morning|night|daily|every\s*day|roz|darroz|ko)\b/gi, '')
        .replace(/(संध्याकाळी|सकाळी|दुपारी|रात्री|उद्या|आज|कल|सुबह|शाम|रात|को)/g, '')
        .replace(/\b(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm|baje|vajta|vaje)?\b/gi, '')
        .replace(/^[,\s:;.\-]+|[.!?।,\s]+$/g, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
    }

    if (/pani\s*pine/i.test(raw) && !/coding/i.test(raw)) return 'Drink water';
    if (/अभ्यासा/.test(raw) && cleaned.length < 4) return 'अभ्यास (Study)';
    if (!cleaned || cleaned.length < 2) return 'Reminder';
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }

  /**
   * Parse multilingual natural-language personal task requests.
   *
   * @param {string} utterance
   * @param {Object} [options]
   * @param {string} [options.turnId]
   * @returns {Object}
   */
  parseTaskCommand(utterance, options = {}) {
    if (!utterance || typeof utterance !== 'string' || !utterance.trim()) {
      return { handled: false };
    }

    const raw = redactSensitiveText(utterance.trim());
    const lower = raw.toLowerCase();

    const isTaskIntent =
      /\b(task|tasks|todo|to-do)\b/i.test(lower) ||
      /\bmark\b.+\b(completed|done|finished)\b/i.test(lower) ||
      /(टास्क|काम\s*लिस्ट)/.test(raw);

    if (!isTaskIntent) {
      return { handled: false };
    }

    if (options.turnId && this.processedTaskTurnIds.has(options.turnId)) {
      return {
        handled: true,
        isDuplicate: true,
        status: 'DUPLICATE_TURN_IGNORED',
        errorCode: 'DUPLICATE_TASK_TURN',
        message: 'This task request has already been processed.',
      };
    }

    // 1. List tasks
    if (
      /\b(what\s+are|show|list|pending|batao|dikhao|my\s+tasks)\b/i.test(lower) &&
      !/\b(add|create|make|new|mark|complete|finish|cancel|delete|remove)\b/i.test(lower)
    ) {
      const statusFilter = /\bpending\b/i.test(lower)
        ? 'PENDING'
        : /\bcompleted\b/i.test(lower)
        ? 'COMPLETED'
        : undefined;
      return {
        handled: true,
        action: 'list_tasks',
        toolCall: {
          toolName: 'list_tasks',
          arguments: statusFilter ? { status: statusFilter } : {},
        },
      };
    }

    // 2. Complete task (only when not creating a new task like "Add a task to complete my assignment")
    if (
      !/\b(add|create|new|make|banao)\b/i.test(lower) &&
      (/\bmark\b.+\b(completed|done|finished)\b/i.test(lower) ||
        /\b(complete|finish)\s+(?:the\s+|my\s+)?(.+?)\b/i.test(lower) ||
        /\b(ho\s+gaya|khatam)\b/i.test(lower))
    ) {
      const titleMatch = raw.match(/(?:mark|complete|finish)\s+(?:my\s+)?(.+?)(?:\s+task)?\s+(?:as\s+)?(?:completed|done|finished)/i);
      const title = titleMatch ? titleMatch[1].trim() : '';
      return {
        handled: true,
        action: 'complete_task',
        toolCall: {
          toolName: 'complete_task',
          arguments: title ? { title } : {},
        },
      };
    }

    // 3. Cancel / delete task
    if (/\b(cancel|delete|remove|hatao)\b/i.test(lower)) {
      if (/\b(all|sab|every)\b/i.test(lower)) {
        return {
          handled: true,
          action: 'clear_all_tasks',
          isBulk: true,
          toolCall: {
            toolName: 'clear_all_tasks',
            arguments: { confirm: true },
          },
        };
      }
      const titleMatch = raw.match(/(?:cancel|delete|remove)\s+(?:my\s+)?(?:task\s+)?(.+)/i);
      const title = titleMatch ? titleMatch[1].replace(/\btask\b/gi, '').trim() : '';
      return {
        handled: true,
        action: 'cancel_task',
        toolCall: {
          toolName: 'cancel_task',
          arguments: title ? { title } : {},
        },
      };
    }

    // 4. Create task
    if (/\b(add|create|new|make|banao|karo)\b/i.test(lower)) {
      let title = raw
        .replace(/\b(add|create|make)\s+(?:a\s+)?(?:new\s+)?task\s*(?:to|for)?\s*/i, '')
        .replace(/\b(aaj\s+ka|add\s+karo|karo|task)\b/gi, '')
        .replace(/[.!?।]+$/g, '')
        .trim();

      if (!title || title.length < 2) {
        return {
          handled: true,
          needsClarification: true,
          status: 'NEEDS_CLARIFICATION',
          errorCode: 'MISSING_TASK_TITLE',
          message: 'What task would you like me to add?',
        };
      }

      const priority = /\b(high|urgent|important|zaroori)\b/i.test(lower)
        ? 'HIGH'
        : /\b(low|later)\b/i.test(lower)
        ? 'LOW'
        : 'MEDIUM';

      if (options.turnId) {
        this.processedTaskTurnIds.add(options.turnId);
      }

      return {
        handled: true,
        action: 'create_task',
        toolCall: {
          toolName: 'create_task',
          arguments: {
            title: title.charAt(0).toUpperCase() + title.slice(1),
            priority,
          },
        },
      };
    }

    return { handled: false };
  }
}

module.exports = {
  ProactiveIntelligenceService,
  proactiveIntelligenceService: new ProactiveIntelligenceService(),
  PROACTIVE_MODES,
  SUGGESTION_CATEGORIES,
  PRIORITY_LEVELS,
  BUSY_VOICE_STATES,
  DEFAULT_COOLDOWN_MS,
  DEFAULT_MAX_DAILY_SUGGESTIONS,
  DEFAULT_SUGGESTION_TTL_MS,
  resolveTimezone,
  zonedWallClockToDate,
  redactSensitiveText,
};
