# HANDOVER: onlyoffice-strapi

---

## 1. Integration type

- Plugin inside the host: a Strapi v5 plugin (`package.json`: `strapi.kind: "plugin"`, id `onlyoffice`, npm package `onlyoffice-strapi`). It is installed into a Strapi project (`npm install onlyoffice-strapi`), after which the admin panel is rebuilt. There is no separate service.
- Two parts:
  - `admin/` - React pages in the Strapi admin panel: file list, editor, settings.
  - `server/` - routes exported as an array, which Strapi registers as `admin`-type routes under the `/onlyoffice` prefix (`@strapi/core/dist/services/server/register-routes.js`), so they require an admin session unless marked `auth: false`.
- Talks only to ONLYOFFICE Docs (Document Server, DS) using the Docs API flow:
  1. Admin panel calls `GET /onlyoffice/editor/:file/:locale`. The server builds the editor config and signs it with the DS JWT secret (TTL 3 min).
  2. The browser loads `<dsURL>/web-apps/apps/api/documents/api.js` and renders `@onlyoffice/document-editor-react` in a full-screen frame.
  3. DS downloads the file via `GET /onlyoffice/file?token=...` (`auth: false`; the token is issued by the `users-permissions` plugin, TTL 3 min) and is redirected to `file.url`.
  4. DS sends save events to `POST /onlyoffice/callback` (`auth: false`, DS JWT required). On status 2 the plugin downloads the result and calls `upload.replace()`.
  5. "Save As" in the editor calls `POST /onlyoffice/file/saveas`, which creates a new file in the Media Library.
  6. Saving settings checks DS via `POST <dsURL>/coauthoring/CommandService.ashx` with `c: version`.
- Versions:
  - Strapi: peerDependency `^5.20.0`; the lockfile pins 5.20.0. The last Strapi v4 release is `v1.1.0` (2022-09-01, peerDependency `@strapi/strapi: 4.x`); there is no v1 maintenance branch.
  - ONLYOFFICE Docs: the version check is `parseFloat(version) > 7`, so 7.0.x is rejected and 7.1+ is accepted (smoke tests `DS 7.0 is rejected`, `DS 7.1 is accepted`). The error text says "expected 7.x.x", which does not match. A JWT secret is mandatory: both the settings form and the server reject an empty one.
  - Node: `engines` `>=18 <=22.x`. `release.yml` on `main` uses Node 18; on `develop` it uses Node 24.

## 2. Key features (user scenarios)

| # | Scenario | Strapi permission (Media Library permissions are reused) | Smoke test |
|---|---|---|---|
| 1 | Configuration: Settings - ONLYOFFICE PLUGIN - Configuration; DS address + JWT secret, DS availability and version check | `plugin::upload.settings.read` | `Smoke: settings` |
| 2 | File list: ONLYOFFICE menu item, Media Library files except image/video, search, sorting, pagination | `plugin::upload.read` | manual checklist |
| 3 | Viewing supported formats (list in `server/src/utils/file.js`) | `plugin::upload.read` | `Smoke: open editor` |
| 4 | Editing and co-editing of `docx`, `xlsx`, `pptx` only, with saving back to the Media Library | `plugin::upload.assets.update` | `Smoke: open editor`, `Smoke: save callback` |
| 5 | "Save As" to a new Media Library file | `plugin::upload.assets.create` (checked in the UI only, see 6.3) | `Smoke: Save As` |
| 6 | Mobile/tablet editor by User-Agent; editor language = admin language; 23 UI locales in `admin/src/i18n` | - | `Smoke: open editor` |
| 7 | Download from the editor | `plugin::upload.read` | `Smoke: open editor` |

## 3. Build

- Standard `@strapi/sdk-plugin`: `npm ci`, `npm run build` (output in `dist/`), `npm run verify`. All dependencies come from the public npm registry; there are no private repositories or packages.
- `npm ci` runs `prepare: husky install` (husky 8), which sets `core.hooksPath=.husky`. Hooks:
  - commit-msg: commitlint (conventional commits);
  - pre-commit: lint-staged (`eslint --fix`);
  - pre-push: `npm run lint`;
  - prepare-commit-msg: `git cz` (interactive). In a non-interactive environment (Claude Code, CI) set `HUSKY=0`.
- Tests: `npm run test:unit` (Jest 30 + `@swc/jest`, config in `jest.config.js`). These were added during the handover; before that the suite did not run (ESM `import` without a transform: 0 of 7 suites). Smoke tests: `server/src/__test__/smoke.test.js`. Tests marked `test.failing` reproduce the known bugs in section 6; when a bug is fixed, Jest reports the test as unexpectedly passing and it should become a normal `test`.
- Manual testing in a live Strapi: in the plugin run `npm run watch:link` (yalc); in a test project run `npx yalc add onlyoffice-strapi && npm i && npm run develop`. The repository has no test environment. A minimal one:
  - Strapi: `npx create-strapi@latest strapi-test` (SQLite) plus the CSP settings from the README;
  - DS: `docker run -d -p 8080:80 -e JWT_SECRET=<secret> onlyoffice/documentserver`;
  - the plugin gives DS URLs built from the browser's `Host` header (section 5), so open the Strapi admin at an address the DS container can reach (host IP or `host.docker.internal`), not `localhost`.
- Pitfalls:
  - The version is stored in `package.json`, `CHANGELOG.md` (CI reads the first version number from it) and `server/src/config/default.js` (`info.version`), plus `package-lock.json`. In the 2.0.1 commit the lockfile was left at 2.0.0.
  - These imports are not declared in `dependencies` and resolve transitively through Strapi: `jsonwebtoken`, `axios`, `lodash`, `formik`, `react-helmet`, `prop-types`, `@strapi/utils`.
  - The server calls the `users-permissions` plugin to issue the download token, so the editor needs that plugin in the Strapi project.
  - The duplicate `files` key in `package.json` was removed during the handover. The remaining value `["dist"]` is the one that was already in effect.

## 4. Publishing

Where things live:
- Source repository: `git.onlyoffice.com/ONLYOFFICE/onlyoffice-strapi` (Gitea; `origin` of this clone).
- `github.com/ONLYOFFICE/onlyoffice-strapi` is the public repository where GitHub Actions run. GitHub PRs were used up to #20 (2023); since then PRs are merged in Gitea. All 42 Dependabot PRs on GitHub were closed without merging.

Channels:
1. npm `onlyoffice-strapi` (maintainer `onlyoffice <dev@onlyoffice.com>`).
2. Strapi Marketplace: `market.strapi.io/plugins/onlyoffice-strapi` (redirects to `community.strapi.io/marketplace/onlyoffice-strapi`). The listing shows version 2.0.1, links the npm package, and its description is the README shipped in the npm package.
3. GitHub Release, created by `release.yml` from the top `CHANGELOG.md` section.

How 2.0.0 and 2.0.1 were released (from git history and the GitHub API):
1. feature/fix branches merged into `develop`.
2. A version-bump commit with the bare version as the message (`2.0.1`), then a `Release/X.Y.Z` PR from `develop` into `main`.
3. Tags `v2.0.0` and `v2.0.1` were created by the `Create Tag` workflow: the tagger is `LinneyS <LinneyS@users.noreply.github.com>` and the message is `Release/vX.Y.Z`, which is exactly what `create-tag.yml` writes. That workflow is now `disabled_manually` on GitHub, so the next tag has to be pushed by hand.
4. `release.yml` on the tag ran `npm install`, `npm publish --access public` with `NPM_TOKEN`, and created the GitHub Release. Both 2.0.x releases on GitHub are authored by `github-actions[bot]`. The npm metadata of 2.0.1 has no provenance attestation.
5. Docs/CI changes are merged directly into `main` (e.g. `chore/issue-templates`, README updates), and `main` is then merged back into `develop` (`75ddcb3`, `b9d6b53`).

npm authentication:
- `release.yml` on `main` authenticates with the `NPM_TOKEN` repository secret. npm disabled classic token creation and capped write-enabled granular tokens at 90 days (October-November 2025), then revoked all classic tokens (December 2025) ([GitHub changelog 2025-09-29](https://github.blog/changelog/2025-09-29-strengthening-npm-security-important-changes-to-authentication-and-token-management/), [2025-11-05](https://github.blog/changelog/2025-11-05-npm-security-update-classic-token-creation-disabled-and-granular-token-changes/), [2025-12-09](https://github.blog/changelog/2025-12-09-npm-classic-tokens-revoked-session-based-auth-and-cli-token-management-now-available/)). A token that existed at the 2.0.1 release cannot authenticate today.
- `develop` (commit `35e035b`, 2026-02-10) switches `release.yml` to Trusted Publishing: `permissions: id-token: write`, `npm publish --provenance --access public`, Node 24, no `NPM_TOKEN`. This is not in `main`. Trusted Publishing requires an owner of the `onlyoffice` npm organisation to add a trusted publisher for the package on npmjs.com (GitHub repository `ONLYOFFICE/onlyoffice-strapi`, workflow `release.yml`).

Release steps:
1. Clean tree on `develop`; `git log --oneline develop..origin/main` is empty (otherwise merge `main` into `develop`); npm authentication set up as above.
2. Verify: `HUSKY=0 npm ci && npm run lint && npm run test:unit && npm run build && npm run verify && npm pack --dry-run` (the tarball contains `dist/`, `package.json`, `README.md`, `LICENSE`). Run the manual checklist below against the `npm pack` output.
3. Set the same `X.Y.Z` in `package.json`, `package-lock.json` (`npm install --package-lock-only`), `server/src/config/default.js` and `CHANGELOG.md` (new top section in the existing `## X.Y.Z` / `## Added|Changed|Fixed` / `- item` format). Commit on `develop` with the message `X.Y.Z`.
4. Open a `Release/X.Y.Z` PR from `develop` into `main` in Gitea and get it merged. Wait until GitHub has the same `main`: `git ls-remote https://github.com/ONLYOFFICE/onlyoffice-strapi.git refs/heads/main` equals `git rev-parse origin/main`.
5. On `main`: `git tag -a vX.Y.Z -m "Release/vX.Y.Z" && git push origin vX.Y.Z`. The tag must equal the first version in `CHANGELOG.md`, because `release.yml` names the GitHub Release from the CHANGELOG.
6. Watch the `Release` workflow on GitHub; then check `npm view onlyoffice-strapi version` and the GitHub Release.
7. Check that the Strapi Marketplace listing shows the new version; merge `main` back into `develop`.

Publishing failure modes:
- `E401` / `E403` / `ENEEDAUTH` from `npm publish`: no valid token, or no trusted publisher configured.
- `npm publish` refuses a version that already exists on npm; bump the patch version and redo from step 3.
- Tag and `CHANGELOG.md` version differ: the GitHub Release gets the CHANGELOG number, not the tag's.
- `Licenses` workflow (`ONLYOFFICE/check-licenses`) fails on a dependency with an unapproved license: add an approval to `.check-licenses.yml` in the same format as the existing entries.

## 5. Implicit knowledge

- The document key and the callback are coupled: the callback takes the file ID from `key.split('_')[0]`, so the key must start with `<id>_`. History of the key:
  - v1.1.0: `${ctx.params.file}_${file.hash}${file.updatedAt}`;
  - `ed041f4` (v4 to v5 migration): `${file.hash}${file.updatedAt}`;
  - `74d37b4` "fix: docKey issue": `file.hash`; the commit message does not describe the issue.
  The result is bugs 6.1 and 6.2.
- Strapi's `upload.replace()` keeps `hash` and `ext` ("keep a constant hash and extension so the file url doesn't change", `@strapi/upload/dist/server/services/upload.js`), so the file URL survives saves. Replacing it with delete + upload would change the URL.
- DS gets the file through `/onlyoffice/file?token=...` and a redirect to `file.url`, so it never needs an admin token. With the local upload provider `file.url` is relative (`/uploads/...`); with S3-type providers it is absolute and DS has to reach that host.
- The download and callback URLs given to DS are built from the browser request's `Host` header and `ctx.secure` (`server/src/controllers/editor.js`). There is no setting for an internal Strapi address. Behind a TLS-terminating proxy, Koa reports `ctx.secure` correctly only with Strapi `server.proxy: true`. The repository has a dedicated issue template for this class of problems: `.github/ISSUE_TEMPLATE/4-connection_issue.yml`.
- The Strapi project needs the `script-src` and `frame-src` CSP directives in `config/middlewares.js` (README, "Plugin installation") so the browser can load `api.js` and the editor frame.
- The plugin has no permissions of its own; it reuses `plugin::upload.*`. Checks exist in two places: `admin/src/permissions.js` (UI) and `server/src/services/file.js` / route policies (server). Change both together.
- `EditorPage` injects `api.js` itself before rendering `DocumentEditor`: the script's `onerror` shows "ONLYOFFICE cannot be reached" and navigates back, and `onload` attaches `onAppReady`, `onError` and, with the create permission, `onRequestSaveAs`.
- Save As sends the admin token read from the `jwtToken` cookie (`admin/src/utils/editor.js`). Strapi 5 stores the admin token in that cookie only when the user logs in without "Remember me"; with "Remember me" it goes to `localStorage` (`@strapi/admin/dist/admin/admin/src/reducer.js`). Because `/onlyoffice/file/saveas` is an admin route, Save As after a "Remember me" login is sent without a token and is rejected as unauthenticated.
- The supported/editable format lists are duplicated in `admin/src/utils/file.js` and `server/src/utils/file.js`.
- `create-tag.yml` and `release.yml` read the version with `grep -Eo '[0-9]+(\.[0-9]+)+' CHANGELOG.md | head -n 1`, so the top CHANGELOG section must keep the `## X.Y.Z` format.

## 6. Known issues and tech debt

Critical (each reproduced by a `test.failing` smoke test):
1. Saving edits back to Strapi fails in 2.0.x. The key is `file.hash` (for example `Quarterly_Report_1a2b3c4d5e`), the callback looks up file ID `Quarterly`, `findOne` returns null and the callback answers `{error: 1}`. With a key that starts with the ID, the same code replaces the file correctly (verified by running the test with an ID-prefixed hash).
   Fix: build the key as `${id}_${hash}_${new Date(updatedAt).getTime()}` with `id` from `ctx.params.file` (Docs API keys allow `[0-9a-zA-Z._-]`, up to 128 characters).
2. The key does not change after a save, because `replace()` keeps the hash. The Docs API requires a new key after every save. The same fix (`updatedAt` in the key) covers this.
3. `POST /onlyoffice/file/saveas` does not check `plugin::upload.assets.create` (only the UI hides the button) and fetches whatever URL is in the request body, so any logged-in admin can make the server fetch an arbitrary URL. Fix: check `ability.can('plugin::upload.assets.create')` and require the URL to start with the configured `dsURL`.

Medium:
- `GET /onlyoffice/settings` returns the JWT secret in plain text; it is stored in plain text in the `strapi_core_store_settings` table.
- The callback catches all errors, returns `{error: 1}` and logs nothing; it uses the global `strapi`.
- DS version check `> 7` vs the "expected 7.x.x" message; `makeSettings` says "must have no or a valid secret" although the secret is mandatory.
- No setting for an internal Strapi or DS address (section 5).
- Only `docx`, `xlsx`, `pptx` are editable.
- Save As fails after a "Remember me" login (section 5).
- `release.yml` on `main` uses Node 18 (end of life since 2025-04-30) and `NPM_TOKEN` (section 4).

Low:
- Undeclared dependencies (section 3), the legacy `husky.hooks` block in `package.json`, `eslint@8`, the unused `admin/src/utils/func.js`.
- Several older unit tests wrap `expect` in `try/catch` and pass regardless of behaviour.

Branches:
- `develop`: differs from `main` by missing the issue templates and recent README changes, and by containing the Trusted Publishing switch (`35e035b`) plus `homepage` and `maintainers` fields in `package.json`.
- `fix/permissions` (2022-08, Strapi v4 file layout): removes the `lastname` requirement for the editor user. v2 already accepts a user without `lastname` (smoke test `user without lastname is accepted`), so the branch has no unmerged value.

## 7. Plans and commitments

- The repository and the public GitHub repository contain no roadmap or customer/partner commitments. GitHub has 0 open issues; it has had 2 issues in total, both closed. The Gitea tracker requires a login and was not checked.
- Pending technical work from this handover: fix 6.1-6.3 and switch `main` to Trusted Publishing before the next release.

People, from commit history:
- Sergey Linnik (`LinneyS`) - merges PRs, release commits, pushed the 2.0.x releases.
- Aleksandr Fedorov - CI workflows, license check, issue templates.
- Maria Sukhova - translations.
- Ksenia Fedoruk - README.
- Dmitrii Vershinin - plugin code.

---

## Manual verification checklist (before a release)

The smoke tests cover the server logic with mocks. The items below need Strapi 5 + ONLYOFFICE Docs with JWT enabled. Install the plugin from `npm pack` (`npm i ../onlyoffice-strapi-X.Y.Z.tgz`) so the real package is tested, and record the Strapi and DS versions used.

- [ ] The Strapi admin builds with the plugin; no CSP errors in the browser console.
- [ ] Settings: invalid URL - error; invalid secret - error; valid values - "Settings saved successfully"; values persist after reload.
- [ ] ONLYOFFICE menu: docx/xlsx/pptx/pdf listed, images and videos not listed; search, sorting, pagination work.
- [ ] Super admin: open a docx (pencil icon), edit, close. Within a few seconds the file size and date change in the Media Library, and reopening shows the edit. (Fails until 6.1 is fixed.)
- [ ] Same for xlsx and pptx.
- [ ] Co-editing: two admins in the same file see each other's edits.
- [ ] Role with only "Access the Media Library": eye icon, view mode, download available.
- [ ] Role without Media Library access: "no permissions".
- [ ] pdf, odt, csv open in view mode.
- [ ] Save As: a new file appears in the Media Library when logged in without "Remember me"; with "Remember me" it currently fails (section 5). A role without create permission has no Save As button.
- [ ] DS switched off: "ONLYOFFICE cannot be reached" and return to the list.
- [ ] Mobile User-Agent (DevTools): mobile editor.
- [ ] Non-English admin language: plugin UI and editor in that language.
- [ ] Strapi behind an HTTPS reverse proxy with `server.proxy: true`: DS receives https download and callback URLs.
