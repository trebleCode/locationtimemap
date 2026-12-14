const searchForm = document.querySelector('#searchForm');
const locationInput = document.querySelector('#locationInput');
const resetButton = document.querySelector('#resetButton');
const statusElement = document.querySelector('#status');
const resultElement = document.querySelector('#result');
const searchButton = document.querySelector('.search-button');
const googleKeyInput = document.querySelector('#googleKey');
const saveKeyButton = document.querySelector('#saveKey');
const themeButton = document.querySelector('#themeButton');
const mapFrameElement = document.querySelector('#mapFrame');
const placeNameElement = document.querySelector('#placeName');
const locationTypeElement = document.querySelector('#locationType');
const coordinatesElement = document.querySelector('#coordinates');
const localTimeElement = document.querySelector('#localTime');
const localDateElement = document.querySelector('#localDate');
const timezoneElement = document.querySelector('#timezone');
const utcTimeElement = document.querySelector('#utcTime');
const utcDateElement = document.querySelector('#utcDate');

let timerId = null;
let currentLocation = null;
let activeLookupController = null;
let clockFormatters = null;
const REQUEST_TIMEOUT_MS = 10000;
const utcTimeFormatter = new Intl.DateTimeFormat(undefined, {
  timeZone: 'UTC',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true
});
const utcDateFormatter = new Intl.DateTimeFormat(undefined, {
  timeZone: 'UTC',
  weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'
});

function setStatus(message, success = false) {
  statusElement.textContent = message;
  statusElement.classList.toggle('success', success);
}

function describeError(error) {
  if (typeof error === 'string' && error) return error;
  if (error && typeof error.message === 'string' && error.message) return error.message;
  return 'Unknown error';
}

function parseCoordinates(value) {
  return LocationTimeUtils.parseCoordinates(value);
}

async function fetchJsonWithTimeout(url, options = {}, serviceName = 'Location service') {
  const parentSignal = options.signal;
  const controller = new AbortController();
  const forwardAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort();
    } else {
      parentSignal.addEventListener('abort', forwardAbort, { once: true });
    }
  }
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) {
      throw new Error(`${serviceName} unavailable (HTTP ${response.status}).`);
    }
    try {
      return await response.json();
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new Error(`${serviceName} returned an invalid response.`);
    }
  } catch (error) {
    if (!parentSignal?.aborted && controller.signal.aborted) {
      throw new Error(`${serviceName} request timed out. Check your internet connection and try again.`);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
    parentSignal?.removeEventListener('abort', forwardAbort);
  }
}

async function geocodeWithGoogle(query, apiKey, signal) {
  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
  url.searchParams.set('address', query);
  url.searchParams.set('key', apiKey);
  const data = await fetchJsonWithTimeout(url, { signal }, 'Google Geocoding');
  if (data?.status === 'ZERO_RESULTS') throw new Error('No matching place found.');
  if (data?.status !== 'OK' || !Array.isArray(data.results) || !data.results.length) {
    throw new Error(`Google Geocoding failed (${data?.status || 'invalid response'}).`);
  }
  const result = data.results[0];
  if (!result || typeof result !== 'object') throw new Error('Google Geocoding returned an invalid place result.');
  return LocationTimeUtils.createLocationResult(
    result.geometry?.location?.lat,
    result.geometry?.location?.lng,
    result.formatted_address
  );
}

async function geocodeWithOpenMeteo(query, signal) {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', query);
  url.searchParams.set('count', '5');
  url.searchParams.set('language', 'en');
  url.searchParams.set('format', 'json');
  const data = await fetchJsonWithTimeout(url, { signal }, 'Open-Meteo geocoding');
  if (!Array.isArray(data?.results) || !data.results.length) throw new Error('No matching place found.');
  const result = data.results[0];
  if (!result || typeof result !== 'object') throw new Error('Open-Meteo returned an invalid place result.');
  const parts = [result.name, result.admin1, result.country].filter((part) => typeof part === 'string' && part.trim());
  return LocationTimeUtils.createLocationResult(
    result.latitude,
    result.longitude,
    [...new Set(parts)].join(', '),
    result.timezone
  );
}

async function geocodeWithNominatim(query, signal) {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', query);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', '1');
  url.searchParams.set('addressdetails', '1');
  const data = await fetchJsonWithTimeout(url, {
    headers: { 'Accept-Language': 'en' },
    signal
  }, 'OpenStreetMap address lookup');
  if (!Array.isArray(data) || !data.length) throw new Error('No matching place found.');
  const result = data[0];
  if (!result || typeof result !== 'object') throw new Error('OpenStreetMap returned an invalid place result.');
  return LocationTimeUtils.createLocationResult(result.lat, result.lon, result.display_name);
}

async function lookupTimezone(latitude, longitude, signal) {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', latitude);
  url.searchParams.set('longitude', longitude);
  url.searchParams.set('timezone', 'auto');
  const data = await fetchJsonWithTimeout(url, { signal }, 'Timezone lookup');
  if (typeof data?.timezone !== 'string' || !data.timezone.trim()) {
    throw new Error('Timezone lookup returned no time zone.');
  }
  return data.timezone;
}

function classifyLocation(query, result) {
  return LocationTimeUtils.classifyLocation(query, result);
}

function createClockFormatters(timezone) {
  return {
    timezone,
    timezoneLabel: timezone.replace(/_/g, ' '),
    localTime: new Intl.DateTimeFormat(undefined, {
      timeZone: timezone,
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true
    }),
    localDate: new Intl.DateTimeFormat(undefined, {
      timeZone: timezone,
      weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'
    })
  };
}

function updateClocks() {
  if (!currentLocation) return;
  const now = new Date();
  const timezone = currentLocation.timezone || 'UTC';
  if (!clockFormatters || clockFormatters.timezone !== timezone) {
    clockFormatters = createClockFormatters(timezone);
  }
  localTimeElement.textContent = clockFormatters.localTime.format(now);
  localDateElement.textContent = clockFormatters.localDate.format(now);
  timezoneElement.textContent = clockFormatters.timezoneLabel;
  utcTimeElement.textContent = utcTimeFormatter.format(now);
  utcDateElement.textContent = utcDateFormatter.format(now);
}

function setMap(latitude, longitude, locationType) {
  const bounds = LocationTimeUtils.getMapBounds(latitude, longitude, locationType);
  const bbox = [bounds.west, bounds.south, bounds.east, bounds.north].map((value) => value.toFixed(5)).join('%2C');
  mapFrameElement.src = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${bounds.markerLatitude}%2C${longitude}`;
}

async function showLocation(query) {
  activeLookupController?.abort();
  const controller = new AbortController();
  activeLookupController = controller;

  if (timerId) clearInterval(timerId);
  timerId = null;
  currentLocation = null;
  resultElement.classList.add('hidden');
  mapFrameElement.src = 'about:blank';

  const coordinates = parseCoordinates(query);
  let result;

  setStatus('Looking up location…');
  searchButton.disabled = true;

  try {
    if (coordinates) {
      result = LocationTimeUtils.createLocationResult(
        coordinates.latitude,
        coordinates.longitude,
        `${coordinates.latitude.toFixed(5)}, ${coordinates.longitude.toFixed(5)}`
      );
    } else {
      const { googleKey } = await getStoredValues('googleKey');
      const searchQuery = LocationTimeUtils.normalizeSearchQuery(query);
      if (googleKey) {
        result = await geocodeWithGoogle(searchQuery, googleKey, controller.signal);
      } else {
        let openMeteoError;
        try {
          result = await geocodeWithOpenMeteo(searchQuery, controller.signal);
        } catch (error) {
          if (error.name === 'AbortError') throw error;
          openMeteoError = error;
        }
        if (openMeteoError) {
          try {
            result = await geocodeWithNominatim(searchQuery, controller.signal);
          } catch (error) {
            if (error.name === 'AbortError') throw error;
            throw new Error(`Location lookup failed. Open-Meteo: ${openMeteoError.message} OpenStreetMap: ${error.message}`);
          }
        }
      }
    }

    const timezone = result.timezone || await lookupTimezone(result.latitude, result.longitude, controller.signal);
    if (controller.signal.aborted || activeLookupController !== controller) return;
    currentLocation = LocationTimeUtils.createLocationResult(
      result.latitude,
      result.longitude,
      result.name,
      timezone
    );
    const locationType = classifyLocation(query, currentLocation);

    placeNameElement.textContent = currentLocation.name;
    locationTypeElement.textContent = locationType;
    coordinatesElement.textContent = `${currentLocation.latitude.toFixed(5)}, ${currentLocation.longitude.toFixed(5)}`;
    setMap(currentLocation.latitude, currentLocation.longitude, locationType);
    resultElement.classList.remove('hidden');
    setStatus(`Located ${currentLocation.name}`, true);
    updateClocks();
    timerId = setInterval(updateClocks, 1000);
  } catch (error) {
    if (activeLookupController === controller && error.name !== 'AbortError') {
      setStatus(error.message || 'Unable to find that location');
    }
  } finally {
    if (activeLookupController === controller) {
      activeLookupController = null;
      searchButton.disabled = false;
    }
  }
}

function applyTheme(theme) {
  const selectedTheme = theme === 'light' ? 'light' : 'dark';
  document.body.dataset.theme = selectedTheme;
  const isDark = selectedTheme === 'dark';
  themeButton.setAttribute('aria-pressed', String(isDark));
  themeButton.setAttribute('title', isDark ? 'Switch to light mode' : 'Switch to dark mode');
  themeButton.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
}

themeButton.addEventListener('click', async () => {
  const nextTheme = document.body.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(nextTheme);
  try {
    await setStoredValues({ theme: nextTheme });
  } catch (error) {
    setStatus(`Theme changed but could not be saved: ${describeError(error)}`);
  }
});

searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const query = locationInput.value.trim();
  if (!query) {
    setStatus('Enter a location to begin');
    locationInput.focus();
    return;
  }
  showLocation(query);
});

resetButton.addEventListener('click', () => {
  activeLookupController?.abort();
  activeLookupController = null;
  if (timerId) clearInterval(timerId);
  timerId = null;
  currentLocation = null;
  clockFormatters = null;
  locationInput.value = '';
  searchButton.disabled = false;
  resultElement.classList.add('hidden');
  setStatus('');
  mapFrameElement.src = 'about:blank';
  locationInput.focus();
});

document.querySelectorAll('[data-example]').forEach((button) => {
  button.addEventListener('click', () => {
    locationInput.value = button.dataset.example;
    locationInput.focus();
  });
});

saveKeyButton.addEventListener('click', async () => {
  const googleKey = googleKeyInput.value.trim();
  try {
    await setStoredValues({ googleKey });
    setStatus(googleKey ? 'Google geocoding key saved' : 'Google geocoding key removed', true);
    googleKeyInput.value = '';
    googleKeyInput.placeholder = googleKey ? 'Key saved' : 'AIza…';
  } catch (error) {
    setStatus(`Could not save Google geocoding settings: ${describeError(error)}`);
  }
});

async function getStoredValues(keys) {
  return getExtensionStorage().get(keys);
}

async function setStoredValues(values) {
  await getExtensionStorage().set(values);
}

function getExtensionStorage() {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    throw new Error('Chrome extension storage is unavailable. Open this page from the installed extension.');
  }
  return chrome.storage.local;
}

getStoredValues(['googleKey', 'theme']).then(({ googleKey, theme }) => {
  applyTheme(theme || 'dark');
  if (googleKey) googleKeyInput.placeholder = 'Key saved';
}).catch((error) => {
  setStatus(`Could not load saved settings: ${describeError(error)}`);
});
