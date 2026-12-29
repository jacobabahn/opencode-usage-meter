const test = require("node:test");
const assert = require("node:assert/strict");
const card = require("../sidebar");
const ui = Object.fromEntries(["row", "col", "iconButton", "progressBar"].map(type =>
  [type, (props, children) => ({ type, props, children })]));
ui.text = (text, props) => ({ text, props });
const meter = (key, used, level = 0) => ({ key, used, left: 100 - used, level, limited: used === 100 });
const providers = [
  ["claude", "Claude", [meter("weekly", 100, 2), meter("rolling", 60)]],
  ["gpt", "GPT", [meter("monthly", 80, 1), meter("weekly", 10)]],
  ["go", "OpenCode Go", [meter("rolling", 0), meter("weekly", 4), meter("monthly", 6)]],
];

test("mini meters prefer shorter windows regardless of order or severity in either mode", () => {
  for (const [mode, expected] of [["remaining", [40, 90, 100]], ["used", [60, 10, 0]]]) {
    const view = card(ui, { providers, mode, compact: true, goName: "Go" });
    const cells = view.children[0].children;
    assert.deepEqual(cells.map(c => c.children[0].text), ["Claude", "GPT", "Go"]);
    assert.deepEqual(cells.map(c => c.children[1].text), expected.map(n => n + "%"));
    assert.deepEqual(cells.map(c => c.children[2].props.value), expected);
  }
});

test("the Go label is the short name passed in, not a hard-coded one", () => {
  const view = card(ui, { providers, compact: true, mode: "remaining", goName: "G" });
  assert.deepEqual(view.children[0].children.map(c => c.children[0].text), ["Claude", "GPT", "G"]);
});

test("mini meter falls back to monthly when it is the only window", () => {
  const view = card(ui, { providers: [["go", "Go", [meter("monthly", 6)]]], compact: true, mode: "remaining", goName: "Go" });
  assert.equal(view.children[0].children[0].children[1].text, "94%");
});

test("collapse and expand stay separate from the usage action", () => {
  const calls = [];
  const props = { providers, rows: ["full"], toggle: () => calls.push("size"), open: () => calls.push("open") };
  const full = card(ui, props);
  const minus = full.children[0].children[1];
  assert.equal(minus.props.icon, "minus");
  minus.props.onPress();
  const mini = card(ui, { ...props, compact: true });
  const [meters, plus] = mini.children;
  assert.equal(meters.children.length, providers.length);
  assert.ok(meters.children.every(cell => cell.type === "col" && cell.props.grow === 1));
  assert.equal(meters.props.role, "button");
  assert.equal(meters.props.focusable, true);
  assert.equal(plus.props.icon, "plus");
  plus.props.onPress();
  meters.props.onPress();
  full.children[1].props.onPress();
  assert.deepEqual(calls, ["size", "size", "open", "open"]);
  assert.deepEqual(card(ui, { ...props, providers: [], compact: true }).children, ["full"]);
});
