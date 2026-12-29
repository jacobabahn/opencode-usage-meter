const test = require("node:test");
const assert = require("node:assert/strict");
const page = require("../session/page");
const SS = require("../session/stats");
const { createHost } = require("../testing/host");

test("compact pages match the desktop fold, including absent timestamps", async () => {
  const raw = [
    { id: "p", type: "user", text: "prompt" },
    { id: "m", type: "assistant", tokens: { output: 100 }, time: { created: 5, streamed: 1005 },
      content: [{ type: "tool", time: { created: 20, completed: 800 }, output: "x".repeat(1_000_000) }] },
  ];
  const messages = raw.map(SS.compact);
  const output = JSON.parse(JSON.stringify({ messages, count: 2, next: "continue" }));
  assert.ok(JSON.stringify(output).length < 300);
  const calls = [];
  const server = {
    RpcAsync() {},
    RequestAsync: async (...args) => {
      calls.push(args);
      return { ok: true, json: { output } };
    },
  };
  const result = await page(server, SS.compact, "s", "asc", "opaque", 10);
  assert.deepEqual(calls, [["POST", "/api/rpc/opencode-usage-meter/page", { input: { sessionID: "s", order: "asc", cursor: "opaque", limit: 10 } }]]);
  assert.deepEqual(result, { messages, count: 2, next: "continue", filtered: true });
  assert.equal(SS.derive(result.messages).toolMs, 780);
});

test("only an unavailable RPC falls back to full messages", async () => {
  for (const type of ["rpc.unavailable", "rpc.invalid_output", "timeout"]) {
    const calls = [];
    const server = {
      EncodeUri: encodeURIComponent,
      RpcAsync() {},
      RequestAsync: async (method) => {
        calls.push(method);
        if (method === "GET") return { ok: true, json: { data: [] } };
        return { ok: false, json: { type } };
      },
    };
    const result = await page(server, SS.compact, "s", "desc", undefined, 4);
    if (type === "rpc.unavailable") {
      assert.deepEqual(calls, ["POST", "GET"]);
      assert.equal(result.filtered, false);
    } else {
      assert.deepEqual(calls, ["POST"]);
      assert.equal(result, undefined);
    }
  }
});

test("streaming text does not request new pages until usage changes or the session goes idle", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const session = { busy: true, messagesVersion: 1, usageMessageId: "m1", serverId: "srv" };
  host.services.Sessions.Get = () => session;
  const draw = () => host.render(host.slots.stats, { sessionId: "s" });
  const reads = () => host.requests.filter((path) => path.includes("/message?")).length;
  await host.settle(draw);
  const initial = reads();
  assert.ok(initial > 0);
  for (let i = 0; i < 100; i++) {
    session.messagesVersion++;
    host.advance(2000);
    draw();
  }
  await host.settle(draw);
  assert.equal(reads(), initial);
  session.usageMessageId = "m2";
  await host.settle(draw);
  assert.equal(reads(), initial + 1);
  host.advance(2000);
  session.busy = false;
  await host.settle(draw);
  assert.equal(reads(), initial + 2);
  assert.deepEqual(host.errors, []);
});

test("statistics that cover only the newest messages say so", async (t) => {
  let sent = 0;
  const host = createHost({ request: (url) => (url.includes("/message?")
    ? { ok: true, json: { data: Array.from({ length: 10 }, (_, i) => ({ id: "m" + sent + "-" + i, type: "assistant", time: { created: 100_000 - sent * 10 - i } })), cursor: { next: "c" + ++sent } } }
    : undefined) });
  t.after(() => host.dispose());
  const tree = await host.settle(() => [host.render(host.slots.stats, { sessionId: "s" }), host.render(host.popovers.stats, { data: { sessionId: "s" } })], 200);
  const text = JSON.stringify(tree);
  assert.ok(text.includes("stats.countsPartial"));
  assert.ok(!text.includes('stats.counts{'));
  assert.deepEqual(host.errors, []);
});
