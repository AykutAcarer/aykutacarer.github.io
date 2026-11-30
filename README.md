# Aykut Acarer · Apps — website

One site for all apps: a home page, a page per app with its own privacy policy, terms and support, and a shared Impressum. It will be served at https://aykutacarer.github.io/ (GitHub user site).

Status: **design draft (SITE-1a)**, English only, local repository only.

## How it works

Same approach as the On & Off site:

- `src/` is the source: `layout.html`, `partials/` (header, footer), `pages/` (one template per page and language), `styles.css`, `img/` and `fonts/` (Figtree, OFL, self-hosted).
- `build.mjs` validates `site.config.json`, renders every page and writes the result to `docs/`. It has no dependencies.
- GitHub Pages serves `docs/` from the `main` branch. Do not edit `docs/` by hand.
- No external requests of any kind: no CDNs, analytics, cookies, embeds or external fonts. The tests enforce it.

## Build

Requires Node 22 or newer. Nothing to install.

```sh
npm run build     # writes docs/
npm run preview   # writes preview/ (git-ignored) and serves it on http://127.0.0.1:4173
npm test          # node --test: lang, title and one h1 per page; no external URLs; internal links resolve
```

`node build.mjs --preview --all-badges` shows every store as available, to review the released layout.

## URLs

`/` (EN), `/tr/`, `/de/`; `/impressum/`; per app `/<app>/`, `/<app>/privacy/`, `/<app>/terms/`, `/<app>/support/`, and the same under `/tr/` and `/de/`. One page per language. Links are relative, so the site also works in the preview.

## Configuration

`site.config.json`: site name, owner, contact address and the apps. Per app: `slug`, `name` (en, tr, de), `summary`, `icon`, `href` (an external site, or `null` for a page on this site), `theme` and `stores`. Each store has a `status`:

- `available`: needs the store link; the app page shows the official badge (a grey placeholder in this draft).
- `soon`: no link; the app page shows "Coming soon to …".
- `none`: nothing is shown.

`identity.json` (git-ignored, never committed) will hold the Impressum identity from SITE-1b on; copy `identity.example.json`.

## Contact

info.apps.acarer@gmail.com

## License

Content and code: all rights reserved. Figtree: SIL Open Font License 1.1 (`src/fonts/figtree/OFL.txt`).
