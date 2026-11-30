import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, posix } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  LANGS,
  isAppStoreUrl,
  isPlayStoreUrl,
  loadConfig,
  loadIdentity,
  main,
  renderSite,
  validateConfig,
  validateIdentity,
} from '../build.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const EXAMPLE = JSON.parse(readFileSync(join(ROOT, 'identity.example.json'), 'utf8'));

// Made up. The tests never read identity.json of the repository.
const VALID = {
  name: 'Testa Beispiel',
  street: 'Musterweg 1',
  postalCode: '12345',
  city: 'Musterstadt',
  countryDe: 'Deutschland',
  countryEn: 'Germany',
  email: 'info.apps.acarer@gmail.com',
  phone: '',
  vatId: '',
};

const { config } = loadConfig();
const site = renderSite(config, VALID, { year: 2026 });
const pages = [...site].filter(([path]) => path.endsWith('.html'));
const text = (bytes) => (typeof bytes === 'string' ? bytes : bytes.toString('utf8'));
const html = (path) => text(site.get(path));

const ROUTES = [
  '',
  'privacy/',
  'breastfeed-button/',
  'breastfeed-button/privacy/',
  'breastfeed-button/terms/',
  'breastfeed-button/support/',
];
const routeFor = (lang, route) => (lang === 'en' ? route : `${lang}/${route}`);

const filesUnder = (dir) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((name) => join(dir, name))
    .filter((path) => statSync(path).isFile());

/**
 * http(s) is allowed only as the href of an <a>, which loads nothing by itself. SVG namespace
 * declarations are names, not requests. Returns the external references that remain.
 */
function externalReferences(source, kind) {
  let rest = source;
  if (kind === 'html' || kind === 'svg') {
    rest = rest
      .replace(/<a\b[^>]*>/gi, (tag) => tag.replace(/\shref="https?:\/\/[^"]*"/gi, ''))
      .replace(/\sxmlns(:\w+)?="http:\/\/www\.w3\.org\/[^"]*"/gi, '');
  }
  return [...rest.matchAll(/(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"')]*/gi)].map(([match]) => match);
}

const attributeValues = (source, name) =>
  [...source.matchAll(new RegExp(`\\s${name}="([^"]*)"`, 'g'))].map(([, value]) => value);

/** Each internal href and src, resolved to a file of the site. */
function internalTargets(path, source) {
  const results = [];
  for (const value of [...attributeValues(source, 'href'), ...attributeValues(source, 'src')]) {
    if (/^(https?:|mailto:)/.test(value)) continue;
    const [target, fragment] = value.split('#');
    let file = path;
    if (target !== '') {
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
  it('builds every page in English, Turkish and German, plus the Impressum and 404', () => {
    const expected = [
      ...LANGS.flatMap((lang) => ROUTES.map((route) => `${routeFor(lang, route)}index.html`)),
      'impressum/index.html',
      '404.html',
    ].sort();
    assert.deepEqual(pages.map(([path]) => path).sort(), expected);
  });

  for (const [path, bytes] of pages) {
    const source = text(bytes);
    it(`${path} has a lang, a title and exactly one h1`, () => {
      assert.match(source, /<html lang="(en|tr|de)">/);
      assert.match(source, /<title>[^<\s][^<]*<\/title>/);
      assert.equal(source.match(/<h1\b/g)?.length ?? 0, 1);
    });
  }

  for (const lang of LANGS) {
    for (const route of ROUTES) {
      const path = `${routeFor(lang, route)}index.html`;
      it(`${path} is in ${lang}, marks it in the switch and names its other languages`, () => {
        const source = html(path);
        assert.match(source, new RegExp(`<html lang="${lang}">`));
        assert.match(source, new RegExp(`lang="${lang}" aria-current="page"`));
        for (const other of [...LANGS, 'x-default']) {
          assert.match(source, new RegExp(`<link rel="alternate" hreflang="${other}"`));
        }
      });
    }
  }

  it('fills the Impressum from the identity, German with an English part', () => {
    const source = html('impressum/index.html');
    assert.match(source, /<html lang="de">/);
    assert.match(source, /<section class="legal-notice" lang="en"/);
    for (const field of ['name', 'street', 'postalCode', 'city', 'countryDe', 'countryEn']) {
      assert.ok(source.includes(VALID[field]), field);
    }
    assert.doesNotMatch(source, /Telefon|Umsatzsteuer/);
    const withPhone = text(renderSite(config, { ...VALID, phone: '+49 1', vatId: 'DE1' }).get('impressum/index.html'));
    assert.match(withPhone, /Telefon: \+49 1/);
    assert.match(withPhone, /Umsatzsteuer-Identifikationsnummer gemäß § 27a Umsatzsteuergesetz: DE1/);
  });

  it('puts Impressum, website privacy and contact in every footer', () => {
    for (const [path, bytes] of pages) {
      if (path === '404.html') continue;
      const footer = text(bytes).split('<footer')[1];
      assert.match(footer, /impressum\/"/, path);
      assert.match(footer, /privacy\/"/, path);
      assert.match(footer, /mailto:info\.apps\.acarer@gmail\.com/, path);
    }
  });

  it('gives each legal page a version line and a table of contents', () => {
    for (const lang of LANGS) {
      for (const route of ['breastfeed-button/privacy/', 'breastfeed-button/terms/']) {
        const source = html(`${routeFor(lang, route)}index.html`);
        assert.match(source, /<p class="meta">(Version|Sürüm) 1\.0 · /, `${lang} ${route}`);
        assert.ok((source.match(/<li><a href="#/g) ?? []).length >= 8, `${lang} ${route}`);
      }
    }
  });

  it('marks platform-specific parts with an Android subheading', () => {
    const heading = { en: 'On Android', tr: "Android'de", de: 'Unter Android' };
    for (const lang of LANGS) {
      const source = html(`${routeFor(lang, 'breastfeed-button/privacy/')}index.html`);
      assert.equal(source.match(new RegExp(`<h3 id="[a-z-]+-android">${heading[lang]}</h3>`, 'g'))?.length, 3);
    }
  });
});

describe('copy rules', () => {
  const uiPages = LANGS.flatMap((lang) => [
    `${routeFor(lang, '')}index.html`,
    `${routeFor(lang, 'breastfeed-button/')}index.html`,
  ]);

  it('never says records stay on the phone (D36) on the home and app pages', () => {
    for (const path of uiPages) {
      assert.doesNotMatch(html(path), /stays? on your (phone|device)|telefonunda kal|cihazında kal|bleib\w* auf deinem/i, path);
    }
  });

  it('offers no left/right side option', () => {
    for (const path of uiPages) {
      assert.doesNotMatch(html(path), /\bside\b|taraf|Seite\b/i, path);
    }
  });

  it('uses the agreed home lines', () => {
    assert.match(html('index.html'), /<h1>Small, calm apps\. No ads, no accounts\.<\/h1>/);
    assert.match(html('tr/index.html'), /<h1>Küçük, sakin uygulamalar\. Reklam yok, hesap yok\.<\/h1>/);
    assert.match(html('de/index.html'), /<h1>Kleine, ruhige Apps\. Keine Werbung, kein Konto\.<\/h1>/);
    assert.match(html('index.html'), /One big button for every feed\. No account, no ads\./);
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
  it('resolve to a built file and, with a fragment, to an id on it', () => {
    const broken = [];
    for (const [path, bytes] of pages) {
      for (const { value, file, fragment } of internalTargets(path, text(bytes))) {
        if (!site.has(file)) broken.push(`${path} → ${value}`);
        else if (fragment && !attributeValues(html(file), 'id').includes(fragment)) {
          broken.push(`${path} → ${value} (no id "${fragment}")`);
        }
      }
    }
    assert.deepEqual(broken, []);
  });
});

describe('identity', () => {
  it('rejects placeholders and missing fields without repeating the values', () => {
    assert.deepEqual(validateIdentity(VALID, EXAMPLE), []);
    const problems = validateIdentity({ ...VALID, name: EXAMPLE.name, city: 'YOUR CITY', email: 'x' }, EXAMPLE);
    assert.equal(problems.length, 3);
    assert.ok(problems.every((problem) => !problem.includes('YOUR')));
    assert.deepEqual(loadIdentity(join(ROOT, 'does-not-exist.json'), EXAMPLE).problems.length, 1);
  });

  it('refuses to build without identity.json', async () => {
    const root = mkdtempSync(join(tmpdir(), 'apps-site-'));
    try {
      cpSync(join(ROOT, 'site.config.json'), join(root, 'site.config.json'));
      const errors = [];
      const code = await main([], { root, log: () => {}, error: (line) => errors.push(line) });
      assert.equal(code, 1);
      assert.match(errors.join('\n'), /identity\.json not found/);
      writeFileSync(join(root, 'identity.json'), JSON.stringify(EXAMPLE));
      assert.equal(await main([], { root, log: () => {}, error: () => {} }), 1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('keeps identity.json out of git', () => {
    assert.match(readFileSync(join(ROOT, '.gitignore'), 'utf8'), /^identity\.json$/m);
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

  it('shows no badge while Google Play is "soon" and the App Store "none"', () => {
    for (const lang of LANGS) {
      const source = html(`${routeFor(lang, 'breastfeed-button/')}index.html`);
      assert.doesNotMatch(source, /badge-placeholder/);
      assert.match(source, /<p class="availability">/);
      assert.doesNotMatch(source, /App Store/);
    }
    const all = text(renderSite(config, VALID, { allBadges: true }).get('breastfeed-button/index.html'));
    assert.equal(all.match(/class="badge-placeholder"/g).length, 2);
  });

  it('keeps On & Off a card that links only to its own site', () => {
    for (const lang of LANGS) {
      const source = html(`${routeFor(lang, '')}index.html`);
      assert.match(source, /<a href="https:\/\/aykutacarer\.github\.io\/onandoff-site\/">On &amp; Off<\/a>/);
      assert.doesNotMatch(source, /apps\.apple\.com|play\.google\.com/);
    }
    assert.ok(![...site.keys()].some((path) => path.startsWith('onandoff/')));
  });

  it('ships the On & Off icon at 256 px', () => {
    const png = site.get('img/apps/onandoff.png');
    assert.equal(png.readUInt32BE(16), 256);
    assert.equal(png.readUInt32BE(20), 256);
  });
});
