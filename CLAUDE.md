# Quiet Tap Studio site (aykutacarer.github.io)

What the code does not show. README.md has the rest.

## Facts

- GitHub Pages serves `main` `/docs` on the custom domain https://quiettapstudio.com. The old
  https://aykutacarer.github.io/ addresses 301 there. On & Off's site is the separate repository
  `../onandoff-site`, served under `/onandoff-site/`.
- One session, opened here, maintains both repositories. Before changing `../onandoff-site`, read its
  CLAUDE.md, `cd` into it for git (no `git -C`), and release it with its own `site-release` skill.
- `docs/` and `design/export/` are build output: change `src/` or `site.config.json`, run
  `npm run build`, and commit the output with the source.
- `src/design/qts.css` is maintained here; onandoff-site adopts it byte for byte
  (`design/export/ADOPT.md`). A change here means a version bump and a re-adoption there.
- Node 22+, no dependencies. Windows, no OS sandbox: the deny rules in `.claude/settings.json` are
  the only guard and match command text only. Never route around a denied action; ask.

## Commands

- `npm test`: node --test. Chrome checks run where Chrome is found (`CHROME_PATH`).
- `npm run build`: needs identity.json; writes `docs/` and `design/export/`.
- `npm run preview`: uses identity.example.json, serves `preview/` on http://127.0.0.1:4173.
- `node scripts/check-docs.mjs`: docs/ equals a fresh build, without identity.json (CI runs it).
- Stop hooks run `npm test` here and in `../onandoff-site` when tracked files changed there, and send
  you back when it fails.
- Releasing: the `site-release` skill. Work on a branch; main only moves by fast-forward.

## Rules

- Never read, print or commit `identity.json`: it is the owner's personal data, read only by the build.
- Never change `app-ads.txt` (`src/` or `docs/`): AdMob checks it byte for byte, and a wrong file stops ad revenue.
- Never change `src/CNAME` or `docs/CNAME`: a wrong or missing file takes quiettapstudio.com offline.
- Never rename or remove a URL or an id (`test/baseline.json`): the apps and store listings link to them and cannot be changed after release.
- Never edit a legal text (privacy, terms, Impressum in `src/pages/`): they are published legal statements; only the owner changes them, with a new version and date.
- Never force-push, `reset --hard`, `clean`, `checkout --`, `restore` or drop a stash: they destroy work that cannot be recovered.
