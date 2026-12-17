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

// Theme colour of the browser UI, per theme: [light, dark].
const THEME_COLOR = {
  shell: ['#F6F6F4', '#131518'],
  'breastfeed-button': ['#FBF6F4', '#1E1719'],
};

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

/** Everything wrong with site.config.json, as messages. */
export function validateConfig(config) {
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    return ['site.config.json must be a JSON object.'];
  }
  const problems = [];
  for (const key of ['siteName', 'owner']) {
    if (typeof config[key] !== 'string' || config[key].trim() === '') problems.push(`"${key}" is missing.`);
  }
  if (typeof config.contactEmail !== 'string' || !PLAUSIBLE_EMAIL.test(config.contactEmail)) {
    problems.push('"contactEmail" is not a plausible address.');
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
    if (!ASSET.test(app?.icon ?? '')) problems.push(`${at}.icon must be a path like img/apps/<slug>.svg.`);
    if (app?.href !== null && safeUrl(app?.href) === null) {
      problems.push(`${at}.href must be null (page on this site) or an https link.`);
    }
    if (app?.theme !== null && !Object.hasOwn(THEME_COLOR, app?.theme)) {
      problems.push(`${at}.theme must be null or one of: ${Object.keys(THEME_COLOR).join(', ')}.`);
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
    footer: 'Site information',
    impressum: 'Impressum',
    websitePrivacy: 'Website privacy',
    contact: 'Contact',
    platforms: 'Platforms',
    soon: 'coming soon',
    opensSite: (name) => `Opens the ${name} website`,
    comingSoon: { appStore: 'Coming soon to the App Store', googlePlay: 'Coming soon to Google Play' },
    badgeAlt: { appStore: 'Download on the App Store', googlePlay: 'Get it on Google Play' },
    appleLegal: 'Apple and the Apple logo are trademarks of Apple Inc., registered in the U.S. and other countries. App Store is a service mark of Apple Inc.',
    playLegal: 'Google Play and the Google Play logo are trademarks of Google LLC.',
    appLinks: (name) => `${name}: more information`,
    breadcrumb: 'Breadcrumb',
  },
  tr: {
    skip: 'İçeriğe geç',
    language: 'Dil',
    footer: 'Site bilgileri',
    impressum: 'Künye (Impressum)',
    websitePrivacy: 'Web sitesi gizliliği',
    contact: 'İletişim',
    platforms: 'Platformlar',
    soon: 'yakında',
    opensSite: (name) => `${name} web sitesini açar`,
    comingSoon: { appStore: "Yakında App Store'da", googlePlay: "Yakında Google Play'de" },
    badgeAlt: { appStore: "App Store'dan indirin", googlePlay: "Google Play'den indirin" },
    appleLegal: 'Apple ve Apple logosu, Apple Inc.’in ABD’de ve diğer ülkelerde tescilli ticari markalarıdır. App Store, Apple Inc.’in hizmet markasıdır.',
    playLegal: "Google Play ve Google Play logosu, Google LLC'nin ticari markalarıdır.",
    appLinks: (name) => `${name}: daha fazla bilgi`,
    breadcrumb: 'Konum',
  },
  de: {
    skip: 'Zum Inhalt springen',
    language: 'Sprache',
    footer: 'Informationen zur Website',
    impressum: 'Impressum',
    websitePrivacy: 'Datenschutz der Website',
    contact: 'Kontakt',
    platforms: 'Plattformen',
    soon: 'bald verfügbar',
    opensSite: (name) => `Öffnet die Website von ${name}`,
    comingSoon: { appStore: 'Bald im App Store', googlePlay: 'Bald bei Google Play' },
    badgeAlt: { appStore: 'Laden im App Store', googlePlay: 'Jetzt bei Google Play' },
    appleLegal: 'Apple und das Apple Logo sind Marken der Apple Inc., die in den USA und weiteren Ländern eingetragen sind. App Store ist eine Dienstleistungsmarke der Apple Inc.',
    playLegal: 'Google Play und das Google Play-Logo sind Marken von Google LLC.',
    appLinks: (name) => `${name}: weitere Informationen`,
    breadcrumb: 'Pfad',
  },
};

/* ---------- Pages ---------- */

const PAGES = [
  {
    key: 'home',
    route: '',
    template: (lang) => `home.${lang}.html`,
    meta: (config) => ({
      en: { title: config.siteName, description: 'Small, calm apps for iPhone and Android. No accounts.' },
      tr: { title: config.siteName, description: 'iPhone ve Android için küçük, sakin uygulamalar. Hesap yok.' },
      de: { title: config.siteName, description: 'Kleine, ruhige Apps für iPhone und Android. Kein Konto.' },
    }),
  },
  {
    key: 'website-privacy',
    route: 'privacy/',
    template: (lang) => `privacy.${lang}.html`,
    meta: (config) => ({
      en: { title: `Website privacy — ${config.siteName}`, description: 'How this website handles data: hosting on GitHub Pages, no cookies, no analytics, no external content.' },
      tr: { title: `Web sitesi gizliliği — ${config.siteName}`, description: 'Bu web sitesi verileri nasıl işler: GitHub Pages barındırma, çerez yok, analiz yok, dış içerik yok.' },
      de: { title: `Datenschutz der Website — ${config.siteName}`, description: 'Wie diese Website mit Daten umgeht: Hosting bei GitHub Pages, keine Cookies, keine Analyse, keine externen Inhalte.' },
    }),
  },
  {
    key: 'app',
    app: 'breastfeed-button',
    route: 'breastfeed-button/',
    template: (lang) => `breastfeed-button/index.${lang}.html`,
    meta: (config, app) => ({
      en: { title: `${app.name.en} — ${config.siteName}`, description: 'One tap for every feed. A calm baby log for iPhone: feeds, diapers, sleep and growth, with an optional reminder and a Home Screen widget. No account, no analytics.' },
      tr: { title: `${app.name.tr} — ${config.siteName}`, description: 'Her beslenme için tek dokunuş. iPhone için sakin bir bebek günlüğü: beslenme, bez, uyku ve büyüme; isteğe bağlı hatırlatma ve ana ekran widget\'ı. Hesap yok, analiz yok.' },
      de: { title: `${app.name.de} — ${config.siteName}`, description: 'Ein Tipp für jede Mahlzeit. Ein ruhiges Babytagebuch fürs iPhone: Mahlzeiten, Windeln, Schlaf und Wachstum, mit optionaler Erinnerung und Home-Bildschirm-Widget. Kein Konto, keine Analyse.' },
    }),
  },
  {
    key: 'app-privacy',
    app: 'breastfeed-button',
    route: 'breastfeed-button/privacy/',
    template: (lang) => `breastfeed-button/privacy.${lang}.html`,
    meta: (config, app) => ({
      en: { title: `Privacy Policy — ${app.name.en}`, description: `The privacy policy of ${app.name.en}: your records never reach us. Ads from Google on iPhone, no ads on Android.` },
      tr: { title: `Gizlilik Politikası — ${app.name.tr}`, description: `${app.name.tr} gizlilik politikası: kayıtların bize hiç ulaşmaz. iPhone’da Google reklamları var, Android’de reklam yok.` },
      de: { title: `Datenschutzerklärung — ${app.name.de}`, description: `Die Datenschutzerklärung von ${app.name.de}: Deine Einträge erreichen uns nie. Auf dem iPhone Werbung von Google, unter Android keine Werbung.` },
    }),
  },
  {
    key: 'app-terms',
    app: 'breastfeed-button',
    route: 'breastfeed-button/terms/',
    template: (lang) => `breastfeed-button/terms.${lang}.html`,
    meta: (config, app) => ({
      en: { title: `Terms of Use — ${app.name.en}`, description: `The terms of use of ${app.name.en}.` },
      tr: { title: `Kullanım Şartları — ${app.name.tr}`, description: `${app.name.tr} kullanım şartları.` },
      de: { title: `Nutzungsbedingungen — ${app.name.de}`, description: `Die Nutzungsbedingungen von ${app.name.de}.` },
    }),
  },
  {
    key: 'app-support',
    app: 'breastfeed-button',
    route: 'breastfeed-button/support/',
    template: (lang) => `breastfeed-button/support.${lang}.html`,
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

/** EN · TR · DE. Each language is its own page; the current one is marked. */
function languageSwitch(root, route, current, ui) {
  if (route === null) return '';
  const items = LANGS.map((lang) => {
    // The visible code stays in the accessible name (WCAG 2.5.3); the full name follows for screen readers.
    const label = `${lang.toUpperCase()}<span class="sr-only"> (${LANG_NAMES[lang]})</span>`;
    const state = lang === current ? ' aria-current="page"' : ` hreflang="${lang}"`;
    return `<li><a href="${root}${routeFor(lang, route)}" lang="${lang}"${state}>${label}</a></li>`;
  });
  return `<nav class="lang-switch" aria-label="${ui.language}"><ul>${items.join('')}</ul></nav>`;
}

/** Platform chips: solid for available, dashed with "coming soon" for soon, nothing for none. */
function platformChips(app, ui) {
  const chips = Object.entries(STORES)
    .filter(([store]) => app.stores[store].status !== 'none')
    .map(([store, platform]) =>
      app.stores[store].status === 'available'
        ? `<li class="chip">${platform}</li>`
        : `<li class="chip chip-soon">${platform}<span class="chip-note">, ${ui.soon}</span></li>`,
    );
  return chips.length > 0 ? `<ul class="chips" aria-label="${ui.platforms}">${chips.join('')}</ul>` : '';
}

function appRow(app, root, lang, ui) {
  const external = app.href !== null;
  const href = external ? app.href : `${root}${routeFor(lang, `${app.slug}/`)}`;
  const name = escapeHtml(app.name[lang]);
  return (
    `<li class="app-row" data-app="${app.slug}">` +
    `<img class="app-icon" src="${root}${app.icon}" width="72" height="72" alt="">` +
    `<div class="app-row-text">` +
    `<h3 class="app-row-name"><a href="${escapeHtml(href)}">${name}</a></h3>` +
    `<p class="app-row-summary">${escapeHtml(app.summary[lang])}</p>` +
    platformChips(app, ui) +
    (external ? `<p class="app-row-where">${escapeHtml(ui.opensSite(app.name[lang]))}</p>` : '') +
    `</div></li>`
  );
}

/*
 * Official "Get it on Google Play" badges, the unmodified PNGs of Google's badge generator. The
 * files carry different transparent margins, so each entry gives the margin around the visible
 * badge (top = bottom, left = right) in file pixels.
 */
const PLAY_BADGE = {
  en: { file: 'img/badges/google-play-en.png', width: 646, height: 250, marginY: 41, marginX: 41 },
  tr: { file: 'img/badges/google-play-tr.png', width: 646, height: 250, marginY: 29, marginX: 0 },
  de: { file: 'img/badges/google-play-de.png', width: 646, height: 250, marginY: 29, marginX: 0 },
};
/** Height of the visible badge in CSS pixels (Google: at least 56). */
export const PLAY_BADGE_HEIGHT = 60;

/**
 * Size of the badge image and the padding around it, so that the visible badge is
 * PLAY_BADGE_HEIGHT high with clear space of a quarter of that height on every side
 * (the file's own transparent margin counts towards it).
 */
export function playBadgeLayout(lang) {
  const badge = PLAY_BADGE[lang];
  const scale = PLAY_BADGE_HEIGHT / (badge.height - 2 * badge.marginY);
  const clear = PLAY_BADGE_HEIGHT / 4;
  return {
    file: badge.file,
    width: Math.round(badge.width * scale),
    height: Math.round(badge.height * scale),
    padY: Math.max(0, Math.ceil(clear - badge.marginY * scale)),
    padX: Math.max(0, Math.ceil(clear - badge.marginX * scale)),
    // Distance from the image box to the visible badge on the left, so it can line up with text.
    insetX: Math.round(badge.marginX * scale),
  };
}

/** The Play listing in the page's language. */
export const playListingUrl = (url, lang) => {
  const listing = new URL(url);
  listing.searchParams.set('hl', lang);
  return listing.href;
};

function playBadge(url, lang, root, ui) {
  const { file, width, height, padY, padX, insetX } = playBadgeLayout(lang);
  const img =
    `<img src="${root}${file}" width="${width}" height="${height}" ` +
    `alt="${escapeHtml(ui.badgeAlt.googlePlay)}">`;
  const style = `padding:${padY}px ${padX}px;margin-left:-${padX + insetX}px`;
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

/** Size of the badge image and the padding that gives it its clear space on every side. */
export function appStoreBadgeLayout(lang) {
  const badge = APP_STORE_BADGE[lang];
  return {
    file: badge.file,
    width: Math.round((badge.width * APP_STORE_BADGE_HEIGHT) / badge.height),
    height: APP_STORE_BADGE_HEIGHT,
    pad: Math.ceil(APP_STORE_BADGE_HEIGHT / 4),
  };
}

function appStoreBadge(url, lang, root, ui) {
  const { file, width, height, pad } = appStoreBadgeLayout(lang);
  const img =
    `<img src="${root}${file}" width="${width}" height="${height}" ` +
    `alt="${escapeHtml(ui.badgeAlt.appStore)}">`;
  // The negative margin cancels the clear space at the start edge, so the badge lines up with the text.
  const style = `padding:${pad}px;margin-left:-${pad}px`;
  return url
    ? `<a class="app-store-badge" style="${style}" href="${escapeHtml(url)}">${img}</a>`
    : `<span class="app-store-badge" style="${style}">${img}</span>`;
}

const STORE_BADGE = { appStore: appStoreBadge, googlePlay: playBadge };

/**
 * Store area of an app page: the official badge of each store where the app is available, App
 * Store first (Apple asks for that when there are several), a text line for a store marked soon,
 * nothing for none.
 */
function storeArea(app, lang, root, ui, allBadges) {
  const badges = [];
  const lines = [];
  for (const store of Object.keys(STORES)) {
    const { status, url } = app.stores[store];
    if (status === 'available' || allBadges) {
      badges.push(STORE_BADGE[store](url, lang, root, ui));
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

function renderPage(page, config, identity, options) {
  const root = rootFor(page.route);
  const ui = UI[page.uiLang];
  const content = readSrc(`pages/${page.template}`);
  const [light, dark] = THEME_COLOR[page.theme];
  const layout = readSrc('layout.html')
    .replace('{{header}}', () => readSrc('partials/header.html'))
    .replace('{{footer}}', () => readSrc('partials/footer.html'))
    .replace('{{content}}', () => content);
  const alternates = page.switchRoute === null
    ? ''
    : [...LANGS, 'x-default']
        .map((lang) => {
          const target = routeFor(lang === 'x-default' ? 'en' : lang, page.switchRoute);
          return `<link rel="alternate" hreflang="${lang}" href="${root}${target}">\n`;
        })
        .join('');
  const stores = page.app && content.includes('{{storeArea}}')
    ? storeArea(page.app, page.lang, root, ui, options.allBadges)
    : '';
  // Each store's trademark notice goes with every page that shows its badge, Apple's first like
  // the badges (Apple's Marketing Guidelines, Legal Requirements: Credit Lines).
  const notices = [
    stores.includes('class="app-store-badge"') ? ui.appleLegal : null,
    stores.includes('class="play-badge"') ? ui.playLegal : null,
  ].filter((notice) => notice !== null);
  const storeLegal = notices.length > 0
    ? `<p class="wrap store-legal">${escapeHtml(notices.join(' '))}</p>`
    : '';
  return fill(layout, identity, {
    root,
    home: `${root}${routeFor(page.uiLang, '')}`,
    lang: page.lang,
    uiLang: page.uiLang,
    title: escapeHtml(page.title),
    description: escapeHtml(page.description),
    alternates,
    themeColor:
      `<meta name="theme-color" media="(prefers-color-scheme: light)" content="${light}">\n` +
      `<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${dark}">`,
    favicon: `${root}${page.favicon}`,
    bodyClass: page.theme === 'shell' ? 'shell' : `theme-${page.theme}`,
    siteName: escapeHtml(config.siteName),
    owner: escapeHtml(config.owner),
    contact: escapeHtml(config.contactEmail),
    year: String(options.year),
    skipLabel: ui.skip,
    footerLabel: ui.footer,
    impressumLabel: ui.impressum,
    websitePrivacyLabel: ui.websitePrivacy,
    websitePrivacyHref: `${root}${routeFor(page.uiLang, 'privacy/')}`,
    contactLabel: ui.contact,
    appLinksLabel: page.app ? escapeHtml(ui.appLinks(page.app.name[page.lang])) : '',
    breadcrumbLabel: ui.breadcrumb,
    languageSwitch: languageSwitch(root, page.switchRoute, page.lang, ui),
    appList: config.apps.map((app) => appRow(app, root, page.lang, ui)).join('\n'),
    storeArea: stores,
    storeLegal,
    appHome: page.app ? `${root}${routeFor(page.lang, `${page.app.slug}/`)}` : '',
    impressumHref: `${root}impressum/`,
    toc: tableOfContents(content),
  });
}

/** Every page of the site, with its language, route, template and meta. */
export function sitePages(config) {
  const pages = [];
  for (const kind of PAGES) {
    const app = kind.app ? config.apps.find((entry) => entry.slug === kind.app) : undefined;
    if (kind.app && app === undefined) throw new Error(`site.config.json has no app "${kind.app}".`);
    const meta = kind.meta(config, app);
    for (const lang of LANGS) {
      pages.push({
        template: kind.template(lang),
        route: routeFor(lang, kind.route),
        switchRoute: kind.route,
        lang,
        uiLang: lang,
        theme: app?.theme ?? 'shell',
        favicon: app?.icon ?? 'img/favicon.svg',
        app,
        ...meta[lang],
      });
    }
  }
  // German, with an English part; header and footer stay English, as on the On & Off site.
  pages.push({
    template: 'impressum.html',
    route: 'impressum/',
    switchRoute: null,
    lang: 'de',
    uiLang: 'en',
    theme: 'shell',
    favicon: 'img/favicon.svg',
    title: `Impressum — ${config.siteName}`,
    description: 'Impressum und Legal Notice, Angaben gemäß § 5 DDG.',
  });
  return pages;
}

/**
 * app-ads.txt for the domain root, byte for byte as in src/, or null while there is none. Ad
 * networks read it at https://<domain>/app-ads.txt to check who may sell the ad space of the apps.
 */
export function appAdsFile(src = SRC) {
  const path = join(src, 'app-ads.txt');
  return existsSync(path) ? readFileSync(path) : null;
}

/** Every generated file, by its path from the output folder. Throws on a leftover placeholder. */
export function renderSite(config, identity, { allBadges = false, year = new Date().getFullYear() } = {}) {
  const problems = validateConfig(config);
  if (problems.length > 0) throw new Error(`site.config.json: ${problems.join(' ')}`);
  const files = new Map();
  for (const page of sitePages(config)) {
    files.set(`${page.route}index.html`, renderPage(page, config, identity, { allBadges, year }));
  }
  files.set('404.html', fill(readSrc('pages/404.html'), {}, { siteName: escapeHtml(config.siteName) }));

  const leftovers = [...files].filter(([, html]) => /\{\{|\}\}/.test(html)).map(([path]) => path);
  if (leftovers.length > 0) throw new Error(`Unfilled placeholders in: ${leftovers.join(', ')}`);

  files.set('styles.css', readSrc('styles.css'));
  files.set('.nojekyll', '');
  const appAds = appAdsFile();
  if (appAds !== null) files.set('app-ads.txt', appAds);
  for (const folder of ['img', 'fonts']) {
    const dir = join(SRC, folder);
    for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort()) {
      const path = join(dir, name);
      if (statSync(path).isFile()) files.set(`${folder}/${name.split(sep).join('/')}`, readFileSync(path));
    }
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
