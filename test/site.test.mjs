import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, posix } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  LANGS,
  APP_STORE_BADGE_HEIGHT,
  appAdsFile,
  appStoreBadgeLayout,
  isAppStoreUrl,
  isPlayStoreUrl,
  loadConfig,
  loadIdentity,
  main,
  pngOpaqueBounds,
  playBadgeLayout,
  renderSite,
  validateConfig,
  validateIdentity,
  writeSite,
} from '../build.mjs';
import { chromePath, measureBadgeRow } from './badge-measure.mjs';
import { undoRelease11 } from './release-1-1.mjs';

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

/** The stage of an app on the home page of a language. */
const homeCard = (lang, slug) =>
  html(`${lang === 'en' ? '' : `${lang}/`}index.html`).match(new RegExp(`<article class="stage" data-app="${slug}"[\\s\\S]*?</article>`))?.[0];
const LEARN_MORE = { en: 'Learn more', tr: 'Daha fazla bilgi', de: 'Mehr erfahren' };
// Pages with store badges: the Breastfeed Button pages and the home pages (app stages).
const BADGE_PAGES = [
  'index.html', 'tr/index.html', 'de/index.html',
  'breastfeed-button/index.html', 'tr/breastfeed-button/index.html', 'de/breastfeed-button/index.html',
];

const ROUTES = [
  '',
  'privacy/',
  'breastfeed-button/',
  'breastfeed-button/privacy/',
  'breastfeed-button/terms/',
  'breastfeed-button/support/',
];
const EXIT_ORDER_ROUTES = ['', 'privacy/', 'terms/', 'support/'].map((route) => `exit-order/${route}`);
const routeFor = (lang, route) => (lang === 'en' ? route : `${lang}/${route}`);

const filesUnder = (dir) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((name) => join(dir, name))
    .filter((path) => statSync(path).isFile());

/**
 * http(s) is allowed only where it loads nothing: the href of an <a>, of a canonical or alternate
 * <link>, and the content of an Open Graph or Twitter <meta> (read by other sites when the page is
 * shared). SVG namespace declarations are names, not requests. Returns the external references
 * that remain.
 */
function externalReferences(source, kind) {
  let rest = source;
  if (kind === 'html' || kind === 'svg') {
    rest = rest
      .replace(/<a\b[^>]*>/gi, (tag) => tag.replace(/\shref="https?:\/\/[^"]*"/gi, ''))
      .replace(/<link rel="(canonical|alternate)"[^>]*>/gi, (tag) => tag.replace(/\shref="https?:\/\/[^"]*"/gi, ''))
      .replace(/<meta (property="og:[a-z:_]+"|name="twitter:[a-z:_]+")[^>]*>/gi, (tag) => tag.replace(/\scontent="https?:\/\/[^"]*"/gi, ''))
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
      ...LANGS.flatMap((lang) => [...ROUTES, ...EXIT_ORDER_ROUTES].map((route) => `${routeFor(lang, route)}index.html`)),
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
        assert.match(source, /<p class="meta">(Version|Sürüm) 2\.0 · /, `${lang} ${route}`);
        // Every h2 of the text is listed, except "Contents" itself and the "In short" box.
        const headings = [...source.matchAll(/<h2 id="([^"]+)"/g)].map(([, id]) => id);
        const listed = [...source.matchAll(/<li><a href="#([^"]+)"/g)].map(([, id]) => id);
        assert.deepEqual(listed, headings.filter((id) => !['toc-heading', 'short'].includes(id)), `${lang} ${route}`);
        assert.equal(listed.length, route.endsWith('privacy/') ? 14 : 10, `${lang} ${route}`);
      }
    }
  });

  it('marks platform-specific parts with iPhone and Android subheadings', () => {
    const headings = {
      en: { ios: 'On iPhone', android: 'On Android' },
      tr: { ios: 'iPhone’da', android: 'Android’de' },
      de: { ios: 'Auf dem iPhone', android: 'Unter Android' },
    };
    for (const lang of LANGS) {
      const source = html(`${routeFor(lang, 'breastfeed-button/privacy/')}index.html`);
      for (const [platform, heading] of Object.entries(headings[lang])) {
        for (const part of ['storage', 'received', 'permissions']) {
          assert.ok(source.includes(`<h3 id="${part}-${platform}">${heading}</h3>`), `${lang} ${part}-${platform}`);
        }
      }
    }
  });

  it('links the support page to the backup parts of the privacy policy for both platforms', () => {
    for (const lang of LANGS) {
      const source = html(`${routeFor(lang, 'breastfeed-button/support/')}index.html`);
      assert.match(source, /privacy\/#storage-ios">iPhone<\/a>/, lang);
      assert.match(source, /privacy\/#storage-android">Android<\/a>/, lang);
    }
  });
});

describe('copy rules', () => {
  const uiPages = LANGS.flatMap((lang) => [
    `${routeFor(lang, '')}index.html`,
    `${routeFor(lang, 'breastfeed-button/')}index.html`,
  ]);

  // The iPhone app shows ads (privacy policy 2.0), so these pages must not promise an app without them.
  it('never promises "no ads" or "no internet access" on the home and app pages', () => {
    for (const path of uiPages) {
      assert.doesNotMatch(html(path), /no ads|no internet|reklam yok|internet erişimi|keine Werbung|keinen? Internet/i, path);
    }
  });

  // Device backups (iCloud, Android Auto Backup) can copy the records to the user's own account, so
  // the approved wording is "your records never reach us" (app decision D36).
  it('never says records stay on the phone or device (D36)', () => {
    const banned = {
      en: [/stays? on (your|the|this) (phone|device)/i, /only on (your|this) (phone|device)/i],
      tr: [/telefonunda kal/i, /cihazında kal/i, /cihazda kal/i, /yalnızca cihazında (saklan|tut)/i],
      de: [/bleib(t|en) auf (deinem|dem) (Telefon|Gerät)/i, /nur auf (deinem|diesem) (Telefon|Gerät)/i],
    };
    const routes = ['', 'breastfeed-button/', 'breastfeed-button/privacy/', 'breastfeed-button/terms/', 'breastfeed-button/support/'];
    const hits = [];
    for (const lang of LANGS) {
      for (const route of routes) {
        const path = `${routeFor(lang, route)}index.html`;
        const sentences = html(path).split(/<[^>]+>|(?<=[.!?])\s+/);
        for (const sentence of sentences) {
          // The purchase check does run only on the device; it is not about records.
          if (sentence.includes('StoreKit')) continue;
          if (banned[lang].some((pattern) => pattern.test(sentence))) hits.push(`${path}: ${sentence.trim()}`);
        }
      }
    }
    assert.deepEqual(hits, []);
  });

  // The app is iPhone only for now (S-2), and v1 has two log buttons instead of one.
  it('never mentions Google Play, Android or the one big button on the app page and its home card', () => {
    const banned = /Google Play|Android|One big button|tek büyük buton|großer Knopf/i;
    for (const lang of LANGS) {
      const card = homeCard(lang, 'breastfeed-button');
      assert.ok(card, lang);
      assert.doesNotMatch(card, banned, `${lang} home card`);
      assert.doesNotMatch(html(`${routeFor(lang, 'breastfeed-button/')}index.html`), banned, `${lang} app page`);
    }
  });

  it('uses the agreed home lines', () => {
    assert.match(html('index.html'), /<h1 id="home-title">Small, calm apps\.<\/h1>/);
    assert.match(html('tr/index.html'), /<h1 id="home-title">Küçük, sakin uygulamalar\.<\/h1>/);
    assert.match(html('de/index.html'), /<h1 id="home-title">Kleine, ruhige Apps\.<\/h1>/);
    const summaries = {
      en: 'One tap for every feed. No account; your records never reach us.',
      tr: 'Her beslenme için tek dokunuş. Hesap yok; kayıtların bize hiç ulaşmaz.',
      de: 'Ein Tipp für jede Mahlzeit. Kein Konto; deine Einträge erreichen uns nie.',
    };
    for (const lang of LANGS) {
      assert.ok(homeCard(lang, 'breastfeed-button').includes(`<p class="stage-summary">${summaries[lang]}</p>`), lang);
    }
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
    assert.equal(externalReferences('<link rel="preload" href="https://cdn.example.com/f.ttf" as="font">', 'html').length, 1);
    assert.equal(externalReferences('<link rel="icon" href="https://cdn.example.com/i.png">', 'html').length, 1);
    assert.equal(externalReferences('<link rel="canonical" href="https://example.com/">', 'html').length, 0);
    assert.equal(externalReferences('<meta property="og:image" content="https://example.com/i.png">', 'html').length, 0);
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
    assert.ok(isAppStoreUrl('https://apps.apple.com/app/id6841872195'));
    assert.ok(!isAppStoreUrl('https://apps.apple.com.evil.example/app'));
    assert.ok(isPlayStoreUrl('https://play.google.com/store/apps/details?id=com.aykutacarer.onandoff'));
    assert.ok(!isPlayStoreUrl('https://play.google.com/store/apps/details?id=x&ref=1'));
  });

  it('shows the App Store badge, no "coming soon" line and no Google Play badge (App Store "available", Google Play "none")', () => {
    for (const lang of LANGS) {
      const source = html(`${routeFor(lang, 'breastfeed-button/')}index.html`);
      assert.equal(source.match(/class="app-store-badge"/g)?.length, 1, lang);
      assert.doesNotMatch(source, /badge-placeholder|play-badge|class="store-badge"|class="availability"|Coming soon|Yakında|Bald im/);
      // Its home card shows the same: the App Store badge only.
      const card = homeCard(lang, 'breastfeed-button');
      assert.equal(card.match(/class="app-store-badge"/g)?.length, 1, lang);
      assert.ok(card.includes(`href="${APP_STORE_URL}"`), lang);
      assert.doesNotMatch(card, /play-badge|class="availability"/, lang);
    }
    // With every store shown, the App Store badge comes first (Apple's rule for several badges).
    const all = text(renderSite(config, VALID, { allBadges: true }).get('breastfeed-button/index.html'));
    assert.equal(all.match(/class="app-store-badge"/g).length, 1);
    assert.equal(all.match(/class="play-badge"/g).length, 1);
    assert.ok(all.indexOf('class="app-store-badge"') < all.indexOf('class="play-badge"'));
  });

  it('links the On & Off card to its own site in the page language, with the App Store badge and then the Google Play badge', () => {
    const sites = {
      en: 'https://quiettapstudio.com/onandoff-site/',
      tr: 'https://quiettapstudio.com/onandoff-site/tr/',
      de: 'https://quiettapstudio.com/onandoff-site/',
    };
    // The words printed on each badge.
    const alts = { en: 'Get it on Google Play', tr: 'İndirin Google Play', de: 'Jetzt bei Google Play' };
    assert.equal(config.apps[0].showGooglePlay, true);
    assert.deepEqual(config.apps[0].stores.googlePlay, { status: 'available', url: OO_PLAY_URL });
    for (const lang of LANGS) {
      const card = homeCard(lang, 'onandoff');
      assert.ok(card.includes(`<p class="stage-more"><a class="button" href="${sites[lang]}">${LEARN_MORE[lang]}<span class="sr-only">: On &amp; Off</span></a></p>`), lang);
      const row = card.match(/<div class="store-area"><div class="store-badges"><a class="app-store-badge" [^>]*href="([^"]+)"><img [^>]*><\/a><a class="play-badge" [^>]*href="([^"]+)"><img src="([^"]+)" [^>]*alt="([^"]*)"><\/a><\/div><\/div>/);
      assert.ok(row, lang);
      assert.equal(row[1], 'https://apps.apple.com/app/id6829474719', lang);
      assert.equal(row[2], `${OO_PLAY_URL}&amp;hl=${lang}`, lang);
      assert.ok(row[3].endsWith(`img/badges/google-play-${lang}.png`), lang);
      assert.equal(row[4], alts[lang], lang);
    }
    // On & Off keeps its own site: no pages of it here, only its icon and the screens of the home page.
    assert.ok(![...site.keys()].some((path) => /(^|\/)onandoff/.test(path) && !/^img\/(apps|onandoff)\//.test(path)));
  });

  it('names On & Off as on the stores in each home page description (German: the English name), and its old names nowhere', () => {
    const names = { en: 'On &amp; Off: Shift Work Calendar', tr: 'On &amp; Off: Vardiya Takvimi', de: 'On &amp; Off: Shift Work Calendar' };
    for (const lang of LANGS) {
      const source = html(`${routeFor(lang, '')}index.html`);
      for (const key of ['name="description"', 'property="og:description"']) {
        assert.ok(source.match(new RegExp(`<meta ${key} content="([^"]*)">`))[1].includes(names[lang]), `${lang}: ${key}`);
      }
    }
    for (const [path, source] of pages) assert.doesNotMatch(text(source), /Rotation Calendar|Nöbet Günüm/i, path);
  });

  it('ships the On & Off icon at 256 px', () => {
    const png = site.get('img/apps/onandoff.png');
    assert.equal(png.readUInt32BE(16), 256);
    assert.equal(png.readUInt32BE(20), 256);
  });
});

const APP_STORE_URL = 'https://apps.apple.com/app/id6841872195';
const OO_PLAY_URL = 'https://play.google.com/store/apps/details?id=com.aykutacarer.onandoff';
// SHA-256 of Apple's black badges as the owner committed them. They must never be edited.
const APP_STORE_BADGE_SHA256 = {
  en: 'a26fc5b38380272c92e9019a2eb8b45542a66814b3e2b203772db8904b9fb99f',
  tr: 'b85100fb20198a13c50a056f49ba2889d0510ac4a40e54cd3e19a578299e0170',
  de: '4f2967e1f642dd16eec36ac4022f07b7a881cab6301a13be3a4ccfcd3206a614',
};

describe('App Store badge', () => {
  it('is live in the config with the app link', () => {
    assert.deepEqual(config.apps[1].stores.appStore, { status: 'available', url: APP_STORE_URL });
  });

  it('shows the official badge of the page language, linked to the app', () => {
    const alts = { en: 'Download on the App Store', tr: 'App Store&#39;dan indirin', de: 'Laden im App Store' };
    for (const lang of LANGS) {
      const source = html(`${routeFor(lang, 'breastfeed-button/')}index.html`);
      const { width, height, pad } = appStoreBadgeLayout(lang);
      const badges = [
        ...source.matchAll(
          /<a class="app-store-badge" style="([^"]*)" href="([^"]*)"><img src="([^"]*)" width="(\d+)" height="(\d+)" style="height:(\d+)px" alt="([^"]*)"><\/a>/g,
        ),
      ];
      assert.equal(badges.length, 1, lang);
      const [, style, href, src, w, h, css, alt] = badges[0];
      // Drawn at 48 px: without the inline height, img { height: auto } shows the SVG at its own 40.
      assert.equal(Number(css), height, lang);
      assert.equal(style, `padding:${pad}px;margin-left:-${pad}px`);
      assert.equal(href, APP_STORE_URL);
      assert.ok(src.endsWith(`img/badges/app-store-${lang}.svg`), src);
      assert.deepEqual([Number(w), Number(h)], [width, height]);
      assert.equal(alt, alts[lang]);
    }
  });

  it('ships the badge files byte-identical to the committed ones', () => {
    for (const lang of LANGS) {
      const file = readFileSync(join(SRC, 'img', 'badges', `app-store-${lang}.svg`));
      assert.equal(createHash('sha256').update(file).digest('hex'), APP_STORE_BADGE_SHA256[lang], lang);
      assert.deepEqual(site.get(`img/badges/app-store-${lang}.svg`), file, lang);
    }
  });

  it('puts the trademark lines on the Impressum, in its German and its English part, and in no footer', () => {
    const impressum = html('impressum/index.html');
    assert.ok(impressum.includes(`<h2 id="marken">Marken</h2>\n<p class="trademarks" lang="en">${TRADEMARKS}</p>`));
    const english = impressum.split('<section class="legal-notice"')[1].split('</section>')[0];
    assert.ok(english.trimEnd().endsWith(`<h3 id="trademarks">Trademarks</h3>\n<p class="trademarks">${TRADEMARKS}</p>`));
    assert.equal(impressum.split(TRADEMARKS).length - 1, 2);
    for (const [path, source] of pages) {
      const footer = source.split('<footer')[1];
      assert.doesNotMatch(footer, /store-legal|trademark|Marke|ticari marka|Google LLC|Apple Inc\./, path);
      // The lines themselves are nowhere else (app texts may still name the companies).
      if (path !== 'impressum/index.html') {
        assert.ok(![TRADEMARKS, ...Object.values(APPLE_LEGAL), ...Object.values(LEGAL)].some((line) => source.includes(line)), path);
        assert.doesNotMatch(source, /are trademarks of|is a service mark of/, path);
      }
    }
  });

  it('is at least 40 px high with clear space of a quarter of its height, in the artwork\'s proportions', () => {
    assert.ok(APP_STORE_BADGE_HEIGHT >= 40);
    for (const lang of LANGS) {
      const svg = readFileSync(join(SRC, 'img', 'badges', `app-store-${lang}.svg`), 'utf8');
      const [, fileWidth, fileHeight] = svg.match(/<svg[^>]* width="([\d.]+)" height="([\d.]+)"/);
      const { width, height, pad } = appStoreBadgeLayout(lang);
      assert.equal(height, APP_STORE_BADGE_HEIGHT);
      assert.ok(Math.abs(width - (fileWidth * height) / fileHeight) <= 0.5, lang);
      assert.ok(pad >= height / 4, lang);
    }
  });
});

const PLAY_ID = 'com.breastfeedbutton.app';
// Apple's and Google's lines, once on the website where its legal notices are (the Impressum).
const TRADEMARKS = 'Apple and the Apple logo are trademarks of Apple Inc., registered in the U.S. and other countries and regions. App Store is a service mark of Apple Inc. Google Play and the Google Play logo are trademarks of Google LLC.';
// The footer notices of earlier versions: they must not come back.
const APPLE_LEGAL = {
  en: 'Apple and the Apple logo are trademarks of Apple Inc., registered in the U.S. and other countries. App Store is a service mark of Apple Inc.',
  tr: 'Apple ve Apple logosu, Apple Inc.’in ABD’de ve diğer ülkelerde tescilli ticari markalarıdır. App Store, Apple Inc.’in hizmet markasıdır.',
  de: 'Apple und das Apple Logo sind Marken der Apple Inc., die in den USA und weiteren Ländern eingetragen sind. App Store ist eine Dienstleistungsmarke der Apple Inc.',
};
const LEGAL = {
  en: 'Google Play and the Google Play logo are trademarks of Google LLC.',
  tr: 'Google Play ve Google Play logosu, Google LLC&#39;nin ticari markalarıdır.',
  de: 'Google Play und das Google Play-Logo sind Marken von Google LLC.',
};

describe('Google Play badge', () => {
  const released = structuredClone(config);
  released.apps[1].stores.googlePlay = {
    status: 'available',
    url: `https://play.google.com/store/apps/details?id=${PLAY_ID}`,
  };
  const live = renderSite(released, VALID, { year: 2026 });

  it('stays hidden for Breastfeed Button while its status is "none" (the live config)', () => {
    assert.equal(config.apps[1].stores.googlePlay.status, 'none');
    // Only the On & Off stage of the three home pages has one.
    for (const [path, bytes] of pages) {
      const count = LANGS.some((lang) => path === `${routeFor(lang, '')}index.html`) ? 1 : 0;
      assert.equal((text(bytes).match(/class="play-badge"/g) ?? []).length, count, path);
      assert.doesNotMatch(text(bytes), /store-legal/, path);
    }
    for (const lang of LANGS) {
      assert.doesNotMatch(homeCard(lang, 'breastfeed-button'), /play-badge|google-play-/, lang);
    }
  });

  it('shows the official badge of the page language, linked to the listing in that language', () => {
    assert.deepEqual(validateConfig(released), []);
    for (const lang of LANGS) {
      const source = text(live.get(`${routeFor(lang, 'breastfeed-button/')}index.html`));
      const { width, height, cssHeight } = playBadgeLayout(lang);
      const badges = [
        ...source.matchAll(
          /<a class="play-badge" style="[^"]*" href="([^"]*)"><img src="([^"]*)" width="(\d+)" height="(\d+)" style="height:([\d.]+)px" alt="([^"]*)"><\/a>/g,
        ),
      ];
      assert.equal(badges.length, 1, lang);
      const [, href, src, w, h, css, alt] = badges[0];
      assert.equal(Number(css), cssHeight, lang);
      assert.equal(href, `https://play.google.com/store/apps/details?id=${PLAY_ID}&amp;hl=${lang}`);
      assert.ok(src.endsWith(`img/badges/google-play-${lang}.png`), src);
      assert.deepEqual([Number(w), Number(h)], [width, height]);
      assert.equal(alt, { en: 'Get it on Google Play', tr: 'İndirin Google Play', de: 'Jetzt bei Google Play' }[lang]);
      assert.doesNotMatch(source, /<p class="availability">Coming soon to Google Play|Yakında Google Play|Bald bei Google Play/);
      // The trademark lines are on the Impressum, not under the badge.
      assert.doesNotMatch(source, /store-legal/);
      assert.ok(!Object.values({ ...APPLE_LEGAL, ...LEGAL }).some((notice) => source.includes(notice)), lang);
    }
  });

  it('reads the Turkish badge as printed on it ("İNDİRİN Google Play") on every page that shows it', () => {
    for (const [files, expected] of [[site, ['tr/index.html']], [live, ['tr/breastfeed-button/index.html', 'tr/index.html']]]) {
      const shown = [];
      for (const [path, bytes] of files) {
        if (!path.endsWith('.html')) continue;
        for (const [img] of text(bytes).matchAll(/<img [^>]*google-play-tr\.png[^>]*>/g)) {
          shown.push(path);
          assert.equal(img.match(/ alt="([^"]*)"/)[1], 'İndirin Google Play', path);
        }
      }
      assert.deepEqual([...new Set(shown)].sort(), expected);
    }
  });

  it('adds no trademark line to the pages that show the badge (the Impressum has them)', () => {
    const withBadge = [...live]
      .filter(([path, bytes]) => path.endsWith('.html') && text(bytes).includes('class="play-badge"'))
      .map(([path]) => path)
      .sort();
    assert.deepEqual(withBadge, [...BADGE_PAGES].sort());
    for (const path of withBadge) assert.doesNotMatch(text(live.get(path)), /are trademarks of|store-legal/, path);
    assert.ok(text(live.get('impressum/index.html')).includes(TRADEMARKS));
  });

  it('draws both badges at the same visible height in Chrome at 2x (re-measured from the rendered pixels)', (t) => {
    if (chromePath() === null) {
      t.skip('Chrome not found (set CHROME_PATH to measure)');
      return;
    }
    for (const lang of LANGS) {
      const home = text(live.get(`${routeFor(lang, '')}index.html`));
      const row = home.match(/<div class="store-badges">(?:(?!<\/div>)[\s\S])*class="play-badge"[\s\S]*?<\/div>/)[0]
        .replaceAll('src="./', 'src="').replaceAll('src="../', 'src="');
      const [apple, play] = measureBadgeRow(row, live, 2);
      // App Store first, then Google Play.
      assert.ok(apple.right < play.left, lang);
      assert.ok(Math.abs(apple.height - play.height) <= 1, `${lang}: App Store ${apple.height}, Google Play ${play.height} device px`);
      assert.ok(play.height >= apple.height, `${lang}: Google Play is never smaller`);
      assert.ok(Math.abs(apple.top - play.top) <= 1 && Math.abs(apple.bottom - play.bottom) <= 1, `${lang}: same top and bottom lines`);
      assert.ok(apple.height >= 2 * 40, lang); // Apple: at least 40 px on screen
    }
  });

  it('ships the badge files unmodified (646 × 250 PNG from the generator)', () => {
    for (const lang of LANGS) {
      const png = live.get(`img/badges/google-play-${lang}.png`);
      assert.equal(png.readUInt32BE(16), 646);
      assert.equal(png.readUInt32BE(20), 250);
      assert.deepEqual(png, readFileSync(join(SRC, 'img', 'badges', `google-play-${lang}.png`)));
    }
  });

  it('measures the transparent margin of each file from its pixels', () => {
    const expected = { en: [41, 41, 41, 41], tr: [29, 29, 0, 0], de: [29, 29, 0, 0] }; // top, bottom, left, right
    for (const lang of LANGS) {
      const bounds = pngOpaqueBounds(readFileSync(join(SRC, 'img', 'badges', `google-play-${lang}.png`)));
      assert.deepEqual([bounds.width, bounds.height], [646, 250], lang);
      assert.deepEqual([bounds.top, bounds.bottom, bounds.left, bounds.right], expected[lang], lang);
    }
  });

  it('is exactly as high as the App Store badge (Google: same size or larger, at least 28 px), with clear space of a quarter of its height', () => {
    assert.equal(APP_STORE_BADGE_HEIGHT, 48);
    for (const lang of LANGS) {
      const { bounds, cssHeight, visibleHeight, padTop, padBottom, padLeft, padRight } = playBadgeLayout(lang);
      const scale = cssHeight / bounds.height;
      const visible = (bounds.height - bounds.top - bounds.bottom) * scale;
      assert.equal(visibleHeight, APP_STORE_BADGE_HEIGHT, lang);
      assert.ok(Math.abs(visible - APP_STORE_BADGE_HEIGHT) < 0.02, `${lang}: ${visible}`);
      assert.ok(visible >= 28, lang);
      for (const [margin, pad] of [[bounds.top, padTop], [bounds.bottom, padBottom], [bounds.left, padLeft], [bounds.right, padRight]]) {
        assert.ok(margin * scale + pad >= APP_STORE_BADGE_HEIGHT / 4 - 0.01, `${lang}: ${margin * scale + pad}`);
      }
    }
  });

  it('renders both badges of a row at the computed sizes: equal visible height, same top and bottom', () => {
    const rows = [];
    for (const [path, bytes] of live) {
      if (!path.endsWith('.html')) continue;
      for (const [row] of text(bytes).matchAll(/<div class="store-badges">[\s\S]*?<\/div>/g)) {
        if (row.includes('class="app-store-badge"') && row.includes('class="play-badge"')) rows.push([path, row]);
      }
    }
    assert.ok(rows.length >= 6, String(rows.length)); // the On & Off stage on each home, the app's own pages
    for (const [path, row] of rows) {
      const lang = row.match(/google-play-(\w+)\.png/)[1];
      const apple = row.match(/<a class="app-store-badge" style="padding:([\d.]+)px;[^"]*"[^>]*><img [^>]*height="(\d+)"/);
      const play = row.match(/<a class="play-badge" style="padding:([\d.]+)px ([\d.]+)px ([\d.]+)px ([\d.]+)px;[^"]*"[^>]*><img [^>]*style="height:([\d.]+)px"/);
      assert.ok(apple && play, path);
      const [applePad, appleHeight] = [Number(apple[1]), Number(apple[2])];
      const [padTop, , padBottom, , cssHeight] = play.slice(1).map(Number);
      const { bounds } = playBadgeLayout(lang);
      const scale = cssHeight / bounds.height;
      const appleBox = [applePad, applePad + appleHeight];
      const playBox = [padTop + bounds.top * scale, padTop + (bounds.height - bounds.bottom) * scale];
      assert.equal(appleHeight, APP_STORE_BADGE_HEIGHT, path);
      assert.ok(Math.abs(playBox[0] - appleBox[0]) < 0.02 && Math.abs(playBox[1] - appleBox[1]) < 0.02, `${path}: ${playBox} vs ${appleBox}`);
      // The two boxes are as high as each other, so a row aligned at the top keeps them level.
      assert.ok(Math.abs(padTop + cssHeight + padBottom - (2 * applePad + appleHeight)) < 0.02, path);
    }
  });
});

const SCREENS = ['01-home', '02-history', '03-sleep', '04-diapers', '05-growth', '06-widget'];
const SCREEN_ALTS = {
  en: [
    'Home screen: Breast milk and Formula buttons, the last and next feed, and the details card.',
    "History: today's feeds with a daily summary.",
    'Sleep: the last 7 days as a chart.',
    "Diapers: today's count and list.",
    'Growth: weight chart and the latest measurement.',
    'Home Screen widgets showing the last and next feed.',
  ],
  tr: [
    'Ana ekran: Anne sütü ve Mama düğmeleri, son ve sıradaki beslenme, ayrıntı kartı.',
    'Geçmiş: bugünün beslenmeleri ve günlük özet.',
    'Uyku: son 7 gün grafikte.',
    'Bez: bugünün sayısı ve listesi.',
    'Büyüme: kilo grafiği ve son ölçüm.',
    'Son ve sıradaki beslenmeyi gösteren ana ekran widget’ları.',
  ],
  de: [
    'Startbildschirm: Muttermilch- und Pre-Nahrung-Knopf, letzte und nächste Mahlzeit, Detailkarte.',
    'Verlauf: die Mahlzeiten von heute mit Tagesübersicht.',
    'Schlaf: die letzten 7 Tage als Diagramm.',
    'Windeln: Anzahl und Liste von heute.',
    'Wachstum: Gewichtsdiagramm und letzte Messung.',
    'Home-Bildschirm-Widgets mit letzter und nächster Mahlzeit.',
  ],
};

const SHOWCASE = ['01-home', '02-history', '05-growth'];
const SHOWCASE_HEADING = { en: 'A look inside the app', tr: 'Uygulamaya bir bakış', de: 'Ein Blick in die App' };
const SHOWCASE_CAPTIONS = {
  en: ['Log a feed with one tap', 'See the day at a glance', 'Follow growth over time'],
  tr: ['Tek dokunuşla beslenmeyi kaydet', 'Günü bir bakışta gör', 'Büyümeyi zaman içinde izle'],
  de: ['Mahlzeit mit einem Tipp erfassen', 'Den Tag auf einen Blick', 'Wachstum im Blick behalten'],
};

describe('app page', () => {
  const features = {
    en: ['One tap, with undo', 'Last and next feed, with an optional reminder', 'Diapers and sleep', 'Growth', 'More than one baby', 'Home Screen widget', 'History you can edit'],
    tr: ['Tek dokunuş, geri al ile', 'Son ve sıradaki beslenme, isteğe bağlı hatırlatma', 'Bez ve uyku', 'Büyüme', 'Birden fazla bebek', 'Ana ekran widget’ı', 'Düzenlenebilir geçmiş'],
    de: ['Ein Tipp, mit Rückgängig', 'Letzte und nächste Mahlzeit, optionale Erinnerung', 'Windeln und Schlaf', 'Wachstum', 'Mehrere Babys', 'Home-Bildschirm-Widget', 'Verlauf, den du bearbeiten kannst'],
  };
  for (const lang of LANGS) {
    it(`(${lang}) lists the seven v1 features in order`, () => {
      const source = html(`${routeFor(lang, 'breastfeed-button/')}index.html`);
      assert.deepEqual([...source.matchAll(/<h3>(.*?)<\/h3>/g)].map(([, heading]) => heading), features[lang]);
    });

    it(`(${lang}) shows three screens in a showcase, each with its alt text and caption, after the feature list`, () => {
      const source = html(`${routeFor(lang, 'breastfeed-button/')}index.html`);
      const order = ['features-heading', 'screens-heading', 'medical-heading'].map((id) => source.indexOf(`aria-labelledby="${id}"`));
      assert.ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], String(order));
      assert.match(source, new RegExp(`<h2 id="screens-heading" class="section-title">${SHOWCASE_HEADING[lang]}</h2>`));
      // Static: no scrolling list, so nothing needs focus to scroll.
      assert.doesNotMatch(source, /shot-strip|tabindex/);
      assert.match(source, /<ul class="showcase" role="list" aria-labelledby="screens-heading">/);
      const showcase = source.split('<ul class="showcase"')[1].split('</ul>')[0];
      const figures = [...showcase.matchAll(/<li><figure><img src="([^"]*img\/breastfeed-button\/[^"]*)"([^>]*)><figcaption>([^<]+)<\/figcaption><\/figure><\/li>/g)];
      assert.equal(figures.length, 3);
      assert.equal(showcase.match(/<figure>/g).length, 3);
      // The first is the main screen (in the middle on wide screens).
      assert.deepEqual(
        figures.map(([, src]) => src.replace(/^.*img\//, 'img/')),
        SHOWCASE.map((name) => `img/breastfeed-button/${lang}/${name}.png`),
      );
      const alts = figures.map(([, , attributes]) => attributes.match(/alt="([^"]+)"/)[1].replaceAll('&#39;', "'"));
      assert.deepEqual(alts, SHOWCASE.map((name) => SCREEN_ALTS[lang][SCREENS.indexOf(name)]));
      assert.deepEqual(figures.map(([, , , caption]) => caption), SHOWCASE_CAPTIONS[lang]);
      for (const [, src, attributes] of figures) {
        assert.match(attributes, /^ width="540" height="1171" loading="lazy" decoding="async" alt="/);
        const file = site.get(src.replace(/^.*img\//, 'img/'));
        assert.equal(file.toString('ascii', 1, 4), 'PNG');
        assert.deepEqual([file.readUInt32BE(16), file.readUInt32BE(20)], [540, 1171]);
      }
      // The other three stay in the site (baseline paths) but are not shown here.
      for (const name of SCREENS.filter((n) => !SHOWCASE.includes(n))) {
        assert.ok(!source.includes(`/${name}.png`), name);
        assert.ok(site.has(`img/breastfeed-button/${lang}/${name}.png`), name);
      }
    });
  }
});

describe('app-ads.txt', () => {
  const LINE = /^google\.com, pub-\d{16}, DIRECT, f08c47fec0942fa0$/;

  it('is copied byte for byte when src/ has one, and left out when it has none', () => {
    const src = mkdtempSync(join(tmpdir(), 'apps-site-'));
    try {
      assert.equal(appAdsFile(src), null);
      writeFileSync(join(src, 'app-ads.txt'), 'made up\r\n');
      assert.equal(appAdsFile(src).toString('utf8'), 'made up\r\n');
    } finally {
      rmSync(src, { recursive: true, force: true });
    }
  });

  const missing = !existsSync(join(SRC, 'app-ads.txt'));
  const skip = missing && 'src/app-ads.txt does not exist yet: add the exact line from AdMob, then run npm run build';
  it('is in docs/, ends with a newline and has only valid Google lines', { skip }, () => {
    const built = join(ROOT, 'docs', 'app-ads.txt');
    assert.ok(existsSync(built), 'docs/app-ads.txt is missing: run npm run build');
    const content = readFileSync(built, 'utf8');
    assert.equal(content, text(site.get('app-ads.txt')), 'docs/app-ads.txt is out of date: run npm run build');
    assert.ok(content.endsWith('\n'));
    const lines = content.split(/\r?\n/).filter((line) => line !== '');
    assert.ok(lines.length > 0);
    for (const line of lines) assert.match(line, LINE);
  });
});

describe('website privacy', () => {
  it('shows the date line under the title', () => {
    const lines = {
      en: 'Last updated: 30 November 2026',
      tr: 'Son güncelleme: 30 Kasım 2026',
      de: 'Stand: 30. November 2026',
    };
    for (const lang of LANGS) {
      assert.match(html(`${routeFor(lang, 'privacy/')}index.html`), new RegExp(`</h1>\n<p class="meta">${lines[lang]}</p>`));
    }
  });
});

describe('On & Off "showGooglePlay" flag', () => {
  const HOMES = LANGS.map((lang) => `${routeFor(lang, '')}index.html`);
  // sha256 of every file main built before the flag (made-up identity, year 2026); qts.css and
  // styles.css refreshed for qts 1.6.1 (only those two files changed); refreshed again for the
  // custom domain quiettapstudio.com (URLs and CNAME only: see domain.test.mjs and
  // github-io-output.sha256.json, the same build on the old domain).
  const MAIN = JSON.parse(readFileSync(join(ROOT, 'test', 'main-output.sha256.json'), 'utf8'));
  const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const hiddenConfig = structuredClone(config);
  hiddenConfig.apps[0].showGooglePlay = false;
  const hidden = [...renderSite(hiddenConfig, VALID, { year: 2026 })].filter(([path]) => path.endsWith('.html'));
  /**
   * Builds into a temporary folder and returns the sha256 of every file written there, with the texts
   * of the 1.1 release put back to what they were (release-1-1.mjs).
   */
  function builtHashes(siteConfig) {
    const play = siteConfig.apps[0].showGooglePlay !== false;
    const undone = (path, file) => sha(undoRelease11(path, readFileSync(file), { play }));
    const dir = mkdtempSync(join(tmpdir(), 'apps-site-flag-'));
    try {
      // The frozen build is of 2026. Exit Order came after it: exit-order.test.mjs shows that it changes no other page.
      const listed = { ...siteConfig, copyrightYear: '2026', apps: siteConfig.apps.filter((app) => app.listed !== false) };
      writeSite(renderSite(listed, VALID, { year: 2026 }), dir);
      return Object.fromEntries(
        filesUnder(dir)
          .map((path) => [path.slice(dir.length + 1).split(/[\\/]/).join('/'), undone(path.slice(dir.length + 1).split(/[\\/]/).join('/'), path)])
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it('with the flag false, no page links to the On & Off Play listing and no On & Off stage shows Google Play', () => {
    for (const [path, source] of hidden) {
      assert.ok(!text(source).includes('id=com.aykutacarer.onandoff'), path);
      assert.doesNotMatch(text(source), /<a\b[^>]*href="[^"]*play\.google\.com[^"]*onandoff/, path);
    }
    for (const lang of LANGS) {
      const home = text(hidden.find(([path]) => path === `${routeFor(lang, '')}index.html`)[1]);
      const card = home.match(/<article class="stage" data-app="onandoff"[\s\S]*?<\/article>/)[0];
      assert.doesNotMatch(card, /play-badge|google-play-|Google Play|class="availability"/, lang);
      assert.equal(card.match(/<a class="app-store-badge" [^>]*href="https:\/\/apps\.apple\.com\/app\/id6829474719"/g)?.length, 1, lang);
    }
  });

  it('with the flag false, changes nothing but the On & Off stage of the three home pages', () => {
    const hashes = builtHashes(hiddenConfig);
    assert.deepEqual(Object.keys(hashes), Object.keys(MAIN));
    const changed = Object.keys(MAIN).filter((path) => hashes[path] !== MAIN[path]);
    assert.deepEqual(changed, [...HOMES].sort());
    // app-ads.txt, the Impressum, every legal text and every Breastfeed Button page stay byte for byte.
    for (const path of ['app-ads.txt', 'impressum/index.html', ...LANGS.flatMap((lang) => ROUTES.filter((r) => r !== '').map((r) => `${routeFor(lang, r)}index.html`))]) {
      assert.equal(hashes[path], MAIN[path], path);
    }
  });

  it('with the flag true (as committed) or left out, builds what main built before it, byte for byte but for the 1.1 texts', () => {
    assert.deepEqual(builtHashes(config), MAIN);
    const missing = structuredClone(config);
    delete missing.apps[0].showGooglePlay;
    assert.deepEqual(builtHashes(missing), MAIN);
  });

  it('accepts only true or false', () => {
    for (const value of [true, false, undefined]) {
      const copy = structuredClone(config);
      copy.apps[0].showGooglePlay = value;
      assert.deepEqual(validateConfig(copy), [], String(value));
    }
    for (const value of ['false', 0, null]) {
      const copy = structuredClone(config);
      copy.apps[0].showGooglePlay = value;
      assert.equal(validateConfig(copy).length, 1, String(value));
    }
  });
});
