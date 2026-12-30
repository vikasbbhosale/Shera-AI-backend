# SHERA AI — Backend

## Overview
Node.js + Express API server for SHERA AI.

## Setup

### Prerequisites
- Node.js 18+ (tested with v22.23.2)
- npm 9+ (tested with 11.7.0)
- MongoDB (optional in development, required in production)

### Installation

```bash
cd backend
npm install
```

### Environment Configuration

```bash
# Copy the example env file
cp .env.example .env

# Edit .env and fill in your values
# NEVER commit the .env file
```

### Running

```bash
# Development (with auto-reload)
npm run dev

# Production
npm start
```

### Verify

```bash
# Health check
curl http://localhost:3000/api/health

# API v1 root
curl http://localhost:3000/api/v1

# AI Router diagnostics
curl http://localhost:3000/api/v1/ai/status

# Conversational AI Chat
curl -X POST http://localhost:3000/api/v1/ai/chat \
  -H "Content-Type: application/json" \
  -d '{"message": "Hello Shera, who are you?"}'
```

## Architecture

```
src/
├── config/
│   ├── index.js         # Centralized env configuration + validation
│   └── database.js      # MongoDB connection lifecycle (Mongoose)
├── controllers/
│   └── health.controller.js  # Health endpoint handler
├── middleware/
│   ├── errorHandler.js  # Global error handler (safe in production)
│   └── requestLogger.js # Morgan HTTP request logging
├── models/              # Database models (future)
├── providers/           # External service adapters
│   ├── ai/              # OpenAI / Gemini / Ollama
│   ├── speech/          # Whisper / STT
│   ├── tts/             # ElevenLabs / TTS
│   ├── voice-auth/      # VXID / speaker verification
│   ├── search/          # Web search
│   ├── maps/            # Google Maps
│   ├── weather/         # Weather data
│   ├── communication/   # Twilio SMS/Voice
│   └── automation/      # Android automation coordination
├── routes/
│   ├── health.routes.js # GET /api/health (unversioned)
│   └── v1.routes.js     # /api/v1/* versioned routes
├── services/            # Business logic (future)
├── utils/
│   └── logger.js        # Structured JSON logger
├── app.js               # Express application setup
└── server.js            # Server entry + lifecycle management
```

## API Endpoints

| Method | Path | Description | Status |
|--------|------|-------------|--------|
| GET | `/` | Service info | ✅ Active |
| GET | `/api/health` | Health check with DB and provider status | ✅ Active |
| GET | `/api/v1` | API v1 root info | ✅ Active |
| POST | `/api/v1/speech/transcribe` | Multilingual STT (Groq Whisper) | ✅ Active |
| GET | `/api/v1/auth/voice/status` | Voice Auth provider & admin status | ✅ Active |
| POST | `/api/v1/auth/action/evaluate` | Shera Action Gate intent risk evaluation | ✅ Active |
| POST | `/api/v1/auth/voice/verify` | Speaker verification against enrolled admin (VXID) | ✅ Active |
| POST | `/api/v1/auth/voice/enroll` | Enroll primary admin voice profile (VXID) | ✅ Active |
| GET | `/api/v1/ai/tools` | List registered tools, risk tiers, and execution layers | ✅ Active |
| GET | `/api/v1/ai/status` | AI brain router status and model diagnostics | ✅ Active |
| POST | `/api/v1/ai/chat` | Conversational AI chat with 8 companion modes, whitelisted formatting prefs, tool calling & device result handling | ✅ Active |
| GET | `/api/v1/tts/voices` | Discover ElevenLabs & Indian voice options | ✅ Active |
| POST | `/api/v1/tts/synthesize` | Region-aware Indian TTS router & speech normalization | ✅ Active |
| GET | `/api/v1/proactive/status` | Phase 14D proactive engine capabilities & modes | ✅ Active |
| POST | `/api/v1/proactive/evaluate` | Evaluate verified context for proactive suggestions | ✅ Active |
| POST | `/api/v1/proactive/accept` | Revalidate accepted suggestion through Action Gate | ✅ Active |
| POST | `/api/v1/proactive/parse-reminder` | Timezone-aware multilingual reminder parser (`DAILY`/`WEEKLY`/`MONTHLY`/`CUSTOM`) | ✅ Active |
| POST | `/api/v1/proactive/parse-task` | Multilingual task command parser | ✅ Active |
| GET | `/api/v1/learning/status` | Phase 15D learning roadmap generator status | ✅ Active |
| POST | `/api/v1/learning/generate-roadmap` | Consent-gated AI learning roadmap (zero persistence, strict schema) | ✅ Active |

## Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `NODE_ENV` | No | `development` | `development`, `test`, or `production` |
| `PORT` | No | `3000` | Server port (1–65535) |
| `BACKEND_PUBLIC_URL` | No | `http://localhost:3000` | Public URL for clients |
| `CORS_ORIGINS` | No | _(empty)_ | Comma-separated allowed origins. Dev adds localhost defaults. |
| `MONGODB_URI` | Prod only | _(empty)_ | MongoDB connection string |

See `.env.example` for the complete list including future provider keys.

## MongoDB

### Development
MongoDB is optional. The server starts without a database and reports `database.status: "not configured"` in the health endpoint.

### Production
`MONGODB_URI` is required. The server will fail to start if it's missing or if the connection fails.

### Connection String Format
```
mongodb+srv://username:password@cluster.mongodb.net/shera?retryWrites=true&w=majority
```

## CORS

### Development
Automatically allows common localhost origins:
- `http://localhost:3000`, `:3001`, `:8081`, `:19006`, `:5173`
- Plus any origins in `CORS_ORIGINS`

### Production
Only origins listed in `CORS_ORIGINS` are allowed. If empty, all cross-origin requests are blocked.

```env
CORS_ORIGINS=https://admin.shera.example.com,https://app.shera.example.com
```

## Server Lifecycle

### Startup
1. Load and validate configuration
2. Connect to MongoDB (if configured)
3. Start HTTP server

### Shutdown (SIGTERM / SIGINT)
1. Stop accepting new HTTP requests
2. Close MongoDB connection
3. Exit gracefully

## Production Deployment (Render)

The backend is configured for deployment on [Render](https://render.com) using the project-level `render.yaml` Blueprint or manual Web Service creation.

### Option A: Blueprint Deploy (Recommended)
1. Push the repository to GitHub:
   ```bash
   git remote add origin https://github.com/<your-user>/<repo-name>.git
   git branch -M main
   git push -u origin main
   ```
2. In the [Render Dashboard](https://dashboard.render.com), click **New** → **Blueprint**.
3. Select your GitHub repository. Render reads `render.yaml` and provisions `shera-backend`.
4. Under Environment Settings in Render, set your secret:
   - `MONGODB_URI`: `<your MongoDB Atlas connection string>`
   - `BACKEND_PUBLIC_URL`: `https://shera-backend.onrender.com` (your generated Render URL)
   - `CORS_ORIGINS`: Your frontend/mobile web domains (or left empty for mobile app direct access)

### Option B: Manual Web Service Setup
- **Type**: Web Service
- **Root Directory**: `backend`
- **Environment**: Node
- **Build Command**: `npm install`
- **Start Command**: `npm start`
- **Health Check Path**: `/api/health`
- **Environment Variables**:
  - `NODE_ENV=production`
  - `MONGODB_URI=<your MongoDB Atlas connection string>`
  - `BACKEND_PUBLIC_URL=https://<your-service>.onrender.com`
  - `CORS_ORIGINS=<allowed-origins>`

### Production Health Verification
Once deployed, verify your public HTTPS endpoint:
```bash
curl https://<your-service>.onrender.com/api/health
```
Expected response:
```json
{
  "success": true,
  "service": "shera-backend",
  "version": "0.1.0",
  "environment": "production",
  "database": {
    "status": "connected"
  }
}
```

## Security
- All secrets in `.env` — never hardcoded
- No secret values logged (URIs, keys, tokens)
- Stack traces only shown in development mode
- Error messages sanitized in production
- Helmet security headers enabled
- CORS restricted in production
- Config validation fails fast on invalid production setup
