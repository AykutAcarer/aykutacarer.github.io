// qts-design 1.6.1: on every page type, at 375, 768, 1280 and 2560 px, light and dark, the footer is
// a separate area: its background differs from what is painted just above it (1.15:1 or more), the
// gap from the last content to the footer's first content is at least 96 px (64 px on phones), and
// its text, icons and focus ring keep AA on its background. Measured in headless Chrome.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadConfig, renderSite } from '../build.mjs';
import { chromePath } from './badge-measure.mjs';
import { openChrome, serveSite } from './chrome-cdp.mjs';
import { footerProblems, measureFooters } from './footer-measure.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXAMPLE = JSON.parse(readFileSync(join(ROOT, 'identity.example.json'), 'utf8'));
const WIDTHS = [375, 768, 1280, 2560];
// Every page type: the home in each language, the website privacy, the Impressum, the Breastfeed
// Button landing, privacy, terms and support pages, and the 404 page (any missing path).
const PATHS = [
  '', 'tr/', 'de/', 'privacy/', 'impressum/',
  'breastfeed-button/', 'breastfeed-button/privacy/', 'breastfeed-button/terms/', 'breastfeed-button/support/',
  'exit-order/', 'exit-order/privacy/', 'exit-order/terms/', 'exit-order/support/',
  'no-such-page/',
];

describe('footer separation (qts 1.6.1)', () => {
  const chrome = chromePath();
  const skip = chrome === null && 'Chrome not found (set CHROME_PATH to measure)';
  let rows = [];
  let homes = new Set();

  before(async () => {
    if (skip) return;
    const server = await serveSite(renderSite(loadConfig().config, EXAMPLE, { year: 2026 }));
    homes = new Set(['', 'tr/', 'de/'].map((path) => `${server.origin}/${path}`));
    const { page, close } = await openChrome(chrome);
    try {
      rows = await measureFooters(page, PATHS.map((path) => `${server.origin}/${path}`), WIDTHS);
    } finally {
      await close();
      await server.close();
    }
  });

  it('measures every page type at every width in both schemes', { skip }, () => {
    assert.equal(rows.length, PATHS.length * WIDTHS.length * 2);
    assert.ok(rows.every((row) => !row.error), JSON.stringify(rows.filter((row) => row.error)));
  });

  it('never gives the footer the background of what is above it, keeps the gap, and keeps AA', { skip }, () => {
    assert.deepEqual(footerProblems(rows), []);
  });

  it('puts the page colour between the last section and the footer, on the footer\'s own surface', { skip }, () => {
    const hex = (rgb) => `#${rgb.slice(0, 3).map((value) => value.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    for (const row of rows) {
      assert.equal(hex(row.footer), row.scheme === 'light' ? '#101A29' : '#02050A', `${row.url} ${row.width} ${row.scheme}`);
    }
    // The home's last section is the navy band: the footer no longer follows it directly.
    const home = rows.filter((row) => homes.has(row.url));
    assert.equal(home.length, 3 * WIDTHS.length * 2);
    for (const row of home) assert.notEqual(hex(row.above), '#1B2A44', `${row.url} ${row.width} ${row.scheme}`);
  });

});
