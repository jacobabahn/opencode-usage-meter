// Asks a vendor's own command-line program for its plan limits. Where it runs depends on the computer: PowerShell on
// Windows, a shell elsewhere, or the server over SSH when a Mac has one configured.

const Loader = require("../shared/loader");

const seconds = { claude: 45, gpt: 40, agy: 30 };

// The start of a PowerShell script that needs `name`: leaves its path in $program, or prints "none" and stops.
function findOnWindows(name) {
  return [
    "$ErrorActionPreference = 'Stop'",
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8",
    `$found = Get-Command ${name}.exe, ${name}.cmd -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1`,
    `$program = if ($found) { $found.Source } else { Join-Path $env:USERPROFILE '.local\\bin\\${name}.exe' }`,
    "if (-not (Test-Path -LiteralPath $program)) { 'none'; exit 0 }",
    "Set-Location -LiteralPath $env:USERPROFILE",
  ];
}

const onWindows = (ctx) => ctx.GetService("App").Platform === "windows";

/**
 * `{ meters }` or `{ error }` from the program behind `plan` ("claude", "gpt" or "agy"). `script` is what Windows
 * runs and `shell` its counterpart; both read `input` and print what `parse` understands. `identity` is the account
 * the answer must belong to, for a server that has to check it there.
 */
async function askVendor(ctx, plan, { script, shell, input, identity, parse }) {
  const process = ctx.GetService("Process");
  const { destination } = require("../remote");
  if (destination && ctx.GetService("App").Platform === "macos") {
    return require("./lookup")(process, destination, plan, identity);
  }
  const command = onWindows(ctx)
    ? { program: "powershell.exe", args: ["-NoProfile", "-NonInteractive", "-Command", script] }
    : { program: "/bin/sh", args: ["-c", shell] };
  const answer = await Loader.run(process, { ...command, stdin: input ?? "", timeout: seconds[plan] });
  return answer.ok ? parse(answer.stdout) : { error: "network" };
}

// Each line of a program's output that is a JSON object.
function jsonLines(text) {
  const found = [];
  for (const line of String(text).split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    try {
      found.push(JSON.parse(line));
    } catch {
      // A line that only looks like JSON: status output.
    }
  }
  return found;
}

// A meter from a percentage used. Without a usable `resetsAt` the window has not started.
function meter(percent, resetsAt) {
  return { percent, limited: percent >= 100, resetsAt: Number.isFinite(resetsAt) ? resetsAt : undefined };
}

const isMissing = (text) => String(text).trim() === "none";
const hasAny = (record) => Object.keys(record).length > 0;

module.exports = { findOnWindows, onWindows, askVendor, jsonLines, meter, isMissing, hasAny };