// What Antigravity, Claude Code and Codex used outside OpenCode, from their session files on this computer (or on the
// server a Mac is configured for). The script in usage/localscan.js adds the files up, so only sums reach the plugin. Windows
// does not run it yet and counts Codex alone.

const { DAY, isTable } = require("../shared/lib");
const Loader = require("../shared/loader");
const CodexScan = require("./codexscan");

const MAX_AGE = 300_000;
const TIMEOUT = 60; // seconds

const PROVIDERS = { agy: "oc-agy", claude: "claude-agent", codex: "openai" };

// A row of the helper's: day, model, variant, steps, then tokens: input, cache read, cache write, output, reasoning.
function readRow(row, providerID) {
  if (!Array.isArray(row) || row.length < 9) return undefined;
  const [day, id, variant] = row;
  const at = Date.parse(day + "T00:00:00.000Z");
  const figures = row.slice(3, 9).map(Number);
  if (typeof id !== "string" || !id || ![at, ...figures].every(Number.isFinite)) return undefined;
  const [steps, ...counts] = figures;
  const [input, read, write, output, reasoning] = counts.map((n) => Math.max(0, n));
  const model = { id, providerID, ...(variant && typeof variant === "string" ? { variant } : {}) };
  return { at, usage: { model, steps, cost: 0, tokens: { input, output, reasoning, cache: { read, write } } } };
}

// The helper's answer as rows per program, undefined for one that is not installed. Undefined when it is no answer.
function parse(text) {
  const answer = String(text ?? "").trim();
  let json = {};
  if (answer !== "none") {
    try {
      json = JSON.parse(answer);
    } catch {
      return undefined; // Something else was printed.
    }
    if (!isTable(json) || json.ok !== true) return undefined;
  }
  const rows = {};
  for (const [name, providerID] of Object.entries(PROVIDERS)) {
    rows[name] = Array.isArray(json[name]) ? json[name].map((row) => readRow(row, providerID)).filter(Boolean) : undefined;
  }
  return rows;
}

// The usages of each UTC day in `starts`.
function perDay(rows, starts) {
  return rows && starts.map((from) => rows.filter(({ at }) => at >= from && at < from + DAY).map(({ usage }) => usage));
}

function createLocalUsage(ctx, onChange) {
  const process = ctx.GetService("Process");
  const system = ctx.GetService("System");
  const platform = ctx.GetService("App").Platform;
  let startedAt;
  let disposed = false;
  // `agy`, `claude` and `codex` are the rows of the last good read. `codexOnly`: nothing else is read here.
  const self = { agy: undefined, claude: undefined, codex: undefined, loading: false, failed: false, codexOnly: platform === "windows" };

  async function run(program, args, stdin = "") {
    const answer = await Loader.run(process, { program, args, stdin, timeout: TIMEOUT });
    return answer.ok ? answer.stdout : undefined;
  }

  async function scan() {
    if (self.codexOnly) {
      const codex = CodexScan.parse(await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", CodexScan.SCRIPT]));
      return codex && { codex };
    }
    const { destination } = require("../remote");
    if (!destination || platform !== "macos") return parse(await run("/bin/sh", ["-c", require("../plans/unix").usage], require("./localscan")));
    const answer = await require("../plans/lookup").usage(process, destination);
    return answer.ok ? parse(answer.stdout) : undefined;
  }

  async function read() {
    const rows = await scan();
    if (disposed) return;
    self.loading = false;
    self.failed = rows === undefined;
    Object.assign(self, rows);
    onChange();
  }

  // For renders and refreshes: starts a read when the last one is old, or anyway with `force`. Never waits.
  self.want = function want(force) {
    const now = system.Now();
    if (self.loading || (!force && startedAt !== undefined && now - startedAt < MAX_AGE)) return;
    startedAt = now;
    self.loading = true;
    task.defer(read);
  };

  ctx.Disposing.Connect(() => {
    disposed = true;
  });
  return self;
}

module.exports = { parse, perDay, new: createLocalUsage };