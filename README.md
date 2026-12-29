# Usage Meter for OpenCode (Rune)

Usage Meter shows session speed, token and cost charts, CSV exports, and plan limits.
The session header shows speed and the selected model’s quota as a percentage.
Optional title-bar meters are off by default. Enable them in Settings → Usage
for a Go ring, Claude vertical bars and ChatGPT horizontal bars. Hover for
percentages and reset times. On a Mac with the sidebar layout, turning them on
adds a bar at the top of the window; turning them off removes it.
Choose **Show the usage report** in the command palette, press Mod+Alt+U or open **Settings → Usage** for the report.
It ends with a graph of the last year's activity.

The left sidebar shows Claude, GPT and OpenCode Go quotas. Go includes the
5-hour, weekly and monthly windows. Hover for reset times. Switch between
remaining and used percentages in Settings → Usage. Token counts are in the report.
Click **−** to show one compact meter per provider and **+** for every window.
Usage Meter remembers the choice. Compact meters show each plan’s shortest
available window: 5 hours first, then weekly, then monthly.
Hover for individual percentages and reset times. Click the meters to open **Settings → Usage → Quotas**.

## Install

Extract the `opencode-usage-meter` folder into the plugin directory on the computer running
Rune (contract 1.22). Check that `opencode-usage-meter/plugin.toml` is directly inside it.

- macOS: `~/Library/Application Support/rune-opencode/plugins/`
- Linux: `~/.local/share/rune-opencode/plugins/`
- Windows: `%APPDATA%\rune-opencode\plugins\`

If an older copy of this plugin is installed, remove it first: it draws the same things and uses the same shortcut.
On a Mac, copy your `remote.js` from the old folder.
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

Rune loads the JavaScript directly. Usage Meter is original work released under the MIT License; see LICENSE.
