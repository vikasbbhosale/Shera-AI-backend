/**
 * SHERA AI — AI Conversational Routes
 *
 * Defines endpoints for conversation, context management, and router diagnostics.
 */

const express = require('express');
const router = express.Router();
const aiController = require('../controllers/ai.controller');

// POST /api/v1/ai/chat — Send conversational query
router.post('/chat', aiController.chat);

// GET /api/v1/ai/status — Check provider router & diagnostics
router.get('/status', aiController.getStatus);

// GET /api/v1/ai/tools — List all active tools in Tool Registry
router.get('/tools', aiController.getTools);

// POST /api/v1/ai/screen/step — Controlled screen execution step (Phase 11B)
router.post('/screen/step', aiController.executeScreenStep);

// GET /api/v1/ai/session/:conversationId — Get conversation session diagnostics (Phase 14C)
router.get('/session/:conversationId', aiController.getSessionDiagnostics);

// DELETE /api/v1/ai/context/:conversationId — Clear conversation history
router.delete('/context/:conversationId', aiController.clearContext);

// DELETE /api/v1/ai/session/:conversationId — Clear session alias (Phase 14C)
router.delete('/session/:conversationId', aiController.clearContext);

module.exports = router;
