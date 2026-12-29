// ChatGPT plan limits, for an account connected in OpenCode with ChatGPT; an API key has none.
//
// Codex answers for them through `codex app-server`, its documented interface for other programs, without running a
// model. It goes by its own sign-in, which can be another account than OpenCode's: then nothing is shown.

const { isTable } = require("../shared/lib");
const { createPlanStore, connection } = require("./store");
const { findOnWindows, askVendor, jsonLines, meter, isMissing, hasAny } = require("./vendorcli");

const VERSION = "0.6.0"; // the same as in plugin.toml
const PROVIDERS = ["openai", "openai-codex"];
const ACCOUNT = 2;
const LIMITS = 3;

// The conversation with the app server, a message per line. The first has to be answered before the rest are sent.
function requests() {
  const clientInfo = { name: "opencode_usage_meter", title: "Usage Meter for OpenCode", version: VERSION };
  return [
    { id: 1, method: "initialize", params: { clientInfo } },
    { method: "initialized" },
    { id: ACCOUNT, method: "account/read", params: { refreshToken: false } },
    { id: LIMITS, method: "account/rateLimits/read" },
  ].map((message) => JSON.stringify(message)).join("\n");
}

// Codex leaves when its input ends, so the script holds it open until both answers are out or 20 seconds are over. A
// .cmd file cannot be started directly.
const SCRIPT = [
  ...findOnWindows("codex"),
  "$ask = [Console]::In.ReadToEnd().Trim() -split '\\r?\\n'",
  "$start = New-Object Diagnostics.ProcessStartInfo $program, 'app-server'",
  "if ($program -like '*.cmd') { $start.FileName = $env:ComSpec; $start.Arguments = '/d /c codex.cmd app-server' }",
  "$start.UseShellExecute = $false",
  "$start.CreateNoWindow = $true",
  "$start.RedirectStandardInput = $true",
  "$start.RedirectStandardOutput = $true",
  "$start.StandardOutputEncoding = [Text.Encoding]::UTF8",
  "$codex = [Diagnostics.Process]::Start($start)",
  "$until = [DateTime]::UtcNow.AddSeconds(20)",
  "$answers = 0",
  "try { $codex.StandardInput.WriteLine($ask[0]); while ($answers -lt 2) { " +
    [
      "$next = $codex.StandardOutput.ReadLineAsync()",
      "$rest = [int][Math]::Max(0, ($until - [DateTime]::UtcNow).TotalMilliseconds)",
      "if (-not $next.Wait($rest) -or $null -eq $next.Result) { break }",
      "$id = if ($next.Result -match '^\\{\\x22id\\x22:(\\d+)[,}]') { $Matches[1] } else { '' }",
      "if ($id -eq '1') { $ask | Select-Object -Skip 1 | ForEach-Object { $codex.StandardInput.WriteLine($_) } }",
      `if ($id -eq '${ACCOUNT}' -or $id -eq '${LIMITS}') { $next.Result; $answers += 1 }`,
    ].join("; ") +
    " } } finally { $codex.StandardInput.Close(); if (-not $codex.WaitForExit(3000)) { & taskkill.exe /T /F /PID $codex.Id | Out-Null } }",
].join("; ");

// Codex names its windows by rank. Their length says what they are; the rank decides where it is not given.
function windowName(limit, rank) {
  const days = limit.windowDurationMins / (24 * 60);
  if (!Number.isFinite(days)) return rank;
  if (days < 3) return "rolling";
  return days < 20 ? "weekly" : "monthly";
}

const mail = (value) => (typeof value === "string" && value.includes("@") ? value.toLowerCase() : undefined);

// Why an account's limits cannot be shown for the one OpenCode holds, or undefined when they can.
function mismatch(account, identity) {
  if (!isTable(account)) return "signin";
  if (account.type !== "chatgpt") return "apikey";
  const [theirs, ours] = [mail(account.email), mail(identity)];
  return theirs && ours && theirs !== ours ? "account" : undefined;
}

function parse(text, identity) {
  if (isMissing(text)) return { error: "missing" };
  const results = new Map(jsonLines(text).map((message) => [message.id, message.result]));
  if (!isTable(results.get(ACCOUNT))) return { error: "network" };
  const error = mismatch(results.get(ACCOUNT).account, identity);
  if (error) return { error };

  const answer = results.get(LIMITS);
  const limits = answer?.rateLimitsByLimitId?.codex ?? answer?.rateLimits;
  const meters = {};
  for (const [rank, limit] of [["rolling", limits?.primary], ["weekly", limits?.secondary]]) {
    if (typeof limit?.usedPercent !== "number") continue;
    meters[windowName(limit, rank)] = meter(limit.usedPercent, typeof limit.resetsAt === "number" ? limit.resetsAt * 1000 : NaN);
  }
  return hasAny(meters) ? { meters } : { error: "network" };
}

function createGpt(ctx) {
  return createPlanStore(ctx, {
    async locate(get) {
      const found = connection(await get("/api/integration"), "openai", "oauth");
      const identity = found?.experimental?.identity;
      // Signing in again can put another account behind the same connection id.
      return found && { key: ["gpt", found.id, identity ?? ""].join(":"), identity };
    },
    read: ({ identity }) =>
      askVendor(ctx, "gpt", {
        script: SCRIPT,
        shell: require("./unix").codex,
        input: requests(),
        identity,
        parse: (text) => parse(text, identity),
      }),
  });
}

module.exports = { VERSION, SCRIPT, isProvider: (id) => PROVIDERS.includes(id), requests, parse, new: createGpt };