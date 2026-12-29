// What the usage report's controls do: stored settings, refresh, CSV export, hover, Console and actions.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHost, byKey, find, plain, pickSource } = require("../testing/host");

const props = { sessionId: "s1", directory: "/w", width: 420 };
const statsURL = (url) => url.includes("/session/stats") && !url.includes("timezone=UTC"); // without the year graph's
const limitsURL = (url) => url.includes("/usage/limits");
const CSV =
  "day,user_id,provider,model,requests,input_tokens,output_tokens,cache_read_tokens,cache_write_5m_tokens,cache_write_1h_tokens,cost_usd\n" +
  "2026-12-20,u1,opencode-go,ds,2,100,20,30,5,1,0.25\n" +
  "2026-12-20,u2,opencode-go,ds,1,50,10,0,0,0,0.1\n";

async function openReport(t, options) {
  const host = createHost(options);
  t.after(() => host.dispose());
  const spec = host.pages.report;
  const draw = () => host.render(spec, props);
  const tree = options?.source ? await pickSource(host, draw, options.source) : await host.settle(draw);
  assert.deepEqual(host.errors, []);
  return { host, spec, draw, tree };
}

// A connected Console: the stored value is DPAPI ciphertext, the process decrypts it to a key and the export
// request answers with `response`.
function consoleHost(options = {}) {
  return {
    stores: { "console-key": "stored-ciphertext", ...(options.stores ?? {}) },
    process: async (spec) => {
      assert.ok(spec.args.join(" ").includes("Unprotect"));
      assert.equal(spec.stdin, "stored-ciphertext");
      return { ok: true, stdout: "console-secret" };
    },
    request: options.request,
  };
}
function consoleHttp(host, response) {
  const tries = [];
  host.services.Http.FetchAsync = async (spec) => {
    tries.push(spec);
    return typeof response === "function" ? response(spec) : response;
  };
  return tries;
}
async function openConsole(t, response) {
  const host = createHost(consoleHost());
  t.after(() => host.dispose());
  const tries = consoleHttp(host, response);
  const spec = host.pages.report;
  const draw = () => host.render(spec, props);
  const tree = await host.settle(draw);
  assert.deepEqual(host.errors, []);
  return { host, spec, draw, tree, tries };
}

test("each display switch and select stores its exact value and keeps the other fields", async (t) => {
  const initialDisplay = {
    chip: "remaining",
    sidebar: "remaining",
    number: "monthly",
    showStatsChip: true,
    showQuotaChip: true,
    titlebarMeters: false,
    extra: "kept",
  };
  const initialBottom = { showQuota: true, keep: "yes" };
  const { host, draw, spec, tree } = await openReport(t, { stores: { displayPreferences: initialDisplay, sidebarQuota: initialBottom } });
  byKey(tree, "gu-view:display").args[0].onPress();
  let expected = { ...initialDisplay };
  async function change(key, event) {
    const before = host.render(spec, props);
    const node = find(before, (n) => n.args[0]?.key === key && typeof n.args[0].onChange === "function");
    assert.ok(node, "settings control " + key);
    node.args[0].onChange(event);
    const after = await host.settle(draw);
    assert.deepEqual(host.errors, []);
    return after;
  }

  await change("gu-show-stats-chip", { checked: false });
  expected = { ...expected, showStatsChip: false };
  assert.deepEqual(host.stores.displayPreferences.Get(), expected);
  assert.deepEqual(host.stores.sidebarQuota.Get(), initialBottom);

  await change("gu-show-quota-chip", { checked: false });
  expected = { ...expected, showQuotaChip: false };
  assert.deepEqual(host.stores.displayPreferences.Get(), expected);

  await change("gu-chip-shows", { value: "used" });
  expected = { ...expected, chip: "used" };
  assert.deepEqual(host.stores.displayPreferences.Get(), expected);

  await change("gu-chip-number", { value: "short" });
  expected = { ...expected, number: "short" };
  assert.deepEqual(host.stores.displayPreferences.Get(), expected);

  await change("gu-show-quota-titlebar", { checked: true });
  expected = { ...expected, titlebarMeters: true };
  assert.deepEqual(host.stores.displayPreferences.Get(), expected);

  await change("gu-sidebar-shows", { value: "used" });
  expected = { ...expected, sidebar: "used" };
  assert.deepEqual(host.stores.displayPreferences.Get(), expected);

  const afterBottom = await change("gu-show-quota", { checked: false });
  assert.deepEqual(host.stores.sidebarQuota.Get(), { showQuota: false, keep: "yes" });
  assert.deepEqual(host.stores.displayPreferences.Get(), expected);
  assert.equal(byKey(afterBottom, "gu-sidebar-shows").args[0].disabled, true);

  const commands = [];
  host.services.Commands.Run = (id) => {
    commands.push(id);
    return true;
  };
  byKey(host.render(spec, props), "gu-open-builtin").args[0].onPress();
  assert.deepEqual(commands, ["usage.view"]);
});

test("refresh re-reads limits and stats and drops the bucket cache", async (t) => {
  const { host, spec, tree } = await openReport(t);
  assert.equal(byKey(tree, "gu-source:all").args[0].variant, "neutral", "every source counts at first");
  const countRequests = () => {
    const counts = new Map();
    for (const url of host.requests) {
      counts.set(url, (counts.get(url) ?? 0) + 1);
    }
    return counts;
  };
  const before = countRequests();
  assert.ok([...before.keys()].some(limitsURL));
  const statURLs = [...before.keys()].filter(statsURL);
  assert.equal(statURLs.length, 31);
  assert.equal(statURLs.filter((url) => url.includes("tools=none")).length, 31);

  byKey(tree, "gu-refresh").args[0].onPress();
  await host.settle(() => host.render(spec, props));
  assert.deepEqual(host.errors, []);
  const after = countRequests();
  for (const url of statURLs) {
    assert.equal(after.get(url), (before.get(url) ?? 0) + 1, "re-read " + url);
  }
  const limits = [...before.keys()].filter(limitsURL);
  for (const url of limits) {
    assert.equal(after.get(url), (before.get(url) ?? 0) + 1, "re-read " + url);
  }
});

test("CSV export writes the whole local report under its exact name", async (t) => {
  const { host, spec } = await openReport(t, { source: "local" });
  const [writes, reveals] = [[], []];
  host.services.App.WriteDataFileAsync = async (...args) => {
    writes.push(args);
    return { ok: true };
  };
  host.services.System.Reveal = (path) => reveals.push(path);
  const actions = host.actions(spec);
  await byKey(actions, "gu-export-csv").args[0].onPress();
  assert.equal(writes.length, 1);
  assert.equal(writes[0][0], "usage-report-local-month.csv");
  assert.deepEqual(writes[0][2], { createDirs: true });
  const expected = ["bucket,tokens,value_usd,steps"];
  for (let day = 22; day <= 30; day++) {
    expected.push(`2026-11-${day}T00:00:00.000Z,14950,0.0094,9`);
  }
  for (let day = 1; day <= 21; day++) {
    expected.push(`2026-12-${String(day).padStart(2, "0")}T00:00:00.000Z,14950,0.0094,9`);
  }
  assert.equal(writes[0][1], expected.join("\n") + "\n");
  assert.deepEqual(reveals, ["/data/usage-report-local-month.csv"]);
});

test("a failed CSV write does not throw", async (t) => {
  const { host, spec } = await openReport(t);
  const reveals = [];
  host.services.System.Reveal = (path) => reveals.push(path);
  host.services.App.WriteDataFileAsync = async () => {
    throw new Error("disk full");
  };
  const actions = host.actions(spec);
  await byKey(actions, "gu-export-csv").args[0].onPress();
  host.services.App.WriteDataFileAsync = async () => ({ ok: false });
  await byKey(actions, "gu-export-csv").args[0].onPress();
  assert.deepEqual(reveals, []);
});

test("the limits strip opens the limits view", async (t) => {
  const { host, draw, tree } = await openReport(t);
  assert.ok(byKey(tree, "gu-limits-strip"));
  assert.equal(byKey(tree, "gu-view:limits").args[0].variant, "ghost-muted");
  byKey(tree, "gu-limits-strip").args[0].onPress();
  const next = await host.settle(draw);
  assert.deepEqual(host.errors, []);
  assert.equal(byKey(next, "gu-limits-strip"), undefined);
  assert.equal(byKey(next, "gu-view:limits").args[0].variant, "neutral");
  assert.ok(find(next, (n) => n.args.includes("window.rolling")));
});

test("open in Console buttons open the workspace usage URL", async (t) => {
  const usageURL = "https://console.example/workspace/usage";
  const { host, spec, tree } = await openReport(t, {
    request: (url) =>
      limitsURL(url)
        ? {
            ok: true,
            status: 200,
            json: {
              data: {
                go: { rolling: { percent: 10, resetsAt: Date.parse("2026-12-21T07:00:00Z") } },
                workspace: { id: "w1", name: "Workspace", usageURL: usageURL },
              },
            },
          }
        : undefined,
  });
  const opened = [];
  host.services.System.OpenExternal = (url) => opened.push(url);
  byKey(tree, "gu-open-console-bar").args[0].onPress();
  byKey(host.actions(spec), "gu-open-console").args[0].onPress();
  assert.deepEqual(opened, [usageURL, usageURL]);
});

test("hovering a chart column enters and leaves the hover card", async (t) => {
  const { host, spec, tree } = await openReport(t, { source: "local" });
  const cell = find(tree, (n) => n.args[0]?.key === "3" && typeof n.args[0].onHover === "function");
  assert.ok(cell);
  cell.args[0].onHover({ entered: true });
  const hovered = host.render(spec, props);
  assert.notEqual(plain(hovered), plain(tree));
  assert.match(plain(hovered), /monthDay:2026-11-24T00:00:00\.000Z/);
  find(hovered, (n) => n.args[0]?.key === "3" && typeof n.args[0].onHover === "function").args[0].onHover({ entered: false });
  const left = host.render(spec, props);
  assert.equal(plain(left), plain(tree));
});

test("a connected Console loads its export for the Console and all sources and can disconnect", async (t) => {
  const { host, draw, tree, tries } = await openConsole(t, { ok: true, status: 200, text: CSV });
  assert.ok(tries.some((spec) => spec.url.includes("range=30d")));
  assert.ok(tries.some((spec) => spec.headers.Authorization === "Bearer console-secret"));
  assert.ok(plain(tree).includes('report.requests{\\"count\\":183}'));
  assert.equal(byKey(tree, "gu-console-disconnect"), undefined);

  byKey(tree, "gu-source:console").args[0].onPress();
  const consoleTree = await host.settle(draw);
  assert.deepEqual(host.errors, []);
  assert.ok(plain(consoleTree).includes('report.requests{\\"count\\":3}'));
  assert.ok(plain(consoleTree).includes('report.people{\\"count\\":2}'));
  assert.ok(byKey(consoleTree, "gu-console-disconnect"));

  byKey(consoleTree, "gu-console-disconnect").args[0].onPress();
  const gone = await host.settle(draw);
  assert.deepEqual(host.errors, []);
  assert.ok(byKey(gone, "gu-connect"));
  assert.equal(byKey(gone, "gu-console-disconnect"), undefined);
});

test("a 401 from the Console export draws the error card", async (t) => {
  const { tree, tries } = await openConsole(t, { ok: false, status: 401 });
  assert.ok(tries.length > 0);
  assert.ok(plain(tree).includes("console.failed"));
  assert.ok(plain(tree).includes("console.error.unauthorized"));
});

test("one price lookup per provider and model per render, including missing prices", async (t) => {
  const Pricing = require("../pricing");
  const lookup = t.mock.method(Pricing, "priceOf");
  const models = ["a", "b"].map((providerID) => ({
    model: { providerID, id: "shared" }, steps: 1, tokens: { input: 1_000_000, cache: {} },
  }));
  const { host, tree, draw } = await openReport(t, {
    source: "local", request: (url) => statsURL(url) ? { ok: true, json: { data: { models } } } : undefined,
  });
  const catalog = [{ providerID: "a", id: "shared", cost: [{ input: 2 }] }, { providerID: "b", id: "shared" }];
  host.services.Server.Resource = (url) => ({ json: { data: url.startsWith("/api/model") ? catalog : [] } });
  byKey(tree, "gu-view:cost").args[0].onPress();
  function total() {
    lookup.mock.resetCalls();
    const metric = find(draw(), (node) => node.type === "metric");
    assert.equal(lookup.mock.callCount(), 2);
    return metric.args[0].value;
  }
  assert.equal(total(), 2);
  catalog[0].cost[0].input = 4;
  catalog[1].cost = [{ input: 3 }];
  assert.equal(total(), 7);
});

// The export button's handler, pressed whether or not it is drawn as disabled, with what it wrote.
function exporter(host, spec) {
  const writes = [];
  host.services.App.WriteDataFileAsync = async (name, text) => {
    writes.push({ name, rows: text.trim().split("\n").slice(1) });
    return { ok: true };
  };
  const button = () => byKey(host.actions(spec), "gu-export-csv").args[0];
  return { writes, disabled: () => button().disabled, press: () => button().onPress() };
}

test("nothing is exported for a new range until its own report has loaded", async (t) => {
  let answer = () => undefined;
  const { host, spec, draw, tree } = await openReport(t, { source: "local", request: (url) => (statsURL(url) ? answer() : undefined) });
  const csv = exporter(host, spec);
  assert.equal(csv.disabled(), false);

  // The weekly request is still on its way.
  let release;
  const held = new Promise((done) => { release = done; });
  answer = () => held;
  byKey(tree, "gu-range:week").args[0].onPress();
  assert.equal(csv.disabled(), true, "before the page draws the new range");
  await host.settle(draw, 2);
  assert.equal(csv.disabled(), true, "while the new range loads");
  await csv.press();

  // It fails.
  answer = () => ({ ok: false, status: 500 });
  release({ ok: false, status: 500 });
  await host.settle(draw);
  assert.equal(csv.disabled(), true, "after the new range failed");
  await csv.press();
  assert.deepEqual(csv.writes, []);

  // It loads.
  answer = () => undefined;
  byKey(draw(), "gu-refresh").args[0].onPress();
  await host.settle(draw);
  assert.equal(csv.disabled(), false);
  await csv.press();
  assert.deepEqual(csv.writes.map((w) => [w.name, w.rows.length]), [["usage-report-local-week.csv", 7]]);
  assert.deepEqual(host.errors, []);
});

test("the combined report is not exported while this computer's half is missing", async (t) => {
  let broken = true;
  const host = createHost(consoleHost({ request: (url) => (broken && statsURL(url) ? { ok: false, status: 500 } : undefined) }));
  t.after(() => host.dispose());
  consoleHttp(host, { ok: true, status: 200, text: CSV });
  const spec = host.pages.report;
  const draw = () => host.render(spec, props);
  const tree = await host.settle(draw);
  const csv = exporter(host, spec);
  assert.ok(plain(tree).includes('report.requests{\\"count\\":3}'), "the Console's half is drawn");
  assert.equal(csv.disabled(), true);
  broken = false;
  byKey(tree, "gu-refresh").args[0].onPress();
  await host.settle(draw);
  assert.equal(csv.disabled(), false);
});

const bucketURL = (url) => {
  if (!statsURL(url) || !url.includes("tools=none")) return false;
  const from = Number(/[?&]from=(\d+)/.exec(url)?.[1]), to = Number(/[?&]to=(\d+)/.exec(url)?.[1]);
  return Number.isFinite(from) && Number.isFinite(to) && to - from <= 86_400_000;
};
const startOf = (url) => Number(/[?&]from=(\d+)/.exec(url)[1]);
const LOST = Date.parse("2026-12-10T00:00:00Z");
const EMPTY = Date.parse("2026-12-11T00:00:00Z");
// One day that cannot be read and one that is read and has no usage.
const oneLost = (lost) => (url) => {
  if (bucketURL(url) && startOf(url) === LOST && lost()) return { ok: false, status: 500 };
  if (bucketURL(url) && startOf(url) === EMPTY) return { ok: true, status: 200, json: { data: { steps: 0, models: [] } } };
  return undefined;
};

test("a day that could not be read is shown and exported as missing, not as zero", async (t) => {
  let lost = true;
  const { host, spec, draw, tree } = await openReport(t, { source: "local", request: oneLost(() => lost) });
  assert.ok(byKey(tree, "gu-incomplete"), "the report says it is incomplete");
  const csv = exporter(host, spec);
  await csv.press();
  assert.equal(csv.writes[0].name, "usage-report-local-month-incomplete.csv");
  assert.equal(csv.writes[0].rows.length, 30);
  assert.ok(csv.writes[0].rows.includes("2026-12-10T00:00:00.000Z,,,"));
  assert.ok(csv.writes[0].rows.includes("2026-12-11T00:00:00.000Z,0,0.0000,0"));

  // The chart marks the missing day, and as an area leaves a gap: each curve starts again after it.
  const image = (page) => find(page, (n) => n.type === "image" && String(n.args[0].image).startsWith("<svg")).args[0].image;
  assert.equal(image(tree).match(/<rect/g).length, 1);
  byKey(tree, "gu-chart-kind:area").args[0].onPress();
  const curves = [...image(draw()).matchAll(/<path d="([^"]+)" fill="none"/g)].map((m) => m[1]);
  assert.ok(curves.length > 0 && curves.every((curve) => curve.match(/M/g).length === 2));
  const day = find(tree, (n) => n.args[0]?.key === "19" && typeof n.args[0].onHover === "function");
  day.args[0].onHover({ entered: true });
  assert.ok(plain(draw()).includes("report.missing"), "the hover card says so");
  day.args[0].onHover({ entered: false });

  byKey(tree, "gu-breakdown:day").args[0].onPress();
  const byDay = draw();
  assert.ok(find(byDay, (n) => n.type === "row" && n.args[0].key === "19" && n.args[0].py === 9 && plain(n).includes("report.missing")), "the missing day has a row");
  assert.equal(find(byDay, (n) => n.type === "row" && n.args[0].key === "20" && n.args[0].py === 9), undefined, "the empty day has none");

  // Refresh reads it again and the report is whole.
  lost = false;
  byKey(byDay, "gu-refresh").args[0].onPress();
  const whole = await host.settle(draw);
  assert.equal(byKey(whole, "gu-incomplete"), undefined);
  assert.ok(!plain(whole).includes("report.missing"));
  await csv.press();
  assert.equal(csv.writes[1].name, "usage-report-local-month.csv");
  assert.deepEqual(host.errors, []);
});

test("failed days are read again a few times, with a wait, and only those", async (t) => {
  let lost = true;
  const { host, draw } = await openReport(t, { request: oneLost(() => lost) });
  const reads = () => host.requests.filter(statsURL).length;
  const first = reads();
  assert.equal(first, 31);
  for (let redraw = 0; redraw < 5; redraw++) await host.settle(draw);
  assert.equal(reads(), first, "redraws do not read it again");
  for (let round = 1; round <= 6; round++) {
    host.tick();
    await host.settle(draw);
    assert.equal(reads(), first + Math.min(round, 3), "round " + round);
  }
  assert.ok(byKey(draw(), "gu-incomplete"));

  byKey(draw(), "gu-refresh").args[0].onPress();
  await host.settle(draw);
  lost = false;
  const before = reads();
  host.tick();
  const tree = await host.settle(draw);
  assert.equal(reads(), before + 1);
  assert.equal(byKey(tree, "gu-incomplete"), undefined, "a day read later completes the report");
  host.tick();
  await host.settle(draw);
  assert.equal(reads(), before + 1);
  assert.deepEqual(host.errors, []);
});

test("a new range drops the retries of the last one", async (t) => {
  const { host, draw, tree } = await openReport(t, { request: oneLost(() => true) });
  byKey(tree, "gu-range:week").args[0].onPress();
  await host.settle(draw);
  const before = host.requests.filter(statsURL).length;
  host.tick();
  const week = await host.settle(draw);
  assert.equal(host.requests.filter(statsURL).length, before);
  assert.equal(byKey(week, "gu-incomplete"), undefined);
});

test("the combined report says when days of this computer are missing", async (t) => {
  const host = createHost(consoleHost({ request: (url) => (bucketURL(url) ? { ok: false, status: 500 } : undefined) }));
  t.after(() => host.dispose());
  consoleHttp(host, { ok: true, status: 200, text: CSV });
  const spec = host.pages.report;
  const tree = await host.settle(() => host.render(spec, props));
  assert.ok(byKey(tree, "gu-incomplete"));
  const csv = exporter(host, spec);
  await csv.press();
  assert.equal(csv.writes[0].name, "usage-report-all-month-incomplete.csv");
  assert.ok(csv.writes[0].rows.every((row) => row.endsWith(",,,")), "no day is given as a total");
});

test("a combined export without the Console's half is named as incomplete", async (t) => {
  const { host, spec } = await openConsole(t, { ok: false, status: 503 });
  const csv = exporter(host, spec);
  await csv.press();
  assert.equal(csv.writes[0].name, "usage-report-all-month-incomplete.csv");
});
