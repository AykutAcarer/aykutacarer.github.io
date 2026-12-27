#!/usr/bin/env node
// Renders the apps site from src/, site.config.json and identity.json into docs/, with no dependencies.
//   node build.mjs                        validates identity.json and writes docs/ (GitHub Pages: main /docs)
//   node build.mjs --preview              uses identity.example.json, writes preview/ (git-ignored) and
//                                         serves it on http://127.0.0.1:4173
//   node build.mjs --preview --no-serve   writes preview/ only
//   --all-badges                          shows every store as available, to review the released layout
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, 'src');
const CONFIG_PATH = join(HERE, 'site.config.json');
const EXAMPLE_PATH = join(HERE, 'identity.example.json');

export const LANGS = ['en', 'tr', 'de'];
const LANG_NAMES = { en: 'English', tr: 'Türkçe', de: 'Deutsch' };

/* ---------- Identity (Impressum) ---------- */

const REQUIRED = ['name', 'street', 'postalCode', 'city', 'countryDe', 'countryEn', 'email'];
const OPTIONAL = ['phone', 'vatId'];
const MUST_DIFFER_FROM_EXAMPLE = ['name', 'street', 'postalCode', 'city'];
const PLACEHOLDER_MARKS = ['YOUR', 'STREET', 'CITY', '{{', '}}'];
const PLAUSIBLE_EMAIL = /^[^\s@<>"']+@[^\s@<>"'.]+(\.[^\s@<>"'.]+)+$/;

/** Everything wrong with the identity, as messages. The values themselves are never repeated. */
export function validateIdentity(identity, example) {
  if (typeof identity !== 'object' || identity === null || Array.isArray(identity)) {
    return ['identity.json must be a JSON object.'];
  }
  const problems = [];
  for (const field of [...REQUIRED, ...OPTIONAL]) {
    const value = identity[field];
    const required = REQUIRED.includes(field);
    if (value === undefined || value === null) {
      if (required) problems.push(`"${field}" is missing.`);
      continue;
    }
    if (typeof value !== 'string') {
      problems.push(`"${field}" must be text.`);
      continue;
    }
    if (value.trim() === '') {
      if (required) problems.push(`"${field}" is empty.`);
      continue;
    }
    if (MUST_DIFFER_FROM_EXAMPLE.includes(field) && value.trim() === example[field]) {
      problems.push(`"${field}" still has the value of identity.example.json.`);
    } else if (PLACEHOLDER_MARKS.some((mark) => value.includes(mark))) {
      problems.push(`"${field}" still looks like a placeholder.`);
    }
  }
  const { email } = identity;
  if (typeof email === 'string' && email.trim() !== '' && !PLAUSIBLE_EMAIL.test(email.trim())) {
    problems.push('"email" is not a plausible address.');
  }
  return problems;
}

/** Reads the identity file. Returns the identity (trimmed), or the problems that stop the build. */
export function loadIdentity(path, example) {
  if (!existsSync(path)) {
    return { problems: ['identity.json not found. Copy identity.example.json to it and fill it in.'] };
  }
  let identity;
  try {
    identity = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { problems: ['identity.json is not valid JSON.'] };
  }
  const problems = validateIdentity(identity, example);
  if (problems.length > 0) return { problems };
  return {
    identity: Object.fromEntries(
      Object.entries(identity).map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value]),
    ),
  };
}

/* ---------- Config ---------- */

const STORES = { appStore: 'iOS', googlePlay: 'Android' };
const STATUSES = ['available', 'soon', 'none'];
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ASSET = /^img\/apps\/[a-z0-9-]+\.(png|svg)$/;
const PLAY_PACKAGE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;

// Theme colour of the browser UI on the studio's own pages: [light, dark]. An app with its own theme
// brings its colours in site.config.json (themeColor).
const SHELL_THEME_COLOR = ['#FBF8F3', '#101A29'];
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;
/** The copyright year of the footers: set by hand, never taken from the clock, so builds are repeatable. */
const YEAR = /^\d{4}$/;

export function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** A plain https link with nothing that could leave the attribute. */
const safeUrl = (value) => {
  if (typeof value !== 'string' || /[\s"'<>\\`]/.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.username === '' && url.password === '' && url.port === ''
      ? url
      : null;
  } catch {
    return null;
  }
};

export const isAppStoreUrl = (value) => {
  const url = safeUrl(value);
  return url !== null && url.hostname === 'apps.apple.com' && url.pathname.length > 1;
};

export const isPlayStoreUrl = (value) => {
  const url = safeUrl(value);
  if (url === null || url.hostname !== 'play.google.com' || url.pathname !== '/store/apps/details') {
    return false;
  }
  const keys = [...url.searchParams.keys()];
  return (
    url.hash === '' &&
    keys.every((key) => ['id', 'hl'].includes(key)) &&
    new Set(keys).size === keys.length &&
    PLAY_PACKAGE.test(url.searchParams.get('id') ?? '')
  );
};

const STORE_URL_CHECK = { appStore: isAppStoreUrl, googlePlay: isPlayStoreUrl };

const SOCIAL_ICON = /^[a-z0-9-]+$/;
const SCREEN_FOLDER = /^img\/[a-z0-9-]+(\/[a-z0-9-]+)*$/;
const SCREEN_FILE = /^[a-z0-9-]+$/;
/** Screens shown on the home page: three on the app's stage, one of them also in the hero. */
export const STAGE_SCREENS = 3;

/**
 * Everything wrong with an app's home-page screens: an image folder per page language (a language
 * without its own screens points to another language's folder), the hero screen, and the stage
 * screens with an alt text per language. Files are PNGs named <file>.png in the folder.
 */
function validateScreens(screens, at) {
  if (typeof screens !== 'object' || screens === null) return [`${at}.screens is missing.`];
  const problems = [];
  for (const lang of LANGS) {
    if (!SCREEN_FOLDER.test(screens.folder?.[lang] ?? '')) problems.push(`${at}.screens.folder.${lang} must be a path like img/<app>/<lang>.`);
  }
  if (!SCREEN_FILE.test(screens.hero ?? '')) problems.push(`${at}.screens.hero must be a file name without .png.`);
  if (!Array.isArray(screens.stage) || screens.stage.length !== STAGE_SCREENS) {
    problems.push(`${at}.screens.stage must list ${STAGE_SCREENS} screens.`);
    return problems;
  }
  screens.stage.forEach((screen, index) => {
    if (!SCREEN_FILE.test(screen?.file ?? '')) problems.push(`${at}.screens.stage[${index}].file must be a file name without .png.`);
    for (const lang of LANGS) {
      if (typeof screen?.alt?.[lang] !== 'string' || screen.alt[lang].trim() === '') {
        problems.push(`${at}.screens.stage[${index}].alt.${lang} is missing.`);
      }
    }
  });
  return problems;
}

/** Everything wrong with site.config.json, as messages. */
export function validateConfig(config) {
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    return ['site.config.json must be a JSON object.'];
  }
  const problems = [];
  for (const key of ['siteName', 'owner']) {
    if (typeof config[key] !== 'string' || config[key].trim() === '') problems.push(`"${key}" is missing.`);
  }
  if (typeof config.copyrightYear !== 'string' || !YEAR.test(config.copyrightYear)) {
    problems.push('"copyrightYear" must be a year in quotes, like "2026".');
  }
  if (typeof config.contactEmail !== 'string' || !PLAUSIBLE_EMAIL.test(config.contactEmail)) {
    problems.push('"contactEmail" is not a plausible address.');
  }
  const site = safeUrl(config.siteUrl);
  if (site === null || site.origin !== config.siteUrl) {
    problems.push('"siteUrl" must be an https origin without a path or a trailing slash, like https://example.com.');
  }
  for (const lang of LANGS) {
    if (typeof config.tagline?.[lang] !== 'string' || config.tagline[lang].trim() === '') {
      problems.push(`"tagline.${lang}" is missing.`);
    }
  }
  if (!Array.isArray(config.social) || config.social.length === 0) {
    problems.push('"social" must be a non-empty list.');
  } else {
    config.social.forEach((link, index) => {
      if (typeof link?.name !== 'string' || link.name.trim() === '') problems.push(`social[${index}].name is missing.`);
      if (safeUrl(link?.url) === null) problems.push(`social[${index}].url must be an https link.`);
      if (!SOCIAL_ICON.test(link?.icon ?? '')) problems.push(`social[${index}].icon must name a file of src/img/social/, like "instagram".`);
      for (const lang of LANGS) {
        if (typeof link?.label?.[lang] !== 'string' || !link.label[lang].includes(link?.name ?? '\0')) {
          problems.push(`social[${index}].label.${lang} must be the link's accessible name and contain "${link?.name}".`);
        }
      }
    });
  }
  if (!Array.isArray(config.apps) || config.apps.length === 0) {
    problems.push('"apps" must be a non-empty list.');
    return problems;
  }
  const slugs = new Set();
  config.apps.forEach((app, index) => {
    const at = `apps[${index}]`;
    if (!SLUG.test(app?.slug ?? '')) problems.push(`${at}.slug must be lower-case words joined by "-".`);
    else if (slugs.has(app.slug)) problems.push(`${at}.slug "${app.slug}" is used twice.`);
    else slugs.add(app.slug);
    for (const field of ['name', 'summary']) {
      for (const lang of LANGS) {
        if (typeof app?.[field]?.[lang] !== 'string' || app[field][lang].trim() === '') {
          problems.push(`${at}.${field}.${lang} is missing.`);
        }
      }
    }
    if (app?.listed !== undefined && typeof app.listed !== 'boolean') problems.push(`${at}.listed must be true or false (left out: true).`);
    // An unlisted app may still be without its icon and screens (null).
    const unlisted = app?.listed === false;
    if (!(unlisted && app.icon === null) && !ASSET.test(app?.icon ?? '')) problems.push(`${at}.icon must be a path like img/apps/<slug>.svg.`);
    if (!(unlisted && app.screens === null)) problems.push(...validateScreens(app?.screens, at));
    if (app?.href === null) {
      // Pages on this site: their meta descriptions come from the config.
      for (const field of ['description', 'privacyDescription']) {
        for (const lang of LANGS) {
          if (typeof app?.[field]?.[lang] !== 'string' || app[field][lang].trim() === '') {
            problems.push(`${at}.${field}.${lang} is missing (needed for an app with pages on this site).`);
          }
        }
      }
    } else if (!LANGS.every((lang) => safeUrl(app?.href?.[lang]) !== null)) {
      problems.push(`${at}.href must be null (pages on this site) or an https link per language (${LANGS.join(', ')}).`);
    }
    if (app?.theme !== null) {
      if (!SLUG.test(app?.theme ?? '')) problems.push(`${at}.theme must be null or a name like "${app?.slug}".`);
      if (!HEX_COLOR.test(app?.themeColor?.light ?? '') || !HEX_COLOR.test(app?.themeColor?.dark ?? '')) {
        problems.push(`${at}.themeColor needs "light" and "dark" colours like #FBF6F4 when the app has a theme.`);
      }
    }
    if (app?.showGooglePlay !== undefined && typeof app.showGooglePlay !== 'boolean') {
      problems.push(`${at}.showGooglePlay must be true or false (left out: true).`);
    }
    for (const store of Object.keys(STORES)) {
      const entry = app?.stores?.[store];
      if (!STATUSES.includes(entry?.status)) {
        problems.push(`${at}.stores.${store}.status must be one of: ${STATUSES.join(', ')}.`);
      } else if (entry.status === 'available' && !STORE_URL_CHECK[store](entry.url)) {
        problems.push(`${at}.stores.${store}.url must be the store link when the app is available.`);
      } else if (entry.status !== 'available' && entry.url !== null) {
        problems.push(`${at}.stores.${store}.url must be null until the app is available there.`);
      }
    }
  });
  return problems;
}

export function loadConfig(path = CONFIG_PATH) {
  if (!existsSync(path)) return { problems: ['site.config.json not found.'] };
  let config;
  try {
    config = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return { problems: ['site.config.json is not valid JSON.'] };
  }
  const problems = validateConfig(config);
  return problems.length > 0 ? { problems } : { config };
}

/* ---------- Words of the shared parts ---------- */

const UI = {
  en: {
    skip: 'Skip to content',
    language: 'Language',
    languageButton: 'EN – Language: English',
    chooseLanguage: 'Choose language',
    footer: 'Site information',
    impressum: 'Impressum',
    websitePrivacy: 'Website privacy',
    contact: 'Contact',
    follow: 'Follow',
    backToTop: 'Back to top',
    apps: 'Apps',
    studio: 'Studio',
    screens: (name) => `${name} screens`,
    appNav: { index: 'Overview', privacy: 'Privacy', terms: 'Terms', support: 'Support' },
    runBy: (owner) => `Quiet Tap Studio is run by ${owner}.`,
    learnMore: 'Learn more',
    comingSoon: { appStore: 'Coming soon to the App Store', googlePlay: 'Coming soon to Google Play' },
    badgeAlt: { appStore: 'Download on the App Store', googlePlay: 'Get it on Google Play' },
    appLinks: (name) => `${name}: more information`,
    appMore: (name) => `More about ${name}`,
    breadcrumb: 'Breadcrumb',
  },
  tr: {
    skip: 'İçeriğe geç',
    language: 'Dil',
    languageButton: 'TR – Dil: Türkçe',
    chooseLanguage: 'Dil seçin',
    footer: 'Site bilgileri',
    impressum: 'Künye (Impressum)',
    websitePrivacy: 'Web sitesi gizliliği',
    contact: 'İletişim',
    follow: 'Takip et',
    backToTop: 'Başa dön',
    apps: 'Uygulamalar',
    studio: 'Stüdyo',
    screens: (name) => `${name} ekranları`,
    appNav: { index: 'Genel bakış', privacy: 'Gizlilik', terms: 'Şartlar', support: 'Destek' },
    runBy: (owner) => `Quiet Tap Studio, ${owner} tarafından yürütülür.`,
    learnMore: 'Daha fazla bilgi',
    comingSoon: { appStore: "Yakında App Store'da", googlePlay: "Yakında Google Play'de" },
    badgeAlt: { appStore: "App Store'dan indirin", googlePlay: 'İndirin Google Play' },
    appLinks: (name) => `${name}: daha fazla bilgi`,
    appMore: (name) => `${name} hakkında`,
    breadcrumb: 'Konum',
  },
  de: {
    skip: 'Zum Inhalt springen',
    language: 'Sprache',
    languageButton: 'DE – Sprache: Deutsch',
    chooseLanguage: 'Sprache wählen',
    footer: 'Informationen zur Website',
    impressum: 'Impressum',
    websitePrivacy: 'Datenschutz der Website',
    contact: 'Kontakt',
    follow: 'Folgen',
    backToTop: 'Nach oben',
    apps: 'Apps',
    studio: 'Studio',
    screens: (name) => `Bildschirme von ${name}`,
    appNav: { index: 'Übersicht', privacy: 'Datenschutz', terms: 'Nutzungsbedingungen', support: 'Support' },
    runBy: (owner) => `Quiet Tap Studio wird von ${owner} betrieben.`,
    learnMore: 'Mehr erfahren',
    comingSoon: { appStore: 'Bald im App Store', googlePlay: 'Bald bei Google Play' },
    badgeAlt: { appStore: 'Laden im App Store', googlePlay: 'Jetzt bei Google Play' },
    appLinks: (name) => `${name}: weitere Informationen`,
    appMore: (name) => `Mehr zu ${name}`,
    breadcrumb: 'Pfad',
  },
};

/* ---------- Pages ---------- */

/** The studio's own pages, one per language. */
const SHELL_PAGES = [
  {
    route: '',
    template: (lang) => `home.${lang}.html`,
    meta: (config) => ({
      en: { title: config.siteName, description: 'Quiet Tap Studio makes small, calm apps for everyday life – On & Off: Shift Work Calendar and Breastfeed Button.' },
      tr: { title: config.siteName, description: 'Quiet Tap Studio gündelik hayat için küçük, sakin uygulamalar yapar – On & Off: Vardiya Takvimi ve Emzirme Butonu.' },
      de: { title: config.siteName, description: 'Quiet Tap Studio macht kleine, ruhige Apps für den Alltag – On & Off: Shift Work Calendar und Stillknopf.' },
    }),
  },
  {
    route: 'privacy/',
    template: (lang) => `privacy.${lang}.html`,
    meta: (config) => ({
      en: { title: `Website privacy — ${config.siteName}`, description: 'How this website handles data: hosting on GitHub Pages, no cookies, no analytics, no external content.' },
      tr: { title: `Web sitesi gizliliği — ${config.siteName}`, description: 'Bu web sitesi verileri nasıl işler: GitHub Pages barındırma, çerez yok, analiz yok, dış içerik yok.' },
      de: { title: `Datenschutz der Website — ${config.siteName}`, description: 'Wie diese Website mit Daten umgeht: Hosting bei GitHub Pages, keine Cookies, keine Analyse, keine externen Inhalte.' },
    }),
  },
];

/**
 * The pages of every app whose href is null, at /<slug>/…, from src/pages/<slug>/<kind>.<lang>.html.
 * Adding such an app takes its entry in site.config.json and these twelve templates; an app with its
 * own look also needs its accent set ([data-app="<slug>"]) in src/design/qts.css.
 */
const APP_PAGES = [
  {
    kind: 'index',
    route: '',
    meta: (config, app) => Object.fromEntries(LANGS.map((lang) => [lang, {
      title: `${app.name[lang]} — ${config.siteName}`,
      description: app.description[lang],
    }])),
  },
  {
    kind: 'privacy',
    route: 'privacy/',
    meta: (config, app) => ({
      en: { title: `Privacy Policy — ${app.name.en}`, description: app.privacyDescription.en },
      tr: { title: `Gizlilik Politikası — ${app.name.tr}`, description: app.privacyDescription.tr },
      de: { title: `Datenschutzerklärung — ${app.name.de}`, description: app.privacyDescription.de },
    }),
  },
  {
    kind: 'terms',
    route: 'terms/',
    meta: (config, app) => ({
      en: { title: `Terms of Use — ${app.name.en}`, description: `The terms of use of ${app.name.en}.` },
      tr: { title: `Kullanım Şartları — ${app.name.tr}`, description: `${app.name.tr} kullanım şartları.` },
      de: { title: `Nutzungsbedingungen — ${app.name.de}`, description: `Die Nutzungsbedingungen von ${app.name.de}.` },
    }),
  },
  {
    kind: 'support',
    route: 'support/',
    meta: (config, app) => ({
      en: { title: `Support — ${app.name.en}`, description: `Contact and quick answers for ${app.name.en}.` },
      tr: { title: `Destek — ${app.name.tr}`, description: `${app.name.tr} için iletişim ve kısa cevaplar.` },
      de: { title: `Hilfe — ${app.name.de}`, description: `Kontakt und schnelle Antworten zu ${app.name.de}.` },
    }),
  },
];

const readSrc = (path) => readFileSync(join(SRC, path), 'utf8');

/**
 * Keeps a {{#field}}…{{/field}} block only when the identity field has a value, then fills the
 * placeholders in one pass: identity values are escaped, `trusted` values are the build's own HTML.
 * Whatever is unknown stays, for the check at the end to find.
 */
export function fill(template, identity, trusted = {}) {
  return template
    .replace(/\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, field, block) => (identity[field] ? block : ''))
    .replace(/\{\{(\w+)\}\}/g, (placeholder, name) => {
      if (Object.hasOwn(trusted, name)) return trusted[name];
      if (typeof identity[name] === 'string') return escapeHtml(identity[name]);
      return placeholder;
    });
}

/** From a route to the site root, so that the site works under any path and in the preview. */
export const rootFor = (route) => {
  const depth = route.split('/').filter(Boolean).length;
  return depth === 0 ? './' : '../'.repeat(depth);
};

export const routeFor = (lang, route) => (lang === 'en' ? route : `${lang}/${route}`);

const ICON = (size, paths) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;

/**
 * The language menu at the right end of the header's logo row: a button (globe, code, chevron) that
 * opens a popover with the three languages by their own names. No script: the popover API does the
 * opening, light dismiss and Esc. Each language leads to the same page in that language; a page
 * without counterparts (the Impressum, the 404 page) leads to each language's home page, and its
 * current language is marked aria-current="true" rather than "page".
 */
function languageMenu(root, route, current, ui) {
  const target = route ?? '';
  const state = route === null ? 'true' : 'page';
  const items = LANGS.map((lang) => {
    const mark = lang === current ? ` aria-current="${state}"` : '';
    const check = lang === current ? ICON(16, '<path d="m5 12.5 4.5 4.5L19 7.5"/>').replace('<svg ', '<svg class="lang-check" ') : '';
    return `<li><a href="${root}${routeFor(lang, target)}" lang="${lang}" hreflang="${lang}"${mark}>${check}${LANG_NAMES[lang]}</a></li>`;
  });
  return (
    `<div class="lang-picker">\n` +
    `<button class="lang-button" type="button" popovertarget="lang-menu" aria-label="${escapeHtml(ui.languageButton)}">` +
    ICON(16, '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.5 2.6 3.75 5.6 3.75 9S14.5 18.4 12 21c-2.5-2.6-3.75-5.6-3.75-9S9.5 5.6 12 3z"/>').replace('<svg ', '<svg class="lang-globe" ') +
    `<span class="lang-code">${current.toUpperCase()}</span>` +
    ICON(12, '<path d="m6 9 6 6 6-6"/>').replace('<svg ', '<svg class="lang-chevron" ') +
    `</button>\n` +
    `<div class="lang-menu" id="lang-menu" popover>\n<nav aria-label="${escapeHtml(ui.chooseLanguage)}">\n<ul role="list">\n${items.join('\n')}\n</ul>\n</nav>\n</div>\n` +
    `</div>`
  );
}

/** Where an app's "Learn more" leads in a language: its page here, or its own website. */
export const appHref = (app, root, lang) =>
  app.href === null ? `${root}${routeFor(lang, `${app.slug}/`)}` : app.href[lang];

/** Width and height of a PNG in src/, from its header, for the width and height attributes. */
export function pngSize(path, src = SRC) {
  const file = join(src, path);
  if (!existsSync(file)) throw new Error(`Missing image: src/${path}`);
  const png = readFileSync(file);
  if (png.toString('ascii', 1, 4) !== 'PNG') throw new Error(`Not a PNG: src/${path}`);
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/** A screen of an app in the page's language (or the folder that stands in for it). */
function screenImage(app, file, root, lang, { alt, lazy, className }) {
  const path = `${app.screens.folder[lang]}/${file}.png`;
  const { width, height } = pngSize(path);
  return (
    `<img${className ? ` class="${className}"` : ''} src="${root}${path}" width="${width}" height="${height}"` +
    `${lazy ? ' loading="lazy"' : ''} decoding="async" alt="${escapeHtml(alt)}">`
  );
}

/**
 * The hero's two tilted screens, one per app. They repeat screens of the stages below, where they
 * have their alt texts, so here they are decoration. They are the first view: not lazy.
 */
function heroScreens(apps, root, lang) {
  const [back, front] = apps;
  return (
    `<div class="home-screens" aria-hidden="true">\n` +
    `${screenImage(back, back.screens.hero, root, lang, { alt: '', className: 'home-screen home-screen-back' })}\n` +
    `${screenImage(front, front.screens.hero, root, lang, { alt: '', className: 'home-screen home-screen-front' })}\n` +
    `</div>`
  );
}

/**
 * One stage per app on the home page: icon, name, summary, a "Learn more" button and the store
 * badges, next to three screens of the app (the showcase). Everything here is below the hero: lazy images.
 */
function appStage(app, root, lang, ui, allBadges) {
  const name = escapeHtml(app.name[lang]);
  // The showcase: the first screen is the main one (drawn in the middle on wide screens). No
  // captions on the home page.
  const shots = app.screens.stage
    .map((screen) => `<li><figure>${screenImage(app, screen.file, root, lang, { alt: screen.alt[lang], lazy: true })}</figure></li>`)
    .join('\n');
  return (
    `<article class="stage" data-app="${app.slug}" aria-labelledby="app-${app.slug}">\n` +
    `<div class="stage-text">\n` +
    `<img class="app-icon stage-icon" src="${root}${app.icon}" width="96" height="96" loading="lazy" decoding="async" alt="">\n` +
    `<h3 class="stage-title" id="app-${app.slug}">${name}</h3>\n` +
    `<p class="stage-summary">${escapeHtml(app.summary[lang])}</p>\n` +
    `<p class="stage-more"><a class="button" href="${escapeHtml(appHref(app, root, lang))}">${escapeHtml(ui.learnMore)}` +
    `<span class="sr-only">: ${name}</span></a></p>\n` +
    storeArea(app, lang, root, ui, allBadges, { lazy: true }) +
    `\n</div>\n` +
    `<ul class="showcase" role="list" aria-label="${escapeHtml(ui.screens(app.name[lang]))}">\n${shots}\n</ul>\n` +
    `</article>`
  );
}

/** The apps on the home pages and in the footers; one with "listed": false has only its own pages. */
const listedApps = (config) => config.apps.filter((app) => app.listed !== false);

/** The footer's list of apps: each to its page here or its own site, in the footer's language. */
function footerApps(config, root, lang) {
  return listedApps(config)
    .map((app) => `<li><a href="${escapeHtml(appHref(app, root, lang))}">${escapeHtml(app.name[lang])}</a></li>`)
    .join('\n');
}

/**
 * A platform's glyph from src/img/social/<icon>.svg (Simple Icons, unmodified files), inlined so it
 * takes the text colour. Decorative: the link carries the name.
 */
export function socialIcon(icon) {
  const svg = readSrc(`img/social/${icon}.svg`);
  const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1];
  const paths = [...svg.matchAll(/<path d="([^"]+)"\/>/g)].map(([, d]) => `<path d="${d}"/>`);
  if (!viewBox || paths.length === 0) throw new Error(`Not a Simple Icons glyph: src/img/social/${icon}.svg`);
  return `<svg viewBox="${viewBox}" width="24" height="24" fill="currentColor" aria-hidden="true" focusable="false">${paths.join('')}</svg>`;
}

/**
 * The studio's social profiles as icons only: the accessible name in the page's language is on the
 * link ("Quiet Tap Studio on Instagram"); rel="me" ties each profile to this site.
 */
function socialItems(config, lang) {
  return config.social
    .map(({ url, icon, label }) =>
      `<li><a class="social-link" href="${escapeHtml(url)}" rel="me noopener" aria-label="${escapeHtml(label[lang])}">${socialIcon(icon)}</a></li>`)
    .join('\n');
}

/*
 * The alt texts (badgeAlt) are the words printed on the badges (WCAG 1.1.1, 2.5.3), not Google's generator text.
 * Official "Get it on Google Play" badges, the unmodified PNGs of Google's badge generator. The files
 * carry transparent margins of their own, which the build measures from the pixels.
 */
const PLAY_BADGE = {
  en: 'img/badges/google-play-en.png',
  tr: 'img/badges/google-play-tr.png',
  de: 'img/badges/google-play-de.png',
};

/**
 * Decodes an 8-bit, non-interlaced PNG of any colour type (palette with tRNS included) without
 * dependencies. Returns its size and pixel(x, y) as [red, green, blue, alpha].
 */
export function decodePng(png) {
  let offset = 8;
  let header;
  let palette;
  let transparency;
  const data = [];
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('latin1', offset + 4, offset + 8);
    const chunk = png.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      header = { width: chunk.readUInt32BE(0), height: chunk.readUInt32BE(4), depth: chunk[8], colour: chunk[9], interlace: chunk[12] };
    }
    if (type === 'PLTE') palette = chunk;
    if (type === 'tRNS') transparency = chunk;
    if (type === 'IDAT') data.push(chunk);
    offset += 12 + length;
  }
  const { width, height, depth, colour, interlace } = header;
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colour];
  if (depth !== 8 || interlace !== 0 || channels === undefined) throw new Error('Unsupported PNG.');
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const rows = [];
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i += 1) {
      const a = i >= channels ? line[i - channels] : 0;
      const b = previous[i];
      const c = i >= channels ? previous[i - channels] : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      line[i] = (line[i] + [0, a, b, (a + b) >> 1, paeth][filter]) & 255;
    }
    rows.push(line);
    previous = line;
  }
  const pixel = (x, y) => {
    const line = rows[y];
    if (colour === 6) return [...line.subarray(x * 4, x * 4 + 4)];
    if (colour === 2) return [line[x * 3], line[x * 3 + 1], line[x * 3 + 2], 255];
    if (colour === 4) return [line[x * 2], line[x * 2], line[x * 2], line[x * 2 + 1]];
    if (colour === 0) return [line[x], line[x], line[x], 255];
    const index = line[x];
    return [palette[index * 3], palette[index * 3 + 1], palette[index * 3 + 2], transparency?.[index] ?? 255];
  };
  return { width, height, pixel };
}

/** The bounding box of the pixels for which keep(pixel) holds: margins from each edge, in pixels. */
export function pixelBounds({ width, height, pixel }, keep, area = { x: 0, y: 0, width, height }) {
  let [top, bottom, left, right] = [Infinity, -1, Infinity, -1];
  for (let y = area.y; y < area.y + area.height; y += 1) {
    for (let x = area.x; x < area.x + area.width; x += 1) {
      if (keep(pixel(x, y))) [top, bottom, left, right] = [Math.min(top, y), Math.max(bottom, y), Math.min(left, x), Math.max(right, x)];
    }
  }
  return { top, bottom, left, right, height: bottom - top + 1, width: right - left + 1 };
}

/** Size of a PNG and the transparent margin around its visible pixels (alpha above 0), in file pixels. */
export function pngOpaqueBounds(png) {
  const image = decodePng(png);
  const box = pixelBounds(image, (rgba) => rgba[3] > 0);
  return { width: image.width, height: image.height, top: box.top, bottom: image.height - 1 - box.bottom, left: box.left, right: image.width - 1 - box.right };
}

const round2 = (value) => Math.round(value * 100) / 100;

/**
 * Size of the Play badge image and the padding around it. The visible artwork is exactly as high as
 * the App Store badge (Google: "the same size or larger than the other badges"; at least 28 px), with
 * clear space of a quarter of that height on every side, the file's own transparent margin counting
 * towards it. With the App Store badge's padding of the same quarter, both visible badges start and
 * end at the same height in a row. CSS sizes are exact to 1/100 px; width and height attributes are
 * rounded and only reserve the space.
 */
export function playBadgeLayout(lang) {
  const file = PLAY_BADGE[lang];
  const bounds = pngOpaqueBounds(readFileSync(join(SRC, file)));
  const visible = APP_STORE_BADGE_HEIGHT;
  const scale = visible / (bounds.height - bounds.top - bounds.bottom);
  const clear = visible / 4;
  const pad = (margin) => round2(Math.max(0, clear - margin * scale));
  return {
    file,
    bounds,
    visibleHeight: round2((bounds.height - bounds.top - bounds.bottom) * scale),
    cssHeight: round2(bounds.height * scale),
    width: Math.round(bounds.width * scale),
    height: Math.round(bounds.height * scale),
    padTop: pad(bounds.top),
    padBottom: pad(bounds.bottom),
    padLeft: pad(bounds.left),
    padRight: pad(bounds.right),
    // Distance from the image box to the visible badge on the left, so it can line up with text.
    insetX: round2(bounds.left * scale),
  };
}

/** The Play listing in the page's language. */
export const playListingUrl = (url, lang) => {
  const listing = new URL(url);
  listing.searchParams.set('hl', lang);
  return listing.href;
};

// On the home page the badges are below the hero, so they load lazily there.
const lazyAttributes = (lazy) => (lazy ? 'loading="lazy" decoding="async" ' : '');

function playBadge(url, lang, root, ui, lazy) {
  const { file, width, height, cssHeight, padTop, padRight, padBottom, padLeft, insetX } = playBadgeLayout(lang);
  const img =
    `<img src="${root}${file}" width="${width}" height="${height}" style="height:${cssHeight}px" ${lazyAttributes(lazy)}` +
    `alt="${escapeHtml(ui.badgeAlt.googlePlay)}">`;
  const style = `padding:${padTop}px ${padRight}px ${padBottom}px ${padLeft}px;margin-left:-${round2(padLeft + insetX)}px`;
  return url
    ? `<a class="play-badge" style="${style}" href="${escapeHtml(playListingUrl(url, lang))}">${img}</a>`
    : `<span class="play-badge" style="${style}">${img}</span>`;
}

/*
 * Official black "Download on the App Store" badges, Apple's unmodified SVGs. The artwork fills the
 * whole file (no transparent margin); width and height are the files' own, in SVG units.
 */
const APP_STORE_BADGE = {
  en: { file: 'img/badges/app-store-en.svg', width: 119.66407, height: 40 },
  tr: { file: 'img/badges/app-store-tr.svg', width: 151.29018, height: 40 },
  de: { file: 'img/badges/app-store-de.svg', width: 119.66407, height: 40 },
};
/**
 * Height of the badge in CSS pixels. Apple's Marketing Resources and Identity Guidelines (App Store
 * badges, Graphic Standards): at least 40 px onscreen, clear space of a quarter of the height.
 */
export const APP_STORE_BADGE_HEIGHT = 48;

/**
 * Size of the badge image and the padding that gives it its clear space on every side. The height is
 * also set inline: the base rule img { height: auto } would otherwise draw the SVG at its own 40 px.
 */
export function appStoreBadgeLayout(lang) {
  const badge = APP_STORE_BADGE[lang];
  return {
    file: badge.file,
    width: Math.round((badge.width * APP_STORE_BADGE_HEIGHT) / badge.height),
    height: APP_STORE_BADGE_HEIGHT,
    pad: Math.ceil(APP_STORE_BADGE_HEIGHT / 4),
  };
}

function appStoreBadge(url, lang, root, ui, lazy) {
  const { file, width, height, pad } = appStoreBadgeLayout(lang);
  const img =
    `<img src="${root}${file}" width="${width}" height="${height}" style="height:${height}px" ${lazyAttributes(lazy)}` +
    `alt="${escapeHtml(ui.badgeAlt.appStore)}">`;
  // The negative margin cancels the clear space at the start edge, so the badge lines up with the text.
  const style = `padding:${pad}px;margin-left:-${pad}px`;
  return url
    ? `<a class="app-store-badge" style="${style}" href="${escapeHtml(url)}">${img}</a>`
    : `<span class="app-store-badge" style="${style}">${img}</span>`;
}

const STORE_BADGE = { appStore: appStoreBadge, googlePlay: playBadge };

/**
 * The stores the site may show for an app. "showGooglePlay": false in the app's config entry hides
 * Google Play everywhere (badge, link, "coming soon" line), also with --all-badges, while keeping its
 * status and listing URL; left out, it is true. The only place the flag is read.
 */
const shownStores = (app) => Object.keys(STORES).filter((store) => store !== 'googlePlay' || app.showGooglePlay !== false);

/**
 * Store area of an app page: the official badge of each store where the app is available, App
 * Store first (Apple asks for that when there are several), a text line for a store marked soon,
 * nothing for none.
 */
function storeArea(app, lang, root, ui, allBadges, { lazy = false } = {}) {
  const badges = [];
  const lines = [];
  for (const store of shownStores(app)) {
    const { status, url } = app.stores[store];
    if (status === 'available' || allBadges) {
      badges.push(STORE_BADGE[store](url, lang, root, ui, lazy));
    } else if (status === 'soon') {
      lines.push(`<p class="availability">${escapeHtml(ui.comingSoon[store])}</p>`);
    }
  }
  return (
    `<div class="store-area">` +
    (badges.length > 0 ? `<div class="store-badges">${badges.join('')}</div>` : '') +
    lines.join('') +
    `</div>`
  );
}

/** Contents list from the <h2 id="…" data-toc> headings of a page. */
export function tableOfContents(html) {
  return [...html.matchAll(/<h2 id="([a-z0-9-]+)" data-toc>([\s\S]*?)<\/h2>/g)]
    .map(([, id, text]) => `<li><a href="#${id}">${text}</a></li>`)
    .join('\n');
}

/** The design system's stylesheet, served at the site root next to fonts/figtree/. */
export const DESIGN_CSS = 'qts.css';

const OG_LOCALE = { en: 'en_US', tr: 'tr_TR', de: 'de_DE' };
const OG_IMAGE = { path: 'img/brand/og-image.png', width: 1200, height: 630, alt: 'Quiet Tap Studio: Small, calm apps.' };
const PRELOAD_FONTS = ['fonts/figtree/Figtree_400Regular.ttf', 'fonts/figtree/Figtree_700Bold.ttf'];

/** The absolute address of a route, from siteUrl: the one place a custom domain would change. */
export const absoluteUrl = (config, route) => `${config.siteUrl}/${route}`;

/** Favicons: the studio's on its own pages, the app's icon on an app's pages, once it has one. */
function icons(page, root) {
  if (page.app?.icon) return `<link rel="icon" href="${root}${page.app.icon}">\n`;
  return (
    `<link rel="icon" href="${root}img/brand/favicon-32.png" sizes="32x32" type="image/png">\n` +
    `<link rel="icon" href="${root}img/brand/qts-favicon.svg" type="image/svg+xml">\n` +
    `<link rel="apple-touch-icon" href="${root}img/brand/apple-touch-icon.png">\n`
  );
}

/**
 * Canonical, language alternates, Open Graph and Twitter card. App pages carry no image, so a share
 * of them never shows the studio's picture as if it were the app's. The 404 page has none of these.
 */
function shareMeta(page, config) {
  if (page.notFound) return '';
  const url = absoluteUrl(config, page.route);
  const lines = [`<link rel="canonical" href="${url}">`];
  if (page.switchRoute !== null) {
    for (const lang of [...LANGS, 'x-default']) {
      const target = routeFor(lang === 'x-default' ? 'en' : lang, page.switchRoute);
      lines.push(`<link rel="alternate" hreflang="${lang}" href="${absoluteUrl(config, target)}">`);
    }
  }
  lines.push(
    '<meta property="og:type" content="website">',
    `<meta property="og:site_name" content="${escapeHtml(config.siteName)}">`,
    `<meta property="og:title" content="${escapeHtml(page.title)}">`,
    `<meta property="og:description" content="${escapeHtml(page.description)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:locale" content="${OG_LOCALE[page.lang]}">`,
  );
  if (!page.app) {
    lines.push(
      `<meta property="og:image" content="${absoluteUrl(config, OG_IMAGE.path)}">`,
      `<meta property="og:image:width" content="${OG_IMAGE.width}">`,
      `<meta property="og:image:height" content="${OG_IMAGE.height}">`,
      `<meta property="og:image:alt" content="${escapeHtml(OG_IMAGE.alt)}">`,
    );
  }
  lines.push('<meta name="twitter:card" content="summary_large_image">');
  return lines.map((line) => `${line}\n`).join('');
}

/**
 * Overview · Privacy · Terms · Support of an app as small pills, the current page marked: only on the
 * app's sub-pages. The landing page has no sub-navigation (its hero names the app); it ends with the
 * pill row of appPillLinks instead.
 */
function appNav(page, root, ui) {
  if (!page.app || page.kind === 'index') return '';
  const home = `${root}${routeFor(page.lang, `${page.app.slug}/`)}`;
  const items = APP_PAGES.map(({ kind, route }) => {
    const current = kind === page.kind ? ' aria-current="page"' : '';
    return `<li><a class="pill" href="${home}${route}"${current}>${escapeHtml(ui.appNav[kind])}</a></li>`;
  }).join('\n');
  return fill(readSrc('design/partials/app-nav.html'), {}, {
    appName: escapeHtml(page.app.name[page.lang]),
    appNavItems: items,
    root,
    lang: page.lang,
  });
}

/** The landing page's last row: the app's legal and help pages as small pill links. */
function appPillLinks(page, root, ui) {
  const home = `${root}${routeFor(page.lang, `${page.app.slug}/`)}`;
  const items = APP_PAGES.filter(({ kind }) => kind !== 'index')
    .map(({ kind, route }) => `<li><a class="pill" href="${home}${route}">${escapeHtml(ui.appNav[kind])}</a></li>`)
    .join('\n');
  return `<nav class="app-more" aria-label="${escapeHtml(ui.appMore(page.app.name[page.lang]))}">\n<ul class="pill-links" role="list">\n${items}\n</ul>\n</nav>`;
}

/** The design system (with every app's accent set); the studio's own pages add styles.css. */
function stylesheets(page, root) {
  const sheets = page.app ? [DESIGN_CSS] : [DESIGN_CSS, 'styles.css'];
  return sheets.map((href) => `<link rel="stylesheet" href="${root}${href}">`).join('\n');
}

function renderPage(page, config, identity, options) {
  const root = page.notFound ? '/' : rootFor(page.route);
  const ui = UI[page.uiLang];
  const content = readSrc(`pages/${page.template}`);
  const [light, dark] = page.app?.themeColor ? [page.app.themeColor.light, page.app.themeColor.dark] : SHELL_THEME_COLOR;
  const layout = readSrc('layout.html')
    .replace('{{header}}', () => readSrc('design/partials/header.html'))
    .replace('{{footer}}', () => readSrc('design/partials/footer.html'))
    .replace('{{content}}', () => content);
  const stores = page.app && content.includes('{{storeArea}}')
    ? storeArea(page.app, page.lang, root, ui, options.allBadges)
    : '';
  const appList = content.includes('{{appList}}')
    ? listedApps(config).map((app) => appStage(app, root, page.lang, ui, options.allBadges)).join('\n')
    : '';
  const shell = !page.app;
  return fill(layout, identity, {
    root,
    home: `${root}${routeFor(page.uiLang, '')}`,
    lang: page.lang,
    uiLang: page.uiLang,
    title: escapeHtml(page.title),
    description: escapeHtml(page.description),
    themeColor:
      `<meta name="theme-color" media="(prefers-color-scheme: light)" content="${light}">\n` +
      `<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${dark}">`,
    icons: icons(page, root),
    preload: shell
      ? PRELOAD_FONTS.map((font) => `<link rel="preload" href="${root}${font}" as="font" type="font/ttf" crossorigin>\n`).join('')
      : '',
    shareMeta: shareMeta(page, config),
    bodyClass: page.app?.theme ? `theme-${page.app.theme}` : page.template.startsWith('home.') ? 'shell home' : 'shell',
    bodyData: page.app ? ` data-app="${page.app.slug}"` : '',
    siteName: escapeHtml(config.siteName),
    tagline: escapeHtml(config.tagline[page.lang]),
    owner: escapeHtml(config.owner),
    contact: escapeHtml(config.contactEmail),
    year: config.copyrightYear,
    skipLabel: ui.skip,
    footerLabel: ui.footer,
    impressumLabel: ui.impressum,
    websitePrivacyLabel: ui.websitePrivacy,
    websitePrivacyHref: `${root}${routeFor(page.uiLang, 'privacy/')}`,
    contactLabel: ui.contact,
    followLabel: escapeHtml(ui.follow),
    appsLabel: escapeHtml(ui.apps),
    studioLabel: escapeHtml(ui.studio),
    footerTagline: escapeHtml(config.tagline[page.uiLang]),
    footerApps: footerApps(config, root, page.uiLang),
    footerSocial: socialItems(config, page.uiLang),
    runBy: escapeHtml(ui.runBy(config.owner)),
    appLinksLabel: page.app ? escapeHtml(ui.appLinks(page.app.name[page.lang])) : '',
    appPillLinks: page.app && content.includes('{{appPillLinks}}') ? appPillLinks(page, root, ui) : '',
    breadcrumbLabel: ui.breadcrumb,
    languageMenu: languageMenu(root, page.switchRoute, page.switchRoute === null ? page.uiLang : page.lang, ui),
    appList,
    heroScreens: content.includes('{{heroScreens}}') ? heroScreens(listedApps(config), root, page.lang) : '',
    heroRings: content.includes('{{heroRings}}') ? readSrc('partials/rings.html').trim() : '',
    heroScreen: page.app && content.includes('{{heroScreen}}')
      ? screenImage(page.app, page.app.screens.hero, root, page.lang, { alt: '' })
      : '',
    appNav: appNav(page, root, ui),
    stylesheets: stylesheets(page, root),
    storeArea: stores,
    toTop:
      `<a class="to-top" href="#top" lang="${page.uiLang}" aria-label="${escapeHtml(ui.backToTop)}">` +
      '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg></a>',
    appHome: page.app ? `${root}${routeFor(page.lang, `${page.app.slug}/`)}` : '',
    impressumHref: `${root}impressum/`,
    toc: tableOfContents(content),
  });
}

/** Every page of the site, with its language, route, template and meta. */
export function sitePages(config) {
  const pages = [];
  const add = (template, route, app, meta, kind) => {
    for (const lang of LANGS) {
      pages.push({
        template: template(lang),
        route: routeFor(lang, route),
        switchRoute: route,
        lang,
        uiLang: lang,
        app,
        kind,
        ...meta[lang],
      });
    }
  };
  for (const kind of SHELL_PAGES) add(kind.template, kind.route, undefined, kind.meta(config));
  for (const app of config.apps.filter((entry) => entry.href === null)) {
    for (const kind of APP_PAGES) {
      add((lang) => `${app.slug}/${kind.kind}.${lang}.html`, `${app.slug}/${kind.route}`, app, kind.meta(config, app), kind.kind);
    }
  }
  // German, with an English part; header and footer stay English, as on the On & Off site.
  pages.push({
    template: 'impressum.html',
    route: 'impressum/',
    switchRoute: null,
    lang: 'de',
    uiLang: 'en',
    title: `Impressum — ${config.siteName}`,
    description: 'Impressum und Legal Notice, Angaben gemäß § 5 DDG.',
  });
  return pages;
}

/** The 404 page: served for any missing path, so its links start at the domain root. */
const notFoundPage = (config) => ({
  template: '404.html',
  route: '',
  switchRoute: null,
  notFound: true,
  lang: 'en',
  uiLang: 'en',
  title: `Page not found — ${config.siteName}`,
  description: 'This address doesn’t lead to a page.',
});

/** robots.txt: everything may be crawled; points to the sitemap. */
export const robotsTxt = (config) => `User-agent: *\nAllow: /\n\nSitemap: ${absoluteUrl(config, 'sitemap.xml')}\n`;

/** sitemap.xml: every page with its language versions (hreflang), from siteUrl. */
export function sitemapXml(config) {
  const entries = sitePages(config).map((page) => {
    const alternates = page.switchRoute === null
      ? ''
      : [...LANGS, 'x-default']
          .map((lang) => {
            const target = routeFor(lang === 'x-default' ? 'en' : lang, page.switchRoute);
            return `\n    <xhtml:link rel="alternate" hreflang="${lang}" href="${escapeHtml(absoluteUrl(config, target))}"/>`;
          })
          .join('');
    return `  <url>\n    <loc>${escapeHtml(absoluteUrl(config, page.route))}</loc>${alternates}\n  </url>`;
  });
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' +
    `${entries.join('\n')}\n</urlset>\n`
  );
}

/**
 * app-ads.txt for the domain root, byte for byte as in src/, or null while there is none. Ad
 * networks read it at https://<domain>/app-ads.txt to check who may sell the ad space of the apps.
 */
export function appAdsFile(src = SRC) {
  const path = join(src, 'app-ads.txt');
  return existsSync(path) ? readFileSync(path) : null;
}

/**
 * CNAME for GitHub Pages: the custom domain, byte for byte as in src/ ("quiettapstudio.com", one
 * line, LF). Every build writes it into docs/, so wiping docs/ never removes the domain.
 */
export function cnameFile(src = SRC) {
  return readFileSync(join(src, 'CNAME'));
}

/** Every generated file, by its path from the output folder. Throws on a leftover placeholder. */
export function renderSite(config, identity, { allBadges = false } = {}) {
  const problems = validateConfig(config);
  if (problems.length > 0) throw new Error(`site.config.json: ${problems.join(' ')}`);
  const files = new Map();
  for (const page of sitePages(config)) {
    files.set(`${page.route}index.html`, renderPage(page, config, identity, { allBadges }));
  }
  files.set('404.html', renderPage(notFoundPage(config), config, {}, { allBadges }));

  const leftovers = [...files].filter(([, html]) => /\{\{|\}\}/.test(html)).map(([path]) => path);
  if (leftovers.length > 0) throw new Error(`Unfilled placeholders in: ${leftovers.join(', ')}`);

  files.set(DESIGN_CSS, readSrc('design/qts.css'));
  files.set('styles.css', readSrc('styles.css'));
  files.set('.nojekyll', '');
  files.set('CNAME', cnameFile());
  files.set('robots.txt', robotsTxt(config));
  files.set('sitemap.xml', sitemapXml(config));
  const appAds = appAdsFile();
  if (appAds !== null) files.set('app-ads.txt', appAds);
  for (const folder of ['img', 'fonts']) {
    const dir = join(SRC, folder);
    for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()) {
      const path = join(dir, name);
      if (statSync(path).isFile() && !name.endsWith('.md')) files.set(`${folder}/${name.split(sep).join('/')}`, readFileSync(path));
    }
  }
  return files;
}

/**
 * The portable part of the design system, for another site (design/export/, not served): the
 * stylesheet, the header, footer and sub-navigation partials, the social glyphs, the brand images and
 * Figtree. Copies of src/, refreshed on every build; ADOPT.md there is written by hand.
 */
export function designExport() {
  const files = new Map([[DESIGN_CSS, readFileSync(join(SRC, 'design', DESIGN_CSS))]]);
  for (const [from, to] of [['design/partials', 'partials'], ['img/social', 'img/social'], ['img/brand', 'img/brand'], ['fonts/figtree', 'fonts/figtree']]) {
    for (const name of readdirSync(join(SRC, from)).sort()) files.set(`${to}/${name}`, readFileSync(join(SRC, from, name)));
  }
  return files;
}

export function writeSite(files, outDir) {
  rmSync(outDir, { recursive: true, force: true });
  for (const [path, content] of files) {
    const target = join(outDir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

/** A local server for a built folder: "/x/" serves x/index.html, anything missing 404.html. */
export function serve(dir, port = 4173) {
  const base = resolve(dir);
  const server = createServer((request, response) => {
    let path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(base, path));
    const ok = file.startsWith(base + sep) && existsSync(file) && statSync(file).isFile();
    const target = ok ? file : join(base, '404.html');
    response.writeHead(ok ? 200 : 404, { 'content-type': TYPES[extname(target)] ?? 'application/octet-stream' });
    response.end(readFileSync(target));
  });
  return new Promise((done) => server.listen(port, '127.0.0.1', () => done(server)));
}

/** Returns the exit code. Nothing is written or deleted unless all pages rendered. */
export async function main(argv, { root = HERE, log = console.log, error = console.error } = {}) {
  const preview = argv.includes('--preview');
  const example = JSON.parse(readFileSync(EXAMPLE_PATH, 'utf8'));
  let identity = example;
  if (!preview) {
    const loaded = loadIdentity(join(root, 'identity.json'), example);
    if (loaded.problems !== undefined) {
      error('Build refused:');
      for (const problem of loaded.problems) error(`  - ${problem}`);
      return 1;
    }
    identity = loaded.identity;
  }
  const loadedConfig = loadConfig(join(root, 'site.config.json'));
  if (loadedConfig.problems !== undefined) {
    error('Build refused:');
    for (const problem of loadedConfig.problems) error(`  - ${problem}`);
    return 1;
  }
  let files;
  try {
    files = renderSite(loadedConfig.config, identity, { allBadges: argv.includes('--all-badges') });
  } catch (caught) {
    error(`Build failed: ${caught.message}`);
    return 1;
  }
  const folder = preview ? 'preview' : 'docs';
  writeSite(files, join(root, folder));
  log(`Generated ${files.size} files in ${folder}/.`);
  const exported = designExport();
  for (const [path, content] of exported) {
    const target = join(root, 'design', 'export', path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  log(`Refreshed ${exported.size} files in design/export/.`);
  if (preview && !argv.includes('--no-serve')) {
    await serve(join(root, folder));
    log('Preview: http://127.0.0.1:4173/ (Ctrl+C to stop)');
  }
  return 0;
}

const isCli =
  process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isCli) {
  const code = await main(process.argv.slice(2));
  if (code !== 0) process.exit(code);
}
