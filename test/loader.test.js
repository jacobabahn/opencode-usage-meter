const test = require("node:test");
const assert = require("node:assert/strict");
const Loader = require("../shared/loader");

test("the host wrappers turn a throw into the same failure answer", async () => {
  const thrown = async () => {
    throw new Error("socket");
  };
  const expected = { ok: false, status: 0, error: "request" };
  assert.deepEqual(await Loader.request({ RequestAsync: thrown }, "GET", "/x"), expected);
  assert.deepEqual(await Loader.run({ RunAsync: thrown }, {}), expected);
  assert.deepEqual(await Loader.fetch({ FetchAsync: thrown }, {}), expected);
  assert.deepEqual(await Loader.request({ RequestAsync: async () => undefined }, "GET", "/x"), expected);
  const answer = { ok: true, status: 200, json: { data: 1 } };
  assert.equal(await Loader.request({ RequestAsync: async () => answer }, "GET", "/x"), answer);
});

global.task = { spawn: (run) => { Promise.resolve().then(run); } };
const settle = () => new Promise((done) => setTimeout(done, 0));

test("a resource keeps the last value, honors ttl and retry, and waits after failure", async () => {
  let now = 1000;
  let changes = 0;
  let calls = 0;
  const read = async () => {
    calls += 1;
    return calls === 1 ? "first" : calls === 2 ? undefined : "third";
  };
  const r = Loader.resource({
    ttl: 100,
    retry: 50,
    now: () => now,
    onChange: () => {
      changes += 1;
    },
  });
  r.want(read);
  await settle();
  assert.equal(r.value, "first");
  assert.equal(r.loading, false);
  assert.equal(r.failed, false);
  assert.equal(r.at, 1000);
  r.want(read);
  await settle();
  assert.equal(calls, 1, "fresh within ttl");
  now += 100;
  r.want(read);
  await settle();
  assert.equal(calls, 2);
  assert.equal(r.value, "first", "a failure keeps the last good value");
  assert.equal(r.failed, true);
  assert.equal(r.loading, false);
  assert.equal(r.at, 1100);
  now += 49;
  r.want(read);
  await settle();
  assert.equal(calls, 2, "no retry before the retry delay");
  now += 1;
  r.want(read);
  await settle();
  assert.equal(calls, 3);
  assert.equal(r.value, "third");
  assert.equal(r.failed, false);
  assert.equal(changes, 3);
});

test("a resource stops loading when the read throws or rejects", async () => {
  for (const read of [() => { throw new Error("boom"); }, async () => { throw new Error("rejected"); }]) {
    const r = Loader.resource({ ttl: 1000, retry: 100, now: () => 1 });
    r.want(read);
    assert.equal(r.loading, true);
    await settle();
    assert.equal(r.loading, false);
    assert.equal(r.failed, true);
  }
});

test("reset drops an answer still in flight, so it cannot overwrite the next one", async () => {
  const r = Loader.resource({ ttl: 100, retry: 10, now: () => 1 });
  let answerOld;
  r.want(() => new Promise((done) => { answerOld = done; }));
  await settle();
  r.reset();
  assert.equal(r.loading, false);
  r.want(async () => "new");
  await settle();
  answerOld("old");
  await settle();
  assert.equal(r.value, "new");
  assert.equal(r.loading, false);
});

test("a disposed plugin starts no read and takes no answer", async () => {
  let gone = false;
  let changes = 0;
  const r = Loader.resource({ now: () => 1, isDisposed: () => gone, onChange: () => { changes += 1; } });
  r.want(async () => "late");
  gone = true;
  await settle();
  assert.equal(r.value, undefined);
  assert.equal(changes, 0);
  r.want(() => assert.fail("read after dispose"));
  assert.equal(r.loading, false);
});
