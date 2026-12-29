# Usage Meter agent notes

Usage Meter is a CommonJS plugin for the Rune desktop app (Psychoscript). Rune loads `init.js` and the other `.js`
files directly: there is no build step and no DOM. It began as an MIT fork of Go usage+ 0.5.0;
the code was rewritten, but interface text and icons remain, so keep the original notice in `LICENSE`.
`plugin.toml` declares contract `1.22` and the `network` and `process` capabilities.

## Rules you cannot infer from the code alone

- Every user-facing string goes through `f.t` (the host `I18n:T`), with keys present in both
  `locales/en.json` and `locales/es.json`.
- Psychoscript's `Date` has no local time zone. Use UTC getters or `System.UtcOffset`; day buckets start at
  local midnight from `System.UtcOffset`.
- Build `ui.*` nodes only inside a real render. Renders never `await`: schedule work with `task.*` and
  subscribe to stores/signals through `.Version()` in the render body (the `const _ = ...Version()` pattern).
- Plan limits come from the vendor's own CLI (`claude -p /usage`, `codex app-server`'s documented methods),
  only for accounts connected in OpenCode. Never read login files (`.credentials.json`, `auth.json`) or call
  private endpoints (`api/oauth/usage`, `wham/usage`). The one key in use is OpenCode Go's, in `scripts/go-quota.cjs` on the server.
- Lint (`eslint.config.mjs`) routes host calls through `loader.js`, shared helpers through `lib.js`, and
  level colours through `Windows.levelColor(level, calm)`. Do not add `eslint-disable` comments.
- Never commit a real host, user name, e-mail address, API key, account id or personal path in source,
  tests, fixtures or screenshots.

## Check, goldens and deploy

```bash
npm install
npm run check              # lint + node --test + node scripts/check.mjs
UPDATE_GOLDEN=1 node --test  # only for intended visual changes; review test/golden diff
node scripts/deploy.mjs --opencode   # this machine's OpenCode server, which delivers it to connected apps
node scripts/deploy.mjs <ssh-host>   # Mac plugin folder; refuses dirty tree/failed check unless --force
node scripts/deploy.mjs --server     # quota helpers into ~/.local/lib/opencode-usage-meter
node scripts/deploy.mjs --zip <file> # install zip with top-level opencode-usage-meter/
node scripts/deploy.mjs --dry-run ... # print the plan, change nothing
```

`deploy.mjs` keeps an existing `remote.js` on the target; extracting the zip over an existing Mac install
does replace it. It removes only files this repository once had. Commit in short imperative subjects, one logical change per commit.
