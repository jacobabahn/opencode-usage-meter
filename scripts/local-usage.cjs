// Scans local Antigravity, Claude Code and Codex CLI session files for the last 91 UTC days and prints only
// aggregate per-day, per-model token counts as JSON. No prompt, reply, path or login leaves this script.

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const DAY_MS = 86_400_000;
const DAYS = 91;
const EFFORT_SUFFIX = /-(xhigh|high|medium|low|minimal)$/;

function utcDayKey(ms) {
  return new Date(Math.floor(ms / DAY_MS) * DAY_MS).toISOString().slice(0, 10);
}

function addRow(map, day, model, variant, steps, input, cacheRead, cacheWrite, output, reasoning) {
  const key = day + "\0" + model + "\0" + (variant || "");
  let row = map.get(key);
  if (!row) {
    row = [day, model, variant || "", 0, 0, 0, 0, 0, 0];
    map.set(key, row);
  }
  row[3] += steps;
  row[4] += input;
  row[5] += cacheRead;
  row[6] += cacheWrite;
  row[7] += output;
  row[8] += reasoning;
}

function mergeRows(target, rows, sinceDay) {
  for (const r of rows) {
    if (r[0] >= sinceDay) {
      addRow(target, r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8]);
    }
  }
}

function fileHash(file) {
  return crypto.createHash("sha256").update(file).digest("hex").slice(0, 16);
}

function loadCache(cacheFile) {
  if (!cacheFile) return { files: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
    if (parsed && typeof parsed.files === "object" && parsed.files !== null) return parsed;
  } catch {
    // Missing or corrupt cache: rebuild cleanly.
  }
  return { files: {} };
}

function saveCache(cacheFile, cache) {
  if (!cacheFile) return;
  try {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify(cache));
  } catch {
    // Cache is purely an optimization; ignore write errors.
  }
}

// Walks a file line by line without building an array of all lines, invoking `onLine` only for lines
// containing at least one of the fast substring markers.
function scanLines(file, markers, onLine) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return; // Unreadable or deleted mid-scan.
  }
  let pos = 0;
  const len = text.length;
  while (pos < len) {
    let end = text.indexOf("\n", pos);
    if (end < 0) end = len;
    if (end > pos) {
      const slice = text.slice(pos, end);
      for (let i = 0; i < markers.length; i += 1) {
        if (slice.indexOf(markers[i]) >= 0) {
          onLine(slice);
          break;
        }
      }
    }
    pos = end + 1;
  }
}

function walkJsonl(dir, sinceMs, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return; // Missing or unreadable directory.
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkJsonl(full, sinceMs, out);
    } else if (entry.isFile() && entry.name.endsWith(".jsonl")) {
      try {
        const st = fs.statSync(full);
        if (st.mtimeMs >= sinceMs) out.push({ file: full, mtime: st.mtimeMs, size: st.size });
      } catch {
        // File vanished during walk.
      }
    }
  }
}

function cachedScan(item, cache, nextCache, scanFile) {
  const id = fileHash(item.file);
  const hit = cache.files[id];
  if (hit && hit.m === item.mtime && hit.s === item.size && Array.isArray(hit.r)) {
    nextCache.files[id] = hit;
    return hit.r;
  }
  const rows = scanFile(item.file);
  nextCache.files[id] = { m: item.mtime, s: item.size, r: rows };
  return rows;
}

function scanAntigravityFile(file) {
  const map = new Map();
  scanLines(file, ['"PLANNER_RESPONSE"'], (line) => {
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      return; // Ignore truncated or malformed JSONL line.
    }
    if (obj.type !== "PLANNER_RESPONSE" || typeof obj.model !== "string" || !obj.model) return;
    const at = Date.parse(obj.created_at);
    if (!Number.isFinite(at)) return;
    const input = Number(obj.input_tokens) || 0;
    const cacheRead = Number(obj.cache_read_tokens) || 0;
    const cacheWrite = Number(obj.cache_write_tokens) || 0;
    const output = Number(obj.output_tokens) || 0;
    if (input + cacheRead + cacheWrite + output <= 0) return;
    const slash = obj.model.lastIndexOf("/");
    const bare = slash >= 0 ? obj.model.slice(slash + 1) : obj.model;
    const match = EFFORT_SUFFIX.exec(bare);
    const model = match ? bare.slice(0, -match[0].length) : bare;
    const variant = match ? match[1] : "";
    addRow(map, utcDayKey(at), model, variant, 1, input, cacheRead, cacheWrite, output, 0);
  });
  return [...map.values()];
}

function scanAntigravity(home, sinceMs, sinceDay, cache, nextCache) {
  const base = path.join(home, ".gemini", "antigravity-cli", "brain");
  let dirs;
  try {
    dirs = fs.readdirSync(base, { withFileTypes: true });
  } catch {
    return undefined; // Antigravity CLI not present on this host.
  }
  const map = new Map();
  for (const entry of dirs) {
    if (!entry.isDirectory()) continue;
    const file = path.join(base, entry.name, ".system_generated", "logs", "transcript.jsonl");
    let st;
    try {
      st = fs.statSync(file);
    } catch {
      continue; // Conversation has no transcript.jsonl.
    }
    if (st.mtimeMs < sinceMs) continue;
    mergeRows(map, cachedScan({ file, mtime: st.mtimeMs, size: st.size }, cache, nextCache, scanAntigravityFile), sinceDay);
  }
  return [...map.values()];
}

function scanClaudeFile(file) {
  const byMessage = new Map();
  let anon = 0;
  scanLines(file, ['"usage"'], (line) => {
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      return; // Ignore truncated or malformed JSONL line.
    }
    const msg = obj && obj.message;
    const u = msg && msg.usage;
    const model = msg && typeof msg.model === "string" ? msg.model : "";
    if (!u || !model || model === "<synthetic>") return;
    const at = Date.parse(obj.timestamp);
    if (!Number.isFinite(at)) return;
    const input = Number(u.input_tokens) || 0;
    const cacheRead = Number(u.cache_read_input_tokens) || 0;
    const cacheWrite = Number(u.cache_creation_input_tokens) || 0;
    const output = Number(u.output_tokens) || 0;
    if (input + cacheRead + cacheWrite + output <= 0) return;
    const id = msg.id || obj.requestId || "a:" + ++anon;
    const prev = byMessage.get(id);
    if (!prev || output >= prev.output) {
      byMessage.set(id, { day: utcDayKey(at), model, input, cacheRead, cacheWrite, output });
    }
  });
  const map = new Map();
  for (const rec of byMessage.values()) {
    addRow(map, rec.day, rec.model, "", 1, rec.input, rec.cacheRead, rec.cacheWrite, rec.output, 0);
  }
  return [...map.values()];
}

function scanClaude(home, env, sinceMs, sinceDay, cache, nextCache) {
  const root = env.CLAUDE_CONFIG_DIR ? path.join(env.CLAUDE_CONFIG_DIR, "projects") : path.join(home, ".claude", "projects");
  if (!fs.existsSync(root)) return undefined;
  const files = [];
  walkJsonl(root, sinceMs, files);
  const map = new Map();
  for (const item of files) {
    mergeRows(map, cachedScan(item, cache, nextCache, scanClaudeFile), sinceDay);
  }
  return [...map.values()];
}

function scanCodexFile(file) {
  const map = new Map();
  let model = "unknown";
  let prevTotal = "";
  scanLines(file, ['"turn_context"', '"total_token_usage"'], (line) => {
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      return; // Ignore truncated or malformed JSONL line.
    }
    if (obj.type === "turn_context" && obj.payload && typeof obj.payload.model === "string") {
      model = obj.payload.model;
      return;
    }
    if (obj.type !== "event_msg" || !obj.payload || obj.payload.type !== "token_count") return;
    const info = obj.payload.info;
    if (!info || !info.total_token_usage || !info.last_token_usage) return;
    const totalKey = JSON.stringify(info.total_token_usage);
    if (totalKey === prevTotal) return;
    prevTotal = totalKey;
    const at = Date.parse(obj.timestamp);
    if (!Number.isFinite(at)) return;
    const u = info.last_token_usage;
    const rawInput = Number(u.input_tokens) || 0;
    const cached = Number(u.cached_input_tokens) || 0;
    const write = Number(u.cache_write_input_tokens) || 0;
    const rawOutput = Number(u.output_tokens) || 0;
    const reasoning = Number(u.reasoning_output_tokens) || 0;
    addRow(
      map,
      utcDayKey(at),
      model,
      "",
      1,
      Math.max(0, rawInput - cached - write),
      cached,
      write,
      Math.max(0, rawOutput - reasoning),
      reasoning,
    );
  });
  return [...map.values()];
}

function scanCodex(home, env, sinceMs, sinceDay, cache, nextCache) {
  const base = env.CODEX_HOME || path.join(home, ".codex");
  const roots = ["sessions", "archived_sessions"].map((s) => path.join(base, s)).filter((d) => fs.existsSync(d));
  if (roots.length === 0) return undefined;
  const files = [];
  for (const r of roots) walkJsonl(r, sinceMs, files);
  const map = new Map();
  for (const item of files) {
    mergeRows(map, cachedScan(item, cache, nextCache, scanCodexFile), sinceDay);
  }
  return [...map.values()];
}

function scanAll(options = {}) {
  const home = options.home || os.homedir();
  const env = options.env || process.env;
  const now = options.now ?? Date.now();
  const days = options.days ?? DAYS;
  const sinceMs = Math.floor(now / DAY_MS) * DAY_MS - (days - 1) * DAY_MS;
  const sinceDay = utcDayKey(sinceMs);
  const cacheFile = options.cacheFile === false ? undefined : options.cacheFile || path.join(home, ".cache", "opencode-usage-meter", "local-usage-v1.json");
  const cache = loadCache(cacheFile);
  const nextCache = { files: {} };
  const result = {
    ok: true,
    agy: scanAntigravity(home, sinceMs, sinceDay, cache, nextCache),
    claude: scanClaude(home, env, sinceMs, sinceDay, cache, nextCache),
    codex: scanCodex(home, env, sinceMs, sinceDay, cache, nextCache),
  };
  saveCache(cacheFile, nextCache);
  return result;
}

if (require.main === module) {
  process.stdout.write(JSON.stringify(scanAll()) + "\n");
}

module.exports = { scanAll, scanAntigravity, scanClaude, scanCodex };
