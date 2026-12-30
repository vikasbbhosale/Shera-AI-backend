/**
 * SHERA AI — Health Controller
 *
 * Returns real system status. Does NOT fake any service status.
 * If a service is not configured, it reports "not configured".
 * If a service is configured but not yet implemented, it reports "not implemented".
 */

const config = require('../config');
const database = require('../config/database');

function getHealth(req, res) {
  const dbStatus = database.getStatus();

  // Determine database display status
  let databaseStatus;
  if (!config.mongodbUri) {
    databaseStatus = 'not configured';
  } else {
    databaseStatus = dbStatus.status; // 'connected', 'disconnected', 'connecting', etc.
  }

  const health = {
    success: true,
    service: 'shera-backend',
    version: '0.1.0',
    environment: config.nodeEnv,
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
    database: {
      status: databaseStatus,
    },
    providers: {
      // All providers report "not implemented" — they have interfaces but no
      // real integration code yet. "configured" only means the API key is present.
      openai: config.openaiConfigured
        ? 'configured (not implemented)'
        : 'not configured',
      gemini: config.geminiConfigured
        ? 'configured (not implemented)'
        : 'not configured',
      elevenLabs: config.elevenLabsConfigured
        ? 'configured (not implemented)'
        : 'not configured',
      vxid: config.vxidConfigured
        ? 'configured (not implemented)'
        : 'not configured',
      twilio: config.twilioConfigured
        ? 'configured (not implemented)'
        : 'not configured',
      googleMaps: config.googleMapsConfigured
        ? 'configured (not implemented)'
        : 'not configured',
      weather: config.weatherConfigured
        ? 'configured (not implemented)'
        : 'not configured',
      search: config.searchConfigured
        ? 'configured (not implemented)'
        : 'not configured',
    },
  };

  res.status(200).json(health);
}

module.exports = { getHealth };
