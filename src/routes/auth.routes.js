/**
 * SHERA AI — Authentication & Security Routes
 *
 * Routes for voice authentication, admin enrollment, speaker verification,
 * and centralized Action Gate policy evaluation.
 */

const express = require('express');
const multer = require('multer');
const authController = require('../controllers/auth.controller');

const router = express.Router();

// Configure multer with memory storage (no sensitive audio persisted to disk)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB max
  },
});

// Admin voice enrollment
router.post('/voice/enroll', upload.single('audio'), authController.enrollAdminVoice);

// Speaker voice verification
router.post('/voice/verify', upload.single('audio'), authController.verifyAdminVoice);

// Action Gate intent evaluation
router.post('/action/evaluate', authController.evaluateAction);

// Non-sensitive voice auth & enrollment status
router.get('/voice/status', authController.getVoiceAuthStatus);

module.exports = router;
