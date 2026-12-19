# qts-design 1.0.0 — the Quiet Tap Studio design system

One stylesheet (`src/design/qts.css`, served at `/qts.css`) and three partials
(`src/design/partials/`) give every page of the studio the same look: the studio home, its legal
pages and every app's pages. Each page then loads one small file of its own: `styles.css` for the
studio home, `themes/<app>.css` for an app, which sets nothing but the app's accent.

This folder is not served. `design/export/` holds a copy for other sites (see `export/ADOPT.md`);
the build refreshes it from `src/`, and a test checks the two are identical.

The version is the first line of `qts.css` (`qts-design 1.0.0`). Raise it when a token or a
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
| `--warm` | #F2EBE1 | #28231F | cream panels |
| `--band` | #1B2A44 | #1B2A44 | footer, callouts, navy band |
| `--band-text` / `--band-muted` / `--band-accent` | #F2EBE1 / #C7D0DC / #5FB3A3 | #F2EBE1 / #B9C4D2 / #5FB3A3 | on the band |
| `--app-accent` | #1B2A44 | #5FB3A3 | the app's colour: buttons, marks, sub-headings |
| `--app-accent-ink` | #FFFFFF | #0F1E2C | text on the accent |
| `--app-tint` | #DFEEE9 | #12303A | the app's panels: stage, contents, "In short", contact |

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
| Header | `partials/header.html` | studio mark and name, language switch (44 px targets, current underlined) |
| App sub-navigation | `partials/app-nav.html` | app icon and name, Overview · Privacy · Terms · Support; the current page has `aria-current="page"`, bold text and an accent bar |
| Footer | `partials/footer.html` | navy band, four columns (brand · apps · studio · follow), bottom bar with © and languages, store notices under it |
| Social links | `.social-links` > `li` > `a.social-link` (footer); `.social-buttons` > `li` > `a.social-button` (large) | the platforms' glyphs inline, `fill="currentColor"`, `aria-hidden`; the accessible name is `aria-label` on the link; `rel="me noopener"` |
| Button | `a.button` | solid, in `--app-accent`, pill shape |
| Store badges | `.store-area` > `.store-badges` > `a.app-store-badge` / `a.play-badge` | official artwork, never altered; the clear space (a quarter of the badge height) is padding set by the build; nothing may enter it |
| Stage | `section.stage` (or `article.stage`) > `.stage-text` + `.stage-shots` or `.stage-screen` | the app on its tint; `.stage-hero` for an app page's opening, with `h1.stage-title`, `.stage-tagline`, `.stage-summary` |
| Section heading | `h2.section-title` in a `.section` | large, tight |
| Feature list | `ul.feature-list` > `li` > `h3` + `p` | dot-and-ring mark in the accent |
| Screenshot strip | `ul.shot-strip[tabindex="0"][aria-labelledby]` | sideways scroll with snap, no script; focusable so the arrow keys scroll it; every image has alt text |
| Callout | `.callout` | navy panel for the page's key promise |
| Notice | `.notice` | outlined panel (not medical advice, drafts) |
| Link row | `nav.app-links` > `ul` | an app's other pages at the end of a page |
| Prose | `.legal-head` (`h1` + `p.meta` version/date line), `nav.toc` (always at the top), `article.legal` or `.prose` | `h2` sections, `h3` sub-headings in the accent, lists, tables, `dl.terms-list`, `.in-short`, `.placeholder`, `.draft-note` |
| FAQ | `section.faq` > `.faq-item` > `h2` + `p`; `.contact-box` above | items stay open: every answer is visible and reachable by a link without script |
| 404 | `.prose.not-found` | |

## Accessibility rules

- Contrast WCAG AA: text 4.5:1 on its background, large text and focus rings 3:1. This holds for
  `--text`, `--muted`, `--link` on `--bg` and `--surface`; for `--text` and `--muted` on
  `--app-tint`; for `--app-accent` on `--bg` and `--surface`; for `--app-accent-ink` on
  `--app-accent`; and for everything on the band. Accent-coloured text is never set on the tint.
- Focus: every interactive element shows a 3 px ring (`--focus`, band text on the band). Never
  remove outlines.
- Targets: links and buttons in navigation, footer and lists are at least 44 × 44 px.
- Motion: no animation is needed to use anything; `prefers-reduced-motion: reduce` switches off
  transitions and smooth scrolling.
- Links are underlined in running text; colour alone never marks a state.
- Decorative images have `alt=""` (and `aria-hidden` where they repeat content); screenshots have
  real descriptions.
- No external requests from pages: fonts, icons and images are local.

## An app page's accent

An app page loads `qts.css`, then `themes/<app>.css`, which sets only:

```css
:root { --app-accent: #A8436A; --app-accent-ink: #FFFFFF; --app-tint: #EFDFE0; }
@media (prefers-color-scheme: dark) {
  :root { --app-accent: #E58AAE; --app-accent-ink: #101A29; --app-tint: #4E383C; }
}
```

Derive the tint by mixing the accent into the page colour (about 12–14 % in light, 20 % in dark), and
check the pairs above (the tests here do it for every theme file). Breastfeed Button: rose #A8436A /
#E58AAE. On & Off: graphite #2F3A48 / #C9D3DE (`export/themes/onandoff.css`).

## Adopting the system in another repository

Copy `design/export/` as described in `export/ADOPT.md`. In short: serve `qts.css` at the site root
next to `fonts/figtree/`, render the three partials with your own values, add one theme file with
your accent, and load `qts.css` before the theme on every page. Do not edit `qts.css` there; fix it
here and copy the new version.
