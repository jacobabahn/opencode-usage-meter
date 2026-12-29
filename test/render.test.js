// What every surface draws, compared with test/golden. After an intended change: UPDATE_GOLDEN=1 node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHost, byKey, find, plain, NOW } = require("../testing/host");

function golden(name, tree) {
  const file = path.join(__dirname, "golden", name + ".json");
  const text = plain(tree) + "\n";
  if (process.env.UPDATE_GOLDEN) fs.writeFileSync(file, text);
  assert.ok(text === fs.readFileSync(file, "utf8"), name + " no longer draws what test/golden has");
}
const props = { sessionId: "s1", directory: "/w", width: 420 };

async function surface(t, name, options, pick, extra) {
  const host = createHost(options);
  t.after(() => host.dispose());
  const spec = pick(host);
  const tree = await host.settle(() => host.render(spec, { ...props, ...extra }));
  assert.deepEqual(host.errors, []);
  golden(name, tree);
  return { host, spec, tree };
}

const compactStore = { sidebarQuota: { showQuota: true, compact: true } };
const usedStore = { displayPreferences: { chip: "used", sidebar: "used", number: "short", titlebarMeters: true } };
for (const [name, options, pick, extra] of [
  ["panel", {}, (h) => h.panels.usage],
  ["sidebar", {}, (h) => h.slots.sidebar],
  ["sidebar-compact", { stores: compactStore }, (h) => h.slots.sidebar],
  ["sidebar-used", { stores: usedStore }, (h) => h.slots.sidebar],
  ["stats-chip", {}, (h) => h.slots.stats],
  ["quota-chip-gpt", {}, (h) => h.slots.quota],
  ["quota-chip-claude", { provider: "claude-agent" }, (h) => h.slots.quota],
  ["quota-chip-go-compact", { provider: "opencode-go" }, (h) => h.slots.quota, { compact: true }],
  ["titlebar", { stores: usedStore }, (h) => h.slots["quota-titlebar"]],
  ["stats-popover", {}, (h) => h.popovers.stats, { data: { sessionId: "s1" } }],
  ["quota-popover", {}, (h) => h.popovers.quota, { data: { directory: "/w" } }],
]) {
  test("draws " + name, (t) => surface(t, name, options, pick, extra));
}

test("draws the report in each view, range and breakdown", async (t) => {
  const { host, spec } = await surface(t, "report", {}, (h) => h.pages.report);
  golden("report-actions", host.actions(spec));
  let tree = host.render(spec);
  const press = async (key) => {
    byKey(tree, key).args[0].onPress();
    tree = await host.settle(() => host.render(spec));
  };
  for (const [key, name] of [["gu-source:local", "report-local"], ["gu-view:cost", "report-cost"], ["gu-breakdown:day", "report-by-day"], ["gu-range:day", "report-hourly"], ["gu-source:all", "report-all"], ["gu-source:console", "report-console"], ["gu-view:limits", "report-limits"], ["gu-view:display", "report-display"]]) {
    await press(key);
    golden(name, tree);
  }
});

test("draws the report's hover card", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  let tree = await host.settle(() => host.render(host.pages.report));
  find(tree, (n) => n.args[0]?.onHover && n.args[0].key === "3").args[0].onHover({ entered: true });
  tree = host.render(host.pages.report);
  golden("report-hover", tree);
});

const stats = (url) => url.includes("/session/stats");
const year = (url) => url.includes("timezone=UTC");

test("a failed year read waits before it is tried again", async (t) => {
  const host = createHost({ request: (url) => (year(url) ? { ok: false, status: 500 } : undefined) });
  t.after(() => host.dispose());
  await host.settle(() => host.render(host.panels.usage, props));
  assert.equal(host.requests.filter(year).length, 1);
});

for (const [name, fail] of [["error answers", () => ({ ok: false, status: 500 })], ["thrown reads", () => { throw new Error("socket"); }]]) {
  test("the panel and the report recover from " + name, async (t) => {
    let broken = true;
    const host = createHost({ request: (url) => (broken && stats(url) ? fail() : undefined) });
    t.after(() => host.dispose());
    const page = host.pages.report;
    const draw = () => [host.render(page), host.render(host.panels.usage, props)];
    let tree = await host.settle(draw);
    assert.ok(byKey(tree, "gu-refresh").args[0].disabled !== true, "Refresh is usable after a failure");
    assert.deepEqual(host.errors, []);
    broken = false;
    host.advance(600_000);
    byKey(tree, "gu-refresh").args[0].onPress();
    tree = await host.settle(draw);
    assert.ok(byKey(tree, "gu-chart-image") || find(tree, (n) => n.type === "metric"), "the report draws again");
    assert.ok(byKey(tree, "w1"), "the year graph draws again");
  });
}

test("the year graph shows new activity after it is read again", async (t) => {
  let steps = 1;
  const host = createHost({ request: (url) => (year(url) ? { ok: true, status: 200, json: { data: { activity: [{ date: "2026-12-20", steps }] } } } : undefined) });
  t.after(() => host.dispose());
  const draw = () => host.render(host.panels.usage, props);
  assert.match(plain(await host.settle(draw)), /activity\.total\{\\"count\\":1\}/);
  steps = 7;
  host.advance(600_000);
  assert.match(plain(await host.settle(draw)), /activity\.total\{\\"count\\":7\}/);
  assert.deepEqual(host.errors, []);
});

test("switching to a session in another folder reads nothing until that folder's turn comes", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const surfaces = [host.slots.sidebar, host.slots.quota];
  const draw = (directory) => plain(surfaces.map((spec) => host.render(spec, { ...props, directory })));
  const first = await host.settle(() => draw("/w"));
  assert.match(first, /gpt-rolling/);
  assert.match(first, /go-rolling/);
  const sent = host.requests.length;
  // The popover anchors to its own folder in a handler, so the trees are otherwise the same.
  assert.equal(draw("/other"), first, "first redraw");
  assert.equal(await host.settle(() => draw("/other")), first, "settled");
  assert.deepEqual(host.requests.slice(sent), [], "no read on a switch");
  host.advance(125_000);
  host.tick();
  await host.settle(() => draw("/other"));
  const checked = host.requests.slice(sent).filter((url) => url.includes("%2Fother"));
  for (const part of ["/usage/limits", "/api/integration"]) {
    assert.ok(checked.some((url) => url.includes(part)), part + " is still asked for the new folder");
  }
  assert.deepEqual(host.errors, []);
});

test("a folder without a plan stops showing the previous folder's limits once it answers", async (t) => {
  const other = (url) => url.includes("%2Fother");
  const host = createHost({ request: (url) => {
    if (!other(url)) return undefined;
    return { ok: true, status: 200, json: { data: url.includes("/usage/limits") ? null : [] } };
  } });
  t.after(() => host.dispose());
  await host.settle(() => host.render(host.slots.sidebar, props));
  const draw = () => host.render(host.slots.sidebar, { ...props, directory: "/other" });
  await host.settle(draw);
  host.advance(125_000);
  host.tick();
  const tree = await host.settle(draw);
  assert.doesNotMatch(plain(tree), /(gpt|claude|go)-rolling/);
  assert.match(plain(await host.settle(() => host.render(host.slots.sidebar, props))), /gpt-rolling/, "the first folder keeps its own");
});

test("going back to a folder on the same account keeps the newest Go figures", async (t) => {
  let percent = 10;
  const host = createHost({ request: (url) => (url.includes("/usage/limits")
    ? { ok: true, status: 200, json: { data: { workspace: { id: "wk" }, go: { rolling: { percent, resetsAt: NOW + 3_600_000 } } } } }
    : undefined) });
  t.after(() => host.dispose());
  const draw = (directory) => () => host.render(host.slots.sidebar, { ...props, directory });
  await host.settle(draw("/w"));
  percent = 42;
  await host.settle(draw("/other"));
  host.advance(125_000);
  // Only the folder on screen is asked again.
  host.services.Server.RequestAsync = ((ask) => (method, url) => (url.includes("%2Fw") ? new Promise(() => {}) : ask(method, url)))(host.services.Server.RequestAsync);
  draw("/other")();
  await host.commands.refresh.run();
  host.tick();
  await host.settle(draw("/other"));
  assert.match(plain(draw("/w")()), /"58%"/);
});

for (const [name, answer] of [["an error", { ok: false, status: 500 }], ["no answer", undefined]]) {
  test("a folder whose first read fails with " + name + " stops showing the previous folder's limits", async (t) => {
    let broken = true;
    const host = createHost({ request: (url) => {
      if (url.includes("/usage/limits") && !url.includes("%2Fother")) {
        return { ok: true, status: 200, json: { data: { workspace: { id: "wk", name: "Alpha" }, go: { rolling: { percent: 10, resetsAt: NOW + 3_600_000 } } } } };
      }
      if (!broken || !url.includes("%2Fother")) return undefined;
      if (!answer) throw new Error("socket");
      return answer;
    } });
    t.after(() => host.dispose());
    const draw = (directory) => () => plain([host.slots.sidebar, host.panels.usage].map((spec) => host.render(spec, { ...props, directory })));
    await host.settle(draw("/w"));
    assert.match(await host.settle(draw("/other")), /Alpha/, "until it answers, the last folder's reading stands in");
    host.advance(125_000);
    host.tick();
    const failed = await host.settle(draw("/other"));
    assert.doesNotMatch(failed, /Alpha/);
    assert.doesNotMatch(failed, /(gpt|claude|go)-rolling/);
    assert.match(failed, /error\.title/);
    assert.match(await host.settle(draw("/w")), /Alpha/, "the first folder keeps its own");
    broken = false;
    draw("/other")();
    host.advance(125_000);
    draw("/other")();
    host.tick();
    assert.match(await host.settle(draw("/other")), /gpt-rolling/, "it is asked again at its usual time");
    assert.deepEqual(host.errors, []);
  });
}

test("a folder not asked yet stops showing limits the folder they came from no longer has", async (t) => {
  let connected = true;
  const host = createHost({ request: (url) => (connected ? undefined
    : { ok: true, status: 200, json: { data: url.includes("/usage/limits") ? null : [] } }) });
  t.after(() => host.dispose());
  const draw = (directory) => () => plain(host.render(host.slots.sidebar, { ...props, directory }));
  await host.settle(draw("/w"));
  assert.match(draw("/other")(), /go-rolling/);
  connected = false;
  host.advance(60_000);
  await host.commands.refresh.run();
  assert.doesNotMatch(await host.settle(draw("/other")), /(gpt|claude|go)-rolling/);
});

const monthly = { ok: true, status: 200, json: { data: { go: { monthly: { percent: 30, resetsAt: NOW + 20 * 86_400_000 } } } } };
const onlyMonthly = (url) => (url.includes("/usage/limits") ? monthly : undefined);

test("a plan with only a monthly window shows in the session header", async (t) => {
  const host = createHost({ provider: "opencode-go", request: onlyMonthly });
  t.after(() => host.dispose());
  for (const number of ["monthly", "short"]) {
    host.stores.displayPreferences.Set({ chip: "remaining", number });
    const tree = await host.settle(() => host.render(host.slots.quota, props));
    assert.match(plain(tree), /chip\.labelLeft\{\\"percent\\":70\}/);
  }
  assert.deepEqual(host.errors, []);
});

test("a monthly-only plan takes its place in the title bar beside the others, also without images", async (t) => {
  for (const [provider, codex] of [["go", undefined], ["gpt", { primary: { usedPercent: 40, windowDurationMins: 43_200 } }]]) {
    for (const images of [true, false]) {
      const host = createHost({ stores: usedStore, request: provider === "go" ? onlyMonthly : undefined });
      t.after(() => host.dispose());
      if (codex) {
        const run = host.services.Process.RunAsync;
        host.services.Process.RunAsync = async (spec) => (spec.args.join(" ").includes("app-server")
          ? { ok: true, stdout: '{"id":2,"result":{"account":{"type":"chatgpt"}}}\n' + JSON.stringify({ id: 3, result: { rateLimits: codex } }) }
          : run(spec));
      }
      if (!images) host.services.Images.FromSvg = () => undefined;
      const tree = await host.settle(() => host.render(host.slots["quota-titlebar"], props));
      const pill = byKey(tree, "gu-quota-s1");
      assert.equal(pill.args[1].length, 3, "Go, Claude and GPT each have a meter");
      assert.ok(pill.args[1].every((node) => node.type === (images ? "image" : "progressCircle")));
      assert.match(pill.args[0].help, /window\.monthly/);
      assert.deepEqual(host.errors, []);
    }
  }
});

test("a passing read failure adds nothing to the sidebar's tooltip while the figures are recent", async (t) => {
  let down = false;
  const host = createHost();
  t.after(() => host.dispose());
  const run = host.services.Process.RunAsync;
  host.services.Process.RunAsync = async (spec) => (down ? { ok: false } : run(spec));
  const draw = () => host.render(host.slots.sidebar, props);
  const help = async () => byKey(await host.settle(draw), "meter-details").args[0].help;
  await help();
  down = true;
  host.advance(60_000);
  await host.commands.refresh.run();
  const recent = await help();
  assert.doesNotMatch(recent, /undefined/);
  assert.doesNotMatch(recent, /(claude|gpt)\.name: /);
  host.advance(900_000);
  const old = await help();
  assert.match(old, /claude\.name: claude\.error\.network updated/);
  assert.match(old, /gpt\.name: gpt\.error\.network updated/);
});

test("without the Console the activity graph says it is this computer's, beside the button that connects it", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const tree = await host.settle(() => host.render(host.panels.usage, props));
  assert.match(plain(tree), /activity\.sourceLocal/);
  assert.ok(byKey(tree, "gu-heat-connect"));
});