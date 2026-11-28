# AGENTS.md

## Purpose

This file defines practical guidance for coding agents working in this repository.
The project is a browser extension for shadertoy.com with Chrome and Firefox builds.

## Project Layout

- `app/`: extension runtime files copied into distribution packages
- `app/background.js`: background worker/script entry
- `app/contentscript.js`: injects extension scripts into page context
- `app/popup.html` + `app/popup.js`: extension popup UI and logic
- `app/shadertoy-plugin*.js`: main feature modules
- `app/add-ons/`: optional feature modules and vendored Monaco assets
- `tests/`: automated Playwright test suites (`*.spec.js`)
- `tests/fixtures/`: local mock harnesses (`shadertoy-harness.html`, `shadertoy-profile-harness.html`)
- `manifests/manifest-chrome.json`: Chrome manifest template
- `manifests/manifest-firefox.json`: Firefox manifest template
- `package.json`: single source of truth for release version (`version` field) and npm scripts
- `CHANGELOG.md`: major changes history
- `.githooks/`: repository git hooks (e.g. `pre-push` running lint and tests)

## Build and Release Facts

- CI/CD release workflow: `.github/workflows/main.yml` (runs on `runs-on: self-hosted`)
- CI regression test workflow: `.github/workflows/test.yml` (parallel `lint` and `test` jobs with Playwright report artifacts)
- Packaging copies `app/*` and injects manifest templates per browser.
- Version is read from `package.json` and written into packaged manifest files.
- Firefox package also injects `browser_specific_settings.gecko.id` from secrets.
- `app/manifest.json` is generated for local packaging and is ignored by git.

## Editing Rules for Agents

- Keep changes minimal and focused on the requested issue.
- Avoid broad reformatting in old files unless explicitly requested.
- Do not edit vendored Monaco files under `app/add-ons/monaco/min/**` unless asked.
- Code style and formatting (aligned with `.prettierrc` and `.eslintrc`):
  - **Indentation**: 4 spaces, no tabs (`useTabs: false`, `no-tabs`), no trailing whitespace (`no-trailing-spaces`), and ensure newline at EOF (`eol-last`). *(Exceptions: `Makefile` uses 8-width tabs, `*.yml` uses 2 spaces)*.
  - **Semicolons**: always include semicolons (`semi: true`, `"semi": ["error", "always"]`).
  - **Quotes**: single quotes (`singleQuote: true`, `"quotes": ["error", "single"]`); allow template literals when interpolating or escaping.
  - **Trailing commas**: none (`trailingComma: "none"`, `"comma-dangle": "never"` across arrays, objects, imports, exports, functions).
  - **Bracket spacing**: space inside object literal brackets (`{ foo: bar }`, `bracketSpacing: true`).
  - **Line width**: 160 characters max print width (`printWidth: 160`; `*.json` allows 200).
  - **Functions & braces**: 1TBS brace style (`brace-style: "1tbs"`), no space before function parentheses (`space-before-function-paren: "never"`), avoid parentheses around single-argument arrow functions (`arrowParens: "avoid"`).
  - **Equality**: use strict equality (`===` / `!==`, `eqeqeq`).
- Linting and JavaScript rules (aligned with `eslint.config.mjs` and `.eslintrc`):
  - **Runtime & syntax**: ECMAScript 2022 (`ecmaVersion: 2022`), `sourceType: 'script'`.
  - **No undefined variables**: avoid undeclared references (`no-undef: 'error'`). Declare or respect known globals (`chrome`, `browser`, `window`, `document`, `navigator`, `console`, `setTimeout`, `clearTimeout`, `setInterval`, `clearInterval`, `gShaderToy`, `ShaderToy`, `CustomEvent`, `cloneInto`, `JSZip`, `monaco`, `require`, `o_editor_monaco`, `WebGL2RenderingContext`, `EffectPass`).
  - **Unused variables**: avoid unused variables (`no-unused-vars`); prefix intentionally unused variables with `_` or `ignore` (matches `varsIgnorePattern: '^_|^ignore'`).
  - **Linter scope**: `eslint.config.mjs` targets `app/*.js` and ignores `app/*/**` (subdirectories like `app/add-ons/`), `output/**`, and `node_modules/**`.
- Update both browser manifest templates when adding/removing extension resources.
- If a user-facing behavior changes, add a concise top entry in `CHANGELOG.md`.
- For popup visuals, always provide a local fallback and do not rely only on remote embeds.

## Validation Checklist

After code changes, validate at least the impacted area:

1. Lint/syntax: run `npx eslint "app/*.js"` (and any edited test files in `tests/`) to ensure no linter or editor errors.
2. Automated tests: run `npm test` or `npx playwright test` to verify all regression and unit tests pass.
   - Note: the local pre-push hook (`.githooks/pre-push`) automatically enforces linting and test passes before any `git push` is accepted.
3. Chrome manual check:
   - load unpacked extension from project root,
   - open shadertoy.com and verify target behavior,
   - open popup and verify UI behavior.
4. Firefox manual check (for compatibility-sensitive changes):
   - load temporary add-on from `app/manifest.json` or packaged output,
   - re-check the same behavior and popup.
5. If release-related files changed, verify:
   - `package.json` `version` value,
   - matching `CHANGELOG.md` top entry.

## Common Pitfalls

- Editing only `app/manifest.json` is insufficient; templates in `manifests/` are authoritative.
- Cross-browser differences in background config are intentional:
  - Chrome uses `background.service_worker`
  - Firefox uses `background.scripts`
- Resources injected by content script must exist and be listed in `web_accessible_resources`.

## Testing and E2E Guidelines

- Automated tests must run in isolation without mutating production data:
  - **No user accounts**: Tests must NEVER create real accounts on shadertoy.com or log in with credentials in CI/CD.
  - **No shader creation/saving**: Tests must NEVER publish, save, overwrite, or mutate shaders on live shadertoy.com servers.
  - **Mock harnesses**: Local mock harnesses in `tests/fixtures/` isolate testing without live server mutations:
    - `tests/fixtures/shadertoy-harness.html`: editor, CodeMirror/Monaco, player, uniforms, media capture, parameters, and view/new routes.
    - `tests/fixtures/shadertoy-profile-harness.html`: profile page layout, status tile grouping (`TilesView`), preview images, and batch download (`ShaderDownload`).
  - **Native dialog handling (`window.confirm`, `window.alert`)**:
    - Always register dialog listeners (`page.waitForEvent('dialog')` or `page.once('dialog')`) *before* triggering the click action to avoid race conditions and timeouts.
    - Always assert `expect(dialog.message()).toBe(...)` explicitly to prevent false positives caused by Playwright's default auto-dismiss behavior.
  - **Live Canary tests are read-only**: Live Canary specs running against `https://www.shadertoy.com/new` or public shaders are strictly read-only checks for DOM contract and extension script injection without console errors.
  - **Self-hosted runner & ARM64 optimization**:
    - In `playwright.config.js`, concurrency is tuned for ARM64 self-hosted runners (`workers: 2`, `timeout: 60000ms`, `expect.timeout: 10000ms`, `retries: 2`) to prevent CPU and I/O saturation during software WebGL rasterization (SwiftShader) on Raspberry Pi 4.
    - In CI/CD workflows, never pass `--with-deps` to `npx playwright install chromium`, as non-interactive sudo prompts will fail on self-hosted daemons.
