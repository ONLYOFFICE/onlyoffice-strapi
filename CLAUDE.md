# onlyoffice-strapi

Strapi v5 plugin (npm `onlyoffice-strapi`, plugin id `onlyoffice`): view/co-edit Media Library office files in ONLYOFFICE Docs.
Context, history, known bugs, release process: `HANDOVER.md`.

## Commands
```bash
HUSKY=0 npm ci          # HUSKY=0: prepare-commit-msg hook runs interactive `git cz`
npm run lint            # eslint (standard + react); also runs on pre-push
npm run test:unit       # jest + @swc/jest; smoke tests: server/src/__test__/smoke.test.js
npm run build           # strapi-plugin build -> dist/
npm run verify          # strapi-plugin verify (package exports)
npm run watch:link      # yalc link into a local Strapi app for manual testing
```
Run lint + test:unit + build before declaring work done.

## Layout
- `server/src/` - routes (`routes/onlyoffice.js`, `routes/settings.js`, admin type, prefix `/onlyoffice`), controllers (`editor`, `file`, `callback`, `settings`), services (`file`, `jwt`, `settings`), `model/` (config/settings/file factories), `utils/`.
- `admin/src/` - `pages/` (HomePage file list, EditorPage, SettingsPage), `components/`, `hooks/`, `i18n/*.json` (23 locales, keys prefixed by `getTrad`), `permissions.js`.
- Flow: admin - `GET /onlyoffice/editor/:file/:locale` (signed config) - DS downloads `GET /onlyoffice/file?token=` - DS saves via `POST /onlyoffice/callback`.

## Conventions
- Conventional commits (commitlint). Branches: feature - `develop` - PR `Release/X.Y.Z` - `main`.
- Origin is `git.onlyoffice.com` (Gitea); GitHub is a mirror where Actions run.
- Every source file starts with the `(c) Copyright Ascensio System SIA 2025 / MIT Licensed` header.
- JS only (no TS), single quotes, ESM `import` in sources.
- New UI strings: add the key to `admin/src/i18n/en.json` (other locales are filled by translators).
- Supported/editable extension lists are duplicated in `admin/src/utils/file.js` and `server/src/utils/file.js` - change both.
- Permissions reuse `plugin::upload.*`; keep `admin/src/permissions.js` and server checks in sync.

## Don'ts
- Never write secrets (DS JWT secret, npm tokens) into files or tests output beyond test fixtures.
- Don't change document key format without updating `controllers/callback.js` (`key.split('_')[0]` = file id) - see HANDOVER §5-6.
- Don't replace `upload.replace()` with delete+upload: it keeps file hash/URL stable.
- Don't change the `## X.Y.Z` heading format in `CHANGELOG.md` - CI parses the first version from it.
- Version lives in `package.json`, `CHANGELOG.md`, `server/src/config/default.js` (+ lockfile) - bump all together, only as part of a release.
- Don't commit, tag or publish unless asked.
