#!/usr/bin/env node
// Renders the apps site from src/ and site.config.json into docs/, with no dependencies.
//   node build.mjs             writes docs/ (served by GitHub Pages from main /docs)
//   node build.mjs --preview   writes preview/ (git-ignored) and serves it on http://127.0.0.1:4173
//   node build.mjs --preview --no-serve   writes preview/ only
// Draft (SITE-1a): English pages only. Turkish and German pages, the Terms and Support pages and the
// identity.json check for the Impressum follow in SITE-1b.
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, 'src');
const CONFIG_PATH = join(HERE, 'site.config.json');

export const LANGS = ['en', 'tr', 'de'];
const LANG_NAMES = { en: 'English', tr: 'Türkçe', de: 'Deutsch' };
const STORES = {
  appStore: { platform: 'iOS', store: 'the App Store', badgeAlt: 'Download on the App Store' },
  googlePlay: { platform: 'Android', store: 'Google Play', badgeAlt: 'Get it on Google Play' },
};
const STATUSES = ['available', 'soon', 'none'];
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ASSET = /^img\/apps\/[a-z0-9-]+\.(png|svg)$/;
const PLAY_PACKAGE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;
const PLAUSIBLE_EMAIL = /^[^\s@<>"']+@[^\s@<>"'.]+(\.[^\s@<>"'.]+)+$/;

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
    for (const lang of LANGS) {
      if (typeof app?.name?.[lang] !== 'string' || app.name[lang].trim() === '') {
        problems.push(`${at}.name.${lang} is missing.`);
      }
    }
    if (typeof app?.summary?.en !== 'string' || app.summary.en.trim() === '') {
      problems.push(`${at}.summary.en is missing.`);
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

const readSrc = (path) => readFileSync(join(SRC, path), 'utf8');

/** Fills {{name}} with values that are already HTML. Unknown names stay, for the check at the end. */
export function fill(template, values) {
  return template.replace(/\{\{(\w+)\}\}/g, (placeholder, name) =>
    Object.hasOwn(values, name) ? values[name] : placeholder,
  );
}

/** From a route to the site root, so that the site works under any path and in the preview. */
export const rootFor = (route) => {
  const depth = route.split('/').filter(Boolean).length;
  return depth === 0 ? './' : '../'.repeat(depth);
};

const routeFor = (lang, route) => (lang === 'en' ? route : `${lang}/${route}`);

/** EN · TR · DE. Each language is its own page; the current one is marked, not linked. */
function languageSwitch(root, route, current) {
  if (route === null) return '';
  const items = LANGS.map((lang) => {
    // The visible code stays in the accessible name (WCAG 2.5.3), the full name follows for screen readers.
    const label = `${lang.toUpperCase()}<span class="sr-only"> (${LANG_NAMES[lang]})</span>`;
    return lang === current
      ? `<li><a href="${root}${routeFor(lang, route)}" lang="${lang}" aria-current="page">${label}</a></li>`
      : `<li><a href="${root}${routeFor(lang, route)}" lang="${lang}" hreflang="${lang}">${label}</a></li>`;
  });
  return `<nav class="lang-switch" aria-label="Language"><ul>${items.join('')}</ul></nav>`;
}

/** Platform chips: solid for available, dashed with "coming soon" for soon, nothing for none. */
function platformChips(app) {
  const chips = Object.entries(STORES)
    .filter(([store]) => app.stores[store].status !== 'none')
    .map(([store, { platform }]) =>
      app.stores[store].status === 'available'
        ? `<li class="chip">${platform}</li>`
        : `<li class="chip chip-soon">${platform}<span class="chip-note">, coming soon</span></li>`,
    );
  return chips.length > 0 ? `<ul class="chips" aria-label="Platforms">${chips.join('')}</ul>` : '';
}

function appRow(app, root) {
  const external = app.href !== null;
  const href = external ? app.href : `${root}${app.slug}/`;
  return (
    `<li class="app-row" data-app="${app.slug}">` +
    `<img class="app-icon" src="${root}${app.icon}" width="72" height="72" alt="">` +
    `<div class="app-row-text">` +
    `<h3 class="app-row-name"><a href="${escapeHtml(href)}">${escapeHtml(app.name.en)}</a></h3>` +
    `<p class="app-row-summary">${escapeHtml(app.summary.en)}</p>` +
    platformChips(app) +
    (external ? `<p class="app-row-where">Opens the ${escapeHtml(app.name.en)} website</p>` : '') +
    `</div></li>`
  );
}

/**
 * Store area of an app page. Badge only for a store marked available (in this draft a grey
 * placeholder: the official artwork comes in SITE-1b), a text line for one marked soon.
 * `allBadges` shows every store as available, to review the released layout.
 */
function storeArea(app, { allBadges = false } = {}) {
  const badges = [];
  const lines = [];
  for (const [store, { store: storeName, badgeAlt }] of Object.entries(STORES)) {
    const { status, url } = app.stores[store];
    if (status === 'available' || allBadges) {
      const box = `<span class="badge-placeholder" role="img" aria-label="${escapeHtml(badgeAlt)} (badge placeholder)">badge</span>`;
      badges.push(url ? `<a class="store-badge" href="${escapeHtml(url)}">${box}</a>` : box);
    } else if (status === 'soon') {
      lines.push(`<p class="availability">Coming soon to ${storeName}</p>`);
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
  const items = [...html.matchAll(/<h2 id="([a-z0-9-]+)" data-toc>([\s\S]*?)<\/h2>/g)].map(
    ([, id, text]) => `<li><a href="#${id}">${text}</a></li>`,
  );
  return items.join('');
}

function pagesFor(config) {
  const bf = config.apps.find((app) => app.slug === 'breastfeed-button');
  return [
    {
      template: 'home.en.html',
      route: '',
      lang: 'en',
      switchRoute: '',
      theme: 'shell',
      favicon: 'img/favicon.svg',
      title: config.siteName,
      description: 'Small, calm apps for iPhone and Android. No ads, no accounts.',
    },
    {
      template: 'breastfeed-button/index.en.html',
      route: 'breastfeed-button/',
      lang: 'en',
      switchRoute: 'breastfeed-button/',
      theme: bf.theme,
      favicon: bf.icon,
      title: `${bf.name.en} — ${config.siteName}`,
      description:
        'One big button for every feed. A breastfeeding log with a reminder and a home-screen widget. No account, no ads, no internet access.',
      app: bf,
    },
    {
      template: 'breastfeed-button/privacy.en.html',
      route: 'breastfeed-button/privacy/',
      lang: 'en',
      switchRoute: 'breastfeed-button/privacy/',
      theme: bf.theme,
      favicon: bf.icon,
      title: `Privacy Policy — ${bf.name.en}`,
      description: 'Breastfeed Button has no account, no ads, no analytics and no internet access. The privacy policy.',
      app: bf,
    },
    {
      // German and English on one page; header and footer stay English.
      template: 'impressum.html',
      route: 'impressum/',
      lang: 'de',
      switchRoute: null,
      theme: 'shell',
      favicon: 'img/favicon.svg',
      title: `Impressum — ${config.siteName}`,
      description: 'Impressum und Legal Notice, Angaben gemäß § 5 DDG.',
    },
  ];
}

function renderPage(page, config, options) {
  const root = rootFor(page.route);
  const content = readSrc(`pages/${page.template}`);
  const [light, dark] = THEME_COLOR[page.theme];
  const layout = readSrc('layout.html')
    .replace('{{header}}', () => readSrc('partials/header.html'))
    .replace('{{footer}}', () => readSrc('partials/footer.html'))
    .replace('{{content}}', () => content);
  const appList = config.apps.map((app) => appRow(app, root)).join('');
  return fill(layout, {
    root,
    lang: page.lang,
    title: escapeHtml(page.title),
    description: escapeHtml(page.description),
    themeColor:
      `<meta name="theme-color" media="(prefers-color-scheme: light)" content="${light}">\n` +
      `<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${dark}">`,
    favicon: `${root}${page.favicon}`,
    bodyClass: page.theme === 'shell' ? 'shell' : `theme-${page.theme}`,
    siteName: escapeHtml(config.siteName),
    owner: escapeHtml(config.owner),
    contact: escapeHtml(config.contactEmail),
    year: String(options.year),
    languageSwitch: languageSwitch(root, page.switchRoute, page.lang),
    appList,
    storeArea: page.app ? storeArea(page.app, options) : '',
    toc: tableOfContents(content),
  });
}

/** Every generated file, by its path from the output folder. Throws on a leftover placeholder. */
export function renderSite(config, { allBadges = false, year = new Date().getFullYear() } = {}) {
  const problems = validateConfig(config);
  if (problems.length > 0) throw new Error(`site.config.json: ${problems.join(' ')}`);
  const files = new Map();
  for (const page of pagesFor(config)) {
    files.set(`${page.route}index.html`, renderPage(page, config, { allBadges, year }));
  }
  files.set('404.html', fill(readSrc('pages/404.html'), { siteName: escapeHtml(config.siteName) }));

  const leftovers = [...files].filter(([, html]) => /\{\{|\}\}/.test(html)).map(([path]) => path);
  if (leftovers.length > 0) throw new Error(`Unfilled placeholders in: ${leftovers.join(', ')}`);

  files.set('styles.css', readSrc('styles.css'));
  files.set('.nojekyll', '');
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

export async function main(argv, { log = console.log, error = console.error } = {}) {
  const preview = argv.includes('--preview');
  const loaded = loadConfig();
  if (loaded.problems !== undefined) {
    error('Build refused:');
    for (const problem of loaded.problems) error(`  - ${problem}`);
    return 1;
  }
  let files;
  try {
    files = renderSite(loaded.config, { allBadges: argv.includes('--all-badges') });
  } catch (caught) {
    error(`Build failed: ${caught.message}`);
    return 1;
  }
  const folder = preview ? 'preview' : 'docs';
  writeSite(files, join(HERE, folder));
  log(`Generated ${files.size} files in ${folder}/.`);
  if (preview && !argv.includes('--no-serve')) {
    await serve(join(HERE, folder));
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
