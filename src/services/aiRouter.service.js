/**
 * SHERA AI — Centralized AI Provider Router Service (Phase 14D.1 Latency-Optimized)
 *
 * Features:
 *   - Configurable interactive primary timeout (default 4500ms) with AbortController propagation
 *   - Fast fallback timeout (default 6000ms)
 *   - Per-provider circuit breaker (opens after N consecutive transient failures, skips for cooldown)
 *   - Strict 401/403 separation (never retries invalid credentials repeatedly)
 *   - Zero automatic paid OpenAI fallback
 *   - Never executes a tool twice on failover
 */

const config = require('../config');
const logger = require('../utils/logger');
const { getAiProvider, AIProviderError } = require('../providers/ai');
const { toolRegistryService } = require('./toolRegistry.service');

class AIRouterService {
  constructor() {
    this.primaryProviderName = config.primaryAiProvider || 'groq';
    this.fallbackProviderName = config.fallbackAiProvider || 'gemini';
    this.primaryTimeoutMs = config.aiPrimaryTimeoutMs || 4500;
    this.fallbackTimeoutMs = config.aiFallbackTimeoutMs || 6000;
    this.breakerThreshold = config.aiCircuitBreakerThreshold || 2;
    this.breakerCooldownMs = config.aiCircuitBreakerCooldownMs || 60000;
    this.providerHealth = new Map(); // name -> { failures, openedUntil, lastError, lastLatencyMs }
  }

  _getHealth(name) {
    if (!this.providerHealth.has(name)) {
      this.providerHealth.set(name, {
        failures: 0,
        openedUntil: 0,
        lastError: null,
        lastLatencyMs: null,
      });
    }
    return this.providerHealth.get(name);
  }

  _isCircuitOpen(name) {
    const h = this._getHealth(name);
    if (h.openedUntil <= 0) return false;
    if (Date.now() >= h.openedUntil) {
      // Half-open: allow one probe
      h.openedUntil = 0;
      return false;
    }
    return true;
  }

  _recordSuccess(name, latencyMs) {
    const h = this._getHealth(name);
    h.failures = 0;
    h.openedUntil = 0;
    h.lastError = null;
    h.lastLatencyMs = latencyMs;
  }

  _recordFailure(name, errMessage, isTransient) {
    const h = this._getHealth(name);
    h.lastError = errMessage;
    if (isTransient) {
      h.failures += 1;
      if (h.failures >= this.breakerThreshold) {
        h.openedUntil = Date.now() + this.breakerCooldownMs;
        logger.warn(
          `[AIRouter] Circuit breaker OPEN for "${name}" after ${h.failures} failures (cooldown ${this.breakerCooldownMs}ms)`
        );
      }
    }
  }

  async chat(messages, options = {}) {
    return this.chatWithTools(messages, { ...options, disableTools: true });
  }

  async chatWithTools(messages, options = {}) {
    const { disableTools = false } = options;
    const attempts = [];

    const hasToolResultTurn = messages.some((m) => m.role === 'tool' || m.role === 'function');
    const getToolsForProvider = (name) => {
      if (disableTools && !hasToolResultTurn) return [];
      return name === 'gemini'
        ? toolRegistryService.getGeminiFunctionDeclarations()
        : toolRegistryService.getGroqTools();
    };

    const candidates = [
      { name: this.primaryProviderName, timeoutMs: options.timeoutMs || this.primaryTimeoutMs, isFallback: false },
      { name: this.fallbackProviderName, timeoutMs: options.fallbackTimeoutMs || this.fallbackTimeoutMs, isFallback: true },
    ].filter((c, i, arr) => c.name && arr.findIndex((x) => x.name === c.name) === i);

    for (const candidate of candidates) {
      // Never auto-route to paid OpenAI unless explicitly configured as primary/fallback
      let provider;
      try {
        provider = getAiProvider(candidate.name);
      } catch (err) {
        attempts.push({ provider: candidate.name, status: 'UNAVAILABLE', error: err.message });
        continue;
      }

      if (!provider || !provider.isConfigured()) {
        attempts.push({ provider: candidate.name, status: 'NOT_CONFIGURED', error: 'Provider not configured' });
        continue;
      }

      if (!candidate.isFallback && this._isCircuitOpen(candidate.name)) {
        logger.info(`[AIRouter] Skipping primary "${candidate.name}" (circuit breaker OPEN); routing directly to fallback.`);
        attempts.push({ provider: candidate.name, status: 'CIRCUIT_OPEN', error: 'Circuit breaker open' });
        continue;
      }

      const tools = getToolsForProvider(candidate.name);
      const t0 = Date.now();
      try {
        logger.info(
          `[AIRouter] Attempting ${candidate.isFallback ? 'fallback' : 'primary'} provider: ${candidate.name} (tools: ${tools.length}, timeout: ${candidate.timeoutMs}ms)`
        );
        const result = await provider.chatWithTools(messages, tools, {
          ...options,
          timeoutMs: candidate.timeoutMs,
        });
        const latencyMs = Date.now() - t0;
        this._recordSuccess(candidate.name, latencyMs);
        if (candidate.isFallback) {
          logger.info(`[AIRouter] Fallback to ${candidate.name} succeeded in ${latencyMs}ms. Model: ${result.model}`);
        }
        return {
          ...result,
          latencyMs,
          fallbackOccurred: candidate.isFallback,
        };
      } catch (err) {
        const latencyMs = Date.now() - t0;
        const statusCode = err.statusCode || 'UNKNOWN';
        const isAuthError = statusCode === 401 || statusCode === 403;
        const isRateLimit = statusCode === 429;
        const errorKind = isAuthError ? 'AUTH_ERROR' : isRateLimit ? 'RATE_LIMIT' : 'PROVIDER_ERROR';
        const isRetryable = err instanceof AIProviderError ? err.isRetryable : true;

        logger.warn(
          `[AIRouter] Provider ${candidate.name} failed in ${latencyMs}ms (${statusCode}, kind=${errorKind}, retryable=${isRetryable}): ${err.message}`
        );

        this._recordFailure(candidate.name, err.message, isRetryable && !isAuthError);
        attempts.push({
          provider: candidate.name,
          status: statusCode,
          kind: errorKind,
          latencyMs,
          error: err.message,
        });

        // Never retry invalid credentials (401/403) or bad requests (400) repeatedly
        if (!isRetryable || isAuthError) {
          throw err;
        }
      }
    }

    const failureReport = attempts
      .map((a) => `${a.provider} (${a.status}): ${a.error}`)
      .join(' | ');

    throw new Error(`All AI providers failed. [${failureReport}]`);
  }

  getStatus() {
    let primaryStatus = { name: this.primaryProviderName, configured: false, model: '', circuitOpen: false, lastLatencyMs: null };
    let fallbackStatus = { name: this.fallbackProviderName, configured: false, model: '', circuitOpen: false, lastLatencyMs: null };

    try {
      const p = getAiProvider(this.primaryProviderName);
      const hp = this._getHealth(this.primaryProviderName);
      primaryStatus.configured = p.isConfigured();
      primaryStatus.model = p.modelName;
      primaryStatus.circuitOpen = this._isCircuitOpen(this.primaryProviderName);
      primaryStatus.lastLatencyMs = hp.lastLatencyMs;
    } catch {}

    try {
      const f = getAiProvider(this.fallbackProviderName);
      const hf = this._getHealth(this.fallbackProviderName);
      fallbackStatus.configured = f.isConfigured();
      fallbackStatus.model = f.modelName;
      fallbackStatus.circuitOpen = this._isCircuitOpen(this.fallbackProviderName);
      fallbackStatus.lastLatencyMs = hf.lastLatencyMs;
    } catch {}

    return {
      primary: primaryStatus,
      fallback: fallbackStatus,
      activeRouter: 'AIRouterService',
      policy: 'fast_timeout_with_circuit_breaker',
      primaryTimeoutMs: this.primaryTimeoutMs,
      fallbackTimeoutMs: this.fallbackTimeoutMs,
    };
  }
}

module.exports = {
  AIRouterService,
  aiRouterService: new AIRouterService(),
};
