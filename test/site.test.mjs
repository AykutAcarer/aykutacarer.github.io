import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, posix } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { isAppStoreUrl, isPlayStoreUrl, loadConfig, renderSite, validateConfig } from '../build.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const { config } = loadConfig();
const site = renderSite(config, { year: 2026 });
const pages = [...site].filter(([path]) => path.endsWith('.html'));
const text = (bytes) => (typeof bytes === 'string' ? bytes : bytes.toString('utf8'));

// Targets that the draft links to but SITE-1b builds: the TR and DE pages, Terms and Support.
const PENDING = [/^tr\//, /^de\//, /^breastfeed-button\/terms\//, /^breastfeed-button\/support\//];

const filesUnder = (dir) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((name) => join(dir, name))
    .filter((path) => statSync(path).isFile());

/**
 * http(s) is allowed only as the href of an <a>, which loads nothing by itself. SVG namespace
 * declarations are names, not requests. Returns the external references that remain.
 */
export function externalReferences(source, kind) {
  let rest = source;
  if (kind === 'html' || kind === 'svg') {
    rest = rest
      .replace(/<a\b[^>]*>/gi, (tag) => tag.replace(/\shref="https?:\/\/[^"]*"/gi, ''))
      .replace(/\sxmlns(:\w+)?="http:\/\/www\.w3\.org\/[^"]*"/gi, '');
  }
  return [...rest.matchAll(/(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"')]*/gi)].map(([match]) => match);
}

const attributeValues = (html, name) =>
  [...html.matchAll(new RegExp(`\\s${name}="([^"]*)"`, 'g'))].map(([, value]) => value);

const idsOf = (html) => new Set(attributeValues(html, 'id'));

/** Each internal href and src, resolved to a file of the site; "" when it does not resolve. */
function internalTargets(path, html) {
  const results = [];
  for (const value of [...attributeValues(html, 'href'), ...attributeValues(html, 'src')]) {
    if (/^(https?:|mailto:)/.test(value)) continue;
    const [target, fragment] = value.split('#');
    let file;
    if (target === '') file = path;
    else {
      let joined = target.startsWith('/')
        ? posix.normalize(`./${target}`)
        : posix.normalize(posix.join(posix.dirname(path), target));
      if (joined === '.' || joined === './') joined = '';
      file = joined === '' || joined.endsWith('/') ? `${joined}index.html` : joined;
    }
    results.push({ value, file, fragment });
  }
  return results;
}

describe('pages', () => {
  it('builds the draft pages', () => {
    assert.deepEqual(pages.map(([path]) => path).sort(), [
      '404.html',
      'breastfeed-button/index.html',
      'breastfeed-button/privacy/index.html',
      'impressum/index.html',
      'index.html',
    ]);
  });

  for (const [path, bytes] of pages) {
    const html = text(bytes);
    it(`${path} has a lang, a title and exactly one h1`, () => {
      assert.match(html, /<html lang="(en|tr|de)">/);
      assert.match(html, /<title>[^<\s][^<]*<\/title>/);
      assert.equal(html.match(/<h1\b/g)?.length ?? 0, 1);
    });
  }

  it('marks the language of English parts on the German Impressum', () => {
    const html = text(site.get('impressum/index.html'));
    assert.match(html, /<html lang="de">/);
    assert.match(html, /<section class="legal-notice" lang="en"/);
    assert.match(html, /<header class="site-header" lang="en">/);
  });
});

describe('no external requests', () => {
  for (const path of filesUnder(SRC)) {
    const kind = extname(path).slice(1);
    if (!['html', 'css', 'svg', 'js', 'mjs'].includes(kind)) continue;
    it(`src/${path.slice(SRC.length + 1).replaceAll('\\', '/')}`, () => {
      assert.deepEqual(externalReferences(readFileSync(path, 'utf8'), kind), []);
    });
  }

  for (const [path, bytes] of site) {
    if (!/\.(html|css|svg)$/.test(path)) continue;
    it(`output ${path}`, () => {
      assert.deepEqual(externalReferences(text(bytes), extname(path).slice(1)), []);
    });
  }

  it('flags a stylesheet, a script and an image from elsewhere', () => {
    assert.equal(externalReferences('<link href="https://cdn.example.com/a.css">', 'html').length, 1);
    assert.equal(externalReferences('<script src="//cdn.example.com/a.js"></script>', 'html').length, 1);
    assert.equal(externalReferences('a { background: url(https://x.example.com/i.png) }', 'css').length, 1);
    assert.equal(externalReferences('<a href="https://example.com/">ok</a>', 'html').length, 0);
  });
});

describe('internal links', () => {
  const broken = [];
  const pending = [];
  for (const [path, bytes] of pages) {
    const html = text(bytes);
    for (const { value, file, fragment } of internalTargets(path, html)) {
      const where = `${path} → ${value}`;
      if (!site.has(file)) {
        (PENDING.some((pattern) => pattern.test(file)) ? pending : broken).push(where);
      } else if (fragment && file.endsWith('.html') && !idsOf(text(site.get(file))).has(fragment)) {
        broken.push(`${where} (no id "${fragment}")`);
      }
    }
  }

  it('resolve to a built file (and anchor)', () => {
    assert.deepEqual(broken, []);
  });

  it('pending targets of SITE-1b (TR, DE, Terms, Support)', { todo: 'built in SITE-1b' }, () => {
    assert.deepEqual(pending, []);
  });
});

describe('config', () => {
  it('accepts the repository config', () => {
    assert.deepEqual(validateConfig(config), []);
  });

  it('requires a store link only when the app is available there', () => {
    const app = structuredClone(config.apps[1]);
    app.stores.googlePlay = { status: 'available', url: null };
    assert.equal(validateConfig({ ...config, apps: [app] }).length, 1);
    app.stores.googlePlay = { status: 'soon', url: 'https://play.google.com/store/apps/details?id=a.b' };
    assert.equal(validateConfig({ ...config, apps: [app] }).length, 1);
  });

  it('checks the store links', () => {
    assert.ok(isAppStoreUrl('https://apps.apple.com/app/id6829474719'));
    assert.ok(!isAppStoreUrl('https://apps.apple.com.evil.example/app'));
    assert.ok(isPlayStoreUrl('https://play.google.com/store/apps/details?id=com.aykutacarer.onandoff'));
    assert.ok(!isPlayStoreUrl('https://play.google.com/store/apps/details?id=x&ref=1'));
  });

  it('shows a store badge only where the app is available', () => {
    const bf = text(site.get('breastfeed-button/index.html'));
    assert.doesNotMatch(bf, /badge-placeholder/);
    assert.match(bf, /Coming soon to Google Play/);
    assert.doesNotMatch(bf, /App Store/);
    const all = text(renderSite(config, { allBadges: true }).get('breastfeed-button/index.html'));
    assert.equal(all.match(/class="badge-placeholder"/g).length, 2);
  });

  it('keeps On & Off a card that links to its own site', () => {
    const home = text(site.get('index.html'));
    assert.match(home, /href="https:\/\/aykutacarer\.github\.io\/onandoff-site\/"/);
    assert.ok(![...site.keys()].some((path) => path.startsWith('onandoff/')));
  });
});
