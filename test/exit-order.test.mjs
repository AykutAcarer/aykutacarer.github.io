// Exit Order has its own pages but is not listed on the home pages and in the footers yet ("listed": false).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { LANGS, loadConfig, renderSite, validateConfig } from '../build.mjs';

const { config } = loadConfig();
const IDENTITY = JSON.parse(readFileSync(new URL('../identity.example.json', import.meta.url), 'utf8'));
const build = (siteConfig) => renderSite(siteConfig, IDENTITY);
const site = build(config);
const own = (path) => /(^|\/)exit-order\//.test(path);
const html = (lang, kind) => String(site.get(`${lang === 'en' ? '' : `${lang}/`}exit-order/${kind}index.html`));

describe('Exit Order', () => {
  it('has twelve pages and changes no other file but the sitemap', () => {
    const without = build({ ...config, apps: config.apps.filter((app) => app.slug !== 'exit-order') });
    assert.equal([...site.keys()].filter(own).length, 12);
    assert.deepEqual([...site.keys()].filter((path) => !own(path)), [...without.keys()]);
    const changed = [...without].filter(([path, bytes]) => !Buffer.from(bytes).equals(Buffer.from(site.get(path)))).map(([path]) => path);
    assert.deepEqual(changed, ['sitemap.xml']);
  });

  it('has the pills of an app on its sub-pages and a contents list with every section', () => {
    for (const lang of LANGS) {
      for (const kind of ['privacy/', 'terms/', 'support/']) {
        const nav = html(lang, kind).match(/<nav class="app-subnav"[\s\S]*?<\/nav>/)[0];
        assert.equal(nav.match(/<a class="pill"/g).length, 4, `${lang} ${kind}`);
      }
      for (const [kind, count, version] of [['privacy/', 10, '1.1'], ['terms/', 7, '1.0']]) {
        const source = html(lang, kind);
        assert.equal(source.match(/<p class="meta">(?:Version|Sürüm) (\S+) · [^<[]*2026<\/p>/)?.[1], version, `${lang} ${kind}`);
        assert.equal(source.match(/<li><a href="#/g).length, count, `${lang} ${kind}`);
      }
    }
  });

  it('repeats the last three sections of the Breastfeed Button terms, with other numbers', () => {
    const tail = (app, lang) => {
      const source = readFileSync(new URL(`../src/pages/${app}/terms.${lang}.html`, import.meta.url), 'utf8');
      return source.slice(source.indexOf('<h2 id="liability"'), source.indexOf('</article>')).replace(/data-toc>\d+\. /g, 'data-toc>');
    };
    for (const lang of LANGS) assert.equal(tail('exit-order', lang), tail('breastfeed-button', lang), lang);
  });

  it('may miss icon and screens only while it is not listed', () => {
    const listed = structuredClone(config);
    delete listed.apps.find((app) => app.slug === 'exit-order').listed;
    assert.equal(validateConfig(listed).length, 2);
  });
});
