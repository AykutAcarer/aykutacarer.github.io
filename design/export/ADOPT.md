# Adopting qts-design 1.6.1 in onandoff-site

1.6.1 changes only `qts.css` (the footer on its own surface, always 96 px below the last section):
nothing to change in markup; copy `qts.css` 1.6.1 again.

What the On & Off site copies from this folder, and the values it passes. The full reference is
`design/DESIGN.md` in the studio repository. Copy files unchanged; when the system changes, copy the
new version from here again.

## 1. Copy

| From `design/export/` | To the On & Off site (served) |
| --- | --- |
| `qts.css` | `/qts.css` (site root) |
| `fonts/figtree/*` (incl. `OFL.txt`) | `/fonts/figtree/` — `qts.css` loads them by this relative path |
| `img/social/*.svg` | inline the path of each into the footer (see 3); `README.md` stays with them (Simple Icons 16.41.0, CC0) |
| `img/brand/qts-mark.svg` | `/img/brand/qts-mark.svg` (header and footer mark of the studio) |
| `partials/header.html`, `partials/footer.html` | the site's templates |

`partials/app-nav.html` is the sub-navigation of an app's sub-pages (privacy, terms, support):
Overview · Privacy · Terms · Support as compact pills, no app name or icon. Use it there if the
site wants it; never on the landing page.
The other brand images (favicons, `og-image.png`, `qts-icon-512.png`) are the studio's own and
are not used for On & Off's pages.

## 2. Load on every page

```html
<meta name="color-scheme" content="light dark">
<link rel="stylesheet" href="/qts.css">
…
<body data-app="onandoff">
```

On & Off's accent set is part of `qts.css` (`[data-app="onandoff"]`), the same set its stage uses on
the studio home, so the two always match; `data-app="onandoff"` on `<body>` turns it on. No theme
file. Values: accent graphite **#2F3A48** in light mode and **#C9D3DE** in dark mode
(`--app-accent-ink` #FFFFFF / #101A29); tint teal **#E3F2EE** in light mode; in dark mode panels sit
on the shell surface #172334 with a teal **#5FB3A3** top edge on stages (`--app-edge`). The studio's
tests check every pair at WCAG AA; change these values only in the studio repository.

## 3. Partial values

Languages: **EN and TR only** (no DE). English at `/`, Turkish at `/tr/`.

**Header** — `{{uiLang}}` the page language (`en` or `tr`); `{{home}}` and `{{siteName}}`: link back
to the studio home, **`https://aykutacarer.github.io/`** (Turkish pages: `https://aykutacarer.github.io/tr/`),
with the name **Quiet Tap Studio**; `{{root}}` the path to the site root (`/`); `{{languageMenu}}`
(1.6.0 replaces `{{languageSwitch}}` and the inline `nav.lang-switch`, whose CSS is gone from
`qts.css`): the language button and its popover, the last item of the logo row:

```html
<div class="lang-picker">
<button class="lang-button" type="button" popovertarget="lang-menu" aria-label="EN – Language: English"><svg class="lang-globe" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.5 2.6 3.75 5.6 3.75 9S14.5 18.4 12 21c-2.5-2.6-3.75-5.6-3.75-9S9.5 5.6 12 3z"/></svg><span class="lang-code">EN</span><svg class="lang-chevron" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"/></svg></button>
<div class="lang-menu" id="lang-menu" popover>
<nav aria-label="Choose language">
<ul role="list">
<li><a href="/" lang="en" hreflang="en" aria-current="page"><svg class="lang-check" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>English</a></li>
<li><a href="/tr/" lang="tr" hreflang="tr">Türkçe</a></li>
</ul>
</nav>
</div>
</div>
```

Turkish pages: `aria-label="TR – Dil: Türkçe"` on the button with the code `TR` (the name starts
with the visible code: label in name, WCAG 2.5.3), `aria-label="Dil seçin"` on
the nav, `aria-current="page"` and the check mark on Türkçe instead of English. Each link leads to
the same page in that language; a page without a counterpart leads to the language's home page and
marks the current language `aria-current="true"`. No script: `qts.css` styles the button, places the
popover card (8 px under the row, right edges aligned; the header must stay at the top of the page and
not be sticky) and hides it while closed only through `[popover]:not(:popover-open)`, so browsers
without the popover API show the list as a row under the button.

**What the adopting site changes:** replace its header partial with `partials/header.html` of this
package (it has `{{languageMenu}}` where `{{languageSwitch}}` was); build the markup above instead
of the old `nav.lang-switch` (two languages, EN and TR); delete any styles of its own for
`.lang-switch`; keep the footer without a language switch.

**Footer** — values per language:

| Placeholder | EN | TR |
| --- | --- | --- |
| `{{siteName}}`, `{{home}}` | Quiet Tap Studio, `https://aykutacarer.github.io/` | Quiet Tap Studio, `https://aykutacarer.github.io/tr/` |
| `{{footerTagline}}` | Small, calm apps. | Küçük, sakin uygulamalar. |
| `{{runBy}}` | Quiet Tap Studio is run by `<owner>`. | Quiet Tap Studio, `<owner>` tarafından yürütülür. |
| `{{appsLabel}}` | Apps | Uygulamalar |
| `{{footerApps}}` | `<li><a href="/">On &amp; Off</a></li>` + `<li><a href="https://aykutacarer.github.io/breastfeed-button/">Breastfeed Button</a></li>` | `/tr/`, and `https://aykutacarer.github.io/tr/breastfeed-button/` "Emzirme Butonu" |
| `{{studioLabel}}` | Studio | Stüdyo |
| `{{contactLabel}}`, `{{contact}}` | Contact (the visible link text; never the address), the studio's address as the `mailto:` target | İletişim, the same |
| `{{impressumHref}}`, `{{impressumLabel}}` | `https://aykutacarer.github.io/impressum/`, Impressum | the same URL, Künye (Impressum) |
| `{{websitePrivacyHref}}`, `{{websitePrivacyLabel}}` | On & Off's own website privacy page, Website privacy | its Turkish page, Web sitesi gizliliği |
| `{{followLabel}}` | Follow | Takip et |
| `{{footerSocial}}` | four icon links, see below | the same, Turkish accessible names |
| `{{year}}`, `{{owner}}` | the year, the owner as on the studio site | |
| `{{uiLang}}`, `{{root}}` | `en`, `/` | `tr`, `/` |

Each `{{footerSocial}}` item (exact URLs; one per platform, in this order: Instagram, TikTok, X, Facebook):

```html
<li><a class="social-link" href="https://www.instagram.com/quiettapstudio/" rel="me noopener" aria-label="Quiet Tap Studio on Instagram"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true" focusable="false"><path d="…path of img/social/instagram.svg…"/></svg></a></li>
```

- URLs: `https://www.instagram.com/quiettapstudio/`, `https://www.tiktok.com/@quiet.tap.studio`,
  `https://x.com/quiettapstudio`, `https://www.facebook.com/profile.php?id=61597666083852`
  (`&` as `&amp;` in HTML).
- `aria-label` EN: "Quiet Tap Studio on Instagram / TikTok / X / Facebook";
  TR: "Instagram'da / TikTok'ta / X'te / Facebook'ta Quiet Tap Studio" (`'` as `&#39;`).
- Icons only: no visible platform name. Copy the `path` data exactly; never redraw or recolour a
  glyph (it takes `currentColor`).

After the footer, on every page, the floating "Back to top" button (`#top` is the header's id):

```html
<a class="to-top" href="#top" lang="en" aria-label="Back to top"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg></a>
```

(Turkish pages: `lang="tr" aria-label="Başa dön"`.) No visible text; `qts.css` places, styles and
reveals it. Footer links have no underline at rest (`qts.css`); do not add underlines there.

**Trademark lines** — not in the footer. Put them once on the site's legal page (where its legal
notices are, e.g. its Impressum or legal notice), under a heading "Trademarks", exactly:

> Apple and the Apple logo are trademarks of Apple Inc., registered in the U.S. and other countries and regions. App Store is a service mark of Apple Inc. Google Play and the Google Play logo are trademarks of Google LLC.

## 4. Components to use

**Showcase** — replaces the scrolling screenshot strip; nothing on the site scrolls sideways.
Exactly three screens; the first is the main one. `qts.css` does all of the layout:

- At rest the three are equal, upright and top-aligned, with a gap of clamp(16px, 3vw, 32px); they
  never touch. From 480 px they stand in one row with the main one in the middle (at most 240 px
  wide each on a landing page, 200 px on a home stage); below 480 px the main one is large and
  centred, the other two side by side under it.
- Hover lift, only with a mouse or trackpad (`@media (hover: hover) and (pointer: fine)`) from
  480 px: the screen under the pointer grows to `scale(1.1)` and comes forward with a deeper shadow;
  the other two step back to 96 % and 60 % opacity (`:has()`; browsers without it grow only the
  hovered screen). 220 ms ease-out; with `prefers-reduced-motion: reduce` the change is instant.
- On touch screens there is no hover effect: the layout at rest only. No script; do not make the
  figures links or focusable.

On the landing page each screen has a short caption:

```html
<ul class="showcase" role="list" aria-labelledby="screens-heading">
<li><figure><img src="/img/en/01-month.png" width="…" height="…" loading="lazy" decoding="async" alt="…"><figcaption>…</figcaption></figure></li>
<li><figure><img …><figcaption>…</figcaption></figure></li>
<li><figure><img …><figcaption>…</figcaption></figure></li>
</ul>
```

The same markup with no captions on the home stage (no captions on the home page), named by
`aria-label` instead of a heading. Keep `width`/`height` and real alt texts on every image.

**Landing page of the app** — in this order and nothing else: the hero stage, the feature list, the
showcase of three screens (see below) under the heading **"A look inside the app"** (TR **"Uygulamaya bir bakış"**;
`<h2 id="screens-heading" class="section-title">`), the notices, then the pill row. No
sub-navigation, no privacy callout and no bottom link list on the landing page. The pill row:

```html
<nav class="app-more" aria-label="More about On &amp; Off">
<ul class="pill-links" role="list">
<li><a class="pill" href="/privacy/">Privacy</a></li>
<li><a class="pill" href="/terms/">Terms</a></li>
<li><a class="pill" href="/support/">Support</a></li>
</ul>
</nav>
```

(Turkish: `aria-label="On &amp; Off hakkında"`, Gizlilik · Şartlar · Destek; the hrefs are the
site's own pages.) If an old link pointed at an id in a section you remove, put that id on the
section now in its place.


App pages there use the same markup as Breastfeed Button's here: `section.stage.stage-hero` with
`.stage-text` (icon, `h1.stage-title`, `.stage-tagline`, `.stage-summary`, store badges) and
`.stage-screen`; `ul.feature-list`; `ul.showcase`; `.notice`; legal pages with `.legal-head`, `nav.toc`, `article.legal`; support with `section.faq` >
`.faq-item`. Store badges stay official and unmodified, with their clear space; App Store first, then Google
Play. Set each badge image's height inline: the App Store SVG `style="height:48px"` (the base rule
`img { height: auto }` otherwise draws it at its own 40 px), and the Play PNG so its visible artwork
is 48 px too, from the PNG's measured transparent margin (EN file: 71.43 px high, TR/DE files:
62.5 px), as the studio's build does (`appStoreBadgeLayout`, `playBadgeLayout` in `build.mjs`);
Google's badge must never look smaller than Apple's.
