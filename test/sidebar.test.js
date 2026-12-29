const test = require("node:test");
const assert = require("node:assert/strict");
const card = require("../quota/block");
const { createHost, byKey, find, plain, NOW } = require("../testing/host");

const ui = Object.fromEntries(["row", "col", "progressBar"].map((type) => [type, (props, children) => ({ type, props, children })]));
ui.text = (text, props) => ({ text, props });
const HOUR = 3_600_000;
const props = { directory: "/w" };
const meter = (used, level = 0) => ({ key: "rolling", used, left: 100 - used, level, limited: used === 100 });

test("a column has the plan's name, the percentage in either mode and a bar", () => {
  const plans = [{ id: "go", name: "Go", window: meter(60), wait: "2h" }];
  for (const [mode, share] of [["remaining", 40], ["used", 60]]) {
    const [name, figure, bar] = card(ui, { plans, mode }).children[0].children;
    assert.deepEqual([name.text, figure.text, bar.props.value], ["Go", share + "%", share]);
  }
});

test("a used-up plan shows the wait and keeps some colour in its bar", () => {
  const plans = [{ id: "go", name: "Go", window: meter(100, 2), wait: "2h" }];
  const [, figure, bar] = card(ui, { plans, mode: "remaining" }).children[0].children;
  assert.deepEqual([figure.text, bar.props.value, bar.props.tone], ["2h", 3, "danger"]);
});

test("each plan's column is its tightest limit, in a fixed order", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const tree = await host.settle(() => host.render(host.slots.sidebar, props));
  const lines = byKey(tree, "gu-sidebar-quota").args[1].map((column) => [column.args[0].key, column.args[1][1].args[0]]);
  assert.deepEqual(lines, [
    ["meter-claude", "20%"],
    ["meter-gpt", "5%"],
    ["meter-go", "45%"],
  ]);
  assert.deepEqual(host.errors, []);
});

test("a used-up window counts down to its reset", async (t) => {
  const go = { rolling: { percent: 100, limited: true, resetsAt: NOW + 2 * HOUR } };
  const host = createHost({ request: (url) => (url.includes("/usage/limits") ? { ok: true, status: 200, json: { data: { go } } } : undefined) });
  t.after(() => host.dispose());
  const tree = await host.settle(() => host.render(host.slots.sidebar, props));
  assert.match(plain(byKey(tree, "meter-go")), /"2h"/);
});

test("without any plan there is no block, and with one whose program is missing it stays", async (t) => {
  const draw = async (integrations) => {
    const request = (url) => {
      if (url.includes("/usage/limits")) return { ok: true, status: 200, json: { data: null } };
      if (url.includes("/api/provider")) return { ok: true, status: 200, json: { data: [] } };
      return url.includes("/api/integration") && !integrations ? { ok: true, status: 200, json: { data: [] } } : undefined;
    };
    const host = createHost({ request, process: async () => ({ ok: true, stdout: "none" }) });
    t.after(() => host.dispose());
    const tree = await host.settle(() => host.render(host.slots.sidebar, props));
    assert.deepEqual(host.errors, []);
    return tree;
  };
  assert.equal(await draw(false), undefined);
  assert.match(plain(await draw(true)), /sidebar\.unavailable/);
});

test("hovering names the limits that are low and the next reset, once", async (t) => {
  const none = async () => ({ ok: true, stdout: "none" });
  const hover = async (go) => {
    const host = createHost({ process: none, request: (url) => (url.includes("/usage/limits") ? { ok: true, status: 200, json: { data: { go } } } : undefined) });
    t.after(() => host.dispose());
    const { help } = byKey(await host.settle(() => host.render(host.slots.sidebar, props)), "gu-sidebar-quota").args[0];
    return help.split("\n").filter((line) => /window\./.test(line));
  };
  const at = (percent, hours) => ({ percent, resetsAt: NOW + hours * HOUR });
  const weekly = 'sidebar.title · window.weekly.short: left{"percent":10} · resets.in{"duration":"1d"}';
  const next = 'sidebar.nextReset{"limit":"sidebar.title · window.rolling.short","duration":"2h"}';
  assert.deepEqual(await hover({ rolling: at(20, 2), weekly: at(90, 24) }), [weekly, next]);
  assert.deepEqual(await hover({ rolling: at(0, 2), weekly: at(90, 24) }), [weekly], "an untouched limit has no reset to wait for");
  assert.deepEqual(await hover({ rolling: at(20, 2), weekly: at(30, 24) }), [next]);
});

test("a plan that needs a sign-in says so in its own column, and one that is not installed only in the tooltip", async (t) => {
  const signedOut = '{"id":2,"result":{"account":null}}\n';
  const host = createHost({
    request: (url) => (url.includes("/usage/limits") ? { ok: false, status: 0, error: "signin" } : undefined),
    process: async (spec) => ({ ok: true, stdout: spec.args.join(" ").includes("app-server") ? signedOut : "none" }),
  });
  t.after(() => host.dispose());
  const tree = await host.settle(() => host.render(host.slots.sidebar, props));
  assert.match(plain(byKey(tree, "meter-note-go")), /sidebar\.signin/);
  assert.match(byKey(tree, "gu-sidebar-quota").args[0].help, /go\.error\.signin/);
  assert.equal(find(tree, (node) => node.args[0]?.key === "meter-note-claude"), undefined);
  assert.match(byKey(tree, "gu-sidebar-quota").args[0].help, /claude\.error\.missing/);
  const opened = plain(await host.settle(() => host.render(host.popovers["sidebar-quota"], { data: { directory: "/w" } })));
  for (const reason of [/go\.error\.signin/, /claude\.error\.missing/, /gpt\.error\.signin/]) assert.match(opened, reason);
});

test("the name of the plan behind the model in use stands out, and none does for another provider", async (t) => {
  for (const [provider, bright] of [["openai", ["gpt"]], ["claude-agent", ["claude"]], ["opencode-go", ["go"]], ["elsewhere", []]]) {
    const host = createHost({ provider });
    t.after(() => host.dispose());
    const tree = await host.settle(() => host.render(host.slots.sidebar, props));
    const named = ["claude", "gpt", "go"].filter((id) => byKey(tree, "meter-" + id).args[1][0].args[1].color === "text-strong");
    assert.deepEqual(named, bright, provider);
    assert.deepEqual(host.errors, []);
  }
});
