/**
 * SHERA AI — Database Connection Manager
 *
 * Manages MongoDB connection lifecycle using Mongoose.
 * Provides connect, disconnect, and status methods.
 *
 * SECURITY: Never logs connection URIs or credentials.
 */

const mongoose = require('mongoose');
const logger = require('../utils/logger');

/**
 * Map Mongoose connection readyState to human-readable status.
 * @see https://mongoosejs.com/docs/api/connection.html#Connection.prototype.readyState
 */
const STATE_MAP = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
  99: 'uninitialized',
};

let connectionAttempted = false;

/**
 * Connect to MongoDB.
 * @param {string} uri - MongoDB connection string.
 * @returns {Promise<void>}
 */
async function connect(uri) {
  if (!uri) {
    logger.warn('MONGODB_URI is not set. Database connection skipped.');
    return;
  }

  connectionAttempted = true;

  // Mongoose connection options
  const options = {
    // Timeouts
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000,
    // Connection pool
    maxPoolSize: 10,
    minPoolSize: 1,
  };

  // ── Connection Event Listeners ──
  mongoose.connection.on('connected', () => {
    logger.info('MongoDB connected successfully.');
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected.');
  });

  mongoose.connection.on('error', (err) => {
    // Log error message only — never log the URI or credentials
    logger.error('MongoDB connection error.', {
      message: err.message,
      code: err.code,
    });
  });

  try {
    await mongoose.connect(uri, options);
  } catch (err) {
    // Log error details without exposing the URI
    logger.error('Failed to connect to MongoDB.', {
      message: err.message,
      code: err.code,
    });
    throw err;
  }
}

/**
 * Disconnect from MongoDB gracefully.
 * @returns {Promise<void>}
 */
async function disconnect() {
  if (mongoose.connection.readyState !== 0) {
    try {
      await mongoose.disconnect();
      logger.info('MongoDB disconnected gracefully.');
    } catch (err) {
      logger.error('Error during MongoDB disconnect.', {
        message: err.message,
      });
    }
  }
}

/**
 * Get current database connection status.
 * @returns {Object} - { status, connectionAttempted }
 */
function getStatus() {
  const readyState = mongoose.connection.readyState;
  return {
    status: STATE_MAP[readyState] || 'unknown',
    connectionAttempted,
  };
}

module.exports = { connect, disconnect, getStatus };
