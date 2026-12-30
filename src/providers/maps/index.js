/**
 * SHERA AI — Maps Provider Interface
 *
 * Adapter pattern for maps/geocoding providers (Google Maps, etc.).
 *
 * STATUS: Not implemented in this phase.
 */

class MapsProvider {
  constructor(providerName) {
    this.providerName = providerName;
    this.configured = false;
  }

  /**
   * Geocode an address to coordinates.
   * @param {string} address - Address string.
   * @returns {Promise<Object>} - { lat, lng, formattedAddress }
   */
  async geocode(address) {
    throw new Error(
      `Maps Provider "${this.providerName}" not implemented in this phase.`
    );
  }

  /**
   * Get directions between two points.
   * @param {Object} origin - { lat, lng } or address string.
   * @param {Object} destination - { lat, lng } or address string.
   * @param {Object} options - { mode, avoid, etc. }
   * @returns {Promise<Object>} - Directions with steps, distance, duration.
   */
  async getDirections(origin, destination, options = {}) {
    throw new Error(
      `Maps Provider "${this.providerName}" not implemented in this phase.`
    );
  }
}

module.exports = { MapsProvider };
