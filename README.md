# Usage Meter

A plugin for the OpenCode desktop app that shows what is left of your plans and what your tokens would cost at API prices.

- **Sidebar:** a meter for each connected plan (Claude, GPT, Antigravity and OpenCode Go), showing the limit closest to
  running out. Click it for every limit and when it resets.
- **Session header:** the current session's speed, and what is left of the plan you are using.
- **Settings → Usage:** tokens and cost by day and by model, every quota, and a graph of the last year. Mod+Alt+U opens it.

Costs are estimates from list prices, not what you were billed.

## Install

Clone this repository into the app's plugin folder, then restart OpenCode and enable Usage Meter.

| System | Plugin folder |
| --- | --- |
| macOS | `~/Library/Application Support/rune-opencode/plugins/` |
| Linux | `~/.local/share/rune-opencode/plugins/` |
| Windows | `%APPDATA%\rune-opencode\plugins\` |

```bash
git clone https://github.com/jacobabahn/opencode-usage-meter
```

It needs a version of the app with plugin contract 1.22. To uninstall, delete the folder.

## Showing your quotas

A plan appears once it is connected in OpenCode. OpenCode Go needs nothing else. The others are read from the vendor's own
command-line program, which must be installed and signed in to the same account:

| Plan | Program |
| --- | --- |
| Claude | Claude Code, with its default profile |
| GPT | Codex CLI, and Python 3 on macOS and Linux |
| Antigravity | `agy` |

If those programs are on a server and not on your computer, see [Using a server](docs/server.md).

## Counting use outside OpenCode

Tokens and cost cover what you do in OpenCode. To add Claude Code, Codex and Antigravity sessions on macOS or Linux, run
this once in the cloned folder. It needs Node.js:

```bash
node scripts/deploy.mjs --server
```

On Windows, Codex sessions are counted without it, and the others are not.

## Permissions

- **Process** runs the programs above to ask for your limits, and counts tokens in the session files described
  above. Only daily totals per model are kept, never what was said. It does not read those programs' login files.
- **Network** is for the optional Console connection to `opencode.ai`, which adds usage from your other devices. It is
  available on Windows only.

## Development

```bash
npm install
npm run check
```

The tests need Linux or macOS with Python 3. [AGENTS.md](AGENTS.md) has the project's rules and deploy commands.

## License

[MIT](LICENSE)
