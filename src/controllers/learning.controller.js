/**
 * SHERA AI — Learning Roadmap Controller (Phase 15D)
 * Zero backend persistence of personal goal or roadmap data.
 */

const { learningRoadmapService } = require('../services/learningRoadmap.service');

// Lightweight per-IP rate limiter (10 requests / 10 minutes)
const rateBuckets = new Map();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS = 10;

function checkRateLimit(ip) {
  const now = Date.now();
  const key = ip || 'local';
  const entry = rateBuckets.get(key) || { count: 0, resetAt: now + WINDOW_MS };
  if (now >= entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + WINDOW_MS;
  }
  entry.count += 1;
  rateBuckets.set(key, entry);
  return entry.count <= MAX_REQUESTS;
}

async function getLearningStatus(req, res) {
  return res.json({
    success: true,
    phase: '15D',
    endpoint: '/api/v1/learning/generate-roadmap',
    backendPersistence: false,
    consentRequired: true,
    liveWebSearch: false,
  });
}

async function generateRoadmap(req, res) {
  if (!checkRateLimit(req.ip)) {
    return res.status(429).json({
      success: false,
      errorCode: 'RATE_LIMITED',
      errorMessage: 'Too many roadmap generation requests. Please wait a few minutes.',
    });
  }

  const result = await learningRoadmapService.generateRoadmap(req.body || {});
  const code = result.statusCode || (result.success ? 200 : 400);
  const { statusCode, ...body } = result;
  return res.status(code).json(body);
}

module.exports = {
  getLearningStatus,
  generateRoadmap,
};
