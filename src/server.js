/**
 * SHERA AI — Server Entry Point
 *
 * Manages the full server lifecycle:
 * 1. Validate configuration
 * 2. Connect to database
 * 3. Start HTTP server
 *
 * Shutdown:
 * 1. Stop accepting new requests
 * 2. Close database connection
 * 3. Exit gracefully
 */

const app = require('./app');
const config = require('./config');
const logger = require('./utils/logger');
const database = require('./config/database');

let server = null;

/**
 * Start the server with the full lifecycle sequence.
 */
async function start() {
  try {
    // ── Step 1: Validate Configuration ──
    config.validate();

    // ── Step 2: Connect Database ──
    if (config.mongodbUri) {
      try {
        await database.connect(config.mongodbUri);
      } catch (err) {
        if (config.isProd()) {
          logger.error(
            'Database connection failed in production. Cannot start server.'
          );
          process.exit(1);
        }
        // In development, warn and continue without database
        logger.warn(
          'Database connection failed. Continuing without database in development mode.',
          { error: err.message }
        );
      }
    }

    // ── Step 3: Start HTTP Server ──
    const PORT = config.port;

    server = app.listen(PORT, () => {
      logger.info('SHERA AI Backend started', {
        port: PORT,
        environment: config.nodeEnv,
        url: `http://localhost:${PORT}`,
        health: `http://localhost:${PORT}/api/health`,
        api: `http://localhost:${PORT}/api/v1`,
        database: database.getStatus().status,
      });
      console.log(`\n🟢 SHERA AI Backend running at http://localhost:${PORT}`);
      console.log(`   Health:  http://localhost:${PORT}/api/health`);
      console.log(`   API v1:  http://localhost:${PORT}/api/v1`);
      console.log(`   DB:      ${database.getStatus().status}\n`);
    });

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        logger.error(`Port ${PORT} is already in use.`);
      } else {
        logger.error('Server error.', { message: err.message });
      }
      process.exit(1);
    });
  } catch (err) {
    logger.error('Failed to start server.', { message: err.message });
    process.exit(1);
  }
}

/**
 * Graceful shutdown sequence.
 */
async function shutdown(signal) {
  logger.info(`Received ${signal}. Shutting down gracefully...`);

  // Step 1: Stop accepting new HTTP requests
  if (server) {
    await new Promise((resolve) => {
      server.close((err) => {
        if (err) {
          logger.error('Error closing HTTP server.', { message: err.message });
        } else {
          logger.info('HTTP server closed.');
        }
        resolve();
      });
    });
  }

  // Step 2: Close database connection
  await database.disconnect();

  // Step 3: Exit
  logger.info('Shutdown complete.');
  process.exit(0);
}

// ── Signal Handlers ──
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// ── Unhandled Error Handlers ──
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Promise Rejection', {
    message: reason instanceof Error ? reason.message : String(reason),
    stack: reason instanceof Error ? reason.stack : undefined,
  });
  // In production, exit on unhandled rejections
  if (config.isProd()) {
    shutdown('unhandledRejection');
  }
});

process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception', {
    message: err.message,
    stack: err.stack,
  });
  // Always exit on uncaught exceptions — the process is in an undefined state
  shutdown('uncaughtException');
});

// ── Force shutdown safety net ──
const FORCE_SHUTDOWN_MS = 15000;
process.on('SIGTERM', () => {
  setTimeout(() => {
    logger.error(`Forced shutdown after ${FORCE_SHUTDOWN_MS / 1000}s timeout.`);
    process.exit(1);
  }, FORCE_SHUTDOWN_MS).unref();
});

// ── Start ──
start();

module.exports = { start, shutdown };
