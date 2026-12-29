// A stub Rune host for tests: loads init.js, records its contributions and renders them to plain trees.
const Module = require("node:module");
const path = require("node:path");

const NOW = Date.parse("2026-12-21T06:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const ui = new Proxy({}, { get: (_, type) => (...args) => ({ type, args }) });
const load = Module._load;
Module._load = function patched(name, ...rest) {
  if (name === "@opencode/ui") return ui;
  if (name === "@opencode/plugin") return { defineWindow: (setup) => setup };
  return load.call(this, name, ...rest);
};

const reset = (ms) => new Date(NOW + ms).toISOString();
const usage = (providerID, id, input, cost) => ({
  model: { id, providerID, name: id.toUpperCase() }, steps: 3, cost,
  tokens: { input, output: 200, reasoning: 50, cache: { read: 4000, write: 100 } },
});
const STATS = {
  sessions: 2, prompts: 4, steps: 9, subagents: 1, activeDays: 3, streak: 2, cost: 1,
  tokens: { input: 1000, output: 400, reasoning: 100, cache: { read: 8000, write: 200 } },
  models: [usage("opencode-go", "ds", 700, 1), usage("openai", "gpt", 900, 0), usage("claude-agent", "opus", 300, 0)],
  tools: { mode: "detail", totals: { calls: 10, succeeded: 9 }, usage: [{ name: "bash", calls: 7, succeeded: 6, failed: 1, durationP50: 1500 }, { name: "read", calls: 3, succeeded: 3, failed: 0, durationP50: 20 }] },
  activity: [{ date: "2026-12-20", steps: 5 }, { date: "2026-12-21", steps: 9 }],
};
const MESSAGES = [
  { id: "a", type: "user", time: { created: 0 } },
  { id: "b", type: "assistant", time: { created: 0, firstToken: 500, streamed: 2500, completed: 2600 }, tokens: { output: 200, reasoning: 0 } },
  { id: "c", type: "assistant", time: { created: 3000, firstToken: 3500, streamed: 5500, completed: 5600 }, tokens: { output: 300, reasoning: 20 } },
];
const CLAUDE = JSON.stringify({ usage_report: { rate_limits: { limits: [
  { kind: "session", percent: 24, resets_at: reset(HOUR) }, { kind: "weekly_all", percent: 80, resets_at: reset(3 * DAY) }] } } });
const CODEX = '{"id":2,"result":{"account":{"type":"chatgpt"}}}\n' + JSON.stringify({ id: 3, result: { rateLimits: {
  primary: { usedPercent: 95, windowDurationMins: 300, resetsAt: (NOW + HOUR) / 1000 },
  secondary: { usedPercent: 11, windowDurationMins: 10080, resetsAt: (NOW + 2 * DAY) / 1000 } } } });

function respond(url) {
  if (url.includes("/usage/limits")) return { ok: true, status: 200, json: { data: { go: {
    rolling: { percent: 10, resetsAt: NOW + HOUR }, weekly: { percent: 55, resetsAt: NOW + 4 * DAY }, monthly: { percent: 30, resetsAt: NOW + 20 * DAY } } } } };
  if (url.includes("/session/stats")) {
    const tools = /[?&]tools=([^&]+)/.exec(url)?.[1] ?? "summary";
    if (tools === "none") return { ok: true, status: 200, json: { data: { ...STATS, tools: { mode: "none" } } } };
    if (tools === "summary") return { ok: true, status: 200, json: { data: { ...STATS, tools: { mode: "summary", totals: STATS.tools.totals } } } };
    return { ok: true, status: 200, json: { data: STATS } };
  }
  if (url.includes("/api/integration")) return { ok: true, status: 200, json: { data: [
    { id: "openai", connections: [{ type: "credential", id: "g", method: "oauth" }] },
    { id: "claude-agent", connections: [{ type: "credential", id: "c", method: "external" }] }] } };
  if (url.includes("/message")) return { ok: true, status: 200, json: { data: MESSAGES, cursor: {} } };
  return { ok: true, status: 200, json: { data: [] } };
}

const MODELS = { json: { data: [
  { id: "ds", providerID: "opencode-go", name: "DS", cost: [{ input: 1, output: 2, cache: { read: 0.1, write: 0 } }] },
  { id: "gpt", providerID: "openai", name: "GPT" }, { id: "opus", providerID: "claude-agent", name: "Opus" }] } };

/** `request(url)` may override a server answer (return undefined for the default) or throw. */
function createHost(options = {}) {
  const requests = [];
  const calls = [];
  const record = (name, args) => {
    calls.push({ name, args });
  };
  const timers = [];
  let dirty = false;
  let now = NOW;
  const signal = () => { let v = 0; return { Fire: () => { v += 1; dirty = true; }, Version: () => v }; };
  const errors = [];
  // The host's async calls need a task or a handler. A render has neither, so reads may not start inside one.
  let rendering = false;
  const run = (fn) => { Promise.resolve().then(fn).catch((err) => errors.push(err)); };
  // Waits of a second or more are the polling clocks: they never fire on their own.
  global.task = { spawn: run, defer: run, delay: () => {}, wait: (s) => new Promise((done) => { if (s < 1) setTimeout(done, 1); else timers.push(done); }) };
  const stores = {};
  const routed = options.routed === false ? undefined : { id: "s1", directory: "/w" };
  const services = {
    I18n: { T: (key, args) => (args ? key + JSON.stringify(args) : key), Number: (v) => String(v), Date: (ms, style) => style + ":" + new Date(ms).toISOString() },
    Sessions: { Routed: () => routed, Get: (id) => ({ id, serverId: "srv", messagesVersion: 1, providerId: "opencode-go" }) },
    Composer: { Model: () => ({ providerId: options.provider ?? "openai", modelId: options.model }) },
    System: {
      Now: () => now, UtcOffset: () => 0, RandomId: () => "rid", Reveal() {},
      OpenExternal: (...args) => record("System.OpenExternal", args),
    },
    Popover: {
      Toggle: (...args) => record("Popover.Toggle", args),
      Close: (...args) => record("Popover.Close", args),
    },
    Layout: {
      Narrow: () => false, PanelState: () => "closed",
      TogglePanel: (...args) => record("Layout.TogglePanel", args),
      OpenPanel: (...args) => record("Layout.OpenPanel", args),
      OpenSettings: (...args) => record("Layout.OpenSettings", args),
    },
    Commands: {
      Run: (...args) => {
        record("Commands.Run", args);
        return options.commandsRun ? options.commandsRun(...args) : true;
      },
    },
    Store: { Value: (name, initial) => { if (stores[name]) return stores[name]; const s = signal(); const listeners = []; let v = options.stores?.[name] ?? initial; return (stores[name] = { Get: () => v, Set: (x) => { v = x; s.Fire(); for (const fn of listeners) run(() => fn(x)); }, Version: s.Version, Changed: { Connect: (fn) => { listeners.push(fn); } } }); } },
    Theme: { Resolve: (c) => (c === "border-base" ? "#11223344" : "#112233"), IsDark: () => true, Current: () => ({ id: "t" }) },
    Images: { FromSvg: (svg) => svg, Release() {} },
    App: { Platform: "linux", PluginDataDir: () => "/data", WriteDataFileAsync: async () => ({ ok: true }) },
    Process: { RunAsync: options.process ?? (async (spec) => {
      const cmd = spec.args.join(" ");
      if (cmd.includes("local-usage.cjs")) return { ok: true, stdout: '{"ok":true}' };
      return { ok: true, stdout: cmd.includes("app-server") ? CODEX : CLAUDE };
    }) },
    Http: { FetchAsync: async () => ({ ok: false, status: 0 }) },
    Server: { EncodeUri: encodeURIComponent, Resource: (url) => (url.startsWith("/api/model") ? MODELS : { json: { data: [] } }),
      RequestAsync: async (_method, url) => { if (rendering) errors.push(new Error("read started inside a render: " + url)); requests.push(url); return options.request?.(url) ?? respond(url); } },
  };
  const found = { slots: {}, popovers: {}, panels: {}, pages: {}, commands: {}, titlebar: {}, menus: {} };
  const disposers = [];
  // Every contribution now registered, as "kind.id". Unlike the host, a second one with the same id stays visible.
  const registered = [];
  const add = (kind) => (spec) => {
    const name = kind + "." + spec.id;
    found[kind][spec.id] = spec;
    registered.push(name);
    return {
      Withdraw: () => {
        const at = registered.indexOf(name);
        if (at < 0) return;
        registered.splice(at, 1);
        delete found[kind][spec.id];
      },
      Refresh: () => {},
    };
  };
  const ctx = {
    id: "opencode-usage-meter", GetService: (name) => services[name], CreateSignal: signal,
    CreateEditor: () => ({ Text: () => "", SetText() {} }), Disposing: { Connect: (fn) => disposers.push(fn) },
    AddSlot: add("slots"), AddPopover: add("popovers"), AddPanel: add("panels"), AddSettingsPage: add("pages"),
    AddCommand: add("commands"), AddTitlebarItem: add("titlebar"), AddMenuItem: add("menus"),
  };
  require(path.join(__dirname, "../init.js"))(ctx);
  const memos = {};
  const view = { Memo: (key, version, build) => {
    if (memos[key]?.version !== version) memos[key] = { version, node: build() };
    return memos[key].node;
  } };
  const host = {
    ...found, registered, requests, calls, stores, errors, services,
    advance: (ms) => { now += ms; },
    // Fires the polling clocks once.
    tick: () => { for (const done of timers.splice(0)) done(); },
    render: (spec, props = {}) => { rendering = true; try { return spec.render(view, props); } finally { rendering = false; } },
    actions: (spec) => spec.renderActions(view),
    // Draws, lets the reads it asked for finish, and draws again until nothing changes (or `rounds` runs out).
    settle: async (draw, rounds = 25) => {
      let tree = draw();
      for (let i = 0; i < rounds; i++) {
        dirty = false;
        await new Promise((done) => setTimeout(done, 12));
        if (!dirty) break;
        tree = draw();
      }
      return tree;
    },
    dispose: () => { for (const fn of disposers) fn(); for (const done of timers) done(); },
  };
  return host;
}

function find(node, match) {
  if (!node || typeof node !== "object") return undefined;
  if (node.type && Array.isArray(node.args) && match(node)) return node;
  for (const child of Object.values(node)) {
    const hit = find(child, match);
    if (hit) return hit;
  }
  return undefined;
}
const byKey = (tree, key) => find(tree, (n) => n.args.some((a) => a && a.key === key));
const isProps = (v) => v !== null && typeof v === "object" && !Array.isArray(v) && !Array.isArray(v.args);
// A tree as text. Consecutive style objects are merged as the host merges them and keys are sorted, so it changes
// only when what is drawn changes, not when the code that builds it is reorganised.
function plain(tree) {
  return JSON.stringify(tree, (_key, value) => {
    if (typeof value === "function") return "[fn]";
    if (value && typeof value === "object" && value.type && Array.isArray(value.args)) {
      const args = [];
      for (const arg of value.args) {
        if (isProps(arg) && args.length > 0 && isProps(args[args.length - 1])) args.push({ ...args.pop(), ...arg });
        else args.push(arg);
      }
      return { type: value.type, args };
    }
    if (isProps(value)) return Object.fromEntries(Object.entries(value).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)));
    return value;
  }, 1);
}

// The report as it settles after a press on one of its sources.
async function pickSource(host, draw, source) {
  byKey(await host.settle(draw), "gu-source:" + source).args[0].onPress();
  return host.settle(draw);
}

module.exports = { createHost, byKey, find, plain, pickSource, NOW };
