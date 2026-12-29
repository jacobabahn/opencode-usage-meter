const test = require("node:test");
const assert = require("node:assert/strict");
const SS = require("../session/stats");

for (const redraw of ["success", "failure", "none"]) {
  test("a delayed tail catches up after a mid-read update: " + redraw, async (t) => {
    const previous = global.task;
    t.after(() => { global.task = previous; });
    const tasks = [];
    const delays = [];
    global.task = { defer: (fn) => tasks.push(fn), delay: (_, fn) => delays.push(fn) };
    let requests = 0;
    const server = {
      EncodeUri: encodeURIComponent,
      RequestAsync: async () => {
        requests++;
        if (redraw === "failure" && requests === 2) return { ok: false };
        const data = [{ id: "a", type: "assistant", time: { completed: requests * 100 } }];
        return { ok: true, json: { data } };
      },
    };
    const store = SS.newStore({
      GetService: (name) => name === "Server" ? server : { Now: () => 1 },
      CreateSignal: () => ({ Fire() {} }),
      Disposing: { Connect() {} },
    });
    store.get("srv", "s", 1);
    const first = tasks.shift()();
    store.get("srv", "s", 2);
    await first;
    assert.equal(delays.length, 1);
    if (redraw !== "none") {
      store.get("srv", "s", 2);
      await tasks.shift()();
    }
    await delays.shift()();
    assert.equal(requests, redraw === "failure" ? 3 : 2);
    assert.equal(store.get("srv", "s", 2)[0].llmMs, requests * 100);
    assert.equal(tasks.length, 0);
  });
}

test("streaming updates share one delayed tail and catch up across a page boundary", async (t) => {
  const previous = global.task;
  t.after(() => { global.task = previous; });
  const tasks = [];
  const delays = [];
  global.task = { defer: (fn) => tasks.push(fn), delay: (seconds, fn) => delays.push({ seconds, fn }) };
  const queries = [];
  const data = [{ id: "a", type: "assistant", time: { created: 0 } }];
  const server = {
    EncodeUri: encodeURIComponent,
    RequestAsync: async (_, path) => {
      const query = new URLSearchParams(path.split("?")[1]);
      queries.push(query);
      const start = Number(query.get("cursor") ?? 0);
      const limit = Number(query.get("limit"));
      const rows = data.slice(start, start + limit);
      return { ok: true, json: { data: rows, cursor: { next: rows.length === limit ? String(start + limit) : undefined } } };
    },
  };
  const store = SS.newStore({
    GetService: (name) => name === "Server" ? server : { Now: () => 1 },
    CreateSignal: () => ({ Fire() {} }),
    Disposing: { Connect() {} },
  });
  for (const version of [1, 2]) {
    store.get("srv", "s", version);
    await tasks.shift()();
  }
  for (let version = 3; version <= 100; version++) store.get("srv", "s", version);
  assert.equal(tasks.length, 0);
  assert.equal(delays.length, 1);
  assert.equal(delays[0].seconds, 1.5);
  data[0].time.completed = 250;
  for (let i = 1; i <= 9; i++) data.unshift({ id: "b" + i, type: "assistant", time: { created: i } });
  await delays.shift().fn();
  const [stats] = store.get("srv", "s", 100);
  assert.equal(stats.steps, 10);
  assert.equal(stats.llmMs, 250);
  assert.deepEqual(queries.map((q) => q.get("limit")), ["10", "4", "4", "10"]);
  assert.equal(queries[3].get("cursor"), "4");
  assert.equal(tasks.length + delays.length, 0);
});

// A store over `data` (newest first) with its own clock: `flush` runs what is due, `advance` moves time and runs it.
function timedStore(t, data) {
  const previous = global.task;
  t.after(() => { global.task = previous; });
  let now = 1000;
  let timers = [];
  global.task = {
    defer: (fn) => timers.push({ at: now, fn }),
    delay: (seconds, fn) => timers.push({ at: now + seconds * 1000, fn }),
  };
  const host = { requests: 0, down: false, fired: 0 };
  const server = {
    EncodeUri: encodeURIComponent,
    RequestAsync: async (_, path) => {
      host.requests++;
      if (host.down) return { ok: false, status: 500 };
      const query = new URLSearchParams(path.split("?")[1]);
      const [order, from] = (query.get("cursor") ?? query.get("order") + ":0").split(":");
      const end = Number(from) + Number(query.get("limit"));
      const rows = (order === "asc" ? data.slice().reverse() : data).slice(Number(from), end);
      return { ok: true, json: { data: rows, cursor: { next: end < data.length ? order + ":" + end : undefined } } };
    },
  };
  const store = SS.newStore({
    GetService: (name) => name === "Server" ? server : { Now: () => now },
    CreateSignal: () => ({ Fire() { host.fired++; } }),
    Disposing: { Connect() {} },
  });
  host.get = (version) => store.get("srv", "s", version);
  host.advance = async (ms) => {
    now += ms;
    for (;;) {
      const due = timers.filter((timer) => timer.at <= now);
      if (!due.length) return;
      timers = timers.filter((timer) => timer.at > now);
      due.forEach((timer) => timer.fn());
      await new Promise((done) => setTimeout(done, 5));
    }
  };
  return host;
}
const steps = (from, to) => Array.from({ length: to - from }, (_, i) => ({ id: "m" + (to - 1 - i), type: "assistant", time: { created: to - 1 - i } }));

test("a failed tail is read again for the same version, after a wait and only while shown", async (t) => {
  const data = steps(0, 1);
  const host = timedStore(t, data);
  host.get(1);
  await host.advance(0);
  data.unshift(...steps(1, 2));
  host.down = true;
  host.get(2);
  await host.advance(0);
  assert.equal(host.requests, 2);
  for (let i = 0; i < 5; i++) assert.equal(host.get(2)[0].steps, 1, "the last figures stay");
  await host.advance(4000);
  assert.equal(host.requests, 2, "redraws wait their turn");
  host.down = false;
  await host.advance(1000);
  assert.equal(host.requests, 3);
  assert.equal(host.get(2)[0].steps, 2);

  data.unshift(...steps(2, 3));
  host.down = true;
  await host.advance(2000);
  host.get(3);
  await host.advance(0);
  assert.equal(host.requests, 4);
  host.fired = 0;
  await host.advance(60_000);
  assert.equal(host.requests, 4, "a session nothing shows is left alone");
  assert.ok(host.fired > 0, "but whatever shows it is woken to ask again");
  host.down = false;
  host.get(3);
  await host.advance(0);
  assert.equal(host.get(3)[0].steps, 3);
});

test("a session that moved far while it was not shown is caught up without a gap", async (t) => {
  const data = steps(0, 20);
  const host = timedStore(t, data);
  host.get(1);
  await host.advance(0);
  assert.equal(host.get(1)[0].steps, 20);
  data.unshift(...steps(20, 90));
  await host.advance(60_000);
  const before = host.requests;
  host.get(2);
  await host.advance(0);
  assert.equal(host.get(2)[0].steps, 90);
  assert.equal(host.requests - before, 8, "only the pages it missed");
});

test("a history longer than the reader's limit keeps the newest messages and says it is partial", async (t) => {
  const data = steps(0, 10_050);
  Object.assign(data[0], { tokens: { output: 100 }, time: { created: 20_000, firstToken: 21_000, streamed: 22_000 } });
  data[1].type = "user";
  const host = timedStore(t, data);
  host.get(1);
  await host.advance(0);
  const [stats, turn] = host.get(1);
  assert.equal(stats.steps, 9_999, "and the prompt");
  assert.equal(stats.partial, true);
  assert.equal(turn.recentTps, 100, "the newest step's speed");
  data.unshift(...steps(30_000, 30_001));
  await host.advance(2000);
  host.get(2);
  await host.advance(0);
  assert.equal(host.get(2)[0].partial, true, "a tail does not complete it");
  assert.equal(host.get(2)[0].steps, 10_000);
});

test("a version that moves during a read is read once more, not twice", async (t) => {
  for (const redraws of [[], [0], [1500], [0, 700, 1500]]) {
    const host = timedStore(t, steps(0, 1));
    host.get(1);
    const first = host.advance(0);
    host.get(2);
    await first;
    for (const ms of redraws) {
      host.get(2);
      await host.advance(ms);
    }
    await host.advance(10_000);
    host.get(2);
    await host.advance(10_000);
    assert.equal(host.requests, 2, "redraws after " + redraws);

    host.get(3);
    const tail = host.advance(0);
    host.get(4);
    await tail;
    for (const ms of redraws) {
      host.get(4);
      await host.advance(ms);
    }
    await host.advance(10_000);
    host.get(4);
    await host.advance(10_000);
    assert.equal(host.requests, 4, "redraws after " + redraws + ", during a tail");
  }
});

test("a page read that throws is tried again like any failed one", async (t) => {
  const previous = global.task;
  t.after(() => { global.task = previous; });
  const tasks = [];
  const delays = [];
  global.task = { defer: (fn) => tasks.push(fn), delay: (_, fn) => delays.push(fn) };
  let now = 1;
  let broken = true;
  const server = {
    EncodeUri: (text) => {
      if (broken) throw new Error("host");
      return text;
    },
    RequestAsync: async () => ({ ok: true, json: { data: [{ id: "a", type: "assistant", time: { created: 0 } }] } }),
  };
  const store = SS.newStore({
    GetService: (name) => name === "Server" ? server : { Now: () => now },
    CreateSignal: () => ({ Fire() {} }),
    Disposing: { Connect() {} },
  });
  store.get("srv", "s", 1);
  await tasks.shift()();
  assert.equal(delays.length, 1, "a redraw is planned for the next try");
  broken = false;
  now += 5000;
  delays.shift()();
  store.get("srv", "s", 1);
  await tasks.shift()();
  assert.equal(store.get("srv", "s", 1)[0].steps, 1);
});