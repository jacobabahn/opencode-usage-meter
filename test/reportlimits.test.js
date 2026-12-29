const test = require("node:test");
const assert = require("node:assert/strict");
const { createHost, byKey, find, plain, NOW } = require("../testing/host");

const DAY = 86_400_000;
const data = {
  go: { weekly: { percent: 30, resetsAt: NOW + 5 * DAY } },
  budgets: { b: { coverage: "all", vendors: { v: "Vendor" }, spent: 4, limit: 16, resetsAt: NOW + DAY } },
};

for (const [chip, share, budget, mark] of [["remaining", 70, 75, 71], ["used", 30, 25, 29]]) {
  test(`with "${chip}" chosen, the strip, the quotas and the budgets all count that way`, async (t) => {
    const host = createHost({
      stores: { displayPreferences: { chip } },
      request: (url) => (url.includes("/usage/limits") ? { ok: true, status: 200, json: { data } } : undefined),
    });
    t.after(() => host.dispose());
    const draw = () => host.render(host.pages.report);
    const valueIn = (tree) => find(tree, (node) => node.type === "progressBar").args[0].value;
    const text = new RegExp((chip === "used" ? "used" : "left") + '\\{\\\\?"percent\\\\?":' + share);

    const strip = byKey(await host.settle(draw), "gu-limits-strip");
    assert.equal(valueIn(strip), share);
    assert.match(plain(strip), text);

    strip.args[0].onPress();
    const page = await host.settle(draw);
    const week = byKey(page, "weekly");
    assert.equal(valueIn(week), share);
    assert.match(plain(week), text);
    const before = find(week, (node) => node.type === "box" && node.args[0].grow > 0);
    assert.equal(Math.round(before.args[0].grow), mark, "the even pace is counted from the same end");

    const row = byKey(page, "gu-budget-1");
    assert.equal(valueIn(row), budget);
    assert.match(plain(row), chip === "used" ? /budget\.spent/ : /budget\.left/);
    assert.deepEqual(host.errors, []);
  });
}
