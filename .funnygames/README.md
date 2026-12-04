# DungeonScoundrel static release

Use Node 26 and the committed lockfile:

```sh
npm ci
node --test .funnygames/*.test.mjs
node tests/unit.mjs
GAME_RELEASE_ID="${GITHUB_SHA}-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}" \
GAME_BASE_PATH="/releases/${GITHUB_SHA}-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}/" \
node .funnygames/build.mjs
```

The adapter validates the exact lowercase SHA40/run/attempt and matching release
prefix before changing output. It copies `public/` into `dist/`, moves `src/` to
`app/`, and minifies the staged JS/CSS using esbuild without renaming identifiers
(the classic-script globals and module load order are part of the game contract).
Development and the original Netlify/PWA source remain unchanged.

Publish only `dist/` under the paired immutable release prefix. `index.html` is
the entry point. Every runtime asset and the original fonts load locally with
relative paths. Missing objects must return 404; no router fallback is needed.
The root-scoped service worker, registration and web manifest are excluded.
This edition does not advertise installability or offline navigation caching.

This is a guest edition. Cloud Sync, Hall of Fame and online contact/waitlist
controls are unavailable and say so. Firebase/App Check/reCAPTCHA and EmailJS
scripts/configuration are excluded. Victory retains game scoring and local
progression but never offers or automatically attempts an online submission.
Daily Challenge still uses the original deterministic local daily seed.
No backend, account, API key or external CDN is required for play.

Local data uses the original origin-wide `scoundrel_*` and
`dungeon_scoundrel_*` localStorage keys and `DungeonScoundrelDB` IndexedDB name.
Keep the game host stable across releases. Release IDs never enter storage
keys. The game saves lifetime stats, unlocks, achievements and tutorial/intro
preferences; an active run remains in memory, matching upstream behavior.
The original audio settings are not persisted.

The original MIT notice ships as `LICENSE.txt`; credits remain visible in the
menu. Original fonts are vendored under `.funnygames/fonts/` from a pinned
Google Fonts commit, with SHA-256 inventory and complete SIL OFL notices. They
ship under `fonts/`, and `notices/fonts.md` records provenance. No image-generation
pipeline, provider key, developer script or backend configuration is shipped.

The workflow builds PRs without production secrets, packages and checks one
immutable artifact, and passes that same artifact to the existing shared
publisher on main. All shared infra references pin the same reviewed full SHA.

The shared `checkDungeonScoundrel` profile starts Classic, chooses the Scoundrel,
draws a chamber, clicks a regular card and verifies changed stats. It ends the
run using Give Up, reloads and checks real saved progression. Then it starts
Adventure, dismisses the real intro, selects a reachable map node, resolves a
card and verifies saved introduction preferences after reload. The standard
infra harness rejects all external and out-of-release runtime requests.

For local cross-release storage and victory-gate regression verification:

```sh
node .funnygames/verify.mjs /path/to/funny-games-infra
```

This requires the built `dist/`, the shared gameplay module and installed infra
Playwright/browser dependencies. It serves exact files at two release prefixes
on one host, repeats the gameplay profile and verifies retention on the second
prefix. It separately invokes the existing victory boundary to assert that the
online submit control is absent. The original `tests/smoke.mjs` remains an
additional upstream gameplay/layout check and requires Playwright.
