const test = require("node:test");
const assert = require("node:assert/strict");
const Windows = require("../windows");
const { duration } = require("../format");
const { switchedOn, DAY, HOUR } = require("../lib");

const now = Date.UTC(2026, 11, 21, 6);
const meter = (percent, resetsAt, limited = false) => ({ percent, resetsAt, limited });

test("a monthly window opened on the same date a month before, or that month's last day", () => {
  const openedAt = (resetsAt) => {
    // Halfway through is where the elapsed share says 50.
    const length = (opened) => resetsAt - opened;
    return (opened) => Windows.read("monthly", meter(0, resetsAt), opened + length(opened) / 2).elapsed;
  };
  const spans = [
    ["2026-12-28T10:30:00Z", "2026-11-28T10:30:00Z"],
    ["2027-01-15T00:00:00Z", "2026-12-15T00:00:00Z"],
    ["2026-03-31T23:59:59Z", "2026-02-28T23:59:59Z"],
    ["2028-03-31T12:00:00Z", "2028-02-29T12:00:00Z"],
    ["2026-07-31T12:00:00Z", "2026-06-30T12:00:00Z"],
  ];
  for (const [resets, opened] of spans) {
    assert.ok(Math.abs(openedAt(Date.parse(resets))(Date.parse(opened)) - 50) < 1e-6, resets);
  }
});

test("pace, projection and urgency", () => {
  const read = (percent, hoursIn, limited) => {
    const view = Windows.read("rolling", meter(percent, now + (5 - hoursIn) * HOUR, limited), now);
    return [view.pace, view.level, view.runsOutAt === undefined ? undefined : (view.runsOutAt - now) / HOUR];
  };
  assert.deepEqual(read(0, 1), ["idle", 0, undefined]);
  assert.deepEqual(read(40, 2.5), ["even", 0, undefined]);
  assert.deepEqual(read(30, 2.5), ["under", 0, undefined]);
  assert.deepEqual(read(50, 1), ["ahead", 1, 1], "half gone in the first hour lasts one more");
  assert.deepEqual(read(40, 0.4), ["ahead", 0, undefined], "too early to project");
  assert.deepEqual(read(75, 4.5), ["under", 1, undefined]);
  assert.deepEqual(read(90, 4.75), ["even", 2, undefined]);
  assert.deepEqual(read(10, 1, true), ["limited", 2, undefined]);
});

test("the tightest window is the one that stops the user first", () => {
  const list = Windows.readAll({ monthly: meter(80, now + 20 * DAY), rolling: meter(30, now + HOUR), weekly: meter(5, now + DAY, true), odd: meter(99, now) }, now);
  assert.deepEqual(list.map((view) => view.key), ["rolling", "weekly", "monthly"]);
  assert.equal(Windows.tightest(list).key, "weekly");
  assert.deepEqual(Windows.headerPair(list).map((view) => view.key), ["weekly", "monthly"]);
  assert.equal(Windows.tightest([]), undefined);
  assert.deepEqual(Windows.readAll(null, now), []);
});

test("what a window shows in either mode", () => {
  const view = Windows.read("weekly", meter("37.5", now + DAY), now);
  assert.deepEqual([{}, { chip: "remaining" }, { chip: "used" }].map(Windows.modeOf), ["remaining", "remaining", "used"]);
  assert.deepEqual([Windows.shown(view, "used"), Windows.shown(view, "remaining")], [37.5, 62.5]);
  const stopped = Windows.read("weekly", meter(60, now + DAY, true), now);
  assert.deepEqual([Windows.shown(stopped, "used"), Windows.shown(stopped, "remaining")], [100, 0]);
});

test("durations name their two largest units", () => {
  const minutes = [0.9, 1, 45, 60, 192, 1439.6, 1445, 3120];
  assert.deepEqual(minutes.map((n) => duration(n * 60_000)), ["<1m", "1m", "45m", "1h", "3h 12m", "1d", "1d", "2d 4h"]);
});

test("only a stored false turns a switch off", () => {
  assert.equal(switchedOn(undefined, "showQuotaChip"), true);
  assert.equal(switchedOn({ chip: "used" }, "showQuotaChip"), true);
  assert.equal(switchedOn({ showQuotaChip: true }, "showQuotaChip"), true);
  assert.equal(switchedOn({ showQuotaChip: false }, "showQuotaChip"), false);
});