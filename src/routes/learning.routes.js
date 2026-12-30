/**
 * SHERA AI — Learning Routes (Phase 15D)
 */

const express = require('express');
const router = express.Router();
const { getLearningStatus, generateRoadmap } = require('../controllers/learning.controller');

router.get('/status', getLearningStatus);
router.post('/generate-roadmap', generateRoadmap);

module.exports = router;
