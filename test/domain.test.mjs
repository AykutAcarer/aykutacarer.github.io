// The custom domain quiettapstudio.com: CNAME for GitHub Pages, every absolute URL on the new domain,
// app-ads.txt unchanged, and a move that changed nothing but the domain.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { cnameFile, loadConfig, main, renderSite, writeSite } from '../build.mjs';
import { undoRelease11 } from './release-1-1.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DOMAIN = 'quiettapstudio.com';
const ORIGIN = `https://${DOMAIN}`;
const OLD_ORIGIN = 'https://aykutacarer.github.io';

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
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const isText = (path) => /\.(html|xml|txt|css)$/.test(path);

/** Every file under a folder, as paths from that folder with forward slashes. */
function filesUnder(dir, base = dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path, base) : [path.slice(base.length + 1).split(/[\\/]/).join('/')];
  });
}

describe('custom domain: CNAME', () => {
  it('src/CNAME holds exactly the domain, one line with LF', () => {
    assert.equal(readFileSync(join(ROOT, 'src', 'CNAME'), 'utf8'), `${DOMAIN}\n`);
  });

  it('matches the host of siteUrl', () => {
    assert.equal(config.siteUrl, ORIGIN);
    assert.equal(new URL(config.siteUrl).host, text(cnameFile()).trim());
  });

  it('is part of every build, byte for byte', () => {
    assert.equal(text(site.get('CNAME')), `${DOMAIN}\n`);
  });

  it('is in docs/ with the exact content', () => {
    const built = join(ROOT, 'docs', 'CNAME');
    assert.ok(existsSync(built), 'docs/CNAME is missing: run npm run build');
    assert.equal(readFileSync(built, 'utf8'), `${DOMAIN}\n`);
  });

  it('survives a rebuild: main wipes docs/ and writes CNAME again', async () => {
    const root = mkdtempSync(join(tmpdir(), 'apps-site-domain-'));
    try {
      cpSync(join(ROOT, 'site.config.json'), join(root, 'site.config.json'));
      writeFileSync(join(root, 'identity.json'), JSON.stringify(VALID));
      mkdirSync(join(root, 'docs'), { recursive: true });
      writeFileSync(join(root, 'docs', 'stale.html'), 'old');
      assert.equal(await main([], { root, log: () => {}, error: () => {} }), 0);
      assert.equal(readFileSync(join(root, 'docs', 'CNAME'), 'utf8'), `${DOMAIN}\n`);
      assert.ok(!existsSync(join(root, 'docs', 'stale.html')));
      // A second build over the first keeps it too.
      assert.equal(await main([], { root, log: () => {}, error: () => {} }), 0);
      assert.equal(readFileSync(join(root, 'docs', 'CNAME'), 'utf8'), `${DOMAIN}\n`);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('custom domain: absolute URLs', () => {
  // The stores, and Apple's page for refunds (linked from the Exit Order support page).
  const STORE = /^https:\/\/((apps\.apple\.com|play\.google\.com)\/|reportaproblem\.apple\.com$)/;
  const SOCIAL = new Set(config.social.map(({ url }) => url.replaceAll('&', '&amp;')));
  // XML namespace names of sitemap.xml: identifiers, not links.
  const NAMESPACES = new Set(['http://www.sitemaps.org/schemas/sitemap/0.9', 'http://www.w3.org/1999/xhtml']);
  const LEGAL = /(^|\/)(privacy|terms|impressum)\/index\.html$/;
  /** A page without its legal text: the <main> of privacy, terms and Impressum pages is left out. */
  const outsideLegal = (path, source) => (LEGAL.test(path) ? source.replace(/<main[\s\S]*<\/main>/, '') : source);
  const urlsIn = (source) => [...source.matchAll(/(?:https?:)?\/\/[^\s"'<>()]+/g)].map(([url]) => url);

  const checked = [...site]
    .filter(([path]) => path.endsWith('.html') || path === 'robots.txt' || path === 'sitemap.xml')
    .map(([path, bytes]) => [path, outsideLegal(path, text(bytes))]);

  it('starts every absolute URL with https://quiettapstudio.com/, except stores, social profiles and legal texts', () => {
    let count = 0;
    for (const [path, source] of checked) {
      for (const url of urlsIn(source)) {
        if (STORE.test(url) || SOCIAL.has(url) || NAMESPACES.has(url)) continue;
        assert.ok(url.startsWith(`${ORIGIN}/`), `${path}: ${url}`);
        count += 1;
      }
    }
    assert.ok(count > 100, `only ${count} URLs checked`);
  });

  it('links On & Off to its site under the new domain', () => {
    for (const lang of ['en', 'tr', 'de']) assert.ok(config.apps[0].href[lang].startsWith(`${ORIGIN}/onandoff-site/`), lang);
  });

  it('never names the old domain anywhere, legal texts included', () => {
    for (const [path, bytes] of site) {
      if (isText(path)) assert.ok(!text(bytes).includes('aykutacarer.github.io'), path);
    }
  });
});

describe('custom domain: the move itself', () => {
  // sha256 of every file main built on the old domain (made-up identity, year 2026, showGooglePlay true).
  const OLD = JSON.parse(readFileSync(join(ROOT, 'test', 'github-io-output.sha256.json'), 'utf8'));
  const APP_ADS_SHA256 = '960cdb1322fc2e324aa67501d7c5f8f88829df140a0456451203ceef7b6020f6';

  it('keeps app-ads.txt byte for byte (59 bytes) in src/, docs/ and the build', () => {
    for (const bytes of [readFileSync(join(ROOT, 'src', 'app-ads.txt')), readFileSync(join(ROOT, 'docs', 'app-ads.txt')), site.get('app-ads.txt')]) {
      assert.equal(bytes.length, 59);
      assert.equal(sha(bytes), APP_ADS_SHA256);
    }
    assert.equal(OLD['app-ads.txt'], APP_ADS_SHA256);
  });

  it('changes nothing but the domain: with the old domain (and the 1.1 texts) put back, every file is the old one, plus CNAME', () => {
    const shown = structuredClone(config);
    shown.copyrightYear = '2026'; // the year of the frozen build
    shown.apps[0].showGooglePlay = true;
    shown.apps = shown.apps.filter((app) => app.listed !== false); // Exit Order came later: exit-order.test.mjs
    const dir = mkdtempSync(join(tmpdir(), 'apps-site-move-'));
    try {
      writeSite(renderSite(shown, VALID, { year: 2026 }), dir);
      const paths = filesUnder(dir).sort();
      assert.deepEqual(paths.filter((path) => !(path in OLD)), ['CNAME']);
      assert.deepEqual(Object.keys(OLD).filter((path) => !paths.includes(path)), []);
      for (const path of Object.keys(OLD)) {
        // The 1.1 release's own text changes on the home pages are put back too.
        const bytes = undoRelease11(path, readFileSync(join(dir, path)));
        const back = isText(path) ? Buffer.from(text(bytes).replaceAll(ORIGIN, OLD_ORIGIN)) : bytes;
        assert.equal(sha(back), OLD[path], path);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
