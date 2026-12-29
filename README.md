# Usage Meter for OpenCode (Rune)

Usage Meter shows session speed, token and cost charts, CSV exports, and plan limits.
The session header shows speed and the selected model’s quota as a percentage.
Optional title-bar meters are off by default. Enable them in Settings → Usage
for a Go ring, Claude vertical bars and ChatGPT horizontal bars. Hover for
percentages and reset times. On a Mac with the sidebar layout, turning them on
adds a bar at the top of the window; turning them off removes it.
Choose **Open Usage Meter** in the command palette or **Settings → Usage** for the report.

The left sidebar shows Claude, GPT and OpenCode Go quotas. Go includes the
5-hour, weekly and monthly windows. Hover for reset times. Switch between
remaining and used percentages in Settings → Usage. Token counts are in the report.
Click **−** to show one compact meter per provider. Click anywhere on the compact
card to expand it. Usage Meter remembers the choice. Compact meters show each plan’s shortest
available window: 5 hours first, then weekly, then monthly.
Hover for individual percentages and reset times. Click the expanded meters for details.

## Install

Extract the `opencode-usage-meter` folder into the plugin directory on the computer running
Rune (contract 1.22). Check that `opencode-usage-meter/plugin.toml` is directly inside it.

- macOS: `~/Library/Application Support/rune-opencode/plugins/`
- Linux: `~/.local/share/rune-opencode/plugins/`
- Windows: `%APPDATA%\rune-opencode\plugins\`

If Pulse (`rune-pulse`, this plugin's former name) or Go usage+ is installed, remove it first: both draw the same
things and use the same shortcut. Settings and the Console key do not carry over from Pulse. On a Mac, copy your
`remote.js` from the old folder.
Reopen Rune and enable Usage Meter. The built-in Usage dialog can stay enabled.
Remove the folder to uninstall.

## Data and permissions

Session history and Go limits come from the connected OpenCode server.
On a managed OpenCode service with Usage Meter installed, the server uses its own
`opencode api` command to read message pages. Only IDs, message types, timings,
token counts and pagination details reach the session speed chip. Look for
“Session statistics: server filtering active” in the Usage Meter log. Servers without
the Usage Meter RPC use the desktop reader, which loads full messages in small pages.
The process permission lets Usage Meter query signed-in CLIs on the Rune computer
for plans connected in OpenCode. Use matching accounts on client and server;
Usage Meter cannot always verify that they match. A remote server's CLI sign-in
alone won't supply desktop quotas.

On macOS and Linux, use the default Claude Code profile and install Python 3
for Codex app-server. Usage Meter searches `~/.local/bin`, Homebrew, `/usr/local/bin`
and PATH. Console API key storage (DPAPI), optional Console billing export
and the additional Codex CLI history import are Windows-only. The network
permission supports that opt-in Console integration with `opencode.ai`.

## Optional Mac-to-server quota lookup

For server quota lookup, run `node scripts/deploy.mjs --server` in a checkout on the trusted server. It installs
the three `scripts/*-quota.cjs` helpers and the modules they need in `~/.local/lib/opencode-usage-meter/`.
It needs `~/.local/bin/node`,
Python 3 for Codex, and a signed-in CLI for each plan. Claude limits come
from the server's default Claude Code profile.
Set `destination` in the Mac's `remote.js` to the verified SSH `user@host`.
An empty destination uses the local CLI. SSH requires a known host and
noninteractive authentication. When OpenCode provides a ChatGPT identity,
Usage Meter sends it over stdin to check the server account. When it doesn't,
the displayed limits belong to the server's default Codex account.

If the connected server returns null for Console limits, the SSH helper uses
`~/.opencode/bin/opencode auth export opencode-go` in memory on the SSH host.
It sends the active Go key only to `https://opencode.ai/inference/go/v1/usage`
and returns meter values to the Mac. Configure the SSH host for your own account.

## Development

```bash
npm install
npm run check # lint + node --test + node scripts/check.mjs
```

Tests need Linux or macOS with Python 3. Update goldens only for intended visual changes:
`UPDATE_GOLDEN=1 node --test`.

On the machine that runs the OpenCode server, `node scripts/deploy.mjs --opencode` installs the plugin in
`~/.config/opencode/plugins/opencode-usage-meter`, and the server (2.6.6 or later) delivers it to the desktop apps connected to
it. The app asks for approval again after each update. A copy installed on the Mac itself takes priority, so remove
that one first, and keep its `remote.js` in the server's folder.

Deploy the plugin to a Mac over SSH with `node scripts/deploy.mjs <ssh-host>`. Use `--server` for the quota
helpers in `~/.local/lib/opencode-usage-meter` on this machine, `--zip <file>` for an install zip with a top-level
`opencode-usage-meter/` folder, and `--dry-run` to print the plan without changing anything. Deploy refuses a dirty
tree or a failed `npm run check` unless `--force` is given. `deploy.mjs` never overwrites an existing
`remote.js` on the target, but extracting the zip over an existing Mac install replaces `remote.js`.

Rune loads the JavaScript directly. Usage Meter began as a fork of
[Go usage+](https://github.com/anak1n-twelf/opencode-rune-usage/tree/fed568408a83f525691274eba40ec9bcac15db7b).
The code has since been rewritten; most of the interface text, the icons and some smaller files are still from the
original, under its MIT license. See LICENSE for the copyright and terms.
