// What the plugin's handlers do: the host calls they make and, where they write stores, the value they store.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHost, byKey, find } = require("../testing/host");

const props = { sessionId: "s1", directory: "/w", width: 420 };

const callsOf = (host, name) => host.calls.filter((call) => call.name === name).map((call) => call.args);
const press = (tree, key) => byKey(tree, key).args[0].onPress();
const wait = (ms = 30) => new Promise((done) => setTimeout(done, ms));

function spyProcess(host) {
  const runs = [];
  const original = host.services.Process.RunAsync;
  host.services.Process.RunAsync = async (spec) => {
    runs.push(spec);
    return original(spec);
  };
  return runs;
}

test("the stats and quota chips open their popovers", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  let tree = await host.settle(() => host.render(host.slots.stats, props));
  assert.deepEqual(host.errors, []);
  press(tree, "gu-stats-s1");
  tree = await host.settle(() => host.render(host.slots.quota, props));
  assert.deepEqual(host.errors, []);
  press(tree, "gu-quota-s1");
  assert.deepEqual(callsOf(host, "Popover.Toggle"), [
    [{ id: "stats", anchorKey: "gu-stats-s1", triggerKey: "gu-stats-s1", side: "bottom", align: "end", data: { sessionId: "s1" } }],
    [{ id: "quota", anchorKey: "gu-quota-s1", triggerKey: "gu-quota-s1", side: "bottom", align: "end", data: { directory: "/w", sessionId: "s1" } }],
  ]);
});

test("the quota popover's button closes it and opens the quotas", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const tree = await host.settle(() => host.render(host.popovers.quota, { ...props, data: { directory: "/w" } }));
  press(tree, "gu-quota-all");
  assert.deepEqual(callsOf(host, "Popover.Close"), [[]]);
  assert.deepEqual(callsOf(host, "Layout.OpenSettings"), [["report"]]);
  assert.equal(byKey(await host.settle(() => host.render(host.pages.report)), "gu-view:limits").args[0].variant, "neutral");
  assert.deepEqual(host.errors, []);
});

test("the quota popover details the plan of the model in use and gives the others a line each", async (t) => {
  for (const [provider, title, others] of [
    ["openai", "gpt.title", ["go", "claude"]],
    ["claude-agent", "claude.title", ["go", "gpt"]],
    ["opencode-go", "chip.title", ["claude", "gpt"]],
    ["elsewhere", "chip.title", ["claude", "gpt"]],
  ]) {
    const host = createHost({ provider });
    t.after(() => host.dispose());
    const tree = await host.settle(() => host.render(host.popovers.quota, { ...props, data: { directory: "/w", sessionId: "s1" } }));
    assert.equal(byKey(tree, "gu-quota-current").args[1][0].args[0], title, provider);
    assert.deepEqual(byKey(tree, "gu-quota-others").args[1].map((row) => row.args[0].key), others.map((id) => "plan-" + id));
    assert.deepEqual(host.errors, []);
  }
});

test("the sidebar opens a card above it, and the card's button the quotas", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const key = "gu-sidebar-quota";
  const tree = await host.settle(() => host.render(host.slots.sidebar, props));
  press(tree, key);
  const { onDrag } = byKey(tree, key).args[0];
  onDrag({ phase: "down", x: 75, fx: 0.25 });
  onDrag({ phase: "up", x: 80, fx: 0.9 });
  press(tree, key);
  onDrag({ phase: "down", x: 0, fx: 0 });
  press(tree, key);
  const toggles = callsOf(host, "Popover.Toggle").map(([spec]) => spec);
  const place = { id: "sidebar-quota", anchorKey: key, triggerKey: key, side: "top", align: "center", gap: 6 };
  assert.deepEqual(toggles, [226, 300, 300].map((width) => ({ ...place, data: { directory: "/w", width } })), "as wide as the block");
  assert.deepEqual(callsOf(host, "Layout.OpenSettings"), []);

  press(await host.settle(() => host.render(host.popovers["sidebar-quota"], { data: { directory: "/w" } })), "gu-quota-all");
  assert.deepEqual(callsOf(host, "Popover.Close"), [[]]);
  assert.deepEqual(callsOf(host, "Layout.OpenSettings"), [["report"]]);
  assert.deepEqual(host.errors, []);
});

test("without any limits to show the sidebar goes straight to the quotas", async (t) => {
  const none = { ok: true, status: 200, json: { data: null } };
  const request = (url) => (url.includes("/usage/limits") || url.includes("/api/provider") ? none : undefined);
  const host = createHost({ request, process: async () => ({ ok: true, stdout: "none" }) });
  t.after(() => host.dispose());
  press(await host.settle(() => host.render(host.slots.sidebar, props)), "gu-sidebar-quota");
  assert.deepEqual(callsOf(host, "Popover.Toggle"), []);
  assert.deepEqual(callsOf(host, "Layout.OpenSettings"), [["report"]]);
});

test("the report command leaves the quotas for the usage, and keeps the usage view that was open", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const report = () => host.render(host.pages.report);
  const open = (view) => byKey(report(), "gu-view:" + view).args[0].variant === "neutral";
  await host.settle(report);
  press(report(), "gu-view:limits");
  host.commands.report.run();
  assert.ok(open("tokens"));
  press(report(), "gu-view:cost");
  host.commands.report.run();
  assert.ok(open("cost"));
});

test("a settings search result opens the display settings once, not on every redraw", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const draw = () => host.render(host.pages.report, { target: "quota" });
  const tree = await host.settle(draw);
  assert.ok(byKey(tree, "gu-show-quota"));
  press(tree, "gu-view:tokens");
  assert.equal(byKey(await host.settle(draw), "gu-show-quota"), undefined);
});

test("settings Refresh reads all three limits without starting statistics in Limits", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const runs = spyProcess(host);
  const draw = () => host.render(host.pages.report, props);
  press(await host.settle(draw), "gu-view:limits");
  const tree = await host.settle(draw);
  const stats = () => host.requests.filter(url => url.includes("/session/stats")).length;
  const go = () => host.requests.filter(url => url.includes("/usage/limits")).length;
  const before = { stats: stats(), go: go() };
  runs.length = 0;
  host.advance(60_000);
  press(tree, "gu-refresh");
  const refreshed = await host.settle(draw);
  assert.equal(go(), before.go + 1);
  assert.equal(runs.length, 2);
  assert.equal(runs.filter(run => run.args.join(" ").includes("app-server")).length, 1);
  press(refreshed, "gu-refresh");
  assert.equal(byKey(draw(), "gu-range"), undefined, "range filter is hidden in Limits");
  await host.settle(draw);
  assert.equal(runs.length, 2, "manual cooldown");
  assert.equal(stats(), before.stats);
  assert.deepEqual(host.errors, []);
});

test("the activity graph's connect button shows where to connect the Console", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const draw = () => host.render(host.pages.report);
  press(await host.settle(draw), "gu-heat-connect");
  assert.ok(byKey(await host.settle(draw), "gu-console-key"));
});

test("the report and refresh commands do their actions", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const runs = spyProcess(host);
  host.commands.report.run();
  assert.deepEqual(callsOf(host, "Layout.OpenSettings"), [["report"]]);
  assert.equal(host.commands.report.bind, "mod+alt+u");
  const beforeGo = host.requests.filter((url) => url.includes("/usage/limits")).length;
  host.advance(60_000);
  host.commands.refresh.run();
  await wait();
  assert.equal(host.requests.filter((url) => url.includes("/usage/limits")).length, beforeGo + 1);
  assert.equal(runs.length, 2);
  assert.deepEqual(host.errors, []);
});

test("the composer menu opens the report and reads the limits", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const runs = spyProcess(host);
  host.menus["composer-report"].run();
  assert.deepEqual(callsOf(host, "Layout.OpenSettings"), [["report"]]);
  host.menus["composer-refresh-quota"].run();
  await wait();
  assert.equal(host.requests.filter((url) => url.includes("/usage/limits")).length, 1);
  assert.equal(runs.length, 2);
  assert.deepEqual(host.errors, []);
});

test("two settings changed before the page is drawn again are both kept", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const first = await host.settle(() => host.render(host.pages.report));
  byKey(first, "gu-view:display").args[0].onPress();
  const tree = host.render(host.pages.report);
  const change = (key, event) => find(tree, (n) => n.args[0]?.key === key).args[0].onChange(event);
  change("gu-show-stats-chip", { checked: false });
  change("gu-quota-shows", { value: "used" });
  change("gu-show-quota", { checked: false });
  const { showStatsChip, chip } = host.stores.displayPreferences.Get();
  assert.deepEqual({ showStatsChip, chip }, { showStatsChip: false, chip: "used" });
  assert.equal(host.stores.sidebarQuota.Get().showQuota, false);
});
