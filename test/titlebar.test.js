// The title bar meters: registered only while they are switched on, because the app keeps a bar for what is registered.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHost, byKey, find } = require("../testing/host");

const props = { sessionId: "s1", directory: "/w", width: 420 };
const PARTS = ["slots.quota-titlebar", "titlebar.quota-refresh"];
const ON = { displayPreferences: { chip: "remaining", sidebar: "remaining", number: "monthly", titlebarMeters: true } };

const reservesBar = (host) => [
  ...Object.values(host.slots).filter((slot) => slot.at === "titlebar.end").map((slot) => "slots." + slot.id),
  ...Object.values(host.titlebar).filter((item) => item.alwaysInTitlebar).map((item) => "titlebar." + item.id),
];
const wait = () => new Promise((done) => setTimeout(done, 5));

function open(t, options) {
  const host = createHost(options);
  t.after(() => host.dispose());
  return host;
}

function set(host, on) {
  const store = host.stores.displayPreferences;
  store.Set({ ...store.Get(), titlebarMeters: on });
}

test("registers nothing in the title bar by default", (t) => {
  const host = open(t);
  assert.deepEqual(reservesBar(host), []);
  assert.deepEqual(Object.keys(host.titlebar), []);
});

test("registers the meters at start when they are switched on", async (t) => {
  const host = open(t, { stores: ON });
  assert.deepEqual(reservesBar(host), PARTS);
  const tree = await host.settle(() => host.render(host.slots["quota-titlebar"], props));
  assert.deepEqual(host.errors, []);
  assert.ok(byKey(tree, "gu-quota-s1"));
});

test("the settings switch adds and removes the meters and leaves everything else alone", async (t) => {
  const host = open(t);
  const before = [...host.registered];
  const flip = async (checked) => {
    const first = host.render(host.pages.report, props);
    const displayTab = byKey(first, "gu-view:display");
    if (displayTab && displayTab.args[0].variant !== "neutral") displayTab.args[0].onPress();
    const page = host.render(host.pages.report, props);
    find(page, (n) => n.args[0]?.key === "gu-show-quota-titlebar" && n.args[0].onChange).args[0].onChange({ checked });
    await wait();
  };
  await flip(true);
  assert.deepEqual(host.registered, [...before, ...PARTS]);
  const tree = await host.settle(() => host.render(host.slots["quota-titlebar"], props));
  assert.ok(byKey(tree, "gu-quota-s1"));
  await flip(false);
  assert.deepEqual(host.registered, before);
  assert.deepEqual(host.errors, []);
});

test("quick and repeated toggles end at the last value without doubling", async (t) => {
  const host = open(t);
  const before = [...host.registered];
  for (const last of [true, false, true, false]) {
    for (const on of [!last, last, !last, last]) set(host, on);
    await wait();
    assert.deepEqual(host.registered, last ? [...before, ...PARTS] : before);
  }
  assert.deepEqual(host.errors, []);
});

test("other display settings do not register the meters again", async (t) => {
  const host = open(t, { stores: ON });
  const before = [...host.registered];
  const slot = host.slots["quota-titlebar"];
  host.stores.displayPreferences.Set({ ...host.stores.displayPreferences.Get(), chip: "used" });
  await wait();
  assert.deepEqual(host.registered, before);
  assert.equal(host.slots["quota-titlebar"], slot);
});

test("a disposed plugin adds nothing", async () => {
  const host = createHost();
  const before = [...host.registered];
  set(host, true);
  host.dispose();
  await wait();
  assert.deepEqual(host.registered, before);
  assert.deepEqual(host.errors, []);
});
