// The Console report belongs to one UTC day: it is read again, shown and exported by that day.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHost, byKey, plain } = require("../testing/host");

const HOUR = 3_600_000;
const CSV =
  "day,user_id,provider,model,requests,input_tokens,output_tokens,cache_read_tokens,cache_write_5m_tokens,cache_write_1h_tokens,cost_usd\n" +
  "2026-12-20,u1,opencode-go,ds,3,100,20,30,5,1,0.25\n";

test("the Console report is read again when the UTC day changes, even just after a read", async (t) => {
  const host = createHost({ stores: { "console-key": "stored" }, process: async () => ({ ok: true, stdout: "key" }) });
  t.after(() => host.dispose());
  let answer = { ok: true, status: 200, text: CSV };
  const tries = [];
  host.services.Http.FetchAsync = async (spec) => {
    if (!spec.url.includes("range=90d")) tries.push(spec.url); // the year graph's
    return answer;
  };
  const writes = [];
  host.services.App.WriteDataFileAsync = async (_name, text) => {
    writes.push(text.trim().split("\n"));
    return { ok: true };
  };
  const spec = host.pages.report;
  const draw = () => host.render(spec);
  const csv = () => byKey(host.actions(spec), "gu-export-csv").args[0];
  const pick = async (key) => {
    byKey(draw(), key).args[0].onPress();
    return host.settle(draw);
  };
  await host.settle(draw);
  await pick("gu-source:console");
  const lastDay = async () => {
    await csv().onPress();
    return writes.at(-1).at(-1).slice(0, 10);
  };
  assert.equal(await lastDay(), "2026-12-21");

  host.advance(18 * HOUR - 10_000);
  await pick("gu-refresh");
  const before = tries.length;
  host.advance(9_999);
  await host.settle(draw);
  assert.equal(tries.length, before, "the same day is not read again");
  host.advance(1);
  assert.equal(csv().disabled, true, "yesterday's report is not exported as today's");
  await host.settle(draw);
  assert.equal(tries.length, before + 1);
  assert.equal(await lastDay(), "2026-12-22");

  // The combined report has the same days from both halves.
  await pick("gu-source:all");
  host.advance(24 * HOUR);
  const all = await host.settle(draw);
  assert.equal(await lastDay(), "2026-12-23");
  assert.ok(plain(all).includes('report.requests{\\"count\\":183}'), "the Console's days line up with this computer's");

  // A failed read on the next day is tried once and leaves nothing old to export.
  await pick("gu-source:console");
  answer = { ok: false, status: 503 };
  host.advance(24 * HOUR);
  const sent = tries.length;
  await host.settle(draw);
  const failed = await host.settle(draw);
  assert.equal(tries.length, sent + 1);
  assert.ok(plain(failed).includes("console.error.unavailable"));
  assert.equal(csv().disabled, true);
  assert.deepEqual(host.errors, []);
});
