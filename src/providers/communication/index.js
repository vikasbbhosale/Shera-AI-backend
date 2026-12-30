/**
 * SHERA AI — Communication Provider Interface
 *
 * Adapter pattern for communication services (Twilio SMS/Voice, etc.).
 *
 * STATUS: Not implemented in this phase.
 */

class CommunicationProvider {
  constructor(providerName) {
    this.providerName = providerName;
    this.configured = false;
  }

  /**
   * Send an SMS message.
   * @param {string} to - Recipient phone number.
   * @param {string} body - Message text.
   * @param {Object} options - Provider-specific options.
   * @returns {Promise<Object>} - { success, messageId }
   */
  async sendSMS(to, body, options = {}) {
    throw new Error(
      `Communication Provider "${this.providerName}" not implemented in this phase.`
    );
  }

  /**
   * Initiate a phone call.
   * @param {string} to - Recipient phone number.
   * @param {Object} options - { twiml, url, etc. }
   * @returns {Promise<Object>} - { success, callId }
   */
  async makeCall(to, options = {}) {
    throw new Error(
      `Communication Provider "${this.providerName}" not implemented in this phase.`
    );
  }
}

module.exports = { CommunicationProvider };
