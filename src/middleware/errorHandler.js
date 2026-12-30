/**
 * SHERA AI — Global Error Handler Middleware
 *
 * Catches unhandled errors and returns a clean JSON response.
 * SECURITY: Never leaks stack traces or secret values in production.
 */

const config = require('../config');
const logger = require('../utils/logger');

function errorHandler(err, req, res, _next) {
  const status = err.status || err.statusCode || 500;
  const message = err.message || 'Internal Server Error';
  const isProduction = config.isProd();

  logger.error('Unhandled error', {
    status,
    message,
    path: req.originalUrl,
    method: req.method,
    // Only include stack in non-production
    ...(!isProduction && { stack: err.stack }),
  });

  res.status(status).json({
    success: false,
    error: {
      message: isProduction ? 'Internal Server Error' : message,
      // Never expose stack in production
      ...(!isProduction && { stack: err.stack }),
    },
  });
}

module.exports = errorHandler;
