/**
 * SHERA AI — TTS Routes (Phase 14B)
 *
 * Exposes:
 *   POST /synthesize  -> Synthesizes audio or returns fallback
 *   GET  /stream/:id  -> Streams temporary MP3 audio
 *   GET  /status      -> Reports non-sensitive status
 */

const express = require('express');
const router = express.Router();
const ttsController = require('../controllers/tts.controller');

router.post('/synthesize', ttsController.synthesize);
router.post('/speak', ttsController.synthesize);
router.post('/preview', ttsController.synthesize);
router.get('/stream/:id', ttsController.streamAudio);
router.get('/status', ttsController.getStatus);
router.get('/voices', ttsController.listVoices);

module.exports = router;
