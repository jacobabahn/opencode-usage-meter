const test = require("node:test");
const assert = require("node:assert/strict");
const { normalize } = require("../scripts/go-quota.cjs");
const Windows = require("../plans/windows");
const resetsAt = "2026-12-25T00:00:00Z";
const meter = percent => ({ percent, status: "ok", resetsAt });

test("Go meters map to three remaining percentages without passing through extra fields", () => {
  const { meters } = normalize({ rolling: meter(0), weekly: meter(4), monthly: meter(6), extra: {} });
  assert.deepEqual(Object.keys(meters), ["rolling", "weekly", "monthly"]);
  assert.equal(meters.weekly.resetsAt, Date.parse(resetsAt));
  const windows = Windows.readAll(meters, Date.parse(resetsAt) - 3600000);
  assert.deepEqual(windows.map(w => Windows.shown(w, "remaining")), [100, 96, 94]);
  assert.deepEqual(windows.map(w => Windows.shown(w, "used")), [0, 4, 6]);
});

test("limited and invalid Go responses never appear as full allowance", () => {
  assert.equal(normalize({ weekly: { ...meter(99), status: "rate-limited" } }).meters.weekly.limited, true);
  assert.equal(normalize({ rolling: meter(null) }).error, "network");
  assert.equal(normalize({}).error, "network");
});

test("only null Console data triggers SSH, shared across workspaces", async () => {
  require("../remote").destination = "user@host";
  global.task = { spawn() {} };
  let calls = 0;
  let data = { go: { weekly: { percent: 50 } } };
  const services = {
    Server: { EncodeUri: encodeURIComponent, RequestAsync: async () => ({ ok: true, json: { data } }) },
    System: { Now: Date.now },
    App: { Platform: "macos" },
    Process: { RunAsync: async spec => {
      calls++;
      assert.match(spec.args.at(-1), /go-quota\.cjs$/);
      return { ok: true, stdout: JSON.stringify(normalize({ weekly: meter(4) })) };
    } },
  };
  const store = require("../plans/go").createGoLimits({
    GetService: name => services[name], CreateSignal: () => ({ Fire() {} }), Disposing: { Connect() {} },
  });
  await store.refresh("");
  assert.equal(calls, 0);
  data = null;
  await Promise.all([store.refresh("/a"), store.refresh("/b")]);
  assert.equal(calls, 1);
  assert.equal(store.peek("/b").info.go.weekly.percent, 4);
});

test("a Go sign-in failure over SSH is reported, not shown as a missing plan", async t => {
  const remote = require("../remote");
  const previous = remote.destination;
  remote.destination = "user@host";
  t.after(() => { remote.destination = previous; });
  global.task = { spawn() {} };
  const services = {
    Server: { EncodeUri: encodeURIComponent, RequestAsync: async () => ({ ok: true, status: 200, json: { data: null } }) },
    System: { Now: Date.now },
    App: { Platform: "macos" },
    Process: { RunAsync: async () => ({ ok: true, stdout: '{"error":"signin"}' }) },
  };
  const store = require("../plans/go").createGoLimits({
    GetService: name => services[name], CreateSignal: () => ({ Fire() {} }), Disposing: { Connect() {} },
  });
  await store.refresh("");
  assert.equal(store.peek("").error, "signin");
});
