// The report's arithmetic: whose usage counts, what it adds up to and how the chart groups it.
const test = require("node:test");
const assert = require("node:assert/strict");
const Families = require("../usage/families");
const Ledger = require("../usage/ledger");
const LocalUsage = require("../usage/local");
const CodexScan = require("../usage/codexscan");
const { valuation } = require("../usage/valuation");

const FIRST = Date.UTC(2026, 11, 20);
const SECOND = FIRST + 24 * 3_600_000;
const starts = [FIRST, SECOND];

// `spent("openai/gpt-x", { input: 7 })`: one step of a model.
function spent(model, { cost = 0, steps = 1, listed, read = 0, write = 0, ...tokens }) {
  const [providerID, id] = model.split("/");
  const usage = { model: { id, providerID }, steps, cost, tokens: { input: 0, output: 0, reasoning: 0, ...tokens, cache: { read, write } } };
  return listed === undefined ? usage : { ...usage, listed };
}
const reportOf = (...days) => ({ starts, perDay: days.map((models) => ({ models })) });

// A dollar per million tokens for everything but models called "unknown".
const dollar = (_provider, id) => (id === "unknown" ? undefined : { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 });
const totalsOf = (models, source) => Ledger.totals({ models }, valuation(source, dollar));

test("each subscription is one provider, whichever id it ran through", () => {
  const ids = ["anthropic", "claude-sub", "claude-agent", "openai", "openai-codex", "oc-agy", "oc-agy-work", "opencode-go", "opencode", "mistral"];
  assert.deepEqual(ids.map(Families.familyOf), [
    Families.CLAUDE, Families.CLAUDE, Families.CLAUDE, Families.GPT, Families.GPT,
    Families.ANTIGRAVITY, Families.ANTIGRAVITY, Families.OPENCODE, Families.OPENCODE, "mistral",
  ]);
});

test("a Codex table puts every token in one column and skips what it cannot read", () => {
  const table = ["\uFEFFok", "2026-12-20T23\tgpt-x\t2\t100\t80\t5\t10\t4", "2026-12-21T00\tgpt-y\t1\t1\t0\t0\t1\t0", "half a line", "2026-12-20T09\tgpt-x\tmany\t1\t1\t1\t1\t1", ""];
  const rows = CodexScan.parse(table.join("\r\n"));
  assert.deepEqual(rows.map(({ usage }) => usage.model.id), ["gpt-x", "gpt-y"]);
  assert.deepEqual(rows[0].usage.tokens, { input: 15, output: 6, reasoning: 4, cache: { read: 80, write: 5 } });
  assert.equal(Ledger.processed(rows[0].usage.tokens), 110, "as many as Codex counted: 100 in and 10 out");
  const days = LocalUsage.perDay(rows, starts);
  assert.deepEqual(days.map((day) => day.map(({ model }) => model.id)), [["gpt-x"], ["gpt-y"]]);
  assert.equal(CodexScan.parse("Get-ChildItem : Access denied"), undefined);
});

test("the Console's figures replace this computer's for OpenCode, and nothing else", () => {
  const charged = reportOf([spent("opencode-go/a", { input: 100, cost: 2 })], []);
  const local = reportOf(
    [spent("opencode/a", { input: 60 }), spent("claude-agent/opus", { input: 1_000_000 })],
    [spent("anthropic/opus", { input: 5 })],
  );
  const codex = [[spent("openai/gpt-x", { input: 7 })], []];
  const { whole, perDay } = Ledger.combine(starts, { charged, local, codex });
  const sum = Ledger.totals(whole, valuation("all", dollar));
  assert.equal(sum.processed, 1_000_112);
  assert.equal((sum.value - sum.listed).toFixed(6), "2.000000", "charged");
  assert.equal(sum.listed.toFixed(6), "1.000012", "estimated");
  assert.deepEqual([whole.steps, whole.activeDays, whole.streak], [4, 2, 2]);
  const lines = Ledger.providerSeries(perDay, 2, "tokens", valuation("all", dollar));
  assert.deepEqual(lines.map(({ key, values }) => [key, ...values]), [["claude", 1_000_000, 5], ["opencode", 100, 0], ["gpt", 7, 0]]);
});

test("without the Console this computer counts whole, and its unread days are marked", () => {
  const local = { starts, perDay: [{ models: [spent("opencode/a", { input: 60 })] }, undefined] };
  const { whole, perDay } = Ledger.combine(starts, { local });
  assert.equal(Ledger.totals(whole, valuation("all", dollar)).processed, 60);
  assert.deepEqual(perDay.map(Ledger.missing), [false, true]);
});

test("tokens without a price are counted apart, unless the Console says what they cost", () => {
  const models = [spent("openai/known", { input: 1_000_000, cost: 2 }), spent("openai/unknown", { input: 2_000_000 })];
  const pick = ({ processed, unpriced, value }) => [processed, unpriced, value];
  assert.deepEqual(pick(totalsOf(models, "local")), [3_000_000, 2_000_000, 1]);
  assert.deepEqual(pick(totalsOf(models, "console")), [3_000_000, 0, 2]);
  const mixed = [spent("openai/unknown", { input: 2, listed: true }), spent("opencode-go/unknown", { input: 3, listed: false })];
  assert.deepEqual(pick(totalsOf(mixed, "all")), [5, 2, 0]);
});

test("small providers fold into one line, but a subscription never does", () => {
  const day = ["a", "b", "c", "d", "e"].map((name, index) => spent(name + "/m", { input: 100 + index }));
  const plans = ["openai/g", "anthropic/o", "oc-agy/n"].map((name, index) => spent(name, { input: 3 - index }));
  const lines = Ledger.providerSeries([{ models: [...day, ...plans] }], 1, "tokens", valuation("local", dollar));
  assert.deepEqual(lines.map(({ key, total }) => [key, total]), [["e", 104], ["d", 103], ["c", 102], ["gpt", 3], ["claude", 2], ["antigravity", 1], ["other", 201]]);
  const few = Ledger.providerSeries([{ models: day.slice(0, 4) }], 1, "tokens", valuation("local", dollar));
  assert.equal(few.length, 4, "a single small one keeps its name");
});

test("the cache's share of the input", () => {
  assert.equal(Ledger.cacheHitRate(75, 20, 5), 75);
  assert.equal(Ledger.cacheHitRate(0, 100, 0), undefined, "no cache in use");
  assert.equal(Ledger.cacheHitRate(0, 0, 10), 0);
});