/**
 * SHERA AI — Request Logger Middleware
 *
 * Uses Morgan for HTTP request logging in development.
 * Configured to use 'dev' format in development and 'combined' in production.
 */

const morgan = require('morgan');

function requestLogger() {
  const format = process.env.NODE_ENV === 'production' ? 'combined' : 'dev';
  return morgan(format);
}

module.exports = requestLogger;
