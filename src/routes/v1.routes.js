/**
 * SHERA AI — API v1 Router
 *
 * Mounts all versioned API routes under /api/v1.
 */

const express = require('express');
const router = express.Router();

// ── Route modules ──
const speechRoutes = require('./speech.routes');
const authRoutes = require('./auth.routes');
const aiRoutes = require('./ai.routes');
const communicationRoutes = require('./communication.routes');
const ttsRoutes = require('./tts.routes');
const proactiveRoutes = require('./proactive.routes');
const learningRoutes = require('./learning.routes');

// Mount speech routes: POST /api/v1/speech/transcribe
router.use('/speech', speechRoutes);

// Mount authentication & action gate routes: /api/v1/auth/*
router.use('/auth', authRoutes);

// Mount AI conversation & router routes: /api/v1/ai/*
router.use('/ai', aiRoutes);

// Mount communication orchestrator routes: /api/v1/communication/*
router.use('/communication', communicationRoutes);

// Mount TTS router routes: /api/v1/tts/*
router.use('/tts', ttsRoutes);

// Mount Proactive Intelligence routes: /api/v1/proactive/*
router.use('/proactive', proactiveRoutes);

// Mount Phase 15D Learning Roadmap routes: /api/v1/learning/*
router.use('/learning', learningRoutes);

// API v1 root
router.get('/', (req, res) => {
  res.json({
    success: true,
    service: 'shera-backend',
    apiVersion: 'v1',
    endpoints: {
      speech: '/api/v1/speech/transcribe',
      ttsSynthesize: '/api/v1/tts/synthesize',
      ttsSpeak: '/api/v1/tts/speak',
      ttsStream: '/api/v1/tts/stream/:id',
      ttsStatus: '/api/v1/tts/status',
      voiceEnroll: '/api/v1/auth/voice/enroll',
      voiceVerify: '/api/v1/auth/voice/verify',
      actionEvaluate: '/api/v1/auth/action/evaluate',
      voiceStatus: '/api/v1/auth/voice/status',
      aiChat: '/api/v1/ai/chat',
      aiStatus: '/api/v1/ai/status',
      proactiveEvaluate: '/api/v1/proactive/evaluate',
      proactiveAccept: '/api/v1/proactive/accept',
      proactiveStatus: '/api/v1/proactive/status',
      learningStatus: '/api/v1/learning/status',
      learningGenerateRoadmap: '/api/v1/learning/generate-roadmap',
    },
  });
});

module.exports = router;

