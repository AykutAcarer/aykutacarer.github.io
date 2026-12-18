// Quiet Tap Studio: brand header and footer, home page, share meta, robots and sitemap, the URLs
// that must never break, and the contrast of the shell colours.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { LANGS, loadConfig, renderSite, sitePages, validateConfig } from '../build.mjs';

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
const homePath = (lang) => `${routeFor(lang, '')}index.html`;
const SITE_URL = 'https://aykutacarer.github.io';

const SOCIAL = [
  ['Instagram', 'https://www.instagram.com/quiettapstudio/'],
  ['TikTok', 'https://www.tiktok.com/@quiet.tap.studio'],
  ['X', 'https://x.com/quiettapstudio'],
  ['Facebook', 'https://www.facebook.com/profile.php?id=61597666083852'],
];
const socialLink = ([name, url]) => `<a href="${url.replaceAll('&', '&amp;')}" rel="me noopener">${name}</a>`;

/** The language of a page's header and footer: German pages have German ones, except the Impressum. */
const uiLangOf = (path, source) =>
  path === 'impressum/index.html' || path === '404.html' ? 'en' : source.match(/<html lang="(\w+)">/)[1];

describe('brand config', () => {
  it('names the studio, its address and its profiles', () => {
    assert.equal(config.siteName, 'Quiet Tap Studio');
    assert.equal(config.siteUrl, SITE_URL);
    assert.deepEqual(config.tagline, { en: 'Small, calm apps.', tr: 'Küçük, sakin uygulamalar.', de: 'Kleine, ruhige Apps.' });
    assert.deepEqual(config.social.map(({ name, url }) => [name, url]), SOCIAL);
    assert.deepEqual(config.apps.map((app) => app.slug), ['onandoff', 'breastfeed-button']);
  });

  it('rejects a siteUrl with a path or trailing slash, a social link without https and a missing href language', () => {
    assert.equal(validateConfig({ ...config, siteUrl: `${SITE_URL}/` }).length, 1);
    assert.equal(validateConfig({ ...config, siteUrl: 'http://example.com' }).length, 1);
    assert.equal(validateConfig({ ...config, social: [{ name: 'X', url: 'http://x.com/a' }] }).length, 1);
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
  const ONANDOFF_SITE = { en: 'https://aykutacarer.github.io/onandoff-site/', tr: 'https://aykutacarer.github.io/onandoff-site/tr/', de: 'https://aykutacarer.github.io/onandoff-site/' };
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
        studio.indexOf(`<span class="footer-contact-label">${t.contact}</span> <a href="mailto:${config.contactEmail}">${config.contactEmail}</a>`),
        studio.search(new RegExp(`<a href="[^"]*impressum/">${t.impressum}</a>`)),
        studio.search(new RegExp(`<a href="[^"]*${lang === 'en' ? '' : `${lang}/`}privacy/">${t.privacy}</a>`)),
      ];
      assert.ok(studioOrder.every((index) => index >= 0), `${path}: ${studioOrder}`);
      assert.deepEqual([...studioOrder].sort((a, b) => a - b), studioOrder, path);

      // Follow: the four profiles, exact URLs, rel="me noopener".
      const follow = column(footer, 'follow');
      assert.ok(follow.startsWith(` aria-label="${t.follow}">\n<h2>${t.follow}</h2>`), path);
      assert.ok(follow.includes(SOCIAL.map((link) => `<li>${socialLink(link)}</li>`).join('\n')), path);
    }
  });

  it('ends every footer with a bottom bar: the © line and the language links, then the store notices', () => {
    for (const [path, source] of pages) {
      const lang = source.match(/<html lang="(\w+)">/)[1];
      const footer = footerOf(source);
      const bar = footer.split('<div class="footer-bar">')[1]?.split('</div>')[0];
      assert.ok(bar, path);
      assert.ok(bar.startsWith(`\n<p class="copyright">© 2026 ${config.owner} · Quiet Tap Studio</p>`), path);
      const hasSwitch = source.includes('<nav class="lang-switch"');
      assert.equal(hasSwitch, !['impressum/index.html', '404.html'].includes(path), path);
      if (hasSwitch) {
        // The same three links as in the header, as a list (the header keeps the one "Language" landmark).
        const list = bar.match(/<ul class="footer-langs" aria-label="(Language|Dil|Sprache)">([\s\S]*?)<\/ul>/);
        assert.ok(list, path);
        assert.deepEqual([...list[2].matchAll(/ lang="(\w+)"/g)].map(([, code]) => code), LANGS, path);
        assert.ok(list[2].includes(`lang="${lang}" aria-current="page"`), path);
        assert.equal(source.match(/<nav class="lang-switch"/g).length, 1, path);
      } else {
        assert.doesNotMatch(bar, /footer-langs/, path);
      }
      const notice = footer.indexOf('<p class="store-legal">');
      if (notice >= 0) assert.ok(notice > footer.indexOf('<div class="footer-bar">'), path);
    }
  });

  it('keeps the content of the Breastfeed Button pages byte-identical: only the header and footer changed', () => {
    const hashes = JSON.parse(readFileSync(join(ROOT, 'test', 'breastfeed-content.sha256.json'), 'utf8'));
    const appPages = pages.filter(([path]) => /(^|\/)breastfeed-button\//.test(path)).map(([path]) => path).sort();
    assert.deepEqual(appPages, Object.keys(hashes).sort());
    for (const path of appPages) {
      const source = html(path);
      // Line endings normalised: a checkout with core.autocrlf turns the templates into CRLF.
      const body = source.slice(source.indexOf('</header>') + '</header>'.length, source.indexOf('<footer')).replaceAll('\r\n', '\n');
      assert.equal(createHash('sha256').update(body).digest('hex'), hashes[path], path);
    }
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
    const css = text(site.get('styles.css'));
    assert.match(css, /:root \{[^}]*--font: "Figtree", var\(--font-ui\);/);
    for (const weight of ['400Regular', '600SemiBold', '700Bold']) {
      assert.match(css, new RegExp(`src: url\\("fonts/figtree/Figtree_${weight}\\.ttf"\\)[^}]*font-display: swap;`));
    }
    for (const [path, source] of pages) {
      const preloads = [...source.matchAll(/<link rel="preload" href="([^"]*)" as="font" type="font\/ttf" crossorigin>/g)].map(([, href]) => href.replace(/^.*?fonts\//, 'fonts/'));
      const expected = path.includes('breastfeed-button/') ? [] : ['fonts/figtree/Figtree_400Regular.ttf', 'fonts/figtree/Figtree_700Bold.ttf'];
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
      description: 'Quiet Tap Studio makes small, calm apps for everyday life: On &amp; Off and Breastfeed Button.',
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
      description: 'Quiet Tap Studio gündelik hayat için küçük, sakin uygulamalar yapar: On &amp; Off ve Emzirme Butonu.',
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
      description: 'Quiet Tap Studio macht kleine, ruhige Apps für den Alltag: On &amp; Off und Stillknopf.',
    },
  };

  for (const lang of LANGS) {
    it(`(${lang}) has the hero, "Apps", "How we build" and "Follow" in this order with the agreed texts`, () => {
      const source = html(homePath(lang));
      const t = TEXTS[lang];
      assert.ok(source.includes(`<h1 id="home-title">${config.tagline[lang]}</h1>\n<p class="home-intro">${t.intro}</p>`), 'hero');
      assert.match(source, /<svg class="home-rings"[^>]* aria-hidden="true" focusable="false">/);
      assert.doesNotMatch(source.split('<svg class="home-rings"')[1].split('</svg>')[0], /<animate|<set\b/);
      const headings = ['apps-heading', 'build-heading', 'follow-heading'].map((id) => source.match(new RegExp(`<h2 id="${id}">([^<]*)</h2>`))?.[1]);
      assert.deepEqual(headings, t.sections);
      const positions = ['class="home-hero"', 'class="home-section home-apps"', 'class="home-section home-build"', 'class="home-section home-follow"'].map((marker) => source.indexOf(marker));
      assert.deepEqual([...positions].sort((a, b) => a - b), positions);
      assert.ok(positions[0] >= 0);
      const items = [...source.matchAll(/<li><h3>([^<]*)<\/h3><p>([^<]*)<\/p><\/li>/g)].map(([, title, body]) => [title, body]);
      assert.deepEqual(items, t.build);
      assert.ok(source.includes(`<meta name="description" content="${t.description}">`));
    });

    it(`(${lang}) shows one stage per app, in config order, with a "Learn more" button in the language`, () => {
      const source = html(homePath(lang));
      const stages = [...source.matchAll(/<article class="app-stage" data-app="([^"]+)" aria-labelledby="app-\1">([\s\S]*?)<\/article>/g)];
      assert.deepEqual(stages.map(([, slug]) => slug), ['onandoff', 'breastfeed-button']);
      const [onandoff, breastfeed] = stages.map(([, , body]) => body);
      assert.ok(onandoff.includes(`<p class="stage-summary">${TEXTS[lang].onandoff}</p>`));
      assert.match(onandoff, /<img class="app-icon" src="[^"]*img\/apps\/onandoff\.png" width="96" height="96" loading="lazy" decoding="async" alt="">/);
      const internal = lang === 'en' ? './breastfeed-button/' : `../${lang}/breastfeed-button/`;
      assert.ok(breastfeed.includes(`<p class="stage-more"><a class="button" href="${internal}">${TEXTS[lang].more}<span class="sr-only">: `), internal);
      // Three screens each, in a list named after the app.
      for (const [body, name] of [[onandoff, 'On &amp; Off'], [breastfeed, BREASTFEED[lang]]]) {
        assert.ok(body.includes(`<ul class="stage-shots" role="list" aria-label="${SCREENS_LABEL[lang](name)}">`), name);
        assert.equal(body.split('class="stage-shots"')[1].match(/<img /g).length, 3, name);
      }
    });

    it(`(${lang}) shows the On & Off v1.1 screens (${lang === 'tr' ? 'Turkish' : 'English, the app has no German'}) and the Breastfeed Button screens of the language`, () => {
      const source = html(homePath(lang));
      const srcs = [...source.matchAll(/<img[^>]* src="([^"]*img\/(onandoff|breastfeed-button)\/[^"]*)"/g)].map(([, src]) => src.replace(/^.*?img\//, 'img/'));
      const onandoff = lang === 'tr' ? 'tr' : 'en';
      assert.deepEqual(srcs, [
        `img/onandoff/${onandoff}/01-month.png`, `img/breastfeed-button/${lang}/01-home.png`,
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
      const stageAlts = [...source.matchAll(/<ul class="stage-shots"[\s\S]*?<\/ul>/g)].flatMap(([list]) => [...list.matchAll(/ alt="([^"]*)"/g)].map(([, alt]) => alt));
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

    it(`(${lang}) has a "Follow" section with the four profiles, larger than in the footer`, () => {
      const section = html(homePath(lang)).split('class="home-section home-follow"')[1].split('</section>')[0];
      assert.ok(section.includes(`<ul class="social-list" role="list">${SOCIAL.map((link) => `<li>${socialLink(link)}</li>`).join('')}</ul>`));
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
      assert.equal(image, path.includes('breastfeed-button/') ? undefined : `${SITE_URL}/img/brand/og-image.png`, path);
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
      const rest = source.replaceAll('https://aykutacarer.github.io/onandoff-site/', '');
      assert.doesNotMatch(rest, /aykutacarer\.github\.io/, path);
      assert.match(source, /https:\/\/example\.org\//, path);
    }
  });
});

describe('URLs that must never break', () => {
  // Every output path and every id on every page of the site before the brand change (step 0).
  const baseline = JSON.parse(readFileSync(join(ROOT, 'test', 'baseline.json'), 'utf8'));

  it('still builds every path of the baseline', () => {
    assert.deepEqual(baseline.paths.filter((path) => !site.has(path)), []);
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
  const css = text(site.get('styles.css'));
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
  });

  for (const [scheme, colours] of [['light', light], ['dark', dark]]) {
    it(`keep the footer and the navy band at WCAG AA in ${scheme} mode (text, links, headings 4.5:1; focus 3:1)`, () => {
      const failures = [];
      for (const [foreground, minimum] of [['band-text', 4.5], ['band-muted', 4.5], ['band-accent', 4.5]]) {
        const ratio = contrast(colours[foreground], colours.band);
        if (ratio < minimum) failures.push(`${foreground} on band: ${ratio.toFixed(2)}`);
      }
      // Text on the app stages, the "Learn more" button and the social tiles.
      for (const [foreground, background] of [['text', 'tint-onandoff'], ['text', 'tint-breastfeed-button'], ['button-text', 'button']]) {
        const ratio = contrast(colours[foreground], colours[background]);
        if (ratio < 4.5) failures.push(`${foreground} on ${background}: ${ratio.toFixed(2)}`);
      }
      assert.deepEqual(failures, []);
      assert.match(css, /\.site-footer \{[^}]*background: var\(--band\);[^}]*color: var\(--band-muted\);/);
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
    const hues = [...css.matchAll(/#([0-9A-Fa-f]{6})\b/g)].map(([hex]) => {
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
