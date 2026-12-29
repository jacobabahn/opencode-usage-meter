// Claude plan limits, for an account connected in OpenCode as Claude Agent.
//
// They are Claude Code's answer to `/usage`, which spends no tokens. It is asked in the configuration folder OpenCode
// uses for Claude Agent, so the figures are for the same sign-in. The structured report in its output is part of the
// Agent SDK's documented format, and only recent versions signed in with claude.ai print it.

const { isTable, vals } = require("../shared/lib");
const { createPlanStore, connection } = require("./store");
const { findOnWindows, onWindows, askVendor, jsonLines, meter, isMissing, hasAny } = require("./vendorcli");

const PROVIDER = "claude-agent";
const WINDOWS = { session: "rolling", weekly_all: "weekly" };

// Reads the configuration folder from its input. Loads no settings, hooks or MCP servers and saves no session.
const SCRIPT = [
  ...findOnWindows("claude"),
  "$folder = [Console]::In.ReadToEnd().Trim()",
  String.raw`if ($folder -match '^~($|[\\/])') { $folder = $env:USERPROFILE + $folder.Substring(1) }`,
  "if ($folder) { $env:CLAUDE_CONFIG_DIR = $folder }",
  "$null | & $program -p /usage --output-format stream-json --verbose --no-session-persistence --strict-mcp-config --setting-sources= | Where-Object { $_ -like '*usage_report*' }",
  "exit $LASTEXITCODE",
].join("; ");

// The folder set for Claude Agent in OpenCode's provider list, the first of several. Empty for Claude Code's default.
function folderOf(providers) {
  const agent = vals(providers?.data).find((provider) => isTable(provider) && provider.id === PROVIDER);
  const [folder] = [agent?.settings?.configDir].flat();
  return typeof folder === "string" ? folder.trim() : "";
}

function parse(text) {
  if (isMissing(text)) return { error: "missing" };
  const reports = jsonLines(text).map((message) => message.usage_report).filter(isTable);
  const meters = {};
  for (const { rate_limits: limits } of reports) {
    for (const limit of vals(limits?.limits)) {
      const name = WINDOWS[limit?.kind];
      if (name && typeof limit.percent === "number") meters[name] = meter(limit.percent, Date.parse(limit.resets_at));
    }
  }
  if (hasAny(meters)) return { meters };
  // Only a claude.ai sign-in gets a report. An empty one means the limits were asked for too often: worth another try.
  return { error: reports.length > 0 ? "network" : "signin" };
}

function createClaude(ctx) {
  return createPlanStore(ctx, {
    async locate(get) {
      if (!connection(await get("/api/integration"), PROVIDER, "external")) return undefined;
      const folder = folderOf(await get("/api/provider"));
      return { key: "claude:" + folder, folder };
    },
    async read({ folder }) {
      // Off Windows the folder may be one on a remote server; a folder here by that name could be another account's.
      if (folder && !onWindows(ctx)) return { error: "account" };
      return askVendor(ctx, "claude", { script: SCRIPT, shell: require("./unix").claude, input: folder, parse });
    },
  });
}

module.exports = { PROVIDER, SCRIPT, folderOf, parse, new: createClaude };