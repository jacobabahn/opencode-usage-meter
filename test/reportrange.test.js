const test = require("node:test");
const assert = require("node:assert/strict");
const { createHost, byKey, pickSource, NOW } = require("../testing/host");
const Calendar = require("../usage/calendar");
const { DAY, HOUR } = require("../shared/lib");

test("the range key uses the same first bucket across daylight saving changes", (t) => {
  t.after(() => Calendar.setUtcOffset(() => 0));
  const spring = Date.UTC(2026, 2, 8, 7);
  const fall = Date.UTC(2026, 10, 1, 6);
  Calendar.setUtcOffset((ms) => (ms >= spring && ms < fall ? -4 : -5) * 3600);
  for (const range of ["day", "week", "month", "quarter"]) {
    for (const now of [spring, fall, spring + 6 * DAY, fall + 6 * DAY]) {
      assert.deepEqual(Calendar.buckets(range, now, 1), Calendar.buckets(range, now).slice(0, 1));
    }
  }
});

test("redraws check a single bucket and reload at local and UTC midnight", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  let calls = 0;
  host.services.System.UtcOffset = () => {
    calls++;
    return -5 * 3600;
  };
  const draw = () => host.render(host.pages.report);
  const stats = () => host.requests.filter((url) => url.includes("/session/stats") && !url.includes("timezone=UTC"));
  const tree = await pickSource(host, draw, "local");
  byKey(tree, "gu-range:quarter").args[0].onPress();
  await host.settle(draw);
  const before = stats().length;
  calls = 0;
  host.advance(DAY - NOW % DAY + 5 * HOUR - 1);
  await host.settle(draw);
  assert.equal(stats().length, before);
  assert.ok(calls <= 12, "three a redraw");
  host.advance(1);
  const local = await host.settle(draw);
  assert.ok(stats().length > before);
  byKey(local, "gu-source:all").args[0].onPress();
  await host.settle(draw);
  const utc = stats().length;
  host.advance(19 * HOUR - 1);
  await host.settle(draw);
  assert.equal(stats().length, utc);
  host.advance(1);
  await host.settle(draw);
  assert.ok(stats().length > utc);
  assert.deepEqual(host.errors, []);
});

// US Eastern: clocks change at 2 am on 14 March (to -4) and on 7 November 2027 (back to -5).
test("the last day of a range starts at local midnight on both clock changes", (t) => {
  t.after(() => Calendar.setUtcOffset(() => 0));
  Calendar.setUtcOffset((ms) => (ms >= Date.UTC(2027, 2, 14, 7) && ms < Date.UTC(2027, 10, 7, 6) ? -4 : -5) * 3600);
  for (const [day, midnight] of [[Date.UTC(2027, 2, 14), 5], [Date.UTC(2027, 10, 7), 4]]) {
    assert.equal(Calendar.buckets("week", day + 20 * HOUR).at(-1).from, day + midnight * HOUR);
  }
});
