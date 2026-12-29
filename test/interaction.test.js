// What the plugin's handlers do: the host calls they make and, where they write stores, the value they store.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHost, byKey, find, NOW } = require("../testing/host");

const DAY = 86_400_000;
const HOUR = 3_600_000;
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
    [{ id: "quota", anchorKey: "gu-quota-s1", triggerKey: "gu-quota-s1", side: "bottom", align: "end", data: { directory: "/w" } }],
  ]);
});

test("the quota popover's details button runs the usage view and falls back to the report", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const tree = await host.settle(() => host.render(host.popovers.quota, { ...props, data: { directory: "/w" } }));
  assert.deepEqual(host.errors, []);
  press(tree, "gu-quota-details");
  assert.deepEqual(callsOf(host, "Popover.Close"), [[]]);
  assert.deepEqual(callsOf(host, "Commands.Run"), [["usage.view"]]);
  assert.deepEqual(callsOf(host, "Layout.OpenSettings"), []);

  const fallback = createHost({ commandsRun: () => false });
  t.after(() => fallback.dispose());
  const fallbackTree = await fallback.settle(() => fallback.render(fallback.popovers.quota, { ...props, data: { directory: "/w" } }));
  assert.deepEqual(fallback.errors, []);
  press(fallbackTree, "gu-quota-details");
  assert.deepEqual(callsOf(fallback, "Popover.Close"), [[]]);
  assert.deepEqual(callsOf(fallback, "Commands.Run"), [["usage.view"]]);
  assert.deepEqual(callsOf(fallback, "Layout.OpenSettings"), [["report"]]);
});

test("the quota popover's report button closes and opens the report", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const tree = await host.settle(() => host.render(host.popovers.quota, { ...props, data: { directory: "/w" } }));
  assert.deepEqual(host.errors, []);
  press(tree, "gu-quota-report");
  assert.deepEqual(callsOf(host, "Popover.Close"), [[]]);
  assert.deepEqual(callsOf(host, "Layout.OpenSettings"), [["report"]]);
  assert.deepEqual(callsOf(host, "Commands.Run"), []);
});

test("the sidebar collapses and expands through its store and keeps its other fields", async (t) => {
  const host = createHost({ stores: { sidebarQuota: { showQuota: true, compact: false, extra: "keep" } } });
  t.after(() => host.dispose());
  let tree = await host.settle(() => host.render(host.slots.sidebar, props));
  assert.deepEqual(host.errors, []);
  press(tree, "meter-size");
  assert.deepEqual(host.stores.sidebarQuota.Get(), { showQuota: true, compact: true, extra: "keep" });

  tree = await host.settle(() => host.render(host.slots.sidebar, props));
  press(tree, "gu-sidebar-quota");
  assert.deepEqual(host.stores.sidebarQuota.Get(), { showQuota: true, compact: false, extra: "keep" });
});

test("the sidebar opens the panel with a session and the report without one", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const tree = await host.settle(() => host.render(host.slots.sidebar, props));
  assert.deepEqual(host.errors, []);
  press(tree, "meter-details");
  assert.deepEqual(callsOf(host, "Layout.TogglePanel"), [["usage"]]);
  assert.deepEqual(callsOf(host, "Layout.OpenSettings"), []);

  const standalone = createHost({ routed: false });
  t.after(() => standalone.dispose());
  const standaloneTree = await standalone.settle(() => standalone.render(standalone.slots.sidebar, props));
  assert.deepEqual(standalone.errors, []);
  press(standaloneTree, "meter-details");
  assert.deepEqual(callsOf(standalone, "Layout.OpenSettings"), [["report"]]);
  assert.deepEqual(callsOf(standalone, "Layout.TogglePanel"), []);
});

test("the panel's range tabs pick today, week and month and read their bounds", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const draw = () => host.render(host.panels.usage, props);
  let tree = await host.settle(draw);
  assert.deepEqual(host.errors, []);
  const usageRequests = () => host.requests.filter((url) => url.includes("/session/stats") && !url.includes("timezone=UTC"));
  const lastBounds = () => {
    const url = usageRequests().at(-1);
    return {
      from: Number(/[?&]from=(\d+)/.exec(url)[1]),
      to: Number(/[?&]to=(\d+)/.exec(url)[1]),
    };
  };
  assert.equal(lastBounds().to - lastBounds().from, 7 * DAY);

  press(tree, "gu-usage-today");
  tree = await host.settle(draw);
  assert.equal(byKey(tree, "gu-usage-today").args[0].pressed, true);
  const today = lastBounds();
  assert.equal(today.from % DAY, 0);
  assert.equal(today.to - today.from, host.services.System.Now() % DAY);

  press(tree, "gu-usage-month");
  tree = await host.settle(draw);
  assert.equal(byKey(tree, "gu-usage-month").args[0].pressed, true);
  assert.equal(lastBounds().to - lastBounds().from, 30 * DAY);

  press(tree, "gu-usage-week");
  tree = await host.settle(draw);
  assert.equal(byKey(tree, "gu-usage-week").args[0].pressed, true);
  assert.equal(lastBounds().to - lastBounds().from, 7 * DAY);
  assert.deepEqual(host.errors, []);
});

test("the panel's refresh button re-reads Go, Claude and GPT limits", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const runs = spyProcess(host);
  const draw = () => host.render(host.panels.usage, props);
  let tree = await host.settle(draw);
  assert.deepEqual(host.errors, []);
  const goReads = () => host.requests.filter((url) => url.includes("/usage/limits")).length;
  const integrationReads = () => host.requests.filter((url) => url.includes("/api/integration")).length;
  const beforeGo = goReads();
  const beforeIntegration = integrationReads();
  const beforeRuns = runs.length;
  host.advance(60_000);
  await press(tree, "gu-panel-refresh");
  tree = await host.settle(draw);
  assert.equal(goReads(), beforeGo + 1);
  assert.ok(integrationReads() > beforeIntegration);
  assert.equal(runs.length, beforeRuns + 2);
  assert.deepEqual(host.errors, []);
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

test("the panel's console button opens its workspace URL and its connect prompt opens the report", async (t) => {
  const url = "https://console.example/usage";
  const limits = {
    ok: true,
    status: 200,
    json: {
      data: {
        workspace: { id: "w1", name: "Work", usageURL: url },
        go: {
          rolling: { percent: 10, resetsAt: NOW + HOUR },
          weekly: { percent: 55, resetsAt: NOW + 4 * DAY },
          monthly: { percent: 30, resetsAt: NOW + 20 * DAY },
        },
      },
    },
  };
  const host = createHost({ request: (requestUrl) => (requestUrl.includes("/usage/limits") ? limits : undefined) });
  t.after(() => host.dispose());
  const tree = await host.settle(() => host.render(host.panels.usage, props));
  assert.deepEqual(host.errors, []);
  press(tree, "gu-panel-console");
  assert.deepEqual(callsOf(host, "System.OpenExternal"), [[url]]);

  const offline = createHost();
  t.after(() => offline.dispose());
  const offlineTree = await offline.settle(() => offline.render(offline.panels.usage, props));
  assert.deepEqual(offline.errors, []);
  press(offlineTree, "gu-heat-connect");
  assert.deepEqual(callsOf(offline, "Layout.OpenSettings"), [["report"]]);
});

test("the report, open and refresh commands do their actions", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const runs = spyProcess(host);
  host.commands.report.run();
  assert.deepEqual(callsOf(host, "Layout.OpenSettings"), [["report"]]);
  host.commands.open.run();
  assert.deepEqual(callsOf(host, "Layout.TogglePanel"), [["usage"]]);
  const beforeGo = host.requests.filter((url) => url.includes("/usage/limits")).length;
  host.advance(60_000);
  host.commands.refresh.run();
  await wait();
  assert.equal(host.requests.filter((url) => url.includes("/usage/limits")).length, beforeGo + 1);
  assert.equal(runs.length, 2);
  assert.deepEqual(host.errors, []);
});

test("the session-row and composer menus act on the panel, report and limits", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const runs = spyProcess(host);
  host.menus["session-usage"].run("s9");
  assert.deepEqual(callsOf(host, "Layout.OpenPanel"), [["usage", { sessionId: "s9" }]]);
  host.menus["open"].run();
  assert.deepEqual(callsOf(host, "Layout.OpenPanel"), [["usage", { sessionId: "s9" }], ["usage"]]);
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
  change("gu-chip-shows", { value: "used" });
  change("gu-show-quota", { checked: false });
  const { showStatsChip, chip, number } = host.stores.displayPreferences.Get();
  assert.deepEqual({ showStatsChip, chip, number }, { showStatsChip: false, chip: "used", number: "monthly" });
  assert.equal(host.stores.sidebarQuota.Get().showQuota, false);
});
