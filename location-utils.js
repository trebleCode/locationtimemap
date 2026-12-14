(function attachLocationUtils(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.LocationTimeUtils = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createLocationUtils() {
  const US_STATE_NAMES = new Set([
    'Alabama','Alaska','Arizona','Arkansas','California','Colorado','Connecticut','Delaware','Florida','Georgia','Hawaii','Idaho','Illinois','Indiana','Iowa','Kansas','Kentucky','Louisiana','Maine','Maryland','Massachusetts','Michigan','Minnesota','Mississippi','Missouri','Montana','Nebraska','Nevada','New Hampshire','New Jersey','New Mexico','New York','North Carolina','North Dakota','Ohio','Oklahoma','Oregon','Pennsylvania','Rhode Island','South Carolina','South Dakota','Tennessee','Texas','Utah','Vermont','Virginia','Washington','West Virginia','Wisconsin','Wyoming',
    'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'
  ]);
  const US_STATES = US_STATE_NAMES;
  const US_STATES_LOWER = new Set([...US_STATES].map((state) => state.toLowerCase()));
  const MAX_MAP_LATITUDE = 85.05112878;

  function normalizeCoordinate(value) {
    if (typeof value === 'number') return value;
    if (typeof value !== 'string') return NaN;
    const normalized = value.trim();
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(normalized)) return NaN;
    return Number(normalized);
  }

  /**
   * @typedef {Object} LocationResult
   * @property {number} latitude
   * @property {number} longitude
   * @property {string} name
   * @property {string|null} timezone
   */

  /** @returns {LocationResult} */
  function createLocationResult(latitude, longitude, name, timezone = null) {
    const normalizedLatitude = normalizeCoordinate(latitude);
    const normalizedLongitude = normalizeCoordinate(longitude);
    if (!Number.isFinite(normalizedLatitude) || normalizedLatitude < -90 || normalizedLatitude > 90 ||
        !Number.isFinite(normalizedLongitude) || normalizedLongitude < -180 || normalizedLongitude > 180) {
      throw new Error('The location service returned invalid coordinates.');
    }
    if (typeof name !== 'string' || !name.trim()) {
      throw new Error('The location service did not return a place name.');
    }
    if (timezone !== null && typeof timezone !== 'string') {
      throw new Error('The location service returned an invalid time zone.');
    }
    const normalizedTimezone = timezone && timezone.trim() ? timezone.trim() : null;
    if (normalizedTimezone) {
      try {
        new Intl.DateTimeFormat(undefined, { timeZone: normalizedTimezone });
      } catch {
        throw new Error('The location service returned an unsupported time zone.');
      }
    }
    return {
      latitude: normalizedLatitude,
      longitude: normalizedLongitude,
      name: name.trim(),
      timezone: normalizedTimezone
    };
  }

  function parseCoordinates(value) {
    const match = String(value).trim().match(/^([+-]?\d{1,2}(?:\.\d+)?),\s*([+-]?\d{1,3}(?:\.\d+)?)$/);
    if (!match) return null;
    const latitude = Number(match[1]);
    const longitude = Number(match[2]);
    return Number.isFinite(latitude) && Number.isFinite(longitude) &&
      latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180
      ? { latitude, longitude }
      : null;
  }

  function classifyLocation(query, result) {
    const value = String(query).trim();
    if (parseCoordinates(value)) return 'Coordinates';
    if (/^\d{5}(?:-\d{4})?$/.test(value)) return 'US ZIP code';
    if (/\d/.test(value)) return 'Street address';
    if (/^(us|usa|united states)$/i.test(value)) return 'Country';
    if (isUsState(value)) return 'State / province';
    if (value.includes(',')) return 'Region / country';
    if (/^[A-Za-z][A-Za-z .'-]*$/.test(value)) return 'Country / place';
    if (result && result.name) return 'Street address';
    return 'Location';
  }

  function normalizeSearchQuery(value) {
    let query = String(value).trim();
    if (!query) return '';

    query = query.replace(/,\s*US(?:A)?$/i, ', USA');
    if (!query.includes(',')) {
      if (isUsState(query)) {
        query += ', USA';
      }
    } else {
      const commaIndex = query.indexOf(',');
      const first = query.slice(0, commaIndex).trim();
      const rest = query.slice(commaIndex + 1).trim();
      if (/^USA?$/i.test(rest)) query = first + ', USA';
    }
    return query;
  }

  function getMapDelta(locationType) {
    if (locationType === 'US ZIP code') return 0.12;
    if (locationType === 'Coordinates') return 0.02;
    if (locationType === 'Country') return 8;
    if (locationType === 'Region / country' || locationType === 'Country / place') return 1.5;
    return 0.012;
  }

  function getMapBounds(latitude, longitude, locationType) {
    const normalizedLatitude = Number(latitude);
    const normalizedLongitude = Number(longitude);
    if (!Number.isFinite(normalizedLatitude) || normalizedLatitude < -90 || normalizedLatitude > 90 ||
        !Number.isFinite(normalizedLongitude) || normalizedLongitude < -180 || normalizedLongitude > 180) {
      throw new Error('Map coordinates are out of range.');
    }

    const mapLatitude = Math.max(-MAX_MAP_LATITUDE, Math.min(MAX_MAP_LATITUDE, normalizedLatitude));
    const latitudeDelta = getMapDelta(locationType);
    const longitudeScale = Math.max(Math.cos(mapLatitude * Math.PI / 180), 0.01);
    const longitudeDelta = Math.min(180, latitudeDelta / longitudeScale);
    return {
      west: Math.max(-180, normalizedLongitude - longitudeDelta),
      south: Math.max(-MAX_MAP_LATITUDE, mapLatitude - latitudeDelta),
      east: Math.min(180, normalizedLongitude + longitudeDelta),
      north: Math.min(MAX_MAP_LATITUDE, mapLatitude + latitudeDelta),
      markerLatitude: mapLatitude
    };
  }

  function isUsState(value) {
    const normalized = String(value).trim().toLowerCase();
    return US_STATES_LOWER.has(normalized);
  }

  return { createLocationResult, parseCoordinates, classifyLocation, normalizeSearchQuery, getMapDelta, getMapBounds, US_STATE_NAMES, isUsState };
});
