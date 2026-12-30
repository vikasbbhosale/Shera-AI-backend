/**
 * SHERA AI — Learning Roadmap Generator Service (Phase 15D)
 *
 * Uses the existing AI Router (Gemini primary + Groq fallback) with ZERO new paid providers.
 * Strict privacy & truthfulness invariants:
 *   - Requires explicit `consentConfirmed === true` before sending any goal data to cloud AI.
 *   - Transmits ONLY the minimal approved learning fields (never personal memory vault records).
 *   - Persists ZERO submitted user data on the backend.
 *   - Validates every AI response strictly (no malformed JSON, duplicate milestones, invalid
 *     durations, or fabricated online course URLs).
 *   - Never fabricates a fallback roadmap when AI providers fail.
 */

const { aiRouterService } = require('./aiRouter.service');
const logger = require('../utils/logger');

const ALLOWED_LEVELS = new Set(['BEGINNER', 'BASIC', 'INTERMEDIATE', 'ADVANCED', 'UNKNOWN']);
const ALLOWED_CATEGORIES = new Set([
  'CAREER',
  'EDUCATION',
  'PROGRAMMING',
  'ENGLISH_COMMUNICATION',
  'INTERVIEW_PREPARATION',
  'PROFESSIONAL_SKILLS',
  'CERTIFICATION',
  'PERSONAL_DEVELOPMENT',
  'PROJECT',
  'OTHER',
]);
const ALLOWED_ACTIVITY_TYPES = new Set(['TOPIC', 'EXERCISE', 'REVISION', 'ASSESSMENT', 'MINI_PROJECT']);

const URL_PATTERN = /https?:\/\/\S+/i;

function validateInput(payload = {}) {
  if (payload.consentConfirmed !== true) {
    return {
      valid: false,
      statusCode: 403,
      errorCode: 'CONSENT_REQUIRED',
      errorMessage: 'Explicit user consent is required before sending goal details to cloud AI.',
    };
  }
  const goalTitle = typeof payload.goalTitle === 'string' ? payload.goalTitle.trim() : '';
  if (goalTitle.length < 3 || goalTitle.length > 140) {
    return {
      valid: false,
      statusCode: 400,
      errorCode: 'INVALID_GOAL_TITLE',
      errorMessage: 'goalTitle must be between 3 and 140 characters.',
    };
  }
  const category = typeof payload.category === 'string' ? payload.category.trim().toUpperCase() : 'CAREER';
  if (!ALLOWED_CATEGORIES.has(category)) {
    return {
      valid: false,
      statusCode: 400,
      errorCode: 'INVALID_CATEGORY',
      errorMessage: 'Unsupported goal category.',
    };
  }
  const currentLevel = typeof payload.currentLevel === 'string' ? payload.currentLevel.trim().toUpperCase() : 'UNKNOWN';
  if (!ALLOWED_LEVELS.has(currentLevel)) {
    return {
      valid: false,
      statusCode: 400,
      errorCode: 'INVALID_LEVEL',
      errorMessage: 'Invalid currentLevel.',
    };
  }
  const targetLevel = typeof payload.targetLevel === 'string' ? payload.targetLevel.trim().toUpperCase() : 'INTERMEDIATE';
  if (!ALLOWED_LEVELS.has(targetLevel)) {
    return {
      valid: false,
      statusCode: 400,
      errorCode: 'INVALID_TARGET_LEVEL',
      errorMessage: 'Invalid targetLevel.',
    };
  }
  const dailyMinutes = Number(payload.dailyMinutes);
  if (!Number.isFinite(dailyMinutes) || dailyMinutes < 15 || dailyMinutes > 480) {
    return {
      valid: false,
      statusCode: 400,
      errorCode: 'INVALID_DAILY_MINUTES',
      errorMessage: 'dailyMinutes must be between 15 and 480.',
    };
  }
  const availableDays = Array.isArray(payload.availableDays)
    ? payload.availableDays.filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)
    : [1, 2, 3, 4, 5];
  if (availableDays.length === 0) {
    return {
      valid: false,
      statusCode: 400,
      errorCode: 'INVALID_AVAILABLE_DAYS',
      errorMessage: 'At least one available weekday (1-7) is required.',
    };
  }

  return {
    valid: true,
    data: {
      goalTitle,
      category,
      currentLevel,
      targetLevel,
      prerequisites: Array.isArray(payload.prerequisites)
        ? payload.prerequisites.map((p) => String(p).trim()).filter(Boolean).slice(0, 12)
        : [],
      dailyMinutes: Math.round(dailyMinutes),
      availableDays: [...new Set(availableDays)].sort(),
      preferredLanguage: typeof payload.preferredLanguage === 'string' ? payload.preferredLanguage.trim().slice(0, 20) : 'en-IN',
      targetDate: typeof payload.targetDate === 'string' && payload.targetDate.trim() ? payload.targetDate.trim().slice(0, 32) : null,
      learningPreferences: typeof payload.learningPreferences === 'string' ? payload.learningPreferences.trim().slice(0, 200) : '',
    },
  };
}

function extractJsonObject(rawText) {
  if (!rawText || typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) return null;
  try {
    return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
  } catch {
    return null;
  }
}

function validateRoadmapSchema(obj, inputDailyMinutes) {
  if (!obj || typeof obj !== 'object') {
    return { valid: false, errorCode: 'MALFORMED_ROADMAP_JSON', errorMessage: 'Roadmap response is not a valid JSON object.' };
  }
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!title || title.length > 160) {
    return { valid: false, errorCode: 'INVALID_ROADMAP_TITLE', errorMessage: 'Roadmap title is missing or too long.' };
  }
  const estimatedWeeks = Number(obj.estimatedWeeks);
  if (!Number.isFinite(estimatedWeeks) || estimatedWeeks < 1 || estimatedWeeks > 104) {
    return { valid: false, errorCode: 'INVALID_ESTIMATED_WEEKS', errorMessage: 'estimatedWeeks must be between 1 and 104.' };
  }
  if (!Array.isArray(obj.modules) || obj.modules.length === 0 || obj.modules.length > 16) {
    return { valid: false, errorCode: 'INVALID_MODULES', errorMessage: 'Roadmap must contain 1 to 16 modules.' };
  }

  const seenMilestones = new Set();
  const normalizedModules = [];

  for (let mIdx = 0; mIdx < obj.modules.length; mIdx++) {
    const mod = obj.modules[mIdx];
    const modTitle = typeof mod?.title === 'string' ? mod.title.trim() : '';
    if (!modTitle) {
      return { valid: false, errorCode: 'INVALID_MODULE_TITLE', errorMessage: `Module ${mIdx + 1} missing title.` };
    }
    const normKey = modTitle.toLowerCase();
    if (seenMilestones.has(normKey)) {
      return { valid: false, errorCode: 'DUPLICATE_MILESTONE', errorMessage: `Duplicate module/milestone title: "${modTitle}".` };
    }
    seenMilestones.add(normKey);

    if (!Array.isArray(mod.activities) || mod.activities.length === 0 || mod.activities.length > 15) {
      return { valid: false, errorCode: 'INVALID_ACTIVITIES', errorMessage: `Module "${modTitle}" must have 1 to 15 activities.` };
    }

    const normalizedActivities = [];
    for (let aIdx = 0; aIdx < mod.activities.length; aIdx++) {
      const act = mod.activities[aIdx];
      const actTitle = typeof act?.title === 'string' ? act.title.trim() : '';
      const estMin = Number(act?.estimatedMinutes);
      if (!actTitle || !Number.isFinite(estMin) || estMin < 5 || estMin > Math.max(240, inputDailyMinutes * 2)) {
        return {
          valid: false,
          errorCode: 'INVALID_ACTIVITY_DURATION',
          errorMessage: `Activity "${actTitle || aIdx + 1}" has invalid estimatedMinutes (${act?.estimatedMinutes}).`,
        };
      }
      // Reject fabricated URLs (live resource discovery belongs to Phase 16)
      if (URL_PATTERN.test(actTitle) || URL_PATTERN.test(String(act?.description || ''))) {
        return {
          valid: false,
          errorCode: 'UNVERIFIED_URL_REJECTED',
          errorMessage: 'AI roadmap included unverified URLs, which are disallowed in Phase 15D.',
        };
      }
      const actType = typeof act?.type === 'string' ? act.type.trim().toUpperCase() : 'TOPIC';
      normalizedActivities.push({
        title: actTitle.slice(0, 140),
        type: ALLOWED_ACTIVITY_TYPES.has(actType) ? actType : 'TOPIC',
        estimatedMinutes: Math.round(estMin),
        description: typeof act?.description === 'string' ? act.description.trim().slice(0, 300) : '',
        required: act?.required !== false,
      });
    }

    normalizedModules.push({
      orderIndex: mIdx + 1,
      title: modTitle.slice(0, 120),
      description: typeof mod?.description === 'string' ? mod.description.trim().slice(0, 260) : '',
      completionCriteria: typeof mod?.completionCriteria === 'string' ? mod.completionCriteria.trim().slice(0, 200) : 'Complete all required activities.',
      activities: normalizedActivities,
    });
  }

  return {
    valid: true,
    roadmap: {
      title,
      estimatedWeeks: Math.round(estimatedWeeks),
      prerequisites: Array.isArray(obj.prerequisites)
        ? obj.prerequisites.map((p) => String(p).trim()).filter((p) => p && !URL_PATTERN.test(p)).slice(0, 10)
        : [],
      modules: normalizedModules,
    },
  };
}

class LearningRoadmapService {
  async generateRoadmap(payload = {}) {
    const inputCheck = validateInput(payload);
    if (!inputCheck.valid) {
      return { success: false, ...inputCheck };
    }
    const req = inputCheck.data;

    const systemPrompt = [
      'You are Shera, an Indian learning roadmap designer.',
      'Return ONLY valid minified JSON matching this exact schema with NO markdown commentary and NO URLs/links:',
      '{"title":"string","estimatedWeeks":number,"prerequisites":["string"],"modules":[{"title":"string","description":"string","completionCriteria":"string","activities":[{"title":"string","type":"TOPIC|EXERCISE|REVISION|ASSESSMENT|MINI_PROJECT","estimatedMinutes":number,"description":"string","required":true}]}]}',
      `Rules: Keep 2 to 5 ordered modules, 2 to 4 activities per module, realistic durations (15 to ${Math.min(120, req.dailyMinutes)} minutes per activity), no duplicate module titles, no fake URLs, no guaranteed job/salary claims.`,
    ].join('\n');

    const userPrompt = JSON.stringify({
      goalTitle: req.goalTitle,
      category: req.category,
      currentLevel: req.currentLevel,
      targetLevel: req.targetLevel,
      prerequisites: req.prerequisites,
      dailyMinutes: req.dailyMinutes,
      availableDays: req.availableDays,
      preferredLanguage: req.preferredLanguage,
      targetDate: req.targetDate,
      learningPreferences: req.learningPreferences,
    });

    const t0 = Date.now();
    try {
      const aiRes = await aiRouterService.chat(
        [{ role: 'user', content: userPrompt }],
        {
          systemInstruction: systemPrompt,
          disableTools: true,
          temperature: 0.3,
          maxTokens: 1600,
          timeoutMs: 12000,
          fallbackTimeoutMs: 15000,
        }
      );
      const latencyMs = Date.now() - t0;
      const parsed = extractJsonObject(aiRes.text);
      const schemaCheck = validateRoadmapSchema(parsed, req.dailyMinutes);
      if (!schemaCheck.valid) {
        logger.warn(`[LearningRoadmap] Schema rejected (${schemaCheck.errorCode}) from ${aiRes.provider}/${aiRes.model}`);
        return {
          success: false,
          statusCode: 502,
          errorCode: schemaCheck.errorCode,
          errorMessage: schemaCheck.errorMessage,
          provider: aiRes.provider,
          model: aiRes.model,
          latencyMs,
        };
      }

      return {
        success: true,
        statusCode: 200,
        provider: aiRes.provider,
        model: aiRes.model,
        latencyMs,
        requiresUserApproval: true,
        sharedFields: [
          'goalTitle',
          'category',
          'currentLevel',
          'targetLevel',
          'prerequisites',
          'dailyMinutes',
          'availableDays',
          'preferredLanguage',
          'targetDate',
          'learningPreferences',
        ],
        roadmap: schemaCheck.roadmap,
      };
    } catch (err) {
      const latencyMs = Date.now() - t0;
      logger.warn(`[LearningRoadmap] Generation failed after ${latencyMs}ms: ${err.message}`);
      return {
        success: false,
        statusCode: err.statusCode === 429 ? 429 : 503,
        errorCode: 'ROADMAP_GENERATION_FAILED',
        errorMessage: 'AI roadmap generation failed or timed out. You can retry later or create a manual roadmap offline.',
        latencyMs,
      };
    }
  }
}

module.exports = {
  LearningRoadmapService,
  learningRoadmapService: new LearningRoadmapService(),
  validateInput,
  validateRoadmapSchema,
  extractJsonObject,
};
