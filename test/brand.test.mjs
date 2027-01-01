// Quiet Tap Studio: brand header and footer, home page, share meta, robots and sitemap, the URLs
// that must never break, and the contrast of the shell colours.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { LANGS, decodePng, designExport, loadConfig, renderSite, sitePages, validateConfig } from '../build.mjs';
import { chromePath } from './badge-measure.mjs';
import { openChrome, serveSite } from './chrome-cdp.mjs';
import { pageContent } from './content-snapshot.mjs';
import { measureOverflow } from './overflow-measure.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// Made up. The tests never read identity.json of the repository.
const VALID = {
  name: 'Testa Beispiel',
  street: 'Musterweg 1',
  postalCode: '12345',
  city: 'Musterstadt',
  countryDe: 'Deutschland',
  countryEn: 'Germany',
  email: 'info.apps.acarer@gmail.com',
};

const { config } = loadConfig();
const site = renderSite(config, VALID, { year: 2026 });
const text = (bytes) => (typeof bytes === 'string' ? bytes : bytes.toString('utf8'));
const html = (path) => text(site.get(path));
const pages = [...site].filter(([path]) => path.endsWith('.html')).map(([path, bytes]) => [path, text(bytes)]);
const routeFor = (lang, route) => (lang === 'en' ? route : `${lang}/${route}`);
/** The pages of an app on this site. */
const isAppPage = (path) => /(^|\/)(breastfeed-button|exit-order)\//.test(path);
const homePath = (lang) => `${routeFor(lang, '')}index.html`;
const SITE_URL = 'https://quiettapstudio.com';

const SOCIAL = [
  ['Instagram', 'https://www.instagram.com/quiettapstudio/'],
  ['TikTok', 'https://www.tiktok.com/@quiet.tap.studio'],
  ['X', 'https://x.com/quiettapstudio'],
  ['Facebook', 'https://www.facebook.com/profile.php?id=61597666083852'],
];
// The accessible name of each profile link, per language (the link carries it; the glyph is hidden).
const SOCIAL_LABEL = {
  en: (name) => `Quiet Tap Studio on ${name}`,
  tr: (name) => `${{ Instagram: "Instagram'da", TikTok: "TikTok'ta", X: "X'te", Facebook: "Facebook'ta" }[name]} Quiet Tap Studio`,
  de: (name) => `Quiet Tap Studio auf ${name}`,
};
const escapeAttr = (value) => value.replaceAll('&', '&amp;').replaceAll("'", '&#39;');

/** The profile links of a piece of markup: href, rel, accessible name and glyph; nothing else inside. */
const socialLinksIn = (markup) =>
  [...markup.matchAll(/<li><a class="social-link" href="([^"]*)" rel="([^"]*)" aria-label="([^"]*)">(<svg [^>]*>)((?:<path d="[^"]+"\/>)+)<\/svg><\/a><\/li>/g)]
    .map(([, href, rel, label, svg, paths]) => ({ href, rel, label, svg, paths }));

/** Asserts the four profiles in config order as icons only: exact URLs, rel="me noopener", the names of the language, the Simple Icons glyphs. */
function assertSocialLinks(markup, lang, where) {
  const links = socialLinksIn(markup);
  assert.deepEqual(links.map(({ href }) => href), SOCIAL.map(([, url]) => url.replaceAll('&', '&amp;')), where);
  assert.equal((markup.match(/<li>/g) ?? []).length, 4, where);
  for (const [index, { rel, label, svg, paths }] of links.entries()) {
    const name = SOCIAL[index][0];
    assert.equal(rel, 'me noopener', where);
    assert.equal(label, escapeAttr(SOCIAL_LABEL[lang](name)), where);
    assert.equal(svg, '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true" focusable="false">', where);
    const file = readFileSync(join(ROOT, 'src', 'img', 'social', `${name.toLowerCase()}.svg`), 'utf8');
    assert.equal(paths, file.match(/<path d="[^"]+"\/>/g).join(''), `${where}: ${name} glyph`);
  }
}

/** The language of a page's header and footer: German pages have German ones, except the Impressum. */
const uiLangOf = (path, source) =>
  path === 'impressum/index.html' || path === '404.html' ? 'en' : source.match(/<html lang="(\w+)">/)[1];

describe('brand config', () => {
  it('names the studio, its address and its profiles', () => {
    assert.equal(config.siteName, 'Quiet Tap Studio');
    assert.equal(config.siteUrl, SITE_URL);
    assert.deepEqual(config.tagline, { en: 'Small, calm apps.', tr: 'Küçük, sakin uygulamalar.', de: 'Kleine, ruhige Apps.' });
    assert.deepEqual(config.social.map(({ name, url }) => [name, url]), SOCIAL);
    assert.deepEqual(config.apps.map((app) => app.slug), ['onandoff', 'breastfeed-button', 'exit-order']);
  });

  it('rejects a siteUrl with a path or trailing slash, a social link without https and a missing href language', () => {
    assert.equal(validateConfig({ ...config, siteUrl: `${SITE_URL}/` }).length, 1);
    assert.equal(validateConfig({ ...config, siteUrl: 'http://example.com' }).length, 1);
    assert.equal(validateConfig({ ...config, social: [{ ...config.social[2], url: 'http://x.com/a' }] }).length, 1);
    assert.equal(validateConfig({ ...config, social: [{ ...config.social[2], icon: '../x' }] }).length, 1);
    const unnamed = structuredClone(config.social[2]);
    delete unnamed.label.tr;
    assert.equal(validateConfig({ ...config, social: [unnamed] }).length, 1);
    const app = structuredClone(config.apps[0]);
    delete app.href.tr;
    assert.equal(validateConfig({ ...config, apps: [app] }).length, 1);
    const hosted = structuredClone(config.apps[1]);
    delete hosted.privacyDescription;
    assert.equal(validateConfig({ ...config, apps: [hosted] }).length, 3);
    delete hosted.themeColor;
    assert.equal(validateConfig({ ...config, apps: [hosted] }).length, 4);
  });

  it('builds the pages of an app from the config alone (no routes in build.mjs)', () => {
    const routes = sitePages(config).map((page) => page.route);
    for (const lang of LANGS) {
      for (const kind of ['', 'privacy/', 'terms/', 'support/']) {
        assert.ok(routes.includes(routeFor(lang, `breastfeed-button/${kind}`)), `${lang} ${kind}`);
      }
    }
    assert.ok(!readFileSync(join(ROOT, 'build.mjs'), 'utf8').includes("'breastfeed-button"));
  });
});

describe('header and footer', () => {
  it('shows the mark and "Quiet Tap Studio", linked to the home page of the language, on every page', () => {
    for (const [path, source] of pages) {
      const home = { en: '', tr: 'tr/', de: 'de/' }[uiLangOf(path, source)];
      const header = source.split('<header')[1].split('</header>')[0];
      const match = header.match(/<a class="site-name" href="([^"]*)"><img class="site-mark" src="([^"]*)" width="32" height="32" alt="">Quiet Tap Studio<\/a>/);
      assert.ok(match, path);
      assert.ok(match[2].endsWith('img/brand/qts-mark.svg'), path);
      assert.ok(match[1].endsWith(home === '' ? '/' : home) || (home === '' && match[1] === './'), `${path} → ${match[1]}`);
    }
  });

  const FOOTER = {
    en: { apps: 'Apps', studio: 'Studio', follow: 'Follow', contact: 'Contact', impressum: 'Impressum', privacy: 'Website privacy', runBy: `Quiet Tap Studio is run by ${config.owner}.` },
    tr: { apps: 'Uygulamalar', studio: 'Stüdyo', follow: 'Takip et', contact: 'İletişim', impressum: 'Künye \\(Impressum\\)', privacy: 'Web sitesi gizliliği', runBy: `Quiet Tap Studio, ${config.owner} tarafından yürütülür.` },
    de: { apps: 'Apps', studio: 'Studio', follow: 'Folgen', contact: 'Kontakt', impressum: 'Impressum', privacy: 'Datenschutz der Website', runBy: `Quiet Tap Studio wird von ${config.owner} betrieben.` },
  };
  const ONANDOFF_SITE = { en: 'https://quiettapstudio.com/onandoff-site/', tr: 'https://quiettapstudio.com/onandoff-site/tr/', de: 'https://quiettapstudio.com/onandoff-site/' };
  const BREASTFEED_NAME = { en: 'Breastfeed Button', tr: 'Emzirme Butonu', de: 'Stillknopf' };
  const footerOf = (source) => source.split('<footer')[1].split('</footer>')[0];
  const column = (footer, name) => footer.split(`class="footer-col footer-${name}"`)[1]?.split(/<\/(nav|div)>/)[0];

  it('has four column groups in every footer: brand, apps, studio and follow, with the links of the language', () => {
    for (const [path, source] of pages) {
      const lang = uiLangOf(path, source);
      const t = FOOTER[lang];
      const footer = footerOf(source);
      const order = ['brand', 'apps', 'studio', 'follow'].map((name) => footer.indexOf(`class="footer-col footer-${name}"`));
      assert.ok(order.every((index) => index >= 0), `${path}: ${order}`);
      assert.deepEqual([...order].sort((a, b) => a - b), order, path);

      // Brand: mark, name, the tagline (small) and the run-by line; no heading.
      const brand = column(footer, 'brand');
      assert.match(brand, /<img class="footer-mark" src="[^"]*img\/brand\/qts-mark\.svg" width="32" height="32" loading="lazy" decoding="async" alt="">Quiet Tap Studio<\/a>/, path);
      assert.ok(brand.includes(`<p class="footer-tagline">${config.tagline[lang]}</p>`), path);
      assert.ok(brand.includes(`<p class="run-by">${t.runBy.replaceAll("'", '&#39;')}</p>`), path);
      assert.doesNotMatch(brand, /<h2/, path);

      // Apps: each app to its page in the language, by its name in the language.
      const apps = column(footer, 'apps');
      assert.ok(apps.startsWith(` aria-label="${t.apps}">\n<h2>${t.apps}</h2>`), path);
      const appLinks = [...apps.matchAll(/<a href="([^"]*)">([^<]*)<\/a>/g)].map(([, href, name]) => [href, name]);
      assert.equal(appLinks.length, 2, path);
      assert.deepEqual(appLinks[0], [ONANDOFF_SITE[lang], 'On &amp; Off'], path);
      assert.equal(appLinks[1][1], BREASTFEED_NAME[lang], path);
      assert.ok(appLinks[1][0].endsWith(lang === 'en' ? 'breastfeed-button/' : `${lang}/breastfeed-button/`), `${path} → ${appLinks[1][0]}`);
      if (lang === 'en') assert.ok(!/(^|\/)(tr|de)\//.test(appLinks[1][0]), path);

      // Studio: contact, Impressum, website privacy of the language.
      const studio = column(footer, 'studio');
      assert.ok(studio.startsWith(` aria-label="${t.studio}">\n<h2>${t.studio}</h2>`), path);
      const studioOrder = [
        studio.indexOf(`<li><a href="mailto:${config.contactEmail}">${t.contact}</a></li>`),
        studio.search(new RegExp(`<a href="[^"]*impressum/">${t.impressum}</a>`)),
        studio.search(new RegExp(`<a href="[^"]*${lang === 'en' ? '' : `${lang}/`}privacy/">${t.privacy}</a>`)),
      ];
      assert.ok(studioOrder.every((index) => index >= 0), `${path}: ${studioOrder}`);
      assert.deepEqual([...studioOrder].sort((a, b) => a - b), studioOrder, path);

      // Follow: the four profiles, exact URLs, rel="me noopener".
      const follow = column(footer, 'follow');
      assert.ok(follow.startsWith(` aria-label="${t.follow}">\n<h2>${t.follow}</h2>`), path);
      assert.ok(follow.includes('<ul class="social-links" role="list">'), path);
      assertSocialLinks(follow, uiLangOf(path, source), path);
      // Icons only: the follow column shows no text but its heading.
      assert.equal(follow.replace(/^[^>]*>/, '').replace(/<h2>[^<]*<\/h2>/, '').replace(/<[^>]+>/g, '').trim(), '', path);
      // The e-mail address is never visible text in the footer; it is only the mailto target.
      const visible = footer.replace(/<[^>]+>/g, ' ');
      assert.ok(!visible.includes(config.contactEmail), path);
      assert.ok(!visible.includes('@'), path);
    }
  });

  it('ends every footer with a bottom bar of the © line alone: no language links, no store notices', () => {
    for (const [path, source] of pages) {
      const footer = footerOf(source);
      const bar = footer.split('<div class="footer-bar">')[1]?.split('</div>')[0];
      assert.ok(bar, path);
      assert.equal(bar, `\n<p class="copyright">© ${config.copyrightYear} ${config.owner} · Quiet Tap Studio</p>\n`, path);
      assert.match(source, /<header class="site-header" id="top"/, path);
      assert.doesNotMatch(footer, /lang-switch|footer-langs|hreflang|store-legal|back-to-top/, path);
      // The language menu is in the header on every page, never in the footer.
      assert.equal(source.match(/<div class="lang-picker">/g)?.length, 1, path);
      assert.ok(source.indexOf('<div class="lang-picker">') < source.indexOf('</header>'), path);
    }
  });

  it('has the floating "Back to top" arrow on every page: a link to #top named in the language, no visible text', () => {
    const BACK = { en: 'Back to top', tr: 'Başa dön', de: 'Nach oben' };
    for (const [path, source] of pages) {
      const lang = uiLangOf(path, source);
      const links = source.match(/<a class="to-top"[^>]*>[\s\S]*?<\/a>/g);
      assert.equal(links?.length, 1, path);
      const [link] = links;
      assert.ok(link.startsWith(`<a class="to-top" href="#top" lang="${lang}" aria-label="${BACK[lang]}">`), path);
      assert.match(link, /<svg viewBox="0 0 24 24"[^>]* fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">/, path);
      assert.equal(link.replace(/<[^>]+>/g, '').trim(), '', path);
      // After the footer, outside main.
      assert.ok(source.indexOf(link) > source.indexOf('</footer>'), path);
    }
    const css = text(site.get('qts.css'));
    const rule = css.match(/\n\.to-top \{[^}]*\}/)[0];
    for (const declaration of ['position: fixed;', 'right: max(1rem, env(safe-area-inset-right));', 'bottom: max(1rem, env(safe-area-inset-bottom));', 'width: var(--target);', 'height: var(--target);', 'border-radius: 50%;', 'border: 1px solid color-mix(in srgb, currentColor 25%, transparent);', 'color: var(--text);', 'background: var(--surface);']) {
      assert.ok(rule.includes(declaration), declaration);
    }
    assert.match(css, /@supports \(backdrop-filter: blur\(1px\)\)[^{]*\{\s*\.to-top \{[^}]*color-mix\(in srgb, var\(--surface\) 70%, transparent\);[^}]*backdrop-filter: blur\(10px\);/);
    assert.match(css, /@supports \(animation-timeline: scroll\(\)\) \{\s*\.to-top \{[^}]*animation-timeline: scroll\(root\);[^}]*animation-range: 0 100vh;/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.to-top \{\s*animation-name: to-top-show;/);
  });

  it('shows footer links without underline, underlined on hover and keyboard focus; links in running text keep it', () => {
    const css = text(site.get('qts.css'));
    assert.match(css, /\n\.site-footer a \{[^}]*text-decoration: none;/);
    assert.match(css, /\n\.site-footer a:hover,\n\.site-footer a:focus-visible \{\s*text-decoration: underline;/);
    // The base rule underlines every other link; only navigation, buttons and the footer opt out.
    assert.match(css, /\na \{\n  color: var\(--link\);\n  text-decoration-thickness/);
    for (const selector of ['.prose', '.legal', '.in-short', '.faq', '.notice', '.callout']) {
      const rules = [...css.matchAll(/\n([^{}\n]+)\{([^}]*)\}/g)].filter(([, sel, body]) => sel.includes(selector) && /(^|,)\s*[^,]*\ba\b[^,]*$/.test(sel.trim()) && body.includes('text-decoration: none'));
      assert.deepEqual(rules.map(([, sel]) => sel.trim()), [], selector);
    }
  });

  it('keeps the text, alt texts and ids of the Breastfeed Button pages identical to main (sub-navigation aside)', () => {
    // Taken from main's docs/ before the redesign (test/breastfeed-content.snapshot.json).
    const snapshot = JSON.parse(readFileSync(join(ROOT, 'test', 'breastfeed-content.snapshot.json'), 'utf8')).pages;
    const appPages = pages.filter(([path]) => /(^|\/)breastfeed-button\//.test(path)).map(([path]) => path).sort();
    assert.deepEqual(appPages, Object.keys(snapshot).sort());
    for (const path of appPages) {
      assert.deepEqual(pageContent(html(path)), snapshot[path], path);
    }
  });

  it('marks the current page in the sub-navigation of the Breastfeed Button sub-pages: four pills, no name or icon', () => {
    const LABELS = {
      en: ['Overview', 'Privacy', 'Terms', 'Support'],
      tr: ['Genel bakış', 'Gizlilik', 'Şartlar', 'Destek'],
      de: ['Übersicht', 'Datenschutz', 'Nutzungsbedingungen', 'Support'],
    };
    const KINDS = ['', 'privacy/', 'terms/', 'support/'];
    for (const lang of LANGS) {
      for (const [index, kind] of KINDS.entries()) {
        if (index === 0) continue; // The landing page has none (tested below).
        const path = `${routeFor(lang, `breastfeed-button/${kind}`)}index.html`;
        const source = html(path);
        const navs = source.match(/<nav class="app-subnav"[\s\S]*?<\/nav>/g);
        assert.equal(navs?.length, 1, path);
        const nav = navs[0];
        // Between the header and the main content.
        assert.ok(source.indexOf('</header>') < source.indexOf(nav) && source.indexOf(nav) < source.indexOf('<main id="main">'), path);
        assert.match(nav, new RegExp(`^<nav class="app-subnav" aria-label="${BREASTFEED_NAME[lang]}" lang="${lang}">`), path);
        // Only the four links: no app name, no icon.
        assert.doesNotMatch(nav, /app-subnav-name|<img/, path);
        assert.match(nav, /<ul class="pill-links" role="list">/, path);
        const links = [...nav.matchAll(/<li><a class="pill" href="([^"]*)"( aria-current="page")?>([^<]*)<\/a><\/li>/g)];
        assert.equal(nav.match(/<a /g).length, 4, path);
        assert.deepEqual(links.map(([, , , label]) => label), LABELS[lang], path);
        assert.deepEqual(links.map(([, , current]) => Boolean(current)), KINDS.map((_, i) => i === index), path);
        const home = links[0][1];
        assert.deepEqual(links.map(([, href]) => href), KINDS.map((k) => `${home}${k}`), path);
      }
    }
    for (const [path, source] of pages) {
      if (!isAppPage(path)) assert.doesNotMatch(source, /app-subnav/, path);
    }
    const css = text(site.get('qts.css'));
    assert.doesNotMatch(css, /app-subnav-name/);
  });

  it('lifts a showcase screen on hover only for a fine pointer, at once with reduced motion; at rest equal, upright, apart', () => {
    const css = text(site.get('qts.css')).replace(/\/\*[\s\S]*?\*\//g, '');
    // The block of a media query, by matching braces.
    const blockOf = (opening) => {
      const start = css.indexOf(opening);
      assert.ok(start >= 0, opening);
      let depth = 0;
      for (let i = css.indexOf('{', start); i < css.length; i++) {
        if (css[i] === '{') depth++;
        if (css[i] === '}' && --depth === 0) return css.slice(start, i + 1);
      }
      throw new Error(opening);
    };
    const hover = blockOf('@media (hover: hover) and (pointer: fine)');
    assert.match(hover, /\.showcase figure \{\s*transition: transform 220ms ease-out, opacity 220ms ease-out;/);
    assert.match(hover, /\.showcase figure:hover \{\s*z-index: 1;\s*transform: scale\(1\.1\);/);
    assert.match(hover, /\.showcase figure:hover img \{\s*box-shadow: var\(--shadow-screen-lift\);/);
    // Its own rule, so a browser without :has() drops only this one.
    assert.match(hover, /\n  \.showcase:has\(figure:hover\) figure:not\(:hover\) \{\s*transform: scale\(0\.96\);\s*opacity: 0\.6;\s*\}/);
    // No showcase hover rule, :has() or transition outside that query.
    const reduced = css.match(/@media \(prefers-reduced-motion: reduce\) \{\s*\.showcase figure \{\s*transition: none;\s*\}\s*\}/)?.[0];
    assert.ok(reduced, 'reduced-motion rule');
    const rest = css.replace(hover, '').replace(reduced, '');
    const showcaseRules = [...rest.matchAll(/([^{}]*\.showcase[^{}]*)\{([^}]*)\}/g)];
    assert.ok(showcaseRules.length >= 8);
    for (const [, selector, body] of showcaseRules) {
      assert.doesNotMatch(selector, /:hover|:has\(/, selector);
      assert.doesNotMatch(body, /transform|rotate|opacity|z-index|transition|margin-(left|right|inline): -/, selector);
    }
    // The gap, and the row padded by the growth.
    assert.match(css, /--showcase-gap: clamp\(1rem, 3vw, 2rem\);/);
    assert.match(css, /\n\.showcase \{[^}]*padding: calc\(var\(--shot-max\) \* 0\.125\) calc\(var\(--shot-max\) \* 0\.05\);/);
    // The figures are not links and take no focus.
    for (const [path, source] of pages) {
      for (const [list] of source.matchAll(/<ul class="showcase"[\s\S]*?<\/ul>/g)) assert.doesNotMatch(list, /<a |tabindex/, path);
    }
  });

  it('keeps the landing page simple: no sub-navigation, no privacy callout, no bottom link list; a row of pill links instead', () => {
    const MORE = { en: 'More about Breastfeed Button', tr: 'Emzirme Butonu hakkında', de: 'Mehr zu Stillknopf' };
    const PILLS = { en: ['Privacy', 'Terms', 'Support'], tr: ['Gizlilik', 'Şartlar', 'Destek'], de: ['Datenschutz', 'Nutzungsbedingungen', 'Support'] };
    const SCREENS_HEADING = { en: 'A look inside the app', tr: 'Uygulamaya bir bakış', de: 'Ein Blick in die App' };
    for (const lang of LANGS) {
      const path = `${routeFor(lang, 'breastfeed-button/')}index.html`;
      const source = html(path);
      assert.doesNotMatch(source, /app-subnav/, path);
      assert.doesNotMatch(source, /callout private|class="app-links/, path);
      assert.ok(!/Private by design|Gizlilik, tasarımın parçası|Von Grund auf privat/.test(source), path);
      assert.match(source, new RegExp(`<h2 id="screens-heading" class="section-title">${SCREENS_HEADING[lang]}</h2>`), path);
      const rows = source.match(/<nav class="app-more"[\s\S]*?<\/nav>/g);
      assert.equal(rows?.length, 1, path);
      const [row] = rows;
      assert.ok(row.startsWith(`<nav class="app-more" aria-label="${MORE[lang]}">`), path);
      const links = [...row.matchAll(/<li><a class="pill" href="([^"]*)">([^<]*)<\/a><\/li>/g)];
      assert.deepEqual(links.map(([, , label]) => label), PILLS[lang], path);
      assert.equal(row.match(/<a /g).length, 3, path);
      const base = `${routeFor(lang, 'breastfeed-button/')}`;
      for (const [index, [, href]] of links.entries()) {
        assert.ok(href.endsWith(`${base}${['privacy/', 'terms/', 'support/'][index]}`), href);
        if (lang === 'en') assert.ok(!/(^|\/)(tr|de)\//.test(href), href);
      }
      // Last in the content, after the medical notice.
      assert.ok(source.indexOf('aria-labelledby="medical-heading"') < source.indexOf(row), path);
      assert.ok(source.indexOf(row) < source.indexOf('</main>'), path);
    }
    const css = text(site.get('qts.css'));
    const pill = css.match(/\n\.pill \{[^}]*\}/)[0];
    for (const declaration of ['min-height: var(--target);', 'border-radius: var(--radius-pill);', 'font-size: var(--text-sm);', 'text-decoration: none;', 'color-mix(in srgb, var(--app-accent) 40%, transparent)']) {
      assert.ok(pill.includes(declaration), declaration);
    }
    assert.match(css, /\n\.pill:hover,\n\.pill:focus-visible \{[^}]*background: var\(--app-tint\);[^}]*text-decoration: underline;/);
    assert.match(css, /\n\.pill-links \{[^}]*flex-wrap: wrap;/);
    // The compact sub-navigation pills keep a 44 px hit area.
    assert.match(css, /\n\.app-subnav \.pill::before \{[^}]*inset: -0\.25rem 0;/);
  });

  it('still lands every in-site link with a fragment on an existing id', () => {
    const broken = [];
    for (const [path, source] of pages) {
      for (const [, target, id] of source.matchAll(/\shref="([^"#:]*)#([^"]+)"/g)) {
        let file = path;
        if (target) {
          const parts = path.split('/').slice(0, -1);
          for (const piece of target.split('/')) {
            if (piece === '..') parts.pop();
            else if (piece && piece !== '.') parts.push(piece);
          }
          file = target.endsWith('/') || target === '' ? [...parts, 'index.html'].join('/') : parts.join('/');
        }
        const page = site.get(file);
        if (!page || !new RegExp(`\\sid="${id}"`).test(text(page))) broken.push(`${path} → ${target}#${id}`);
      }
    }
    assert.deepEqual(broken, []);
    // The old #private-heading of the landing pages lands where its callout was: on the medical notice.
    for (const lang of LANGS) {
      assert.match(html(`${routeFor(lang, 'breastfeed-button/')}index.html`), /<aside class="notice medical-note" id="private-heading" aria-labelledby="medical-heading">/);
    }
  });

  it('loads the design system on every page; the studio\'s pages add styles.css, app pages carry data-app', () => {
    for (const [path, source] of pages) {
      const sheets = [...source.matchAll(/<link rel="stylesheet" href="([^"]*)">/g)].map(([, href]) => href.replace(/^(\.\.\/)+|^\.\/|^\//, ''));
      const app = isAppPage(path);
      assert.deepEqual(sheets, app ? ['qts.css'] : ['qts.css', 'styles.css'], path);
      for (const sheet of sheets) assert.ok(site.has(sheet), sheet);
      assert.equal(source.match(/<body [^>]*data-app="([^"]*)"/)?.[1], app ? path.match(/breastfeed-button|exit-order/)[0] : undefined, path);
    }
    assert.ok(![...site.keys()].some((path) => path.startsWith('themes/')));
    assert.match(text(site.get('qts.css')), /^\/\*! qts-design 1\.6\.1 /);
  });

  it('uses the studio favicons on its own pages and the app icon on app pages', () => {
    for (const [path, source] of pages) {
      const icons = [...source.matchAll(/<link rel="(icon|apple-touch-icon)" href="([^"]*)"/g)].map(([, , href]) => href.replace(/^.*?img\//, 'img/'));
      if (path.includes('breastfeed-button/')) {
        assert.deepEqual(icons, ['img/apps/breastfeed-button.svg'], path);
      } else {
        assert.deepEqual(icons, ['img/brand/favicon-32.png', 'img/brand/qts-favicon.svg', 'img/brand/apple-touch-icon.png'], path);
      }
    }
  });

  it('sets Figtree for the whole site and preloads 400 and 700 on the studio pages', () => {
    const css = text(site.get('qts.css'));
    assert.match(css, /:root \{[^}]*--font: "Figtree", var\(--font-ui\);/);
    for (const weight of ['400Regular', '600SemiBold', '700Bold']) {
      assert.match(css, new RegExp(`src: url\\("fonts/figtree/Figtree_${weight}\\.ttf"\\)[^}]*font-display: swap;`));
    }
    for (const [path, source] of pages) {
      const preloads = [...source.matchAll(/<link rel="preload" href="([^"]*)" as="font" type="font\/ttf" crossorigin>/g)].map(([, href]) => href.replace(/^.*?fonts\//, 'fonts/'));
      const expected = isAppPage(path) ? [] : ['fonts/figtree/Figtree_400Regular.ttf', 'fonts/figtree/Figtree_700Bold.ttf'];
      assert.deepEqual(preloads, expected, path);
    }
  });
});

describe('home page', () => {
  const BREASTFEED = { en: 'Breastfeed Button', tr: 'Emzirme Butonu', de: 'Stillknopf' };
  const SCREENS_LABEL = { en: (name) => `${name} screens`, tr: (name) => `${name} ekranları`, de: (name) => `Bildschirme von ${name}` };
  const TEXTS = {
    en: {
      intro: 'Quiet Tap Studio makes focused apps for everyday life. Each one does one job well and stays out of your way.',
      sections: ['Our apps', 'How we build', 'Follow Quiet Tap Studio'],
      build: [
        ['One job, done well', 'Each app solves one everyday problem, without clutter.'],
        ['No account', 'Open the app and start. No sign-up, no password.'],
        ['Your entries stay with you', 'What you enter is stored on your device. We run no servers that keep it.'],
      ],
      onandoff: 'Shift work calendar. Set your rotation once and see every shift, its hours and your days off for years ahead.',
      more: 'Learn more',
      description: 'Quiet Tap Studio makes small, calm apps for everyday life – On &amp; Off: Shift Work Calendar and Breastfeed Button.',
    },
    tr: {
      intro: 'Quiet Tap Studio, gündelik hayat için odaklı uygulamalar yapar. Her biri tek bir işi iyi yapar ve önüne çıkmaz.',
      sections: ['Uygulamalarımız', 'Nasıl yapıyoruz', "Quiet Tap Studio'yu takip et"],
      build: [
        ['Tek iş, iyi yapılmış', 'Her uygulama gündelik bir sorunu karmaşa olmadan çözer.'],
        ['Hesap yok', 'Uygulamayı aç ve başla. Kayıt yok, şifre yok.'],
        ['Girdiklerin sende kalır', 'Girdiklerin cihazında saklanır. Bunları tutan bir sunucumuz yok.'],
      ],
      onandoff: 'Vardiya ve nöbet takvimi. Döngünü bir kez gir; her vardiyayı, saatlerini ve izin günlerini yıllarca önceden gör.',
      more: 'Daha fazla bilgi',
      description: 'Quiet Tap Studio gündelik hayat için küçük, sakin uygulamalar yapar – On &amp; Off: Vardiya Takvimi ve Emzirme Butonu.',
    },
    de: {
      intro: 'Quiet Tap Studio macht fokussierte Apps für den Alltag. Jede erledigt eine Aufgabe gut und steht dir nicht im Weg.',
      sections: ['Unsere Apps', 'Wie wir bauen', 'Folge Quiet Tap Studio'],
      build: [
        ['Eine Aufgabe, gut gemacht', 'Jede App löst ein Alltagsproblem, ohne Ballast.'],
        ['Kein Konto', 'App öffnen und loslegen. Keine Registrierung, kein Passwort.'],
        ['Deine Einträge bleiben bei dir', 'Was du eingibst, wird auf deinem Gerät gespeichert. Wir betreiben keine Server, die es aufbewahren.'],
      ],
      onandoff: 'Schichtkalender. Gib deinen Schichtrhythmus einmal ein und sieh jede Schicht, ihre Stunden und deine freien Tage auf Jahre im Voraus. (App auf Englisch und Türkisch.)',
      more: 'Mehr erfahren',
      description: 'Quiet Tap Studio macht kleine, ruhige Apps für den Alltag – On &amp; Off: Shift Work Calendar und Stillknopf.',
    },
  };

  for (const lang of LANGS) {
    it(`(${lang}) has the hero, "Apps" and "How we build" in this order with the agreed texts, and no "Follow" section`, () => {
      const source = html(homePath(lang));
      const t = TEXTS[lang];
      assert.ok(source.includes(`<h1 id="home-title">${config.tagline[lang]}</h1>\n<p class="home-intro">${t.intro}</p>`), 'hero');
      assert.match(source, /<svg class="home-rings"[^>]* aria-hidden="true" focusable="false">/);
      assert.doesNotMatch(source.split('<svg class="home-rings"')[1].split('</svg>')[0], /<animate|<set\b/);
      const headings = ['apps-heading', 'build-heading'].map((id) => source.match(new RegExp(`<h2 id="${id}" class="section-title">([^<]*)</h2>`))?.[1]);
      assert.deepEqual(headings, t.sections.slice(0, 2));
      // The Follow section is gone: the profiles are only in the footer.
      assert.doesNotMatch(source, /home-follow|follow-heading|social-button/);
      assert.ok(!source.includes(t.sections[2]));
      assert.equal(source.match(/class="social-link"/g).length, 4);
      const positions = ['class="home-hero"', 'class="home-section home-apps"', 'class="home-section home-build"'].map((marker) => source.indexOf(marker));
      assert.deepEqual([...positions].sort((a, b) => a - b), positions);
      assert.ok(positions[0] >= 0);
      const items = [...source.matchAll(/<li><h3>([^<]*)<\/h3><p>([^<]*)<\/p><\/li>/g)].map(([, title, body]) => [title, body]);
      assert.deepEqual(items, t.build);
      assert.ok(source.includes(`<meta name="description" content="${t.description}">`));
    });

    it(`(${lang}) shows one stage per app, in config order, with a "Learn more" button in the language`, () => {
      const source = html(homePath(lang));
      const stages = [...source.matchAll(/<article class="stage" data-app="([^"]+)" aria-labelledby="app-\1">([\s\S]*?)<\/article>/g)];
      assert.deepEqual(stages.map(([, slug]) => slug), ['onandoff', 'breastfeed-button']);
      const [onandoff, breastfeed] = stages.map(([, , body]) => body);
      assert.ok(onandoff.includes(`<p class="stage-summary">${TEXTS[lang].onandoff}</p>`));
      assert.match(onandoff, /<img class="app-icon stage-icon" src="[^"]*img\/apps\/onandoff\.png" width="96" height="96" loading="lazy" decoding="async" alt="">/);
      const internal = lang === 'en' ? './breastfeed-button/' : `../${lang}/breastfeed-button/`;
      assert.ok(breastfeed.includes(`<p class="stage-more"><a class="button" href="${internal}">${TEXTS[lang].more}<span class="sr-only">: `), internal);
      // Three screens each, in a showcase named after the app: figures without captions.
      for (const [body, name] of [[onandoff, 'On &amp; Off'], [breastfeed, BREASTFEED[lang]]]) {
        assert.ok(body.includes(`<ul class="showcase" role="list" aria-label="${SCREENS_LABEL[lang](name)}">`), name);
        const showcase = body.split('<ul class="showcase"')[1].split('</ul>')[0];
        assert.equal(showcase.match(/<li><figure><img [^>]*><\/figure><\/li>/g)?.length, 3, name);
        assert.doesNotMatch(showcase, /figcaption|tabindex/, name);
      }
    });

    it(`(${lang}) shows the On & Off v1.1 screens (${lang === 'tr' ? 'Turkish' : 'English, the app has no German'}) and the Breastfeed Button screens of the language`, () => {
      const source = html(homePath(lang));
      const srcs = [...source.matchAll(/<img[^>]* src="([^"]*img\/(onandoff|breastfeed-button)\/[^"]*)"/g)].map(([, src]) => src.replace(/^.*?img\//, 'img/'));
      const onandoff = lang === 'tr' ? 'tr' : 'en';
      assert.deepEqual(srcs, [
        `img/onandoff/${onandoff}/01-month.png`, `img/breastfeed-button/${lang}/01-home.png`,
        // The first of each showcase is its main screen (the middle one on wide screens).
        ...['01-month', '02-hours', '05-templates'].map((name) => `img/onandoff/${onandoff}/${name}.png`),
        ...['01-home', '03-sleep', '06-widget'].map((name) => `img/breastfeed-button/${lang}/${name}.png`),
      ]);
      for (const src of new Set(srcs)) assert.ok(site.has(src), src);
    });

    it(`(${lang}) gives every image width, height and alt, loads all below the hero lazily, and only the hero eagerly`, () => {
      const source = html(homePath(lang));
      const heroEnd = source.indexOf('</section>', source.indexOf('class="home-hero"'));
      const images = [...source.matchAll(/<img\b([^>]*)>/g)];
      assert.ok(images.length >= 14);
      for (const [tag, attributes] of images) {
        assert.match(attributes, / width="\d+(\.\d+)?"/, tag);
        assert.match(attributes, / height="\d+(\.\d+)?"/, tag);
        assert.match(attributes, / alt="[^"]*"/, tag);
      }
      const below = images.filter(({ index }) => index > heroEnd);
      for (const [tag] of below) assert.match(tag, / loading="lazy" decoding="async"/, tag);
      const hero = images.filter(({ index }) => index < heroEnd && source.lastIndexOf('class="home-hero"', index) >= 0);
      assert.equal(hero.length, 2);
      for (const [tag] of hero) {
        assert.doesNotMatch(tag, /loading="lazy"/, tag);
        assert.match(tag, / decoding="async" alt=""/, tag);
      }
      // The hero screens repeat stage screens, so they are hidden from screen readers there; the
      // stage screens carry the descriptions.
      assert.match(source, /<div class="home-screens" aria-hidden="true">/);
      const stageAlts = [...source.matchAll(/<ul class="showcase"[\s\S]*?<\/ul>/g)].flatMap(([list]) => [...list.matchAll(/ alt="([^"]*)"/g)].map(([, alt]) => alt));
      assert.equal(stageAlts.length, 6);
      assert.ok(stageAlts.every((alt) => alt.length > 20), stageAlts.join(' | '));
      // Each screen's PNG has the size the tag gives (icons are drawn smaller than their file).
      for (const [tag, attributes] of images) {
        const src = attributes.match(/ src="[^"]*?(img\/(onandoff|breastfeed-button)\/[^"]+\.png)"/)?.[1];
        if (!src) continue;
        const png = site.get(src);
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [Number(attributes.match(/ width="(\d+)"/)[1]), Number(attributes.match(/ height="(\d+)"/)[1])], tag);
      }
    });

    it(`(${lang}) sets the brand's rings behind the hero: decorative, static, text kept at AA over them`, () => {
      const source = html(homePath(lang));
      const hero = source.split('<section class="home-hero"')[1].split('</section>')[0];
      const rings = hero.match(/<svg class="home-rings"[^>]*>[\s\S]*?<\/svg>/)?.[0];
      assert.ok(rings);
      assert.match(rings, /aria-hidden="true" focusable="false"/);
      assert.doesNotMatch(rings, /<animate|<set\b/);
      assert.ok(hero.indexOf(rings) < hero.indexOf('<h1'), 'behind the text, first in the hero');
      assert.equal(source.match(/class="home-rings"/g).length, 1);
    });
  }
});

describe('share meta, robots and sitemap', () => {
  const indexable = pages.filter(([path]) => path !== '404.html');
  const urlOf = (path) => `${SITE_URL}/${path.replace(/index\.html$/, '')}`;

  it('gives every page a canonical URL, Open Graph and a Twitter card from siteUrl', () => {
    for (const [path, source] of indexable) {
      const url = urlOf(path);
      assert.ok(source.includes(`<link rel="canonical" href="${url}">`), path);
      assert.ok(source.includes(`<meta property="og:url" content="${url}">`), path);
      const title = source.match(/<title>([^<]*)<\/title>/)[1];
      assert.ok(source.includes(`<meta property="og:title" content="${title}">`), path);
      const description = source.match(/<meta name="description" content="([^"]*)">/)[1];
      assert.ok(source.includes(`<meta property="og:description" content="${description}">`), path);
      assert.ok(source.includes('<meta name="twitter:card" content="summary_large_image">'), path);
      const image = source.match(/<meta property="og:image" content="([^"]*)">/)?.[1];
      // App pages never show the studio's picture as if it were the app's.
      assert.equal(image, isAppPage(path) ? undefined : `${SITE_URL}/img/brand/og-image.png`, path);
    }
    assert.doesNotMatch(html('404.html'), /rel="canonical"|og:url/);
  });

  it('ships the share image at 1200 × 630', () => {
    const png = site.get('img/brand/og-image.png');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
  });

  it('writes robots.txt that allows everything and names the sitemap', () => {
    assert.equal(text(site.get('robots.txt')), `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
  });

  it('lists every page in sitemap.xml with its language versions', () => {
    const xml = text(site.get('sitemap.xml'));
    assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9" xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml">/);
    const locs = [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map(([, loc]) => loc).sort();
    assert.deepEqual(locs, indexable.map(([path]) => urlOf(path)).sort());
    for (const lang of LANGS) {
      assert.ok(xml.includes(`<xhtml:link rel="alternate" hreflang="${lang}" href="${SITE_URL}/${routeFor(lang, 'breastfeed-button/privacy/')}"/>`), lang);
    }
  });

  it('follows siteUrl alone, so a custom domain is a one-line change', () => {
    const moved = renderSite({ ...config, siteUrl: 'https://example.org' }, VALID, { year: 2026 });
    for (const path of ['robots.txt', 'sitemap.xml', 'index.html', 'breastfeed-button/index.html', 'impressum/index.html']) {
      const source = text(moved.get(path));
      // On & Off's own site stays where it is (its address comes from its config entry).
      const rest = source.replaceAll('https://quiettapstudio.com/onandoff-site/', '');
      assert.doesNotMatch(rest, /quiettapstudio\.com|aykutacarer\.github\.io/, path);
      assert.match(source, /https:\/\/example\.org\//, path);
    }
  });
});

describe('URLs that must never break', () => {
  // Every output path and id of the site before the brand change (step 0), plus the Exit Order pages (linked from its app and store listing).
  const baseline = JSON.parse(readFileSync(join(ROOT, 'test', 'baseline.json'), 'utf8'));

  it('still builds every path of the baseline', () => {
    assert.deepEqual(baseline.paths.filter((path) => !site.has(path)), []);
  });

  // One run of headless Chrome over every page at four widths, shared by the layout tests.
  const htmlPages = [...site.keys()].filter((path) => path.endsWith('.html')).sort();
  const widths = [320, 375, 768, 1280];
  let layoutRun = null;
  const layout = () => (layoutRun ??= measureOverflow(site, chromePath(), htmlPages, widths));

  it('never needs sideways scrolling: no page is wider than 320, 375, 768 or 1280 px, and nothing scrolls on the x axis', { timeout: 300000 }, async (t) => {
    if (chromePath() === null) {
      t.skip('Chrome not found (set CHROME_PATH to measure)');
      return;
    }
    const results = await layout();
    assert.equal(results.length, htmlPages.length * widths.length);
    const wide = results.filter(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth).map(({ page, width, scrollWidth }) => `${page} @${width}: ${scrollWidth}px`);
    const scrollers = results.filter(({ scrollers: list }) => list.length).map(({ page, width, scrollers: list }) => `${page} @${width}: ${list.join(', ')}`);
    assert.deepEqual(wide, []);
    assert.deepEqual(scrollers, []);
    for (const { clientWidth, width } of results) assert.equal(clientWidth, width);
  });

  it('lays out every showcase without touching screens: equal and top-aligned in a row, gaps at all four widths', { timeout: 300000 }, async (t) => {
    if (chromePath() === null) {
      t.skip('Chrome not found (set CHROME_PATH to measure)');
      return;
    }
    const results = await layout();
    const withShowcase = results.filter(({ showcases }) => showcases.length);
    // The three landing pages and the three home pages (two stages each), at every width.
    assert.equal(withShowcase.length, 6 * widths.length);
    const problems = [];
    for (const { page, width, showcases } of withShowcase) {
      for (const [index, { figures, images }] of showcases.entries()) {
        const where = `${page} @${width} showcase ${index + 1}`;
        if (figures.length !== 3 || images.length !== 3) problems.push(`${where}: ${figures.length} figures`);
        // No two figure boxes meet; the gap is at least 16 px (rows or columns).
        for (let i = 0; i < figures.length; i++) {
          for (let j = i + 1; j < figures.length; j++) {
            const [a, b] = [figures[i], figures[j]];
            const apart = Math.max(b[0] - a[2], a[0] - b[2], b[1] - a[3], a[1] - b[3]);
            if (apart < 16 - 0.5) problems.push(`${where}: figures ${i + 1} and ${j + 1} are ${apart.toFixed(1)} px apart`);
          }
        }
        const sizes = images.map(([left, top, right, bottom]) => [right - left, bottom - top]);
        if (width >= 480) {
          // One row: equal screens on one top line.
          const [w0, h0] = sizes[0];
          if (!sizes.every(([w, h]) => Math.abs(w - w0) <= 0.5 && Math.abs(h - h0) <= 0.5)) problems.push(`${where}: sizes ${JSON.stringify(sizes)}`);
          if (!images.every(([, top]) => Math.abs(top - images[0][1]) <= 0.5)) problems.push(`${where}: tops differ`);
          // The main screen in the middle.
          if (!(images[1][2] < images[0][0] && images[0][2] < images[2][0])) problems.push(`${where}: order`);
          const max = page.includes('breastfeed-button/') ? 240 : 200;
          if (sizes[0][0] > max + 0.5) problems.push(`${where}: ${sizes[0][0]} px wide`);
        } else {
          // The main screen above, the other two side by side under it, equal.
          if (!(images[0][3] < images[1][1] && Math.abs(images[1][1] - images[2][1]) <= 0.5)) problems.push(`${where}: stacking`);
          if (Math.abs(sizes[1][0] - sizes[2][0]) > 0.5) problems.push(`${where}: side sizes`);
        }
      }
    }
    assert.deepEqual(problems, []);
  });

  it('keeps every id of the baseline on its page', () => {
    const missing = [];
    for (const [path, ids] of Object.entries(baseline.anchors)) {
      const found = new Set([...html(path).matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id));
      for (const id of ids) if (!found.has(id)) missing.push(`${path}#${id}`);
    }
    assert.deepEqual(missing, []);
  });
});

/* ---------- Contrast (WCAG 2.x relative luminance) ---------- */

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** The custom properties of the first block that starts with `opening`, from the built stylesheet. */
function tokens(css, opening) {
  const start = css.indexOf(opening);
  assert.ok(start >= 0, opening);
  const block = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries([...block.matchAll(/--([a-z0-9-]+):\s*(#[0-9A-Fa-f]{6});/g)].map(([, name, value]) => [name, value.toUpperCase()]));
}

describe('shell colours', () => {
  const css = text(site.get('qts.css'));
  const light = tokens(css, ':root {');
  const dark = tokens(css, '@media (prefers-color-scheme: dark) {\n  :root {');

  it('are the agreed brand values of design B', () => {
    assert.deepEqual(
      ['bg', 'surface', 'text', 'muted', 'line', 'link', 'focus'].map((name) => light[name]),
      ['#FBF8F3', '#FFFFFF', '#1B2A44', '#4E586A', '#E4DDD2', '#1B2A44', '#1B2A44'],
    );
    assert.deepEqual(
      ['bg', 'surface', 'text', 'muted', 'line', 'link', 'focus'].map((name) => dark[name]),
      ['#101A29', '#172334', '#EEF1F5', '#AEB8C6', '#26344A', '#EEF1F5', '#EEF1F5'],
    );
    assert.equal(light.band, '#1B2A44');
    assert.deepEqual([light['footer-bg'], dark['footer-bg']], ['#101A29', '#02050A']);
  });

  for (const [scheme, colours] of [['light', light], ['dark', dark]]) {
    it(`keep the footer and the navy band at WCAG AA in ${scheme} mode (text, links, headings 4.5:1; focus 3:1)`, () => {
      const failures = [];
      for (const surface of ['band', 'footer-bg']) {
        for (const [foreground, minimum] of [['band-text', 4.5], ['band-muted', 4.5], ['band-accent', 4.5]]) {
          const ratio = contrast(colours[foreground], colours[surface]);
          if (ratio < minimum) failures.push(`${foreground} on ${surface}: ${ratio.toFixed(2)}`);
        }
      }
      // The footer's own surface is never a section's colour (qts 1.6.1): 1.15:1 or more against each.
      for (const section of ['band', 'bg', 'surface', 'bg-hero', 'bg-section', 'app-tint']) {
        const ratio = contrast(colours['footer-bg'], colours[section]);
        if (ratio < 1.15) failures.push(`footer-bg against ${section}: ${ratio.toFixed(3)}`);
      }
      // Text on the studio's own tint (contents, "In short" of its pages) and its default accent.
      for (const [foreground, background] of [['text', 'app-tint'], ['muted', 'app-tint'], ['app-accent-ink', 'app-accent'], ['app-accent', 'bg'], ['app-accent', 'surface'], ['text', 'bg-hero'], ['muted', 'bg-hero'], ['text', 'bg-section'], ['muted', 'bg-section']]) {
        const ratio = contrast(colours[foreground], colours[background]);
        if (ratio < 4.5) failures.push(`${foreground} on ${background}: ${ratio.toFixed(2)}`);
      }
      assert.deepEqual(failures, []);
      assert.match(css, /\.site-footer \{[^}]*margin-top: var\(--s9\);[^}]*background: var\(--footer-bg\);[^}]*color: var\(--band-muted\);/);
      assert.match(css, /\.site-footer a \{[^}]*color: var\(--band-text\);/);
      assert.match(css, /\.footer-col h2 \{[^}]*color: var\(--band-accent\);/);
      assert.match(css, /\.site-footer :focus-visible \{\s*outline-color: var\(--band-text\);/);
    });
  }

  for (const [scheme, colours] of [['light', light], ['dark', dark]]) {
    it(`meet WCAG AA in ${scheme} mode: text 4.5:1 (so also large text 3:1), focus ring 3:1`, () => {
      const failures = [];
      for (const background of ['bg', 'surface']) {
        for (const [foreground, minimum] of [['text', 4.5], ['muted', 4.5], ['link', 4.5], ['focus', 3]]) {
          const ratio = contrast(colours[foreground], colours[background]);
          if (ratio < minimum) failures.push(`${foreground} on ${background}: ${ratio.toFixed(2)}`);
        }
      }
      assert.deepEqual(failures, []);
    });
  }

  it('links are underlined on the studio pages', () => {
    assert.match(css, /\na \{\n  color: var\(--link\);\n  text-decoration-thickness/);
    assert.doesNotMatch(css.split('\na {')[1].split('}')[0], /text-decoration: none/);
  });

  it('use no purple', () => {
    const sheets = [...site].filter(([path]) => path.endsWith('.css')).map(([, bytes]) => text(bytes));
    const hues = [...sheets.join('\n').matchAll(/#([0-9A-Fa-f]{6})\b/g)].map(([hex]) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max - min < 0.08) return null; // greys
      let hue = max === r ? (g - b) / (max - min) : max === g ? 2 + (b - r) / (max - min) : 4 + (r - g) / (max - min);
      hue = (hue * 60 + 360) % 360;
      return { hex, hue };
    }).filter(Boolean);
    assert.deepEqual(hues.filter(({ hue }) => hue >= 260 && hue <= 310).map(({ hex }) => hex), []);
  });
});

describe('app accents (WCAG AA in light and dark)', () => {
  const css = text(site.get('qts.css'));
  const DARK = '@media (prefers-color-scheme: dark) {';
  const shell = { light: tokens(css, ':root {'), dark: tokens(css, `${DARK}\n  :root {`) };
  /** An app's set in a mode: the shell's tokens with the app's block over them. */
  const accentSet = (slug, scheme) => {
    const opening = `[data-app="${slug}"] {`;
    const darkStart = css.indexOf(DARK, css.indexOf(opening));
    const block = scheme === 'light' ? tokens(css, opening) : tokens(css.slice(darkStart), `  ${opening}`);
    const edge = (scheme === 'light' ? css.slice(css.indexOf(opening)) : css.slice(css.indexOf(`  ${opening}`, darkStart))).match(/--app-edge: ([^;]+);/)[1];
    return { ...shell[scheme], ...block, edge };
  };
  const AGREED = {
    'breastfeed-button': {
      light: { 'app-tint': '#F7E6EC', text: '#2B2124', muted: '#6E5F63', 'app-accent': '#A8436A', link: '#A8436A', 'app-accent-ink': '#FFFFFF', edge: 'transparent' },
      dark: { 'app-tint': '#172334', bg: '#101A29', 'app-accent': '#E58AAE', link: '#E58AAE', 'app-accent-ink': '#101A29', edge: '#E58AAE' },
    },
    onandoff: {
      light: { 'app-tint': '#E3F2EE', 'app-accent': '#2F3A48', 'app-accent-ink': '#FFFFFF', edge: 'transparent' },
      dark: { 'app-tint': '#172334', 'app-accent': '#C9D3DE', 'app-accent-ink': '#101A29', edge: '#5FB3A3' },
    },
  };

  it('are the agreed values: Breastfeed Button pink, On & Off teal stage; dark stages on the shell surface with a top edge', () => {
    for (const [slug, schemes] of Object.entries(AGREED)) {
      for (const [scheme, values] of Object.entries(schemes)) {
        const set = accentSet(slug, scheme);
        for (const [name, value] of Object.entries(values)) assert.equal(set[name], value, `${slug} ${scheme} ${name}`);
      }
    }
    assert.equal(shell.dark.surface, '#172334');
    assert.match(css, /\.stage \{[^}]*background: var\(--app-tint\);[^}]*border-top: 4px solid var\(--app-edge\);/);
  });

  it('give the home stages and the app pages the same set (data-app on the stage and on the page)', () => {
    for (const lang of LANGS) {
      const home = html(homePath(lang));
      for (const slug of Object.keys(AGREED)) assert.match(home, new RegExp(`<article class="stage" data-app="${slug}"`), lang);
    }
    for (const [path, source] of pages) {
      if (path.includes('breastfeed-button/')) assert.match(source, /<body class="[^"]*" data-app="breastfeed-button">/, path);
    }
  });

  for (const scheme of ['light', 'dark']) {
    it(`keep every text/background pair of each app at AA in ${scheme} mode`, () => {
      const failures = [];
      for (const slug of Object.keys(AGREED)) {
        const c = accentSet(slug, scheme);
        for (const [foreground, background, minimum] of [
          ['text', 'bg', 4.5], ['muted', 'bg', 4.5], ['link', 'bg', 4.5], // the app's pages
          ['text', 'surface', 4.5], ['muted', 'surface', 4.5],
          ['app-accent', 'bg', 4.5], ['app-accent', 'surface', 4.5], // buttons, marks, sub-headings, the current tab
          ['app-accent-ink', 'app-accent', 4.5], // text on a button
          ['text', 'app-tint', 4.5], ['muted', 'app-tint', 4.5], ['link', 'app-tint', 4.5], // stage and panels
          ['focus', 'app-tint', 3], ['focus', 'bg', 3],
        ]) {
          const ratio = contrast(c[foreground], c[background]);
          if (ratio < minimum) failures.push(`${slug}: ${foreground} on ${background} ${ratio.toFixed(2)}`);
        }
        // The stage on the home page sits on the apps section; its edge, where drawn, stands out 3:1.
        if (c.edge !== 'transparent') {
          const ratio = contrast(c.edge, c['bg-section']);
          if (ratio < 3) failures.push(`${slug}: edge ${ratio.toFixed(2)}`);
        }
      }
      assert.deepEqual(failures, []);
    });
  }

  for (const scheme of ['light', 'dark']) {
    it(`keep the hero text at AA over the darkest ring pixel in ${scheme} mode`, () => {
      const set = scheme === 'light' ? shell.light : shell.dark;
      const block = scheme === 'light' ? css.slice(css.indexOf(':root {')) : css.slice(css.indexOf(`${DARK}\n  :root {`));
      const opacity = Number(block.match(/--ring-opacity: ([\d.]+);/)[1]);
      // The strongest ring and the dot are teal at --ring-opacity over the hero's background.
      const over = (fg, bg, alpha) => `#${[1, 3, 5].map((i) => Math.round(parseInt(fg.slice(i, i + 2), 16) * alpha + parseInt(bg.slice(i, i + 2), 16) * (1 - alpha)).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
      const ring = over(set.teal ?? '#5FB3A3', set['bg-hero'], opacity);
      for (const foreground of ['text', 'muted']) {
        assert.ok(contrast(set[foreground], ring) >= 4.5, `${foreground} over ${ring}: ${contrast(set[foreground], ring).toFixed(2)}`);
      }
      const styles = text(site.get('styles.css'));
      assert.match(styles, /\.home-rings \{[^}]*stroke: var\(--teal\);[^}]*opacity: var\(--ring-opacity\);/);
      assert.doesNotMatch(styles, /\.home-rings[^{]*\{[^}]*animation/);
    });
  }

  for (const scheme of ['light', 'dark']) {
    it(`keep the "Back to top" arrow at AA on its translucent button over any page in ${scheme} mode`, () => {
      const over = (fg, bg, alpha) => `#${[1, 3, 5].map((i) => Math.round(parseInt(fg.slice(i, i + 2), 16) * alpha + parseInt(bg.slice(i, i + 2), 16) * (1 - alpha)).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
      for (const set of [shell[scheme], accentSet('breastfeed-button', scheme)]) {
        // The surface at 70 % over the worst content behind it: white, black, the navy band.
        for (const under of ['#FFFFFF', '#000000', set.band]) {
          const background = over(set.surface, under, 0.7);
          const ratio = contrast(set.text, background);
          assert.ok(ratio >= 4.5, `text on ${background}: ${ratio.toFixed(2)}`);
        }
      }
    });
  }

  for (const scheme of ['light', 'dark']) {
    it(`keep the language button and menu at AA in ${scheme} mode, for the studio and every app`, () => {
      const failures = [];
      for (const [name, set] of [['studio', shell[scheme]], ...Object.keys(AGREED).map((slug) => [slug, accentSet(slug, scheme)])]) {
        // Button text over the header (page or hero background) and its hover tint; menu text on the
        // card and on the hovered item's tint; the focus ring on all of them.
        for (const background of ['bg', 'bg-hero', 'app-tint', 'surface']) {
          if (!set[background]) continue;
          const ratio = contrast(set.text, set[background]);
          if (ratio < 4.5) failures.push(`${name}: text on ${background} ${ratio.toFixed(2)}`);
          const ring = contrast(set.focus, set[background]);
          if (ring < 3) failures.push(`${name}: focus on ${background} ${ring.toFixed(2)}`);
        }
      }
      assert.deepEqual(failures, []);
      assert.match(css, /\n\.lang-menu a \{[^}]*color: var\(--text\);/);
    });
  }

  it('never sets accent-coloured text on the tint', () => {
    for (const rule of css.split('}')) {
      if (/background:\s*var\(--app-tint\)/.test(rule)) assert.doesNotMatch(rule, /(^|[^-])color:\s*var\(--app-accent\)/, rule);
    }
  });
});

describe('design export', () => {
  const EXPORT = join(ROOT, 'design', 'export');
  it('holds the same files as src/ (refreshed by the build), plus ADOPT.md', () => {
    const exported = designExport();
    const onDisk = readdirSync(EXPORT, { recursive: true, encoding: 'utf8' })
      .map((name) => name.split(sep).join('/'))
      .filter((name) => statSync(join(EXPORT, name)).isFile())
      .sort();
    assert.deepEqual(onDisk, [...exported.keys(), 'ADOPT.md'].sort());
    for (const [path, bytes] of exported) {
      const copy = readFileSync(join(EXPORT, path));
      if (/\.(css|html|md|txt)$/.test(path)) {
        assert.equal(copy.toString('utf8').replaceAll('\r\n', '\n'), bytes.toString('utf8').replaceAll('\r\n', '\n'), path);
      } else {
        assert.ok(copy.equals(bytes), path);
      }
    }
  });

  it('names qts-design 1.6.1, the language menu, the On & Off accent set, the button, the badge rule, the trademark lines, the landing structure and the showcase with its hover lift in ADOPT.md, with EN and TR only', () => {
    const adopt = readFileSync(join(EXPORT, 'ADOPT.md'), 'utf8');
    for (const value of ['qts-design 1.6.1', 'nothing to change in markup', '{{languageMenu}}', 'popovertarget="lang-menu"', 'aria-label="EN – Language: English"', 'aria-label="TR – Dil: Türkçe"', 'aria-label="Dil seçin"', '[popover]:not(:popover-open)', 'clamp(16px, 3vw, 32px)', '(hover: hover) and (pointer: fine)', 'scale(1.1)', 'prefers-reduced-motion', 'touch', '<ul class="showcase" role="list" aria-labelledby="screens-heading">', '<figcaption>', 'no captions on the home', '<nav class="app-more" aria-label="More about On &amp; Off">', '<ul class="pill-links" role="list">', '<a class="pill" href="/privacy/">Privacy</a>', 'A look inside the app', 'Uygulamaya bir bakış', 'no privacy callout', 'class="to-top" href="#top"', 'aria-label="Başa dön"', 'style="height:48px"', 'never look smaller', 'Apple and the Apple logo are trademarks of Apple Inc., registered in the U.S. and other countries and regions. App Store is a service mark of Apple Inc. Google Play and the Google Play logo are trademarks of Google LLC.', 'data-app="onandoff"', '#2F3A48', '#C9D3DE', 'https://quiettapstudio.com/', 'EN and TR only']) assert.ok(adopt.includes(value), value);
    assert.doesNotMatch(adopt, /footer-langs|themes\/onandoff\.css|social-name|storeLegal|backToTop|shot-strip|stage-shots|<nav class="lang-switch"/);
    for (const [, url] of SOCIAL) assert.ok(adopt.includes(url), url);
  });

  it('keeps the Simple Icons glyphs unmodified (hashes of release 16.41.0)', () => {
    const HASHES = {
      facebook: 'b06d18d844ed621b89faffb1a33440cc0ec4f1ffea9f36191f50db19a47c59a6',
      instagram: 'f53af2d1fc5292ba1433b5c1faf50005ce6a997fa302d1816989929f379a59dc',
      tiktok: '6f54ac8d325faacea8935bdc44cbed60206a6b408641799e5fea1cba7c1a0af7',
      x: '693e68863eceb8dc9f72e2acd386ab9c20a10858dab2c076212f7084cb7a32fe',
    };
    for (const [name, hash] of Object.entries(HASHES)) {
      for (const dir of [join(ROOT, 'src', 'img', 'social'), join(EXPORT, 'img', 'social')]) {
        assert.equal(createHash('sha256').update(readFileSync(join(dir, `${name}.svg`))).digest('hex'), hash, `${dir} ${name}`);
      }
    }
    // Notes are not served.
    assert.ok(![...site.keys()].some((path) => path.endsWith('.md')));
  });
});

/* ---------- Line endings ---------- */

describe('repository', () => {
  it('stores text with LF line endings on every checkout (.gitattributes), binaries untouched, the official SVGs byte for byte', () => {
    const attributes = readFileSync(join(ROOT, '.gitattributes'), 'utf8');
    const lines = attributes.split('\n').map((line) => line.trim());
    assert.equal(lines[0], '* text=auto eol=lf');
    for (const ext of ['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'woff', 'woff2', 'ttf', 'otf', 'pdf', 'zip']) assert.ok(lines.includes(`*.${ext} binary`), ext);
    for (const pattern of ['src/img/badges/app-store-*.svg -text', 'docs/img/badges/app-store-*.svg -text', 'src/img/social/*.svg -text']) assert.ok(lines.includes(pattern), pattern);
    assert.doesNotMatch(attributes, /\r/);
  });
});

/* ---------- Header language menu ---------- */

const LANGUAGE_BUTTON = { en: 'EN – Language: English', tr: 'TR – Dil: Türkçe', de: 'DE – Sprache: Deutsch' };
const CHOOSE_LANGUAGE = { en: 'Choose language', tr: 'Dil seçin', de: 'Sprache wählen' };
const NATIVE = { en: 'English', tr: 'Türkçe', de: 'Deutsch' };

describe('header language menu', () => {
  it('is one button with a popover on every page: code and name in the page language, three native names, one current', () => {
    for (const [path, source] of pages) {
      const header = source.slice(source.indexOf('<header'), source.indexOf('</header>'));
      const lang = header.match(/<header class="site-header" id="top" lang="([a-z]+)">/)[1];
      // No inline language links any more.
      assert.doesNotMatch(header, /lang-switch/, path);
      // The control is the last item of the logo row.
      assert.match(header, /<div class="frame header-row">\n<a class="site-name"[^>]*>[\s\S]*?<\/a>\n<div class="lang-picker">[\s\S]*<\/div>\n<\/div>\n$/, path);
      const buttons = source.match(/<button\b[^>]*>[\s\S]*?<\/button>/g);
      assert.equal(buttons?.length, 1, path);
      const [button] = buttons;
      assert.ok(button.startsWith(`<button class="lang-button" type="button" popovertarget="lang-menu" aria-label="${LANGUAGE_BUTTON[lang]}">`), path);
      assert.equal(button.replace(/<[^>]+>/g, ''), lang.toUpperCase(), path);
      // Label in name (WCAG 2.5.3): the accessible name starts with the visible code.
      assert.ok(LANGUAGE_BUTTON[lang].startsWith(`${lang.toUpperCase()} – `), path);
      // Globe (16 px) and chevron, both hidden from screen readers.
      assert.match(button, /<svg class="lang-globe" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"[^>]* aria-hidden="true" focusable="false">/, path);
      assert.match(button, /<svg class="lang-chevron"[^>]* aria-hidden="true" focusable="false">/, path);
      // The popover it points at exists, once.
      assert.equal(source.match(/ id="lang-menu"/g)?.length, 1, path);
      const menu = source.match(/<div class="lang-menu" id="lang-menu" popover>\n<nav aria-label="([^"]+)">\n<ul role="list">\n([\s\S]*?)\n<\/ul>\n<\/nav>\n<\/div>/);
      assert.ok(menu, path);
      assert.equal(menu[1], CHOOSE_LANGUAGE[lang], path);
      const links = [...menu[2].matchAll(/<li><a href="([^"]*)" lang="([a-z]+)" hreflang="([a-z]+)"( aria-current="(page|true)")?>(<svg class="lang-check"[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg>)?([^<]+)<\/a><\/li>/g)];
      assert.equal(links.length, 3, path);
      assert.deepEqual(links.map(([, , l]) => l), LANGS, path);
      assert.deepEqual(links.map(([, , l, h]) => h), LANGS, path);
      assert.deepEqual(links.map(([, , , , , , , name]) => name), LANGS.map((l) => NATIVE[l]), path);
      const current = links.filter(([, , , , mark]) => mark);
      assert.equal(current.length, 1, path);
      assert.equal(current[0][2], lang, path);
      assert.ok(current[0][6], `${path}: check mark on the current language`);
      assert.equal(links.filter(([, , , , , , check]) => check).length, 1, path);
      // Targets: the same page in each language; pages without counterparts lead to the homes.
      const fallback = ['impressum/index.html', '404.html'].includes(path);
      assert.equal(current[0][5], fallback ? 'true' : 'page', path);
      const route = fallback ? '' : path.replace(/^(tr|de)\//, '').replace(/index\.html$/, '');
      const root = path === '404.html' ? '/' : '../'.repeat(path.split('/').length - 1) || './';
      assert.deepEqual(links.map(([, href]) => href), LANGS.map((l) => `${root}${routeFor(l, route)}`), path);
      // No script anywhere.
      assert.doesNotMatch(source, /<script\b/i, path);
      // Not in the footer.
      assert.doesNotMatch(source.split('<footer')[1], /lang-picker|lang-menu|hreflang/, path);
    }
  });

  it('is styled from the qts tokens: a quiet 44 px pill, a card popover hidden only via :popover-open', () => {
    const css = text(site.get('qts.css'));
    const rule = css.match(/\n\.lang-button \{[^}]*\}/)[0];
    for (const declaration of ['min-width: var(--target);', 'min-height: var(--target);', 'border: 1px solid var(--line);', 'border-radius: var(--radius-pill);', 'background: transparent;', 'color: var(--text);']) {
      assert.ok(rule.includes(declaration), declaration);
    }
    assert.match(css, /\n\.lang-button:hover,\n\.lang-button:focus-visible \{[^}]*background: var\(--app-tint\);/);
    assert.match(css, /\n\.lang-picker \{[^}]*margin-inline-start: auto;/);
    assert.match(css, /\n\.header-row \{[^}]*flex-wrap: nowrap;/);
    // The only rule that hides the closed popover: dropped by browsers without the API.
    assert.match(css, /\n\[popover\]:not\(:popover-open\) \{\s*display: none;\s*\}/);
    const card = css.match(/@supports selector\(:popover-open\) \{\s*\.lang-menu \{[^}]*\}/)[0];
    for (const declaration of ['position: absolute;', 'min-width: 10.5rem;', 'background: var(--surface);', 'border-radius: var(--radius-md);', 'box-shadow: var(--shadow-pop);', 'top: calc(var(--s4) + var(--target) + var(--s2));', 'right: max(var(--gutter), calc((100% - var(--frame)) / 2 + var(--gutter)));']) {
      assert.ok(card.includes(declaration), declaration);
    }
    // The fade only without reduced motion.
    assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.lang-menu:popover-open \{\s*animation: lang-menu-in/);
  });
});

/* ---------- In Chrome: header row, menu, showcase shadows ---------- */

describe('in Chrome (DevTools Protocol)', () => {
  const chrome = chromePath();
  let session = null;
  let server = null;
  const start = async () => {
    server ??= await serveSite(site);
    session ??= await openChrome(chrome);
    return session.page;
  };
  const stop = async () => {
    if (session) await session.close();
    if (server) await server.close();
  };

  it('keeps the language button on the logo row, right on the gutter; it opens the menu inside the viewport, Esc closes it', { timeout: 300000 }, async (t) => {
    if (chrome === null) {
      t.skip('Chrome not found (set CHROME_PATH to measure)');
      return;
    }
    const page = await start();
    const problems = [];
    for (const path of ['', 'tr/', 'de/', 'breastfeed-button/', 'de/breastfeed-button/terms/', 'impressum/', 'missing-page/']) {
      for (const width of [320, 375, 768, 1280]) {
        const where = `/${path} @${width}`;
        await page.viewport(width, 800, { touch: width < 768 });
        await page.open(`${server.origin}/${path}`);
        const m = await page.evaluate(`(() => {
          const box = (el) => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom }; };
          const row = document.querySelector('.header-row'), name = document.querySelector('.site-name'), button = document.querySelector('.lang-button');
          const gutter = parseFloat(getComputedStyle(row).paddingRight);
          return { row: box(row), name: box(name), button: box(button), gutter, nameClipped: name.scrollWidth > name.clientWidth + 0.5,
            overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, client: document.documentElement.clientWidth };
        })()`);
        const centre = (b) => (b.top + b.bottom) / 2;
        if (Math.abs(m.button.right - (m.row.right - m.gutter)) > 1) problems.push(`${where}: button right ${m.button.right}, gutter edge ${m.row.right - m.gutter}`);
        if (Math.abs(centre(m.button) - centre(m.name)) > 2) problems.push(`${where}: centres ${centre(m.button)} / ${centre(m.name)}`);
        if (m.button.bottom - m.button.top < 44 || m.button.right - m.button.left < 44) problems.push(`${where}: target too small`);
        if (m.name.right > m.button.left) problems.push(`${where}: name runs under the button`);
        if (m.nameClipped) problems.push(`${where}: name clipped`);
        if (m.overflow > 0) problems.push(`${where}: ${m.overflow} px overflow`);
        // A real click opens the menu; it fits in the viewport, under the button, right edges aligned.
        await page.click((m.button.left + m.button.right) / 2, centre(m.button));
        await page.sleep(200);
        const menu = await page.evaluate(`(() => { const el = document.getElementById('lang-menu'); const b = el.getBoundingClientRect();
          return { open: el.matches(':popover-open'), left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, expanded: document.querySelector('.lang-button').matches(':popover-open') ? 'self' : null }; })()`);
        if (!menu.open) problems.push(`${where}: menu did not open`);
        if (menu.left < 0 || menu.right > m.client || menu.bottom > 800) problems.push(`${where}: menu outside the viewport`);
        if (Math.abs(menu.right - m.button.right) > 1) problems.push(`${where}: menu right ${menu.right}, button right ${m.button.right}`);
        if (Math.abs(menu.top - m.button.bottom - 8) > 1) problems.push(`${where}: menu top ${menu.top}, button bottom ${m.button.bottom}`);
        if (menu.width < 168) problems.push(`${where}: menu ${menu.width} px wide`);
        await page.key('Escape');
        await page.sleep(100);
        if (await page.evaluate(`document.getElementById('lang-menu').matches(':popover-open')`)) problems.push(`${where}: Esc did not close the menu`);
      }
    }
    assert.deepEqual(problems, []);
  });

  it('gives the three showcase screens one shadow and one radius on phones (no hover), uncut by any ancestor', { timeout: 300000 }, async (t) => {
    if (chrome === null) {
      t.skip('Chrome not found (set CHROME_PATH to measure)');
      await stop();
      return;
    }
    const page = await start();
    const problems = [];
    try {
      for (const path of ['breastfeed-button/', 'tr/breastfeed-button/', '']) {
        for (const dark of [false, true]) {
          for (const width of [320, 360, 375, 390, 414, 430, 768]) {
            const where = `/${path} ${dark ? 'dark' : 'light'} @${width}`;
            await page.viewport(width, 900, { touch: true, dark });
            await page.open(`${server.origin}/${path}`);
            const lists = await page.evaluate(`(async () => {
              const result = [];
              for (const list of document.querySelectorAll('.showcase')) {
                const images = [...list.querySelectorAll('img')];
                await Promise.all(images.map((img) => { img.loading = 'eager'; return img.decode().catch(() => null); }));
                result.push(images.map((img) => {
                  const style = getComputedStyle(img);
                  const clippers = [];
                  for (let node = img.parentElement; node && node !== document.documentElement; node = node.parentElement) {
                    const s = getComputedStyle(node);
                    if (s.overflow !== 'visible' || s.clipPath !== 'none' || /paint|strict|content/.test(s.contain)) clippers.push(node.tagName + '.' + node.className);
                    if (node.matches('.showcase > li, .showcase figure') && (s.transform !== 'none' || s.opacity !== '1' || s.filter !== 'none')) clippers.push('own layer: ' + node.tagName);
                  }
                  const b = img.getBoundingClientRect();
                  return { shadow: style.boxShadow, radius: style.borderRadius, clippers, box: [b.left, b.top + scrollY, b.width, b.height] };
                }));
              }
              return { hover: matchMedia('(hover: hover)').matches, result };
            })()`);
            if (lists.hover) problems.push(`${where}: touch emulation reports hover`);
            for (const images of lists.result) {
              if (new Set(images.map((i) => i.shadow)).size !== 1) problems.push(`${where}: shadows differ`);
              if (new Set(images.map((i) => i.radius)).size !== 1) problems.push(`${where}: radii differ`);
              for (const image of images) if (image.clippers.length) problems.push(`${where}: ${image.clippers.join(', ')}`);
              if (dark) continue;
              // Pixels: under the middle of each screen the shadow is there and fades out smoothly.
              for (const [index, [x, y, w, h]] of images.map((i) => i.box).entries()) {
                const png = decodePng(await page.screenshot({ x: Math.round(x), y: Math.round(y + h), width: Math.round(w), height: 12 }));
                const level = (dy) => { const [r, g, bl] = png.pixel(Math.floor(png.width / 2), dy); return (r + g + bl) / 3; };
                const levels = [1, 3, 5, 7, 9, 11].map(level);
                const fades = levels.every((value, i) => i === 0 || value >= levels[i - 1] - 1);
                if (!fades || levels[5] - levels[0] < 8) problems.push(`${where}: shadow under screen ${index + 1}: ${levels.map(Math.round).join(' ')}`);
              }
            }
          }
        }
      }
    } finally {
      await stop();
    }
    assert.deepEqual(problems, []);
  });
});
