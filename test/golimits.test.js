// What the quotas page says when the Go limits cannot be read, and how often they are asked for again.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHost, byKey, plain } = require("../testing/host");

const limitsURL = (url) => url.includes("/usage/limits");

function openQuotas(t, answer) {
  const host = createHost({ request: (url) => (limitsURL(url) ? answer() : undefined) });
  t.after(() => host.dispose());
  const draw = () => host.render(host.pages.report);
  draw();
  byKey(draw(), "gu-view:limits").args[0].onPress();
  return {
    host,
    draw,
    reads: () => host.requests.filter(limitsURL).length,
    // The polling loop runs every ten seconds.
    poll: async (seconds) => {
      let tree;
      for (let at = 0; at < seconds; at += 10) {
        host.advance(10_000);
        host.tick();
        tree = await host.settle(draw);
      }
      return plain(tree);
    },
  };
}

test("a first Go read that fails says so, not that there is no subscription or that it is up to date", async (t) => {
  let answer = { ok: false, status: 500 };
  const { host, draw, reads, poll } = openQuotas(t, () => answer);
  const text = plain(await host.settle(draw));
  assert.match(text, /"error\.title"/);
  assert.doesNotMatch(text, /none\.body/);
  assert.equal(reads(), 1);

  await poll(20);
  assert.equal(reads(), 1, "it waits its usual interval");
  answer = undefined;
  const read = await poll(10);
  assert.equal(reads(), 2);
  assert.doesNotMatch(read, /"error\.title"/);
  assert.match(read, /window\.rolling/);
  assert.deepEqual(host.errors, []);
});

test("a workspace that answers without a plan still reads as not connected", async (t) => {
  const { host, draw } = openQuotas(t, () => ({ ok: true, status: 200, json: { data: null } }));
  assert.match(plain(await host.settle(draw)), /none\.body/);
});

test("a Go sign-in failure names its reason", async (t) => {
  const { host, draw } = openQuotas(t, () => ({ ok: false, status: 0, error: "signin" }));
  assert.match(plain(await host.settle(draw)), /go\.error\.signin/);
});

test("failed refreshes keep the last figures with their age and wait their turn", async (t) => {
  let answer;
  const { host, draw, reads, poll } = openQuotas(t, () => answer);
  assert.match(plain(await host.settle(draw)), /window\.rolling/);
  answer = { ok: false, status: 500 };
  const failed = await poll(120);
  assert.equal(reads(), 5);
  assert.match(failed, /window\.rolling/);
  assert.match(failed, /limits\.stale\{\\"ago\\":\\"2m\\"\}/);

  const later = await poll(110);
  assert.equal(reads(), 8, "no read every ten seconds");
  assert.match(later, /limits\.stale\{\\"ago\\":\\"4m\\"\}/, "the age is that of the last good read");
  await poll(10);
  assert.equal(reads(), 9);

  answer = undefined;
  byKey(draw(), "gu-refresh").args[0].onPress();
  const read = plain(await host.settle(draw));
  assert.doesNotMatch(read, /limits\.stale/);
  assert.match(read, /window\.rolling/);
  assert.deepEqual(host.errors, []);
});
