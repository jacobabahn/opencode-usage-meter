"use strict";
const test = require("node:test");
const assert = require("node:assert");
const SS = require("../session/stats");

const step = (tokens, created, firstToken, streamed) => ({ id: "m", type: "assistant", created, firstToken, streamed, completed: streamed, tokens, toolMs: 0 });

test("a normal step keeps the first-token window", () => {
  // 300 tokens over 2 s after a 1 s wait: 150 tok/s.
  assert.strictEqual(SS.decodeWindow(step(300, 0, 1000, 3000)), 2000);
});

test("a short burst uses the whole step time", () => {
  assert.strictEqual(SS.decodeWindow(step(400, 0, 2000, 2015)), 2015);
});

test("an implausible speed over a long window uses the whole step time too", () => {
  // 2181 tokens in 2 s after the first token (1090 tok/s), 12 s in all: about 182 tok/s.
  const w = SS.decodeWindow(step(2181, 0, 10000, 12000));
  assert.strictEqual(w, 12000);
  assert.ok(2181 / (w / 1000) < 200);
});

test("a fast but plausible local model is not touched", () => {
  // 900 tok/s over 1 s stays as measured.
  assert.strictEqual(SS.decodeWindow(step(900, 0, 100, 1100)), 1000);
});

test("the trend spans turns so a one-step turn still has a chart", () => {
  const msgs = [
    { id: "u1", type: "user", created: 0, tokens: 0, toolMs: 0 },
    step(200, 0, 500, 2500),
    step(300, 3000, 3500, 5500),
    { id: "u2", type: "user", created: 6000, tokens: 0, toolMs: 0 },
    step(100, 7000, 7500, 8500),
  ];
  const turn = SS.turnSummary(msgs);
  assert.strictEqual(turn.stepSpeeds.length, 1);
  assert.deepStrictEqual(turn.trendSpeeds.map(Math.round), [100, 150, 100]);
});

test("a failed first history read retries after a delay, not on every redraw", async (t) => {
  const previousTask = global.task;
  const delays = [];
  let now = 1000;
  const flush = () => new Promise((done) => setTimeout(done, 0));
  global.task = {
    spawn: () => {},
    defer: (fn) => {
      Promise.resolve().then(fn);
    },
    delay: (seconds, fn) => {
      delays.push({ seconds, fn });
    },
    wait: async () => {},
  };
  t.after(() => {
    global.task = previousTask;
  });
  let fail = true;
  let calls = 0;
  const data = [
    { id: "u", type: "user", time: { created: 0 } },
    { id: "a", type: "assistant", time: { created: 0, firstToken: 500, streamed: 1500, completed: 1600 }, tokens: { output: 100, reasoning: 0 } },
  ];
  const services = {
    System: { Now: () => now },
    Server: {
      EncodeUri: encodeURIComponent,
      RequestAsync: async () => {
        calls += 1;
        if (fail) throw new Error("socket");
        return { ok: true, json: { data, cursor: {} } };
      },
    },
  };
  const store = SS.newStore({
    GetService: (name) => services[name],
    CreateSignal: () => {
      let v = 0;
      return { Fire: () => { v += 1; }, Version: () => v };
    },
    Disposing: { Connect: () => {} },
  });
  assert.deepEqual(store.get("srv", "s1", 1), [undefined, undefined]);
  await flush();
  assert.equal(calls, 1);
  assert.equal(delays.length, 1);
  assert.ok(delays[0].seconds > 0);
  for (let i = 0; i < 5; i++) {
    assert.deepEqual(store.get("srv", "s1", 1), [undefined, undefined]);
  }
  await flush();
  assert.equal(calls, 1, "redraws before the delay do not retry");
  assert.deepEqual(store.get("srv", "s1", 2), [undefined, undefined]);
  await flush();
  assert.equal(calls, 1, "a new version also waits for the delay");
  fail = false;
  now += delays[0].seconds * 1000;
  await delays[0].fn();
  await flush();
  assert.equal(calls, 1, "nothing shows the session: no read");
  store.get("srv", "s1", 2);
  await flush();
  assert.equal(calls, 2);
  const [stats] = store.get("srv", "s1", 2);
  assert.equal(stats.steps, 1);
});

test("text-only tails keep the summaries and changes match a fresh chronological fold", async (t) => {
  const previous = global.task;
  t.after(() => { global.task = previous; });
  const tasks = [];
  global.task = { defer: (fn) => tasks.push(fn), delay: (_, fn) => tasks.push(fn) };
  const last = { id: "z", type: "assistant", time: { created: 20, firstToken: 30, streamed: 2000 }, tokens: { output: 5 } };
  const data = [last, { id: "u", type: "user", time: { created: 10 } }];
  let signals = 0;
  const server = { EncodeUri: encodeURIComponent, RequestAsync: async () => ({ ok: true, json: { data } }) };
  const store = SS.newStore({
    GetService: (name) => name === "Server" ? server : { Now: () => 1 },
    CreateSignal: () => ({ Fire: () => { signals++; } }),
    Disposing: { Connect() {} },
  });
  let version = 0;
  async function update() {
    version++;
    store.get("srv", "s", version);
    await tasks.shift()();
    const result = store.get("srv", "s", version);
    const sorted = data.map(SS.compact).sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
    assert.deepStrictEqual(result, [SS.derive(sorted), SS.turnSummary(sorted)]);
    return result;
  }
  const [stats, turn] = await update();
  last.content = [{ type: "text", text: "streaming" }];
  const same = await update();
  assert.strictEqual(same[0], stats);
  assert.strictEqual(same[1], turn);
  assert.strictEqual(signals, 1);

  last.tokens.output++;
  await update();
  last.time.completed = 2100;
  await update();
  last.time.firstToken++;
  await update();
  last.time.streamed++;
  await update();
  last.content.push({ type: "tool", time: { created: 10, completed: 50 } });
  await update();
  data.push({ ...last, id: "a", time: { ...last.time, created: 1 }, tokens: { output: 100 } });
  await update();
  last.time.created = 1;
  await update();
  last.type = "idle";
  await update();
  assert.strictEqual(signals, version - 1);
});

// A store whose reads are served by `respond`, which gets the session id of each request.
function cacheStore(t, respond) {
  const previous = global.task;
  t.after(() => { global.task = previous; });
  global.task = { defer: (fn) => { Promise.resolve().then(fn); }, delay() {} };
  const requests = [];
  const server = {
    EncodeUri: encodeURIComponent,
    RequestAsync: async (_method, path) => {
      const id = /\/session\/([^/]+)\//.exec(path)[1];
      requests.push(id);
      return respond(id, new URLSearchParams(path.split("?")[1]));
    },
  };
  const store = SS.newStore({
    GetService: (name) => name === "Server" ? server : { Now: () => 1 },
    CreateSignal: () => ({ Fire() {} }),
    Disposing: { Connect() {} },
  });
  return { get: (n, version = 1) => store.get("srv", "s" + n, version)[0], requests };
}

const oneStep = { ok: true, json: { data: [{ id: "a", type: "assistant", time: { created: 0 } }] } };
const settle = () => new Promise((done) => setTimeout(done, 0));

test("past the session limit the newest loads and the least recently used idle one is evicted", async (t) => {
  const { get, requests } = cacheStore(t, () => oneStep);
  for (let n = 1; n <= 50; n++) {
    get(n);
    await settle();
  }
  assert.equal(get(1).steps, 1); // now 2 and 3 are the least recently used
  for (const n of [51, 52]) {
    get(n);
    await settle();
    assert.equal(get(n)?.steps, 1, `session ${n} shows its statistics`);
  }
  for (let n = 1; n <= 52; n++) {
    if (n !== 2 && n !== 3) assert.equal(get(n)?.steps, 1, `session ${n} is still cached`);
  }
  assert.equal(requests.length, 52, "cached sessions are not read again");
  assert.equal(get(2), undefined);
  assert.equal(get(3), undefined);
  await settle();
  assert.deepEqual(requests.slice(52), ["s2", "s3"]);
});

test("busy sessions are never evicted and the cache shrinks back once they settle", async (t) => {
  let release;
  const first = new Promise((done) => { release = done; });
  const { get, requests } = cacheStore(t, () => first);
  for (let n = 1; n <= 55; n++) get(n);
  await settle();
  assert.equal(requests.length, 1, "only one full response in flight");
  release(oneStep);
  await settle();
  assert.equal(new Set(requests).size, 55, "all queued sessions were read");
  get(56);
  await settle();
  for (let n = 7; n <= 56; n++) assert.equal(get(n)?.steps, 1, `session ${n} is cached`);
  for (let n = 1; n <= 6; n++) assert.equal(get(n), undefined, `session ${n} was evicted`);
});

test("histories share the reader page by page and cursor requests stay small", async (t) => {
  const { get, requests } = cacheStore(t, (id, query) => {
    const start = Number(query.get("cursor") ?? 0);
    const limit = Number(query.get("limit"));
    const end = Math.min(start + limit, 530);
    const data = [];
    for (let i = start; i < end; i++) data.push({ id: "m" + i, type: "assistant", time: { created: i } });
    return { ok: true, json: { data, cursor: { next: String(end) } } };
  });
  get(1);
  get(2);
  await settle();
  assert.deepEqual(requests.slice(0, 4), ["s1", "s2", "s1", "s2"]);
  assert.equal(requests.length, 2 * 54, "53 ten-message pages and an empty page per session");
  assert.equal(get(1).steps, 530);
  assert.equal(get(2).steps, 530);
});

test("long histories count against the cache budget even with few sessions", async (t) => {
  const { get, requests } = cacheStore(t, (_, query) => {
    const start = Number(query.get("cursor") ?? 0);
    const data = Array.from({ length: 10 }, (v, i) => ({ id: String(start + i), type: "assistant" }));
    const next = start + 10 < 4100 ? String(start + 10) : undefined;
    return { ok: true, json: { data, cursor: { next } } };
  });
  for (let i = 1; i <= 3; i++) {
    get(i);
    await settle();
  }
  assert.equal(get(3).steps, 4100);
  assert.equal(get(2).steps, 4100);
  const before = requests.length;
  assert.equal(get(1).steps, 4100, "the oldest summary survives");
  await settle();
  assert.equal(requests.length, before, "unchanged headers do not reload one another");
  get(1, 2);
  await settle();
  assert.equal(requests.length - before, 410, "the oldest detailed history had been released");
  assert.equal(get(1, 2).steps, 4100);
});

test("a turn without a prompt starts where the session was last idle", () => {
  const reply = (id, created, tokens) => ({ id, type: "assistant", created, firstToken: created, streamed: created + 1000, tokens, toolMs: 0 });
  const mark = (id, type, created) => ({ id, type, created, tokens: 0, toolMs: 0 });
  const messages = [mark("p", "user", 0), reply("a", 1000, 900), mark("i", "idle", 3000), reply("b", 4000, 50)];
  const turn = SS.turnSummary(messages);
  assert.deepEqual([turn.outputTokens, turn.turnTps, turn.peakTps], [50, 50, 50]);
  assert.deepEqual(turn.trendSpeeds, [900, 50], "the trend still spans turns");
  const streaming = { ...reply("b", 4000, 50), streamed: undefined };
  assert.equal(SS.turnSummary([...messages.slice(0, 3), streaming]).outputTokens, 900, "the turn before it, until it can be measured");
});