# Adopting qts-design 1.0.0 in onandoff-site

What the On & Off site copies from this folder, and the values it passes. The full reference is
`design/DESIGN.md` in the studio repository. Copy files unchanged; when the system changes, copy the
new version from here again.

## 1. Copy

| From `design/export/` | To the On & Off site (served) |
| --- | --- |
| `qts.css` | `/qts.css` (site root) |
| `fonts/figtree/*` (incl. `OFL.txt`) | `/fonts/figtree/` — `qts.css` loads them by this relative path |
| `themes/onandoff.css` | `/themes/onandoff.css` |
| `img/social/*.svg` | inline the path of each into the footer (see 3); `README.md` stays with them (Simple Icons 16.41.0, CC0) |
| `img/brand/qts-mark.svg` | `/img/brand/qts-mark.svg` (header and footer mark of the studio) |
| `partials/header.html`, `partials/footer.html` | the site's templates |

`partials/app-nav.html` is only for a site that hosts several apps' pages: On & Off does not need it.
The other brand images (favicons, `og-image.png`, `qts-icon-512.png`) are the studio's own and
are not used for On & Off's pages.

## 2. Load on every page

```html
<meta name="color-scheme" content="light dark">
<link rel="stylesheet" href="/qts.css">
<link rel="stylesheet" href="/themes/onandoff.css">
```

The accent: graphite **#2F3A48** in light mode and **#C9D3DE** in dark mode
(`--app-accent-ink` #FFFFFF / #101A29, `--app-tint` #E3E1DE / #353F4D). These pass WCAG AA with
the system's colours; if you change one, re-check: accent on #FBF8F3 and #FFFFFF (dark: on #101A29
and #172334) 4.5:1, ink on accent 4.5:1, text and muted on the tint 4.5:1.

## 3. Partial values

Languages: **EN and TR only** (no DE). English at `/`, Turkish at `/tr/`.

**Header** — `{{uiLang}}` the page language (`en` or `tr`); `{{home}}` and `{{siteName}}`: link back
to the studio home, **`https://aykutacarer.github.io/`** (Turkish pages: `https://aykutacarer.github.io/tr/`),
with the name **Quiet Tap Studio**; `{{root}}` the path to the site root (`/`); `{{languageSwitch}}`:

```html
<nav class="lang-switch" aria-label="Language"><ul><li><a href="/" lang="en" aria-current="page">EN<span class="sr-only"> (English)</span></a></li><li><a href="/tr/" lang="tr" hreflang="tr">TR<span class="sr-only"> (Türkçe)</span></a></li></ul></nav>
```

(Turkish pages: `aria-label="Dil"`, `aria-current` on TR, `hreflang="en"` on EN.)

**Footer** — values per language:

| Placeholder | EN | TR |
| --- | --- | --- |
| `{{siteName}}`, `{{home}}` | Quiet Tap Studio, `https://aykutacarer.github.io/` | Quiet Tap Studio, `https://aykutacarer.github.io/tr/` |
| `{{footerTagline}}` | Small, calm apps. | Küçük, sakin uygulamalar. |
| `{{runBy}}` | Quiet Tap Studio is run by `<owner>`. | Quiet Tap Studio, `<owner>` tarafından yürütülür. |
| `{{appsLabel}}` | Apps | Uygulamalar |
| `{{footerApps}}` | `<li><a href="/">On &amp; Off</a></li>` + `<li><a href="https://aykutacarer.github.io/breastfeed-button/">Breastfeed Button</a></li>` | `/tr/`, and `https://aykutacarer.github.io/tr/breastfeed-button/` "Emzirme Butonu" |
| `{{studioLabel}}` | Studio | Stüdyo |
| `{{contactLabel}}`, `{{contact}}` | Contact, the studio's address as on the studio site | İletişim, the same |
| `{{impressumHref}}`, `{{impressumLabel}}` | `https://aykutacarer.github.io/impressum/`, Impressum | the same URL, Künye (Impressum) |
| `{{websitePrivacyHref}}`, `{{websitePrivacyLabel}}` | On & Off's own website privacy page, Website privacy | its Turkish page, Web sitesi gizliliği |
| `{{followLabel}}` | Follow | Takip et |
| `{{footerSocial}}` | four items, see below | the same, Turkish names |
| `{{year}}`, `{{owner}}` | the year, the owner as on the studio site | |
| `{{footerLanguages}}` | the language links as a list: `<ul class="footer-langs" aria-label="Language">…</ul>` (the same `li` as in the header) | `aria-label="Dil"` |
| `{{storeLegal}}` | `<p class="store-legal">…</p>` with the Apple and Google trademark notices, only on pages that show the badges | Turkish notices |
| `{{uiLang}}`, `{{root}}` | `en`, `/` | `tr`, `/` |

Each `{{footerSocial}}` item (exact URLs; one per platform, in this order: Instagram, TikTok, X, Facebook):

```html
<li><a class="social-link" href="https://www.instagram.com/quiettapstudio/" rel="me noopener" aria-label="Quiet Tap Studio on Instagram"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true" focusable="false"><path d="…path of img/social/instagram.svg…"/></svg><span class="social-name">Instagram</span></a></li>
```

- URLs: `https://www.instagram.com/quiettapstudio/`, `https://www.tiktok.com/@quiet.tap.studio`,
  `https://x.com/quiettapstudio`, `https://www.facebook.com/profile.php?id=61597666083852`
  (`&` as `&amp;` in HTML).
- `aria-label` EN: "Quiet Tap Studio on Instagram / TikTok / X / Facebook";
  TR: "Instagram'da / TikTok'ta / X'te / Facebook'ta Quiet Tap Studio" (`'` as `&#39;`).
- Copy the `path` data exactly; never redraw or recolour a glyph (it takes `currentColor`).

## 4. Components to use

App pages there use the same markup as Breastfeed Button's here: `section.stage.stage-hero` with
`.stage-text` (icon, `h1.stage-title`, `.stage-tagline`, `.stage-summary`, store badges) and
`.stage-screen`; `ul.feature-list`; `ul.shot-strip` (`tabindex="0"`, `aria-labelledby`); `.callout`;
`.notice`; legal pages with `.legal-head`, `nav.toc`, `article.legal`; support with `section.faq` >
`.faq-item`. Store badges stay official and unmodified, with their clear space.
