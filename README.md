# Aykut Acarer · Apps — website

One site for all apps: a home page, a page per app with its own privacy policy, terms and support, and a shared Impressum. It is served at https://quiettapstudio.com/ (GitHub user site AykutAcarer/aykutacarer.github.io with a custom domain; the old https://aykutacarer.github.io/ addresses redirect there).

## Live pages

| Page | EN | TR | DE |
| --- | --- | --- | --- |
| Home | https://quiettapstudio.com/ | https://quiettapstudio.com/tr/ | https://quiettapstudio.com/de/ |
| Website privacy | https://quiettapstudio.com/privacy/ | https://quiettapstudio.com/tr/privacy/ | https://quiettapstudio.com/de/privacy/ |
| Breastfeed Button | https://quiettapstudio.com/breastfeed-button/ | https://quiettapstudio.com/tr/breastfeed-button/ | https://quiettapstudio.com/de/breastfeed-button/ |
| Privacy Policy | https://quiettapstudio.com/breastfeed-button/privacy/ | https://quiettapstudio.com/tr/breastfeed-button/privacy/ | https://quiettapstudio.com/de/breastfeed-button/privacy/ |
| Terms of Use | https://quiettapstudio.com/breastfeed-button/terms/ | https://quiettapstudio.com/tr/breastfeed-button/terms/ | https://quiettapstudio.com/de/breastfeed-button/terms/ |
| Support | https://quiettapstudio.com/breastfeed-button/support/ | https://quiettapstudio.com/tr/breastfeed-button/support/ | https://quiettapstudio.com/de/breastfeed-button/support/ |
| Impressum (German and English, one page) | https://quiettapstudio.com/impressum/ | | |

On & Off keeps its own site: https://quiettapstudio.com/onandoff-site/

## How it works

Same approach as the On & Off site:

- `src/` is the source: `layout.html`, `partials/` (header, footer), `pages/` (one template per page and language), `styles.css`, `img/` and `fonts/` (Figtree, OFL, self-hosted).
- `build.mjs` validates `site.config.json`, renders every page and writes the result to `docs/`. It has no dependencies.
- GitHub Pages serves `docs/` from the `main` branch. Do not edit `docs/` by hand.
- No external requests of any kind: no CDNs, analytics, cookies, embeds or external fonts. The tests enforce it.

## Build

Requires Node 22 or newer. Nothing to install.

```sh
npm run build     # validates identity.json and writes docs/
npm run preview   # uses identity.example.json, writes preview/ (git-ignored) and serves it on http://127.0.0.1:4173
npm test          # node --test: lang, title and one h1 per page; no external URLs; internal links resolve
```

`node build.mjs --preview --all-badges` shows every store as available, to review the released layout.

## URLs

`/` (EN), `/tr/`, `/de/`; `/impressum/`; per app `/<app>/`, `/<app>/privacy/`, `/<app>/terms/`, `/<app>/support/`, and the same under `/tr/` and `/de/`. One page per language. Links are relative, so the site also works in the preview.

## Configuration

`site.config.json`: site name, owner, contact address and the apps. Per app: `slug`, `name` (en, tr, de), `summary`, `icon`, `href` (an external site, or `null` for a page on this site), `theme` and `stores`. Each store has a `status`:

- `available`: needs the store link. Google Play: the app page shows the official "Get it on Google Play" badge of the page language (`src/img/badges/google-play-<lang>.png`, unmodified files from Google's badge generator; 60 px visible height, clear space of a quarter of it), linked to the listing with `&hl=<lang>`, and that page's footer adds Google's trademark line. App Store: Apple's official black "Download on the App Store" badge of the page language (`src/img/badges/app-store-<lang>.svg`, unmodified; 48 px high, clear space of a quarter of it; Apple asks for at least 40 px onscreen), linked to the store link, and placed first when both badges show; that page's footer adds Apple's trademark notice.
- `soon`: no link; the app page shows "Coming soon to …".
- `none`: nothing is shown.

`"showGooglePlay"` in an app's entry of `site.config.json` (On & Off: `true`, since Android 1.1): `false` hides its Google Play badge and link while keeping the listing in `stores`. After a change, run `npm run build` and commit `docs/`.

`"listed": false` (Exit Order, until it is in the App Store) gives an app its own pages but keeps it off the home pages and footers; its `icon` and `screens` may then be `null`. To list it, set icon and screens and remove the line.

`copyrightYear` in `site.config.json` (a year in quotes, now `"2027"`) is the year of the copyright line in every footer. The build never reads the clock, so the same source always builds the same `docs/` (tested with a faked clock). Change it once a year, if wanted, then run `npm run build` and commit `docs/`.

**`identity.json`** holds the publisher details for the Impressum (same data as the On & Off site). The build refuses to run without it or with placeholder values. It is git-ignored and must never be committed; copy `identity.example.json` and fill in `name`, `street`, `postalCode`, `city`, `countryDe`, `countryEn`, `email` (required) and `phone`, `vatId` (optional). The Impressum shows the site contact address from `site.config.json`.

Legal texts are in `src/pages/` verbatim, one file per page and language. Platform-specific parts of the Breastfeed Button privacy policy sit under "On iPhone" (`storage-ios`, `received-ios`, `permissions-ios`) and "On Android" (`storage-android`, `received-android`, `permissions-android`) subheadings; the support pages link to the two storage parts, so keep these ids. Ads, consent and the "Remove ads" purchase exist only on iPhone and have their own sections. A change of a legal text needs a new version number and date in its meta line.

**`src/app-ads.txt`** (AdMob) is copied unchanged to `docs/app-ads.txt`, so it is served at https://quiettapstudio.com/app-ads.txt. It holds the exact line from AdMob (Apps › app-ads.txt › How to set up app-ads.txt) and a final newline: `google.com, pub-<16 digits>, DIRECT, f08c47fec0942fa0`. The publisher ID in it is public by design. While the file does not exist, the build leaves it out and its test is skipped.

**`src/CNAME`** holds the custom domain for GitHub Pages (`quiettapstudio.com`, one line). Every build copies it to `docs/CNAME`, so rebuilding `docs/` never drops the domain. It must match the host of `siteUrl` in `site.config.json` (tested).

## Contact

info.apps.acarer@gmail.com

## License

Content and code: all rights reserved. Figtree: SIL Open Font License 1.1 (`src/fonts/figtree/OFL.txt`).
