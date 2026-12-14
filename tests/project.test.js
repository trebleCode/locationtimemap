const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const utils = require(path.join(root, 'location-utils.js'));

function read(name) {
  return fs.readFileSync(path.join(root, name), 'utf8');
}

test('Manifest is valid Manifest V3 configuration', () => {
  const manifest = JSON.parse(read('manifest.json'));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.action.default_popup, 'popup.html');
  assert.deepEqual(manifest.permissions, ['storage']);
});

test('Popup HTML contains every required control and result', () => {
  const html = read('popup.html');
  for (const id of ['locationInput', 'searchForm', 'resetButton', 'placeName', 'localTime', 'utcTime', 'mapFrame']) {
    assert.match(html, new RegExp(`id=["']${id}["']`), `missing #${id}`);
  }
  assert.match(html, /id=["']themeButton["']/);
  assert.match(html, /<script src="location-utils\.js"><\/script>/);
  assert.match(html, /<script src="popup\.js"><\/script>/);
});

test('Coordinate parser accepts valid coordinates and rejects invalid values', () => {
  assert.deepEqual(utils.parseCoordinates('40.7128, -74.0060'), { latitude: 40.7128, longitude: -74.006 });
  assert.deepEqual(utils.parseCoordinates('-33.8688,151.2093'), { latitude: -33.8688, longitude: 151.2093 });
  assert.equal(utils.parseCoordinates('91, 20'), null);
  assert.equal(utils.parseCoordinates('40, 181'), null);
  assert.equal(utils.parseCoordinates('New York'), null);
});

test('Geocoding results are normalized and validated before display', () => {
  assert.deepEqual(
    utils.createLocationResult('40.7128', '-74.0060', ' New York ', 'America/New_York'),
    { latitude: 40.7128, longitude: -74.006, name: 'New York', timezone: 'America/New_York' }
  );
  for (const invalidCoordinate of [null, '', '  ', true, '0x10']) {
    assert.throws(
      () => utils.createLocationResult(invalidCoordinate, 0, 'Invalid location'),
      /invalid coordinates/i
    );
    assert.throws(
      () => utils.createLocationResult(0, invalidCoordinate, 'Invalid location'),
      /invalid coordinates/i
    );
  }
  assert.throws(() => utils.createLocationResult(91, 0, 'Invalid location'), /invalid coordinates/i);
  assert.throws(() => utils.createLocationResult(0, 0, '', null), /place name/i);
  assert.throws(() => utils.createLocationResult(0, 0, 'Unknown zone', 'Not/A_Timezone'), /unsupported time zone/i);
});

test('Location classifier identifies supported input types', () => {
  assert.equal(utils.classifyLocation('10001', null), 'US ZIP code');
  assert.equal(utils.classifyLocation('40.7128, -74.0060', null), 'Coordinates');
  assert.equal(utils.classifyLocation('USA', null), 'Country');
  assert.equal(utils.classifyLocation('Texas, USA', null), 'Region / country');
});

test('US state names are expanded with USA while states in other forms remain scoped', () => {
  assert.equal(utils.normalizeSearchQuery('Texas'), 'Texas, USA');
  assert.equal(utils.normalizeSearchQuery('texas'), 'texas, USA');
  assert.equal(utils.normalizeSearchQuery('TX'), 'TX, USA');
  assert.equal(utils.normalizeSearchQuery('Ontario, Canada'), 'Ontario, Canada');
  assert.equal(utils.normalizeSearchQuery('London, UK'), 'London, UK');
  assert.equal(utils.normalizeSearchQuery('Texas, US'), 'Texas, USA');
});

test('Map delta scales with location context', () => {
  assert.ok(utils.getMapDelta('Coordinates') < utils.getMapDelta('US ZIP code'));
  assert.ok(utils.getMapDelta('US ZIP code') < utils.getMapDelta('Country'));
  assert.ok(utils.getMapDelta('Street address') < utils.getMapDelta('US ZIP code'));
});

test('Map bounds scale longitude with latitude and stay within map limits', () => {
  const equatorial = utils.getMapBounds(0, 0, 'Coordinates');
  const northern = utils.getMapBounds(60, 0, 'Coordinates');
  const polar = utils.getMapBounds(89, 0, 'Coordinates');
  assert.ok(northern.east - northern.west > equatorial.east - equatorial.west);
  assert.ok(polar.north <= 85.05112878);
  assert.equal(polar.markerLatitude, 85.05112878);
  assert.throws(() => utils.getMapBounds(91, 0, 'Coordinates'), /out of range/i);
});

test('Reset and live-clock logic remain in popup implementation', () => {
  const js = read('popup.js');
  assert.match(js, /resetButton\.addEventListener\(['"]click['"]/);
  assert.match(js, /clearInterval\(timerId\)/);
  assert.match(js, /setInterval\(updateClocks, 1000\)/);
  assert.match(js, /classList\.add\(['"]hidden['"]\)/);
  assert.doesNotMatch(js, /location\.reload/);
  assert.match(js, /activeLookupController\?\.abort\(\)/);
  assert.match(js, /controller\.signal\.aborted/);
  assert.match(js, /geocodeWithGoogle\(searchQuery, googleKey, controller\.signal\)/);
  assert.match(js, /geocodeWithOpenMeteo\(searchQuery, controller\.signal\)/);
  assert.match(js, /geocodeWithNominatim\(searchQuery, controller\.signal\)/);
  assert.match(js, /REQUEST_TIMEOUT_MS/);
  assert.match(js, /returned an invalid place result/);
  assert.match(js, /Intl\.DateTimeFormat/);
  assert.match(js, /clockFormatters\.localTime\.format/);
});

test('All local scripts and stylesheet are present', () => {
  for (const file of ['popup.css', 'popup.js', 'location-utils.js']) {
    assert.ok(fs.existsSync(path.join(root, file)), `${file} is missing`);
  }
});

test('Popup layout avoids a forced tall viewport and keeps the map compact', () => {
  const css = read('popup.css');
  assert.match(css, /body\s*\{[^}]*width:\s*460px;/);
  assert.doesNotMatch(css, /min-height:\s*620px/);
  assert.match(css, /\.map-shell\s*\{[^}]*height:\s*150px;/);
});

test('Windows one-click installer creates a dedicated Chrome profile launcher', () => {
  const launcher = read('Install-Location-Time-Map.bat');
  const installer = read('install-locationtimemap.ps1');
  const readme = read('README.md');

  assert.match(launcher, /install-locationtimemap\.ps1/i);
  assert.match(launcher, /set "installerPath=%~dp0install-locationtimemap\.ps1"/i);
  assert.match(launcher, /for \/d %%D in \("%~dp0\*"\) do call :findInstaller/i);
  assert.match(launcher, /-File "%installerPath%"/i);
  assert.match(launcher, /goto bootstrapInstaller/i);
  assert.match(launcher, /raw\.githubusercontent\.com\/trebleCode\/locationtimemap\/master\/install-locationtimemap\.ps1/i);
  assert.match(launcher, /installer could not be downloaded/i);
  assert.match(installer, /--user-data-dir=/);
  assert.match(installer, /--load-extension=/);
  assert.match(installer, /CreateShortcut/);
  assert.match(installer, /Copy-Item/);
  assert.match(installer, /locationtimemap\/archive\/refs\/heads\/master\.zip/i);
  assert.match(installer, /Expand-Archive/);
  assert.match(installer, /downloading the project files/i);
  assert.match(installer, /setup could not finish while \$stage/i);
  assert.match(installer, /Details: \$\(\$_\.Exception\.Message\)/);
  assert.match(installer, /Check that your Windows account can write/);
  assert.match(launcher, /Windows PowerShell could not be found/i);
  assert.match(launcher, /Follow the specific message above/i);
  assert.match(readme, /### One-click setup on Windows/i);
  assert.match(readme, /one-click setup on Windows/i);
  assert.match(readme, /latest project ZIP/i);
  assert.match(readme, /Replace older launcher copies with the one from the latest ZIP/i);
  assert.match(readme, /download missing installer or project files from this repository/i);
  assert.match(readme, /internet connection is required/i);
  for (const file of ['manifest.json', 'popup.html', 'popup.css', 'popup.js', 'location-utils.js']) {
    assert.ok(installer.includes(`'${file}'`), `installer must copy ${file}`);
  }
});

test('GMT widget and clock output are removed from the extension and preview', () => {
  for (const file of ['popup.html', 'popup.js', 'docs/index.html', 'manifest.json', 'README.md', '.github/copilot-instructions.md']) {
    assert.doesNotMatch(read(file), /\bGMT\b|gmtTime|gmtDate/, `${file} should not mention the removed GMT widget`);
  }
});

test('Theme switching and persisted preference are implemented', () => {
  const js = read('popup.js');
  const css = read('popup.css');
  assert.match(js, /themeButton\.addEventListener/);
  assert.match(js, /setStoredValues\(\{ theme: nextTheme \}\)/);
  assert.match(js, /applyTheme\(theme \|\| 'dark'\)/);
  assert.match(css, /body\[data-theme="dark"\]/);
  assert.match(css, /body\[data-theme="light"\]/);
});

test('README includes installation and screenshot documentation', () => {
  const readme = read('README.md');
  assert.match(readme, /## How to install/i);
  assert.match(readme, /chrome:\/\/extensions/i);
  assert.match(readme, /docs\/screenshots\/dark-default\.png/i);
  assert.match(readme, /docs\/screenshots\/dark-location-result\.png/i);
  assert.match(readme, /docs\/screenshots\/light-default\.png/i);
  assert.match(readme, /github\.io\/locationtimemap/i);
  assert.match(readme, /selected coordinates are also sent to OpenStreetMap/i);

  const screenshotHeightRanges = {
    'dark-default.png': [250, 350],
    'dark-location-result.png': [600, 700],
    'light-default.png': [250, 350]
  };
  for (const [screenshot, [minHeight, maxHeight]] of Object.entries(screenshotHeightRanges)) {
    const screenshotPath = path.join(root, 'docs', 'screenshots', screenshot);
    assert.ok(fs.existsSync(screenshotPath), `${screenshot} is missing`);
    const png = fs.readFileSync(screenshotPath);
    assert.equal(png.readUInt32BE(16), 520, `${screenshot} width must be 520px`);
    const height = png.readUInt32BE(20);
    assert.ok(height >= minHeight && height <= maxHeight, `${screenshot} height must show the full popup without excess whitespace`);
  }
});

test('Interactive preview uses the selected location timezone for its local clock', () => {
  const preview = read('docs/index.html');
  const inlineScript = preview.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(inlineScript, 'preview should contain its interactive script');
  assert.doesNotThrow(() => new vm.Script(inlineScript[1]));
  assert.match(preview, /'texas, usa': \{[^}]*timeZone: 'America\/Chicago'/);
  assert.match(preview, /'london, united kingdom': \{[^}]*timeZone: 'Europe\/London'/);
  assert.match(preview, /if \(currentTimeZone !== location\.timeZone\) \{\s*currentTimeZone = location\.timeZone;\s*localTimeFormatter = createTimeFormatter\(currentTimeZone\)/);
  assert.match(preview, /if \(!location\)/);
  assert.match(preview, /only supports the listed example locations/);
  assert.doesNotMatch(preview, /locations\[key\]\s*\|\|/);
  assert.match(preview, /utcTimeFormatter\.format\(now\)/);
  assert.doesNotMatch(preview, /toLocaleTimeString/);
  const clockUpdate = preview.match(/function updateClocks\(\) \{([^}]*)\}/)[1];
  assert.doesNotMatch(clockUpdate, /querySelector|Intl\.DateTimeFormat/);
});
