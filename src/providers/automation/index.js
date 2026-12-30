/**
 * SHERA AI — Automation Provider Interface
 *
 * Interface for Android device automation commands relayed from the mobile app.
 * Actual automation runs on-device via native Kotlin modules.
 * The backend may coordinate or log automation requests.
 *
 * STATUS: Not implemented in this phase.
 */

class AutomationProvider {
  constructor(providerName) {
    this.providerName = providerName;
    this.configured = false;
  }

  /**
   * Execute an automation command.
   * @param {string} command - The automation command identifier.
   * @param {Object} params - Command parameters.
   * @returns {Promise<Object>} - { success, result }
   */
  async execute(command, params = {}) {
    throw new Error(
      `Automation Provider "${this.providerName}" not implemented in this phase.`
    );
  }

  /**
   * List available automation capabilities.
   * @returns {Promise<Array>} - Array of { command, description, requiresAuth }
   */
  async listCapabilities() {
    throw new Error(
      `Automation Provider "${this.providerName}" not implemented in this phase.`
    );
  }
}

module.exports = { AutomationProvider };
