# qts-design 1.6.1 — the Quiet Tap Studio design system

One stylesheet (`src/design/qts.css`, served at `/qts.css`) and three partials
(`src/design/partials/`) give every page of the studio the same look: the studio home, its legal
pages and every app's pages. The studio's own pages add `styles.css` (the home page's hero and
sections). Every app's accent set is a `[data-app="<slug>"]` block in `qts.css`: an app page sets
`data-app` on `<body>`, a stage on the studio home sets it on the stage, so both use the same values.

This folder is not served. `design/export/` holds a copy for other sites (see `export/ADOPT.md`);
the build refreshes it from `src/`, and a test checks the two are identical.

The version is the first line of `qts.css` (`qts-design 1.6.1`), with a short changelog under it. Raise it when a token or a
component changes: the patch number for a fix, the minor for something new, the major when markup that
uses the system has to change.

## Tokens

All are custom properties on `:root`, with a dark set under `prefers-color-scheme: dark`.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--bg` | #FBF8F3 | #101A29 | page |
| `--surface` | #FFFFFF | #172334 | raised areas |
| `--text` | #1B2A44 | #EEF1F5 | text, headings |
| `--muted` | #4E586A | #AEB8C6 | secondary text |
| `--line` | #E4DDD2 | #26344A | hairlines |
| `--line-strong` | #7F8691 | #6B7686 | outlines (notice) |
| `--link`, `--focus` | #1B2A44 | #EEF1F5 | links, focus ring |
| `--teal` | #5FB3A3 | #5FB3A3 | decoration only (rings), never text on light |
| `--bg-hero` | #F7F3EC | #101A29 | the studio home's hero (cream) |
| `--bg-section` | #FFFFFF | #101A29 | the studio home's apps section |
| `--ring-opacity` | 0.3 | 0.22 | the hero's teal rings; text over them stays at AA |
| `--band` | #1B2A44 | #1B2A44 | callouts, navy band |
| `--footer-bg` | #101A29 | #02050A | the footer's own surface, never a section's colour (see Footer below) |
| `--band-text` / `--band-muted` / `--band-accent` | #F2EBE1 / #C7D0DC / #5FB3A3 | #F2EBE1 / #B9C4D2 / #5FB3A3 | on the band |
| `--app-accent` | #1B2A44 | #5FB3A3 | the app's colour: buttons, marks, sub-headings |
| `--app-accent-ink` | #FFFFFF | #0F1E2C | text on the accent |
| `--app-tint` | #DFEEE9 | #12303A | the app's panels: stage, contents, "In short", contact |
| `--app-edge` | transparent | transparent | the stage's 4 px top border (apps set it in dark mode) |

The `--app-*` row holds the studio's defaults (its own legal pages). Each app overrides them:

| App | Mode | Tint | Accent | Ink on accent | Edge | Also |
| --- | --- | --- | --- | --- | --- | --- |
| Breastfeed Button | light | #F7E6EC | #A8436A | #FFFFFF | none | page #FFFFFF, text #2B2124, muted #6E5F63, links #A8436A, lines #EAD9DF |
| Breastfeed Button | dark | #172334 (shell surface) | #E58AAE | #101A29 | #E58AAE | links #E58AAE |
| On & Off | light | #E3F2EE | #2F3A48 | #FFFFFF | none | |
| On & Off | dark | #172334 (shell surface) | #C9D3DE | #101A29 | #5FB3A3 | |

Type: Figtree 400, 600 and 700, self-hosted (`fonts/figtree/`, SIL OFL), with the system UI font as a
fallback. Sizes `--text-xs` 13 px to `--text-2xl` 32 px, `--text-display` (fluid, 40–64 px) for the
page title, `--text-section` (fluid, 28–40 px) for section titles. Body 17 px, line height 1.6.

Space: `--s1` … `--s9` (4, 8, 12, 16, 24, 32, 48, 64, 96 px). Radii: `--radius-sm` 8 px,
`--radius-md` 16 px, `--radius-lg` 24 px, `--radius-stage` (fluid, 28–44 px), `--radius-pill`,
`--radius-icon` 22.5 %. Shadows only under screenshots and icons (`--shadow-screen`, `--shadow-icon`).
Layout: `.frame` (76 rem wide, 20 px side padding, 32 px from 768 px), `--measure` 68 ch for reading,
`--target` 44 px.

No purple anywhere: every colour's hue stays outside 260–310°, checked by the tests.

## Components

| Component | Markup | Notes |
| --- | --- | --- |
| Header | `partials/header.html` | one row at every width from 320 px: the studio mark and name on the left, the language menu as the last item at the far right (`margin-inline-start: auto`), vertically centred on the name; the row never wraps and the name is never cut (below 400 px the gaps and the button tighten) |
| Language menu | `div.lang-picker` > `button.lang-button[type="button"][popovertarget="lang-menu"][aria-label]` (16 px globe, the code, a chevron; icons `aria-hidden`) + `div#lang-menu.lang-menu[popover]` > `nav[aria-label]` > `ul` > `li` > `a[lang][hreflang]` | the button is a quiet pill: 1 px `--line` border, no fill, `--app-tint` on hover and keyboard focus, the qts focus ring, at least 44 × 44 px. Visible text is the code (EN, TR, DE); the accessible name starts with that code, so voice users can say what they see (WCAG 2.5.3, label in name): "EN – Language: English", "TR – Dil: Türkçe", "DE – Sprache: Deutsch". The menu lists the languages by their own names (English, Türkçe, Deutsch), each to the same page in that language; the current one has `aria-current="page"` (`"true"` on a page without counterparts, whose links lead to the home pages), bold text and a check mark. The card: `--surface`, `--line` border, `--radius-md`, `--shadow-pop`, at least 168 px wide, 44 px items, 8 px under the row, its right edge on the button's. No script: the popover API opens it and closes it on Esc and outside clicks. The header scrolls with the page, so the card is `position: absolute` from the top of the document; the closed state is hidden only by `[popover]:not(:popover-open)`, so browsers without the API show the list as a row under the button. A short fade on opening, none with reduced motion |
| App sub-navigation | `partials/app-nav.html`: `nav.app-subnav[aria-label=<app name>]` > `ul.pill-links` > `a.pill` | on an app's sub-pages only (privacy, terms, support), never on its landing page; the four links Overview · Privacy · Terms · Support and nothing else (no app name, no icon), as compact pills (36 px drawn, 44 px hit area); the current page has `aria-current="page"`, bold text, the tint fill and the accent outline |
| Pill links | `ul.pill-links[role="list"]` > `li` > `a.pill` | small links (`--text-sm`, weight 600) in a rounded outline of the app accent at 40 %, 44 px high, no underline at rest; on hover and keyboard focus the tint fills them, the outline turns solid and the text is underlined; the row wraps |
| Footer | `partials/footer.html` | its own surface (`--footer-bg`, text in the band's colours), 96 px below the last section, four columns (brand · apps · studio · follow); the contact link is the word "Contact" (the address only as the `mailto:` target, never visible); links without underline, underlined on hover and keyboard focus; bottom bar with the © line only; no language list (the header has the switch); no store notices (they go on the legal page, see below) |
| Back to top | `a.to-top[href="#top"][aria-label]` after the footer, with an inline up-arrow (stroke 2, round caps) | floating, fixed bottom right (16 px, safe-area aware), round 44 px; the page surface at 70 % with a blur behind it (solid where backdrop-filter is missing), a 1 px border in the arrow's colour at 25 %, a soft shadow; shown after about one screen of scrolling where CSS scroll-driven animations exist (always shown elsewhere; with reduced motion it appears without a fade); the footer keeps room for it on narrow screens |
| Social links | `.social-links` > `li` > `a.social-link` (footer) | icons only: the platforms' glyphs inline, 24 px, `fill="currentColor"`, `aria-hidden`, in 44 × 44 px targets; the accessible name is `aria-label` on the link; `rel="me noopener"` |
| Button | `a.button` | solid, in `--app-accent`, pill shape |
| Store badges | `.store-area` > `.store-badges` > `a.app-store-badge` / `a.play-badge` | official artwork, never altered; the clear space (a quarter of the badge height) is padding set by the build; nothing may enter it. Both visible badges are 48 px high, App Store first: the build sets each image's height inline (App Store 48 px, or `img { height: auto }` draws the SVG at its own 40 px), measures the Play PNG's transparent margin and sizes that image so its artwork is 48 px too, top and bottom level (Google: the same size or larger than other badges, at least 28 px). A test re-measures both in Chrome at 2x. The trademark lines of Apple and Google go once on the legal page (the Impressum), not under the badges |
| Stage | `section.stage` (or `article.stage[data-app]`) > `.stage-text` + `ul.showcase` or `.stage-screen` | the app on its tint, with its edge on top; `.stage-hero` for an app page's opening, with `h1.stage-title`, `.stage-tagline`, `.stage-summary` |
| Section heading | `h2.section-title` in a `.section` | large, tight |
| Feature list | `ul.feature-list` > `li` > `h3` + `p` | dot-and-ring mark in the accent |
| Showcase | `ul.showcase[role="list"][aria-labelledby or aria-label]` > `li` > `figure` > `img` (+ `figcaption`) | exactly three screens, no script, never scrolling sideways. At rest: equal size, upright, top-aligned, never touching, with a gap of clamp(16px, 3vw, 32px); the row is padded by the hover growth so nothing reaches past it. From 480 px one row, the first (main) screen in the middle, each screen at most 240 px wide on a landing page and 200 px on a home stage; below 480 px the main screen large and centred, the other two side by side under it. Hover lift, only for a fine pointer that can hover (`(hover: hover) and (pointer: fine)`) and from 480 px: the screen under the pointer scales to 110 % and comes forward with `--shadow-screen-lift`; with `:has()` the others scale to 96 % at 60 % opacity (without `:has()` only the hovered one grows); captions move with their screen; 220 ms ease-out, instant with reduced motion. Touch screens get the layout at rest. The figures are not links and take no focus. Images keep `width`/`height`, `loading="lazy"`, `decoding="async"` and real alt texts. Captions (short) on an app's landing page; none on the home stages. Shadow rule: every screen has the same `--shadow-screen` and `--radius-screen`; no item gets its own transform, opacity, filter or z-index at rest (only the hover lift, on fine pointers), and no ancestor clips (no overflow, clip-path or paint containment on the list, its items or its section), so the shadow is whole under each screen; a test compares the computed styles and the pixels under each screen on phone widths. Screenshots must be the screen alone: no system backdrop, sheet edge or status overlay baked into the image, which would read as a shadow on that one screen |
| Callout | `.callout` | navy panel for the page's key promise (not on an app's landing page, whose hero and features already say it) |
| Notice | `.notice` | outlined panel (not medical advice, drafts) |
| Link row | `nav.app-links` > `ul` | an app's other pages at the end of a legal or support page |
| More about the app | `nav.app-more[aria-label]` > `ul.pill-links` | the last row of an app's landing page: its Privacy · Terms · Support pages as pill links; named "More about <app>" ("<app> hakkında", "Mehr zu <app>") |
| Prose | `.legal-head` (`h1` + `p.meta` version/date line), `nav.toc` (always at the top), `article.legal` or `.prose` | `h2` sections, `h3` sub-headings in the accent, lists, tables, `dl.terms-list`, `.in-short`, `.placeholder`, `.draft-note` |
| FAQ | `section.faq` > `.faq-item` > `h2` + `p`; `.contact-box` above | items stay open: every answer is visible and reachable by a link without script |
| 404 | `.prose.not-found` | |

## App landing page

In this order, and nothing else: the hero stage (icon, name, tagline, summary, store badges, one
screen), the feature list ("What it does"), the showcase of three screens with captions under the heading "A look inside the
app" ("Uygulamaya bir bakış", "Ein Blick in die App"; `id="screens-heading"`), the notices (not
medical advice and the like), then the `nav.app-more` pill row. No sub-navigation and no privacy
callout on the landing page: the hero and the features say it, the privacy pill links to the policy.
An id that a removed section carried moves to the section now in its place, so old links still land.

## Footer

The footer is always a separate area from the section above it, on every page, in both themes and at
every width:

- Own surface: `--footer-bg` (#101A29 light, #02050A dark), never the colour of a section: at
  least 1.15:1 against the band, the page, the surface, the hero and section tones and the tints
  (light: 1.22:1 against the band, 14.5:1 or more against cream, white and the tints; dark: 1.17:1
  against the page, 1.29:1 against the surface, 1.42:1 against the band).
- Space: `margin-top: 96px` on the page colour, whatever the last section is (no page removes it);
  with the footer's top padding, at least 96 px from the last content to the footer's first line
  from 768 px up and at least 64 px on phones.
- No divider line on top of it: the surface and the gap separate it. The 1 px line inside it, above
  the © line, stays.
- Its text, links, headings and focus ring use the band's colours, AA on `--footer-bg`.
- A test measures every page type in Chrome at 375, 768, 1280 and 2560 px, light and dark.

## Accessibility rules

- Contrast WCAG AA: text 4.5:1 on its background, large text, focus rings and the stage edge 3:1.
  This holds, for the studio and for each app's set, for `--text`, `--muted`, `--link` on `--bg`,
  `--surface` and `--app-tint`; for `--app-accent` on `--bg` and `--surface`; for
  `--app-accent-ink` on `--app-accent`; for everything on the band and on the footer; and for hero text over the
  strongest ring pixel. Accent-coloured text is never set on the tint.
- Focus: every interactive element shows a 3 px ring (`--focus`, band text on the band). Never
  remove outlines.
- Targets: links and buttons in navigation, footer and lists are at least 44 × 44 px.
- Motion: no animation is needed to use anything; `prefers-reduced-motion: reduce` switches off
  transitions and smooth scrolling.
- Links are underlined in running text (prose, panels, callouts); colour alone never marks a state.
  Only navigation lists (header, sub-navigation, footer), buttons and icon links drop the underline,
  and footer links show it again on hover and keyboard focus.
- Nothing scrolls sideways: no page is wider than its viewport at 320, 375, 768 or 1280 px and no
  element has `overflow-x: auto` or `scroll` (a test measures every page in Chrome).
- Decorative images have `alt=""` (and `aria-hidden` where they repeat content); screenshots have
  real descriptions.
- No external requests from pages: fonts, icons and images are local.

## An app's accent set

Each app has one block in `qts.css`, light and dark, setting `--app-accent`, `--app-accent-ink`,
`--app-tint` and `--app-edge` (and, where the app needs it, its page, text, link and line colours):

```css
[data-app="breastfeed-button"] { --app-accent: #A8436A; --app-accent-ink: #FFFFFF; --app-tint: #F7E6EC; … }
@media (prefers-color-scheme: dark) {
  [data-app="breastfeed-button"] { --app-accent: #E58AAE; --app-accent-ink: #101A29; --app-tint: #172334; --app-edge: #E58AAE; … }
}
```

Pages turn it on with `<body data-app="<slug>">`, the studio home's stages with
`<article class="stage" data-app="<slug>">`. In dark mode a stage sits on the shell surface and its
edge in the app's colour marks it. No brown or beige tints, no purple. The tests check every pair
listed under Accessibility for each set.

## The studio home

Sections alternate for rhythm: the hero on cream (`--bg-hero`) with the brand's ring motif (a teal
dot and concentric rings, static, `aria-hidden`) bleeding off the right edge on wide screens and
sitting above the hero on narrow ones; the apps on white (`--bg-section`), each stage in its app's
set; "How we build" on the navy band, then 96 px of page colour and the footer on its own surface. In
dark mode the page is deep navy and the stages are the slightly lighter surface.

## Adopting the system in another repository

Copy `design/export/` as described in `export/ADOPT.md`. In short: serve `qts.css` at the site root
next to `fonts/figtree/`, render the partials with your own values, and set `data-app` on
`<body>` to the app's slug; a new app gets its accent block here first. Do not edit `qts.css` there; fix it
here and copy the new version.
