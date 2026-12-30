/**
 * SHERA AI — Search Provider Interface
 *
 * Adapter pattern for web search providers (Google, Bing, SerpAPI, etc.).
 *
 * STATUS: Not implemented in this phase.
 */

class SearchProvider {
  constructor(providerName) {
    this.providerName = providerName;
    this.configured = false;
  }

  /**
   * Perform a web search.
   * @param {string} query - Search query.
   * @param {Object} options - { limit, language, region, etc. }
   * @returns {Promise<Array>} - Array of { title, url, snippet }
   */
  async search(query, options = {}) {
    throw new Error(
      `Search Provider "${this.providerName}" not implemented in this phase.`
    );
  }
}

module.exports = { SearchProvider };
