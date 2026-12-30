/**
 * SHERA AI — VXID Voice Authentication Provider
 *
 * Official Integration with VXID Voice Identity Infrastructure (https://vxid.dev).
 * Provides speaker verification and biometric voiceprint matching.
 *
 * SECURITY:
 *   - API keys exist ONLY on the backend.
 *   - Never logs keys or returns biometric embeddings to client.
 *   - Fails closed on network/service errors (never authorizes offline).
 *   - Strict policy: REVIEW is never treated as PASS.
 */

const FormData = require('form-data');
const config = require('../../config');
const logger = require('../../utils/logger');
const { VoiceAuthProvider } = require('./index');

class VxidProvider extends VoiceAuthProvider {
  constructor(options = {}) {
    super('vxid');
    this.apiKey = options.apiKey || config.vxidApiKey;
    this.baseUrl = (options.baseUrl || config.vxidBaseUrl || 'https://vxid.dev').replace(/\/$/, '');
    this.subjectId = options.subjectId || config.vxidSubjectId || 'shera-admin-primary';
    this.isTestKey = (this.apiKey || '').startsWith('vx_test_');
    this.configured = !!this.apiKey;
    this.timeoutMs = options.timeoutMs || 15000;
  }

  /**
   * Helper: Ensure provider is configured before issuing API calls.
   */
  _ensureConfigured() {
    if (!this.configured) {
      throw new Error('VXID provider is not configured. Missing VXID_API_KEY.');
    }
  }

  /**
   * Enroll a subject voiceprint using audio.
   *
   * @param {string} subjectId - Unique subject identifier (default: shera-admin-primary).
   * @param {Buffer} audioBuffer - Audio buffer (minimum 10 seconds).
   * @param {string} [filename='enrollment.wav'] - Filename hint for multipart form.
   * @param {string} [subjectName='Shera Admin'] - Human readable display name.
   * @returns {Promise<Object>} Safe enrollment summary.
   */
  async enroll(subjectId, audioBuffer, filename = 'enrollment.wav', subjectName = 'Shera Admin') {
    this._ensureConfigured();

    const targetSubjectId = subjectId || this.subjectId;
    logger.info(`[VXID] Initiating voice enrollment for subject: ${targetSubjectId} (${this.isTestKey ? 'TEST MODE' : 'LIVE MODE'})`);

    const form = new FormData();
    form.append('audio', audioBuffer, { filename, contentType: 'audio/wav' });
    form.append('subject_id', targetSubjectId);
    form.append('subject_name', subjectName);

    try {
      const url = `${this.baseUrl}/v1/subjects/enroll`;
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'X-API-Key': this.apiKey,
          ...form.getHeaders(),
        },
        body: form.getBuffer(),
        signal: AbortSignal.timeout(this.timeoutMs * 2), // Allow up to 30s for enrollment processing
      });

      const responseText = await response.text();
      let responseJson = {};
      try {
        responseJson = JSON.parse(responseText);
      } catch (_) {
        responseJson = { raw: responseText };
      }

      if (!response.ok) {
        const errorDetail = responseJson.detail || responseJson.message || `HTTP ${response.status}`;
        logger.error(`[VXID] Voice enrollment failed: ${errorDetail}`);
        throw new Error(`VXID enrollment failed: ${errorDetail}`);
      }

      logger.info(`[VXID] Successfully enrolled subject: ${targetSubjectId}`);
      return {
        success: true,
        subjectId: targetSubjectId,
        subjectName,
        enrolledAt: new Date().toISOString(),
        isTestKey: this.isTestKey,
        provider: 'vxid',
      };
    } catch (err) {
      if (err.name === 'TimeoutError') {
        logger.error('[VXID] Enrollment request timed out');
        throw new Error('VXID enrollment timed out.');
      }
      logger.error(`[VXID] Enrollment error: ${err.message}`);
      throw err;
    }
  }

  /**
   * Verify an audio sample against an enrolled subject.
   *
   * @param {string} subjectId - Enrolled subject identifier.
   * @param {Buffer} audioBuffer - Live verification audio sample.
   * @param {string} [filename='verify.wav'] - Filename hint for multipart form.
   * @returns {Promise<Object>} Normalized verification verdict and authorization decision.
   */
  async verify(subjectId, audioBuffer, filename = 'verify.wav') {
    if (!this.configured) {
      logger.warn('[VXID] Verification attempted but provider is unconfigured. Failing closed.');
      return {
        authorized: false,
        verdict: 'FAIL',
        confidence: 0,
        reasonCode: 'PROVIDER_UNCONFIGURED',
        message: 'Voice authentication service is unconfigured.',
        isTestKey: false,
      };
    }

    const targetSubjectId = subjectId || this.subjectId;
    logger.info(`[VXID] Verifying voice sample against subject: ${targetSubjectId}`);

    const form = new FormData();
    form.append('audio', audioBuffer, { filename, contentType: 'audio/wav' });
    form.append('subject_id', targetSubjectId);

    try {
      const url = `${this.baseUrl}/v1/subjects/verify`;
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'X-API-Key': this.apiKey,
          ...form.getHeaders(),
        },
        body: form.getBuffer(),
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      const responseText = await response.text();
      let resJson = {};
      try {
        resJson = JSON.parse(responseText);
      } catch (_) {
        resJson = { raw: responseText };
      }

      if (!response.ok) {
        const errorDetail = resJson.detail || resJson.message || `HTTP ${response.status}`;
        logger.error(`[VXID] Verification API error: ${errorDetail}`);
        return {
          authorized: false,
          verdict: 'FAIL',
          confidence: 0,
          reasonCode: 'API_ERROR',
          message: `Verification service error: ${errorDetail}`,
          isTestKey: this.isTestKey,
        };
      }

      const rawVerdict = (
        resJson.session_verdict ||
        (resJson.check && resJson.check.verdict) ||
        resJson.verdict ||
        'FAIL'
      ).toUpperCase();

      const confidence =
        typeof resJson.check?.combined_score === 'number'
          ? resJson.check.combined_score
          : typeof resJson.confidence === 'number'
          ? resJson.confidence
          : 0;

      const layers = Array.isArray(resJson.check?.layers) ? resJson.check.layers : [];

      // ── Core Security Decision ──
      // PASS: Authorized Admin Speaker
      // REVIEW: Treat as NOT authorized (Never fail open)
      // FAIL: Speaker Mismatch / Unauthorized
      let authorized = false;
      let reasonCode = 'UNKNOWN';
      let message = '';

      if (rawVerdict === 'PASS') {
        authorized = true;
        reasonCode = 'ADMIN_CONFIRMED';
        message = 'Admin speaker verified successfully.';
      } else if (rawVerdict === 'REVIEW') {
        authorized = false;
        reasonCode = 'REVIEW_REQUIRED';
        message = 'Voice confidence threshold marginal. Action requires manual review.';
      } else {
        authorized = false;
        reasonCode = 'SPEAKER_MISMATCH';
        message = 'Voice verification failed. Speaker is not the authorized admin.';
      }

      logger.info(`[VXID] Verification decision: verdict=${rawVerdict} authorized=${authorized} confidence=${confidence.toFixed(2)}`);

      return {
        authorized,
        verdict: rawVerdict,
        confidence,
        reasonCode,
        message,
        layers,
        isTestKey: this.isTestKey,
      };
    } catch (err) {
      logger.error(`[VXID] Network or verification failure: ${err.message}. Failing closed.`);
      return {
        authorized: false,
        verdict: 'FAIL',
        confidence: 0,
        reasonCode: 'NETWORK_ERROR',
        message: 'Could not connect to verification server. Offline authorization denied.',
        isTestKey: this.isTestKey,
      };
    }
  }

  /**
   * List enrolled subjects to inspect current state.
   */
  async listSubjects() {
    this._ensureConfigured();
    const url = `${this.baseUrl}/v1/subjects`;
    const res = await fetch(url, {
      headers: { 'X-API-Key': this.apiKey },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`Failed to list VXID subjects: HTTP ${res.status}`);
    }
    return res.json();
  }

  /**
   * Delete an enrolled subject (e.g. for re-enrollment or privacy).
   */
  async deleteSubject(subjectId) {
    this._ensureConfigured();
    const targetSubjectId = subjectId || this.subjectId;
    const url = `${this.baseUrl}/v1/subjects/${targetSubjectId}`;
    const res = await fetch(url, {
      method: 'DELETE',
      headers: { 'X-API-Key': this.apiKey },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return res.ok;
  }
}

module.exports = { VxidProvider };
