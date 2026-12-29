# Using a server

For when the desktop app connects to an OpenCode server on another machine.

## Install through the server

In a checkout on the server, run:

```bash
node scripts/deploy.mjs --opencode
```

This installs the plugin in `~/.config/opencode/plugins/opencode-usage-meter`, and the server (2.6.6 or later) delivers it
to the apps that connect to it. The app asks for approval again after each update.

A copy in a computer's own plugin folder takes priority over the server's, so remove that one. If you had set up its
`remote.js`, keep that file in the server's folder.

## Read quotas from the server

The app looks for the vendors' programs on the computer it runs on. A Mac can ask the server for them over SSH instead:

1. On the server, sign in to the program of each plan. It also needs `~/.local/bin/node`, and Python 3 for Codex.
2. In a checkout on the server, run `node scripts/deploy.mjs --server`. It installs the helpers in
   `~/.local/lib/opencode-usage-meter/`. Run it again after each update.
3. In the plugin's `remote.js`, set `destination` to the server's SSH `user@host`.

The Mac must already know the host and log in without a prompt. An empty `destination` uses the programs on the Mac.

Use the same accounts on both machines, because Usage Meter cannot always tell them apart. For GPT, it sends the
account OpenCode is connected to over SSH, to be checked there. When OpenCode does not give one, the limits are those of
the server's Codex account.

If the server has no Go limits to give, the helper reads the active Go key with `opencode auth export opencode-go`, sends
it only to `https://opencode.ai/inference/go/v1/usage`, and returns just the meter values.

## Update

Deploying never overwrites a `remote.js` that is already there. Extracting an install zip over the folder does.
