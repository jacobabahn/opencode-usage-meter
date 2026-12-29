const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Pricing = require("../pricing");
const LocalUsage = require("../localusage");
const Families = require("../families");
const Ledger = require("../ledger");
const { valuation } = require("../valuation");
const { scanAll } = require("../scripts/local-usage.cjs");
const { createHost, byKey, plain } = require("../testing/host");

const DAY = 86_400_000;
const D1 = Date.parse("2026-12-20T00:00:00Z");
const starts = [D1, D1 + DAY];

test("priceOf falls through empty oc-agy cost arrays, strips effort suffixes, and uses list prices", () => {
  const catalog = [
    { providerID: "oc-agy", id: "gemini-4-neon", cost: [] },
    { providerID: "oc-agy", id: "claude-opus-5-5-high", cost: [] },
    { providerID: "anthropic", id: "claude-opus-5-5", cost: [{ input: 4, output: 20, cache: { read: 0.4, write: 5 } }] },
    { providerID: "claude-agent", id: "opus", name: "Claude Opus 5.6", cost: [] },
    { providerID: "opencode-go", id: "deepseek-v4.1-flash", cost: [{ input: 0.15, output: 0.6, cache: { read: 0.003, write: 0 } }] },
    { providerID: "custom", id: "local-only" },
  ];
  assert.deepEqual(Pricing.priceOf(catalog, "oc-agy", "gemini-4-neon"), { input: 3, output: 15, cacheRead: 0.15, cacheWrite: 0 });
  assert.deepEqual(Pricing.priceOf(catalog, "oc-agy", "gemini-3.8-flash-high"), { input: 0.75, output: 3.75, cacheRead: 0.075, cacheWrite: 0 });
  assert.deepEqual(Pricing.priceOf(catalog, "oc-agy", "claude-opus-5-5-high"), { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 8 });
  assert.deepEqual(Pricing.priceOf(catalog, "claude-agent", "opus"), { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 8 });
  assert.deepEqual(Pricing.priceOf(catalog, "opencode-go", "deepseek-v4.1-flash"), { input: 0.3, output: 1.2, cacheRead: 0.006, cacheWrite: 0 });
  assert.equal(Pricing.priceOf(catalog, "custom", "local-only"), undefined);
});

test("scanAll parses Antigravity, Claude Code (with streaming dedup) and Codex logs and reuses its cache", (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "usage-meter-usage-test-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const agyDir = path.join(tmp, ".gemini", "antigravity-cli", "brain", "conv-1", ".system_generated", "logs");
  fs.mkdirSync(agyDir, { recursive: true });
  fs.writeFileSync(
    path.join(agyDir, "transcript.jsonl"),
    [
      JSON.stringify({ type: "USER_INPUT", created_at: "2026-12-20T10:00:00Z" }),
      JSON.stringify({ type: "PLANNER_RESPONSE", created_at: "2026-12-20T10:01:00Z", model: "gemini-4-neon-high", input_tokens: 1000, cache_read_tokens: 5000, output_tokens: 200 }),
      JSON.stringify({ type: "PLANNER_RESPONSE", created_at: "2026-12-20T10:02:00Z", model: "gemini-4-neon-high", input_tokens: 500, cache_read_tokens: 2000, output_tokens: 100 }),
    ].join("\n") + "\n",
  );

  const claudeDir = path.join(tmp, ".claude", "projects", "proj-a");
  fs.mkdirSync(claudeDir, { recursive: true });
  fs.writeFileSync(
    path.join(claudeDir, "s1.jsonl"),
    [
      JSON.stringify({ timestamp: "2026-12-20T12:00:00Z", message: { id: "m1", model: "claude-opus-5-5", usage: { input_tokens: 10, cache_read_input_tokens: 1000, cache_creation_input_tokens: 50, output_tokens: 5 } } }),
      JSON.stringify({ timestamp: "2026-12-20T12:00:02Z", message: { id: "m1", model: "claude-opus-5-5", usage: { input_tokens: 10, cache_read_input_tokens: 1000, cache_creation_input_tokens: 50, output_tokens: 250 } } }),
      JSON.stringify({ timestamp: "2026-12-20T12:05:00Z", message: { id: "m2", model: "<synthetic>", usage: { input_tokens: 0, output_tokens: 0 } } }),
    ].join("\n") + "\n",
  );

  const codexDir = path.join(tmp, ".codex", "sessions", "2026", "12", "20");
  fs.mkdirSync(codexDir, { recursive: true });
  fs.writeFileSync(
    path.join(codexDir, "rollout.jsonl"),
    [
      JSON.stringify({ timestamp: "2026-12-20T14:00:00Z", type: "turn_context", payload: { model: "gpt-6.3-astra" } }),
      JSON.stringify({ timestamp: "2026-12-20T14:01:00Z", type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: 100, output_tokens: 20 }, last_token_usage: { input_tokens: 100, cached_input_tokens: 80, cache_write_input_tokens: 0, output_tokens: 20, reasoning_output_tokens: 5 } } } }),
      JSON.stringify({ timestamp: "2026-12-20T14:01:01Z", type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: 100, output_tokens: 20 }, last_token_usage: { input_tokens: 100, cached_input_tokens: 80, cache_write_input_tokens: 0, output_tokens: 20, reasoning_output_tokens: 5 } } } }),
    ].join("\n") + "\n",
  );

  const cacheFile = path.join(tmp, "cache.json");
  const now = Date.parse("2026-12-21T06:00:00Z");
  const first = scanAll({ home: tmp, env: {}, now, cacheFile });
  const second = scanAll({ home: tmp, env: {}, now, cacheFile });
  assert.deepEqual(second, first);
  assert.deepEqual(first.agy, [["2026-12-20", "gemini-4-neon", "high", 2, 1500, 7000, 0, 300, 0]]);
  assert.deepEqual(first.claude, [["2026-12-20", "claude-opus-5-5", "", 1, 10, 1000, 50, 250, 0]]);
  assert.deepEqual(first.codex, [["2026-12-20", "gpt-6.3-astra", "", 1, 20, 80, 0, 15, 5]]);

  const parsed = LocalUsage.parse(JSON.stringify(first));
  assert.equal(parsed.agy.length, 1);
  assert.equal(parsed.agy[0].usage.model.providerID, "oc-agy");
  assert.equal(parsed.agy[0].usage.model.variant, "high");
  assert.equal(parsed.claude[0].usage.model.providerID, "claude-agent");
  assert.equal(parsed.codex[0].usage.model.providerID, "openai");
  assert.deepEqual(LocalUsage.parse("none"), { agy: undefined, claude: undefined, codex: undefined });
  assert.equal(LocalUsage.parse("not-json"), undefined);
});

test("merge deduplicates oc-agy and claude-agent when CLI logs are present, and totals computes costByType", () => {
  const usage = (providerID, id, input, cacheRead, cacheWrite, output) => ({
    model: { id, providerID },
    steps: 1,
    cost: 0,
    tokens: { input, output, reasoning: 0, cache: { read: cacheRead, write: cacheWrite } },
  });
  const local = {
    starts,
    perDay: [
      { models: [usage("oc-agy", "gemini-4-neon", 10, 0, 0, 5), usage("oc-agy-extra", "gemini-4-neon", 10, 0, 0, 5), usage("claude-agent", "claude-opus-5-5", 10, 0, 0, 5), usage("anthropic", "claude-sonnet-5-5", 100_000, 0, 0, 0)] },
      { models: [] },
    ],
  };
  const extra = {
    agy: [[usage("oc-agy", "gemini-4-neon", 1_000_000, 10_000_000, 0, 100_000)], []],
    claude: [[usage("claude-agent", "claude-opus-5-5", 0, 2_000_000, 1_000_000, 0)], []],
  };
  const merged = Ledger.combine(starts, { local, ...extra });
  assert.equal(Families.familyOf("oc-agy-extra"), Families.ANTIGRAVITY);
  const val = valuation("all", (pid, id) => Pricing.priceOf([], pid, id));
  const sum = Ledger.totals(merged.whole, val);
  // Agy: 1M*3 + 10M*0.15 + 0.1M*15 = 3 + 1.5 + 1.5 = 6
  // Claude CLI: 2M*0.2 + 1M*8 = 0.4 + 8 = 8.4
  // Direct Anthropic: 0.1M*2 = 0.2
  assert.equal(sum.costByType.input.toFixed(2), "3.20");
  assert.equal(sum.costByType.cacheRead.toFixed(2), "1.90");
  assert.equal(sum.costByType.cacheWrite.toFixed(2), "8.00");
  assert.equal(sum.costByType.output.toFixed(2), "1.50");
  assert.equal(sum.value.toFixed(2), "14.60");
});

test("report renders Antigravity and Cost by type from local-usage helper in All view", async (t) => {
  const payload = JSON.stringify({
    ok: true,
    agy: [["2026-12-20", "gemini-4-neon", "high", 10, 1_000_000, 10_000_000, 0, 500_000, 0]],
  });
  const host = createHost({
    process: async (spec) => {
      const cmd = spec.args.join(" ");
      if (cmd.includes("local-usage.cjs")) return { ok: true, stdout: payload };
      return { ok: true, stdout: "none" };
    },
  });
  t.after(() => host.dispose());
  const spec = host.pages.report;
  let tree = await host.settle(() => host.render(spec));
  byKey(tree, "gu-source:all").args[0].onPress();
  tree = await host.settle(() => host.render(spec));
  byKey(tree, "gu-view:cost").args[0].onPress();
  tree = await host.settle(() => host.render(spec));
  const text = plain(tree);
  assert.match(text, /report\.costByType/);
  assert.match(text, /gemini-4-neon/);
  assert.match(text, /agy\.name/);
});
