const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Plans = require("../plans/store");
const claude = require("../plans/claude");
const gpt = require("../plans/gpt");
const agy = require("../plans/antigravity");

const now = Date.parse("2026-12-21T06:00:00Z");
const HOUR = 3_600_000;
const integrations = (id, method) => ({ data: [{ id, connections: [{ type: "credential", id: "c1", label: "x", method }] }] });

test("Mac SSH lookup keeps identity out of the command and shows a weekly-only plan", async t => {
  const remote = require("../remote");
  const previous = remote.destination;
  remote.destination = "user@server";
  t.after(() => { remote.destination = previous; });
  const json = integrations("openai", "oauth");
  json.data[0].connections[0].experimental = { identity: "user@example.org" };
  let spec;
  const services = {
    App: { Platform: "macos" },
    System: { Now: () => now },
    Server: { RequestAsync: async () => ({ ok: true, json }) },
    Process: { RunAsync: async input => {
      spec = input;
      return { ok: true, stdout: JSON.stringify({ meters: { weekly: { percent: 9, limited: false, resetsAt: now + HOUR } } }) };
    } },
  };
  global.task = { spawn() {}, defer() {} };
  const store = gpt.new({
    GetService: name => services[name], CreateSignal: () => ({ Fire() {} }), Disposing: { Connect() {} },
  });
  await store.refresh("");
  assert.equal(spec.program, "/usr/bin/ssh");
  assert.ok(spec.args.includes("-oStrictHostKeyChecking=yes"));
  assert.ok(spec.args.includes("user@server"));
  assert.equal(spec.stdin, "user@example.org\n");
  assert.ok(!spec.args.join(" ").includes("user@example.org"));
  assert.equal(Plans.currentWindows(store.want("").meters, now)[0].left, 91);
});

test("Antigravity CLI's usage output and model group selection", async t => {
  assert.equal(agy.hasProvider({ data: [{ id: "oc-agy", name: "Antigravity (ACP)" }] }), true);
  assert.equal(agy.hasProvider({ data: [{ id: "oc-agy", enabled: false }] }), false);
  assert.equal(agy.hasProvider({ data: [{ id: "openai" }] }), false);
  const payload = JSON.stringify({
    status: "SUCCESS",
    command: {
      name: "usage",
      data: {
        groups: [
          {
            name: "Gemini Models",
            buckets: [
              { id: "gemini-weekly", window: "weekly", remaining_fraction: 0.8, reset_time: "2026-12-25T06:00:00Z" },
              { id: "gemini-5h", window: "5h", remaining_fraction: 0.4, reset_time: "2026-12-21T07:00:00Z" },
            ],
          },
          {
            name: "Claude and GPT models",
            buckets: [
              { id: "3p-weekly", window: "weekly", remaining_fraction: 1 },
              { id: "3p-5h", window: "5h", remaining_fraction: 0, reset_time: "2026-12-21T09:00:00Z" },
            ],
          },
        ],
      },
    },
  });
  const parsed = agy.parse("status noise\n" + payload);
  assert.equal(Math.round(parsed.meters.gemini.rolling.percent), 60);
  assert.equal(Math.round(parsed.meters.gemini.weekly.percent), 20);
  assert.equal(parsed.meters.thirdParty.rolling.limited, true);
  assert.equal(parsed.meters.thirdParty.weekly.percent, 0);
  assert.equal(parsed.meters.thirdParty.weekly.resetsAt, undefined);
  const groups = agy.windows(parsed.meters, now);
  assert.equal(groups.gemini[0].elapsed, 80);
  assert.equal(agy.groupForModel("gemini-neon"), "gemini");
  assert.equal(agy.groupForModel("claude-sonnet-5-5"), "thirdParty");
  assert.equal(agy.groupForModel("unknown-model"), undefined);
  assert.equal(agy.tightestGroup(groups), groups.thirdParty, "limited 3P group is tighter than 60% used Gemini");
  assert.equal(agy.windowsForModel(groups, "gemini-neon"), groups.gemini);
  assert.equal(agy.windowsForModel(groups, "claude-opus-5-5"), groups.thirdParty);
  assert.equal(agy.windowsForModel(groups, undefined), groups.thirdParty);
  assert.deepEqual(agy.parse("none\n"), { error: "missing" });
  assert.deepEqual(agy.parse('{"status":"ERROR","error":"Please sign in"}'), { error: "signin" });
  assert.deepEqual(agy.parse('{"status":"ERROR","error":"timeout"}'), { error: "network" });
  assert.deepEqual(agy.parse('{"status":"SUCCESS","command":{"name":"usage","data":{}}}'), { error: "signin" });
  assert.deepEqual(agy.parse("not json"), { error: "network" });

  const remote = require("../remote");
  const previous = remote.destination;
  remote.destination = "user@server";
  t.after(() => { remote.destination = previous; });
  let spec;
  const services = {
    App: { Platform: "macos" },
    System: { Now: () => now },
    Server: { RequestAsync: async () => ({ ok: true, json: { data: [{ id: "oc-agy" }] } }) },
    Process: {
      RunAsync: async (input) => {
        spec = input;
        return { ok: true, stdout: JSON.stringify(parsed) };
      },
    },
  };
  global.task = { spawn() {}, defer() {} };
  const store = agy.new({
    GetService: (name) => services[name], CreateSignal: () => ({ Fire() {} }), Disposing: { Connect() {} },
  });
  await store.refresh("");
  assert.equal(spec.program, "/usr/bin/ssh");
  assert.ok(spec.args.join(" ").includes("agy-quota.cjs"));
  assert.equal(Math.round(agy.windows(store.want("").meters, now).gemini[0].used), 60);
});

test("another ChatGPT account on the same connection never shows the first one's limits", async () => {
  let clock = now;
  let identity = "one@example.org";
  let used = 5;
  let signedIn = "one@example.org";
  let fired = 0;
  let ran = 0;
  const json = () => {
    const answer = integrations("openai", "oauth");
    answer.data[0].connections[0].experimental = { identity };
    return answer;
  };
  const services = {
    System: { Now: () => clock },
    App: { Platform: "windows" },
    Server: { EncodeUri: encodeURIComponent, RequestAsync: async () => ({ ok: true, json: json() }) },
    Process: {
      RunAsync: async () => {
        ran += 1;
        return { ok: true, stdout: JSON.stringify({ id: 2, result: { account: { type: "chatgpt", email: signedIn } } }) + "\n" +
          JSON.stringify({ id: 3, result: { rateLimits: { primary: { usedPercent: used } } } }) };
      },
    },
  };
  let tick;
  global.task = { spawn: (fn) => { fn(); }, defer: () => {}, wait: () => new Promise((done) => { tick = done; }) };
  const poll = async (ms) => {
    clock += ms;
    store.want("/a");
    tick();
    await new Promise((done) => setTimeout(done, 5));
    return store.want("/a");
  };
  const store = gpt.new({
    GetService: (name) => services[name],
    CreateSignal: () => ({ Fire: () => { fired += 1; }, Version: () => fired }),
    Disposing: { Connect: () => {} },
  });
  await store.refresh("/a");
  assert.equal(store.want("/a").meters.rolling.percent, 5);

  identity = "two@example.org";
  fired = 0;
  const other = await poll(60_000);
  assert.equal(other.meters, undefined);
  assert.equal(other.error, "account", "Codex is still signed in with the first account");
  assert.ok(fired > 0);

  signedIn = identity;
  used = 40;
  assert.equal((await poll(600_000)).meters.rolling.percent, 40);
  const before = ran;
  await poll(60_000);
  assert.equal(ran, before, "an unchanged account keeps its usual interval");
});

test("nothing in the plugin opens a login file or calls a vendor's server for limits", () => {
  const root = path.join(__dirname, "..");
  const sources = ["plans/antigravity.js", "plans/claude.js", "usage/codexscan.js", "plans/gpt.js", "usage/local.js", "plans/store.js", "plans/unix.js", "plans/vendorcli.js"];
  const forbidden = ["auth.json", ".credentials", "accessToken", "access_token", "Bearer", "http://", "https://"];
  for (const source of sources) {
    const text = fs.readFileSync(path.join(root, source), "utf8");
    assert.deepEqual(forbidden.filter((word) => text.includes(word)), [], source);
  }
});

test("a plan needs its own kind of connection", () => {
  const found = (answer, method) => Plans.connection(answer, "openai", method)?.id;
  assert.equal(found(integrations("openai", "oauth"), "oauth"), "c1");
  assert.equal(found(integrations("openai", "key"), "oauth"), undefined, "an API key is no subscription");
  assert.equal(found(integrations("anthropic", "oauth"), "oauth"), undefined);
  assert.equal(found({ data: [{ id: "openai", connections: [{ type: "env", name: "KEY", method: "oauth" }] }] }, "oauth"), undefined);
  assert.equal(found(null, "oauth"), undefined);
});

test("meters read a while ago are brought up to now", () => {
  const read = (meter) => {
    const [{ used, limited, elapsed, resetsAt }] = Plans.currentWindows({ rolling: meter }, now);
    return { used, limited, elapsed, left: (resetsAt - now) / HOUR };
  };
  const empty = { used: 0, limited: false, elapsed: 0, left: 5 };
  assert.deepEqual(read({ percent: 0, limited: false }), empty, "not started");
  assert.deepEqual(read({ percent: 100, limited: true, resetsAt: now }), empty, "just reset");
  assert.deepEqual(read({ percent: 30, limited: false, resetsAt: now + HOUR }), { used: 30, limited: false, elapsed: 80, left: 1 });
  assert.deepEqual(Plans.currentWindows(undefined, now), []);
});

test("failures in a row wait longer, up to an hour", () => {
  assert.deepEqual([1, 2, 3, 4, 20].map((failures) => Plans.backoff(failures) / 60_000), [10, 20, 40, 60, 60]);
});

test("Claude Agent's folder is the first one set", () => {
  const folder = (configDir) => claude.folderOf({ data: [{ id: "other" }, { id: claude.PROVIDER, settings: { configDir } }] });
  assert.deepEqual([folder(["~/.first", "~/.second"]), folder(" ~/.only "), folder(undefined), folder([])], ["~/.first", "~/.only", "", ""]);
  assert.equal(claude.folderOf(undefined), "");
});

test("Claude Code's report is found among its other output", () => {
  const print = (...messages) => messages.map((message) => JSON.stringify(message)).join("\r\n");
  const report = (limits) => ({ type: "result", usage_report: { rate_limits: limits && { limits } } });
  const answer = claude.parse("Checking...\n{broken\n" + print({ type: "system" }, report([
    { kind: "session", percent: 24, resets_at: "2026-12-21T07:00:00Z" },
    { kind: "weekly_all", percent: 100, resets_at: null },
    { kind: "weekly_opus", percent: 3 },
    { kind: "session_next" },
  ])));
  assert.deepEqual(answer, { meters: {
    rolling: { percent: 24, limited: false, resetsAt: now + HOUR },
    weekly: { percent: 100, limited: true, resetsAt: undefined },
  } });
  const failures = { "": "signin", "none\r\n": "missing", [print({ type: "result" })]: "signin", [print(report(null))]: "network" };
  for (const [output, error] of Object.entries(failures)) assert.deepEqual(claude.parse(output), { error }, output);
});

test("Codex is told the plugin's own version", () => {
  const manifest = fs.readFileSync(path.join(__dirname, "..", "plugin.toml"), "utf8");
  assert.ok(manifest.includes(`\nversion = "${gpt.VERSION}"\n`));
  assert.equal(JSON.parse(gpt.requests().split("\n")[0]).params.clientInfo.version, gpt.VERSION);
});

test("Codex's windows are named by length, for the account OpenCode holds", () => {
  const window = (usedPercent, hours, left) => ({ usedPercent, windowDurationMins: hours && hours * 60, resetsAt: left && (now + left * HOUR) / 1000 });
  const print = (account, rateLimits) => [{ id: 3, result: { rateLimits } }, { id: 2, result: { account } }].map((one) => JSON.stringify(one)).join("\r\n");
  const plus = { type: "chatgpt", email: "a@example.com" };
  const both = { primary: window(25, 5, 1), secondary: window(94, 168, 72) };
  assert.deepEqual(gpt.parse(print(plus, both)).meters, {
    rolling: { percent: 25, limited: false, resetsAt: now + HOUR },
    weekly: { percent: 94, limited: false, resetsAt: now + 72 * HOUR },
  });
  const names = (limits) => Object.keys(gpt.parse(print(plus, limits)).meters);
  assert.deepEqual(names({ primary: window(1, 720) }), ["monthly"]);
  assert.deepEqual(names({ primary: window(1, 168) }), ["weekly"], "a plan without a short window");
  assert.deepEqual(names({ secondary: window(1) }), ["weekly"], "by rank without a length");

  assert.ok(gpt.parse(print(plus, both), "A@Example.com").meters);
  assert.ok(gpt.parse(print(plus, both), "account-id").meters, "an identity that is no address cannot be compared");
  const errors = [
    [print(plus, both), "b@example.com", "account"],
    [print({ type: "apiKey" }, both), undefined, "apikey"],
    [print(null, both), undefined, "signin"],
    [print(plus, {}), undefined, "network"],
    ["", undefined, "network"],
    ["none", undefined, "missing"],
  ];
  for (const [output, identity, error] of errors) assert.deepEqual(gpt.parse(output, identity), { error });
});

// A plan store under a clock of its own, with ChatGPT connected by whatever `method` says.
function gptStore() {
  const state = { clock: now, runs: 0, method: "key" };
  const answers = [{ id: 2, result: { account: { type: "chatgpt" } } }, { id: 3, result: { rateLimits: { primary: { usedPercent: 5 } } } }];
  const services = {
    App: { Platform: "windows" },
    System: { Now: () => state.clock },
    Server: { EncodeUri: encodeURIComponent, RequestAsync: async () => ({ ok: true, json: integrations("openai", state.method) }) },
    Process: { RunAsync: async () => {
      state.runs += 1;
      return { ok: true, stdout: answers.map((answer) => JSON.stringify(answer)).join("\n") };
    } },
  };
  global.task = { spawn() {}, defer() {}, wait: async () => {} };
  const store = gpt.new({ GetService: (name) => services[name], CreateSignal: () => ({ Fire() {} }), Disposing: { Connect() {} } });
  return { state, store };
}

test("Codex runs only for a connected account, once for all folders on it", async () => {
  const { state, store } = gptStore();
  await store.refresh("/one");
  assert.deepEqual([state.runs, store.want("/one")], [0, undefined], "an API key starts nothing");

  state.method = "oauth";
  await store.refresh("/one");
  state.clock += 1000;
  await store.refresh("/two");
  assert.equal(state.runs, 1);
  assert.equal(store.want("/two").meters.rolling.percent, 5);

  state.method = "key";
  await store.refresh("/one");
  assert.equal(store.want("/one"), undefined, "disconnected");
});