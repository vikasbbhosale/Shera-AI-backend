/**
 * SHERA AI — Speech Routes
 *
 * POST /api/v1/speech/transcribe
 *   - Accepts multipart audio upload (field: "audio")
 *   - Returns transcribed text via OpenAI Whisper
 */

const express = require('express');
const multer = require('multer');
const path = require('path');
const os = require('os');
const speechController = require('../controllers/speech.controller');

const router = express.Router();

// Configure multer for temp file storage
const upload = multer({
  dest: path.join(os.tmpdir(), 'shera-uploads'),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB (Whisper limit)
    files: 1,
  },
});

/**
 * POST /transcribe
 * Upload an audio file for speech-to-text transcription.
 */
router.post('/transcribe', upload.single('audio'), speechController.transcribe);

module.exports = router;
