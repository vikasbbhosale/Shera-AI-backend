/**
 * SHERA AI — Proactive Intelligence Routes (Phase 14D)
 */

const express = require('express');
const router = express.Router();
const proactiveController = require('../controllers/proactive.controller');

router.post('/evaluate', proactiveController.evaluate);
router.post('/accept', proactiveController.acceptSuggestion);
router.post('/parse-reminder', proactiveController.parseReminder);
router.post('/parse-task', proactiveController.parseTask);
router.get('/status', proactiveController.getStatus);

module.exports = router;
