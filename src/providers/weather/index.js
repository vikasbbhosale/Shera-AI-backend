/**
 * SHERA AI — Weather Provider Interface
 *
 * Adapter pattern for weather data providers (OpenWeatherMap, etc.).
 *
 * STATUS: Not implemented in this phase.
 */

class WeatherProvider {
  constructor(providerName) {
    this.providerName = providerName;
    this.configured = false;
  }

  /**
   * Get current weather for a location.
   * @param {Object} location - { lat, lng } or city name string.
   * @param {Object} options - { units, language, etc. }
   * @returns {Promise<Object>} - { temperature, condition, humidity, wind, etc. }
   */
  async getCurrent(location, options = {}) {
    throw new Error(
      `Weather Provider "${this.providerName}" not implemented in this phase.`
    );
  }

  /**
   * Get weather forecast for a location.
   * @param {Object} location - { lat, lng } or city name string.
   * @param {Object} options - { days, units, language, etc. }
   * @returns {Promise<Array>} - Array of daily forecasts.
   */
  async getForecast(location, options = {}) {
    throw new Error(
      `Weather Provider "${this.providerName}" not implemented in this phase.`
    );
  }
}

module.exports = { WeatherProvider };
