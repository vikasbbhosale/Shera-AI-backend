/**
 * SHERA AI — Express Application
 *
 * Configures middleware, mounts routes, and sets up error handling.
 * This module exports the Express app without starting the server,
 * so it can be reused for testing.
 */

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const config = require('./config');
const requestLogger = require('./middleware/requestLogger');
const errorHandler = require('./middleware/errorHandler');
const healthRoutes = require('./routes/health.routes');
const v1Routes = require('./routes/v1.routes');

const app = express();

// ── Security ──
app.use(helmet());

// ── CORS ──
app.use(cors(buildCorsOptions()));

// ── Request Parsing ──
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// ── Logging ──
app.use(requestLogger());

// ── Routes ──
// Health is unversioned (infrastructure endpoint)
app.use('/api', healthRoutes);

// Versioned API routes
app.use('/api/v1', v1Routes);

// ── Root ──
app.get('/', (req, res) => {
  res.json({
    service: 'shera-backend',
    message: 'SHERA AI Backend is running. Use /api/health for status.',
    api: '/api/v1',
  });
});

// ── 404 Handler ──
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: { message: `Route not found: ${req.method} ${req.originalUrl}` },
  });
});

// ── Error Handler ──
app.use(errorHandler);

/**
 * Build CORS options based on environment.
 *
 * Development: allows common localhost origins.
 * Production: allows only explicitly configured origins from CORS_ORIGINS.
 */
function buildCorsOptions() {
  if (config.isProd()) {
    // Production: only allow explicitly configured origins
    if (config.corsOrigins.length === 0) {
      // No origins configured — block all cross-origin requests
      return { origin: false };
    }
    return {
      origin: config.corsOrigins,
      credentials: true,
      optionsSuccessStatus: 200,
    };
  }

  // Development / test: allow common localhost origins
  const devOrigins = [
    'http://localhost:3000',
    'http://localhost:3001',
    'http://localhost:8081', // Expo dev server
    'http://localhost:19006', // Expo web
    'http://localhost:5173', // Vite
  ];

  // Merge any explicitly configured origins
  const allOrigins = [...new Set([...devOrigins, ...config.corsOrigins])];

  return {
    origin: allOrigins,
    credentials: true,
    optionsSuccessStatus: 200,
  };
}

module.exports = app;
