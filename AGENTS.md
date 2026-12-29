# Usage Meter agent notes

A plugin for the OpenCode desktop app, which is built on Rune and runs plugins in its own JavaScript engine,
Psychoscript. The app loads these CommonJS files as they are: there is no build step, no DOM and no Node.

## Layout

| Folder | What is in it |
| --- | --- |
| `init.js`, `entries.js` | Creates the stores and views and registers them with the app |
| `plans/` | Reads the limits of Claude, GPT, Antigravity and Go; `windows.js` turns them into percentages and urgency |
| `quota/` | The sidebar block and its card, the header badge and its popover |
| `session/` | The speed badge |
| `usage/` | Token counts, prices and the Console client |
| `report/` | The page under Settings → Usage |
| `shared/` | Helpers for all of them |
| `locales/en.json` | Every text the user sees; the app looks for it in this place |
| `scripts/` | The checks and deploys, and the helpers that run on a server |
| `testing/host.js` | The stand-in for the app that the tests draw in |

`server.ts` runs inside the OpenCode server and `remote.js` is the user's own setting. Both stay where they are.

## Rules

- Texts go through `f.t` with a key in `locales/en.json`.
- `Date` has no local time zone. Use the UTC getters, or `usage/calendar.js` for local days.
- Build `ui.*` nodes only inside a render. A render never waits: start work with `task.*`, and subscribe to what it reads
  by calling `.Version()` on the store or signal.
- Read plan limits only for accounts connected in OpenCode, and only from the vendor's own program: `claude -p /usage`,
  `codex app-server` or `agy usage`. Never read their login files or call private endpoints.
- Two keys are handled: OpenCode Go's, on the server in `scripts/go-quota.cjs`, and the Console's, which
  `usage/console.js` stores encrypted on Windows. Never print or log either.
- From session files take only token counts, never what was said.
- Never commit a real host, name, e-mail address, key, account id or personal path, also not in tests or screenshots.
- Do not add `eslint-disable` comments. The lint messages say which shared helper to use.

## Commands

```bash
npm run check                        # lint, tests and manifest
UPDATE_GOLDEN=1 node --test          # after an intended visual change; review the diff in test/golden
node scripts/embed.mjs               # after changing scripts/local-usage.cjs
node scripts/deploy.mjs --help       # all targets; --dry-run prints the plan
node scripts/deploy.mjs --opencode   # to this machine's OpenCode server
node scripts/deploy.mjs --server     # after a change in plans/ or scripts/, for Macs that ask this machine for quotas
```

Tests do not show how the app lays things out. To see that, run the app's own binary without a window: `--fixture <file>`
(`apps/desktop/assets/fixture.json` in the OpenCode repository), `--plugin-dir <folder with this one in it>`,
`--scene layout-side-tabs` and `--snap <file.png>`.

Commit one logical change at a time, with a short imperative subject.
