/**
 * SHERA AI — Voice Authentication Provider Interface
 *
 * Adapter pattern for speaker verification (VXID, etc.).
 *
 * STATUS: Not implemented in this phase.
 */

class VoiceAuthProvider {
  constructor(providerName) {
    this.providerName = providerName;
    this.configured = false;
  }

  /**
   * Enroll a speaker voice profile.
   * @param {string} speakerId - Unique speaker identifier.
   * @param {Array<Buffer>} audioSamples - Array of audio enrollment samples.
   * @returns {Promise<Object>} - { success, profileId }
   */
  async enroll(speakerId, audioSamples) {
    throw new Error(
      `Voice Auth Provider "${this.providerName}" not implemented in this phase.`
    );
  }

  /**
   * Verify a speaker against an enrolled profile.
   * @param {string} speakerId - Speaker to verify against.
   * @param {Buffer} audio - Audio sample to verify.
   * @returns {Promise<Object>} - { verified, confidence, speakerId }
   */
  async verify(speakerId, audio) {
    throw new Error(
      `Voice Auth Provider "${this.providerName}" not implemented in this phase.`
    );
  }
}

let providerInstance = null;

function getVoiceAuthProvider() {
  if (!providerInstance) {
    const { VxidProvider } = require('./VxidProvider');
    providerInstance = new VxidProvider();
  }
  return providerInstance;
}

module.exports = {
  VoiceAuthProvider,
  getVoiceAuthProvider,
};
