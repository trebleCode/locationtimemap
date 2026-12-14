const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const utils = require(path.join(root, 'location-utils.js'));

test('Empty queries normalize safely', () => {
  assert.equal(utils.normalizeSearchQuery(''), '');
  assert.equal(utils.normalizeSearchQuery('   '), '');
});

test('Malformed coordinate strings fail closed', () => {
  for (const value of ['hello', '181, 10', '10, -181', 'NaN, 10', '10;20', '10,20,30']) {
    assert.equal(utils.parseCoordinates(value), null, `${value} should be rejected`);
  }
});

test('Coordinate boundaries remain valid', () => {
  assert.deepEqual(utils.parseCoordinates('90,180'), { latitude: 90, longitude: 180 });
  assert.deepEqual(utils.parseCoordinates('-90,-180'), { latitude: -90, longitude: -180 });
});

test('Manifest and popup avoid known broken CSP or missing-map patterns', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  const csp = manifest.content_security_policy.extension_pages;
  assert.doesNotMatch(csp, /http:/);
  assert.match(csp, /https:\/\/www\.openstreetmap\.org/);

  const html = fs.readFileSync(path.join(root, 'popup.html'), 'utf8');
  assert.doesNotMatch(html, /<script[^>]+src=["']https?:/);
});

test('Project documentation describes test execution', () => {
  assert.match(fs.readFileSync(path.join(root, 'README.md'), 'utf8'), /npm test|node --test|validate/);
});
