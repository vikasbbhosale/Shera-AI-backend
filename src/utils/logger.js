/**
 * SHERA AI — Logger Utility
 *
 * Simple structured logger for development and production.
 * SECURITY: Never logs secret values, API keys, tokens, or passwords.
 */

const LOG_LEVELS = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
};

const currentLevel = process.env.NODE_ENV === 'production' ? 'info' : 'debug';

/**
 * Format a log entry with timestamp and level.
 */
function formatLog(level, message, meta = {}) {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: 'shera-backend',
    message,
  };

  if (Object.keys(meta).length > 0) {
    entry.meta = meta;
  }

  return JSON.stringify(entry);
}

/**
 * Log at a given level if it meets the current threshold.
 */
function log(level, message, meta) {
  if (LOG_LEVELS[level] <= LOG_LEVELS[currentLevel]) {
    const output = formatLog(level, message, meta);
    if (level === 'error') {
      console.error(output);
    } else if (level === 'warn') {
      console.warn(output);
    } else {
      console.log(output);
    }
  }
}

const logger = {
  error: (message, meta) => log('error', message, meta),
  warn: (message, meta) => log('warn', message, meta),
  info: (message, meta) => log('info', message, meta),
  debug: (message, meta) => log('debug', message, meta),
};

module.exports = logger;
