/**
 * SHERA AI — Communication Orchestrator Routes (Phase 13D)
 *
 * Defines REST endpoints for communication execution, session continuation, and cancellation.
 */

const express = require('express');
const router = express.Router();
const communicationController = require('../controllers/communication.controller');

// POST /api/v1/communication/execute
router.post('/execute', communicationController.execute);

// POST /api/v1/communication/continue
router.post('/continue', communicationController.continueSession);

// POST /api/v1/communication/cancel
router.post('/cancel', communicationController.cancelSession);

// GET /api/v1/communication/status
router.get('/status', communicationController.getStatus);

module.exports = router;
