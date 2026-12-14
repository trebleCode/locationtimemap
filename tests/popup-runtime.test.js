const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const utils = require(path.resolve(__dirname, '..', 'location-utils.js'));

class FakeElement {
  constructor(classes = []) {
    this.listeners = new Map();
    this.classes = new Set(classes);
    this.attributes = new Map();
    this.textContent = '';
    this.classList = {
      add: (...names) => names.forEach((name) => this.classes.add(name)),
      remove: (...names) => names.forEach((name) => this.classes.delete(name)),
      contains: (name) => this.classes.has(name),
      toggle: (name, force) => {
        const shouldAdd = force === undefined ? !this.classes.has(name) : force;
        if (shouldAdd) this.classes.add(name);
        else this.classes.delete(name);
        return shouldAdd;
      }
    };
  }

  addEventListener(type, listener) {
    this.listeners.set(type, listener);
  }

  dispatch(type) {
    this.listeners.get(type)?.({ preventDefault() {} });
  }

  setAttribute(name, value) {
    this.attributes.set(name, value);
  }

  focus() {}
}

function loadPopup(fetch, timeoutDelayMs = 10000, storage = null) {
  const selectors = [
    '#searchForm', '#locationInput', '#resetButton', '#status', '#result',
    '.search-button', '#googleKey', '#saveKey', '#themeButton', '#mapFrame',
    '#localTime', '#localDate', '#timezone', '#utcTime', '#utcDate',
    '#placeName', '#locationType', '#coordinates'
  ];
  const elements = new Map(selectors.map((selector) => [
    selector,
    new FakeElement(selector === '#result' ? ['hidden'] : [])
  ]));
  let queryCount = 0;
  let formatterCount = 0;
  let clockTick = null;
  const document = {
    body: { dataset: { theme: 'dark' } },
    querySelector: (selector) => {
      queryCount += 1;
      return elements.get(selector);
    },
    querySelectorAll: () => []
  };
  const source = fs.readFileSync(path.resolve(__dirname, '..', 'popup.js'), 'utf8');
  const testIntl = {
    DateTimeFormat: function DateTimeFormat(...args) {
      formatterCount += 1;
      return new Intl.DateTimeFormat(...args);
    }
  };

  const context = {
    document,
    LocationTimeUtils: utils,
    URL,
    AbortController,
    Intl: testIntl,
    Date,
    fetch,
    setTimeout: (callback) => setTimeout(callback, timeoutDelayMs),
    clearTimeout,
    setInterval: (callback) => {
      clockTick = callback;
      return 1;
    },
    clearInterval
  };
  if (storage !== false) {
    context.chrome = {
      storage: {
        local: storage || {
          get: async () => ({}),
          set: async () => {}
        }
      }
    };
  }
  vm.runInNewContext(source, context);

  return {
    elements,
    getQueryCount: () => queryCount,
    getFormatterCount: () => formatterCount,
    tickClock: () => clockTick?.()
  };
}

function response(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data
  };
}

async function waitFor(predicate) {
  const deadline = Date.now() + 1000;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error('Timed out waiting for popup state.');
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

test('Popup shows a successful geocoding result and map', async () => {
  const { elements } = loadPopup(async () => response({
    results: [{ latitude: 42.36, longitude: -71.06, name: 'Boston', timezone: 'America/New_York' }]
  }));
  elements.get('#locationInput').value = 'Boston';
  elements.get('#searchForm').dispatch('submit');

  await waitFor(() => elements.get('#status').textContent === 'Located Boston');
  assert.equal(elements.get('#placeName').textContent, 'Boston');
  assert.equal(elements.get('#timezone').textContent, 'America/New York');
  assert.equal(elements.get('#result').classList.contains('hidden'), false);
  assert.match(elements.get('#mapFrame').src, /marker=42\.36%2C-71\.06/);
  assert.equal(elements.get('.search-button').disabled, false);
});

test('Popup reports a readable timeout and re-enables search', async () => {
  const fetch = (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      const error = new Error('aborted');
      error.name = 'AbortError';
      reject(error);
    }, { once: true });
  });
  const { elements } = loadPopup(fetch, 10);
  elements.get('#locationInput').value = 'Boston';
  elements.get('#searchForm').dispatch('submit');

  await waitFor(() => elements.get('#status').textContent.includes('request timed out'));
  assert.equal(elements.get('.search-button').disabled, false);
  assert.equal(elements.get('#result').classList.contains('hidden'), true);
});

test('Popup preserves details when both geocoding providers fail', async () => {
  const fetch = async () => response(null, 503);
  const { elements } = loadPopup(fetch);
  elements.get('#locationInput').value = 'Boston';
  elements.get('#searchForm').dispatch('submit');

  await waitFor(() => elements.get('#status').textContent.includes('HTTP 503'));
  assert.match(elements.get('#status').textContent, /Open-Meteo: Open-Meteo geocoding unavailable \(HTTP 503\)/);
  assert.match(elements.get('#status').textContent, /OpenStreetMap: OpenStreetMap address lookup unavailable \(HTTP 503\)/);
  assert.equal(elements.get('.search-button').disabled, false);
});

test('Clock updates reuse DOM references and timezone-independent formatters', async () => {
  const locations = [
    { latitude: 42.36, longitude: -71.06, name: 'Boston', timezone: 'America/New_York' },
    { latitude: 41.88, longitude: -87.63, name: 'Chicago', timezone: 'America/Chicago' }
  ];
  let lookupCount = 0;
  const popup = loadPopup(async () => response({
    results: [locations[Math.min(lookupCount++, locations.length - 1)]]
  }));
  const { elements } = popup;

  elements.get('#locationInput').value = 'Boston';
  elements.get('#searchForm').dispatch('submit');
  await waitFor(() => elements.get('#status').textContent === 'Located Boston');
  assert.equal(popup.getFormatterCount(), 4);

  const queryCountAfterLookup = popup.getQueryCount();
  popup.tickClock();
  assert.equal(popup.getQueryCount(), queryCountAfterLookup);
  assert.equal(popup.getFormatterCount(), 4);

  elements.get('#locationInput').value = 'Chicago';
  elements.get('#searchForm').dispatch('submit');
  await waitFor(() => elements.get('#status').textContent === 'Located Chicago');
  assert.equal(popup.getFormatterCount(), 6);
  assert.equal(elements.get('#timezone').textContent, 'America/Chicago');
});

test('Reset aborts a pending lookup without restoring stale results', async () => {
  let requestStarted = false;
  let requestAborted = false;
  const fetch = (_url, { signal }) => {
    requestStarted = true;
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        requestAborted = true;
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      }, { once: true });
    });
  };
  const { elements } = loadPopup(fetch);
  elements.get('#locationInput').value = 'Boston';
  elements.get('#searchForm').dispatch('submit');
  await waitFor(() => requestStarted);
  elements.get('#resetButton').dispatch('click');
  await waitFor(() => requestAborted);

  assert.equal(elements.get('#locationInput').value, '');
  assert.equal(elements.get('#status').textContent, '');
  assert.equal(elements.get('#result').classList.contains('hidden'), true);
  assert.equal(elements.get('.search-button').disabled, false);
});

test('Popup reports storage read failures', async () => {
  const storage = {
    get: async () => { throw new Error('Storage read denied'); },
    set: async () => {}
  };
  const { elements } = loadPopup(async () => response({}), 10000, storage);

  await waitFor(() => elements.get('#status').textContent.includes('Could not load saved settings'));
  assert.match(elements.get('#status').textContent, /Storage read denied/);
});

test('Popup explains when extension storage is unavailable', async () => {
  const { elements } = loadPopup(async () => response({}), 10000, false);

  await waitFor(() => elements.get('#status').textContent.includes('Chrome extension storage is unavailable'));
  assert.match(elements.get('#status').textContent, /Open this page from the installed extension/);
});

test('Popup reports settings save failures and preserves the API key for retry', async () => {
  const storage = {
    get: async () => ({}),
    set: async () => { throw new Error('Storage write denied'); }
  };
  const { elements } = loadPopup(async () => response({}), 10000, storage);

  elements.get('#themeButton').dispatch('click');
  await waitFor(() => elements.get('#status').textContent.includes('Theme changed but could not be saved'));
  assert.match(elements.get('#status').textContent, /Storage write denied/);

  elements.get('#googleKey').value = 'test-key';
  elements.get('#saveKey').dispatch('click');
  await waitFor(() => elements.get('#status').textContent.includes('Could not save Google geocoding settings'));
  assert.match(elements.get('#status').textContent, /Storage write denied/);
  assert.equal(elements.get('#googleKey').value, 'test-key');
});
