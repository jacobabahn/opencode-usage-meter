// The report's drawn chart: caching, area/bar toggle, legend filtering and smart-flipping tooltips.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHost, byKey, find, plain } = require("../testing/host");
const { stackedChart } = require("../report/areachart");

const chartSvg = (page) => find(page, (n) => n.type === "image" && n.args[0].label === "report.total").args[0].image;

test("the cost chart is drawn again when the price list changes, and only then", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const draw = () => host.render(host.pages.report);
  byKey(await host.settle(draw), "gu-view:cost").args[0].onPress();
  const headline = (page) => plain(find(page, (n) => n.type === "metric"));
  const before = await host.settle(draw);
  let drawn = 0;
  const fromSvg = host.services.Images.FromSvg;
  host.services.Images.FromSvg = (svg) => {
    drawn += 1;
    return fromSvg(svg);
  };
  assert.equal(chartSvg(draw()), chartSvg(before));
  assert.equal(drawn, 0, "a redraw keeps the drawn chart");

  // The provider that costs most still does, so its series keeps its place and colour.
  const resource = host.services.Server.Resource;
  const priced = structuredClone(resource("/api/model"));
  priced.json.data.find((m) => m.id === "ds").cost = [{ input: 500, output: 900 }];
  host.services.Server.Resource = (url) => (url.startsWith("/api/model") ? priced : resource(url));
  const after = draw();
  assert.notEqual(headline(after), headline(before), "the headline has the new price");
  assert.notEqual(chartSvg(after), chartSvg(before), "and so does the chart");
  assert.equal(drawn, 1);
  assert.deepEqual(host.errors, []);
});

test("the chart is drawn as bars at first, and as areas on request", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const draw = () => host.render(host.pages.report);
  const first = await host.settle(draw);
  const bars = chartSvg(first);
  assert.ok(!bars.includes('fill="none"'), "bars have no outline");

  byKey(first, "gu-chart-kind:area").args[0].onPress();
  const areas = draw();
  assert.ok(chartSvg(areas).includes('fill="none"'), "an area has a line along its top");

  byKey(areas, "gu-chart-kind:bar").args[0].onPress();
  assert.equal(chartSvg(draw()), bars);
  assert.deepEqual(host.errors, []);
});

test("the providers are piled up, so the axis covers their sum", () => {
  const series = [{ color: "#112233", values: [60, 0] }, { color: "#445566", values: [60, 10] }];
  for (const kind of ["bar", "area"]) {
    const { ticks, top } = stackedChart({ kind, series, count: 2, gridColor: "#11223344", missing: () => false });
    assert.ok(top >= 120, kind);
    assert.equal(ticks[0], 0);
  }
  const { svg } = stackedChart({ kind: "bar", series, count: 2, gridColor: "#11223344", missing: () => false });
  assert.equal(svg.match(/<path/g).length, 3, "nothing is drawn for a slot a provider has no usage in");
});

test("an empty report still has an axis", () => {
  for (const kind of ["bar", "area"]) {
    const { svg, ticks } = stackedChart({ kind, series: [], count: 7, gridColor: "#11223344", missing: () => false });
    assert.deepEqual(ticks, [0, 1]);
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
  }
});
test("clicking a provider in the legend solos its series and clicking again restores all", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const draw = () => host.render(host.pages.report);
  const allPage = await host.settle(draw);
  const allSvg = chartSvg(allPage);
  const goPill = byKey(allPage, "gu-legend:opencode");
  const claudePill = byKey(allPage, "gu-legend:claude");
  assert.ok(goPill && claudePill);

  goPill.args[0].onPress();
  const soloPage = draw();
  assert.notEqual(chartSvg(soloPage), allSvg, "soloing redraws the chart");
  assert.equal(byKey(soloPage, "gu-legend:opencode").args[0].opacity, 1);
  assert.equal(byKey(soloPage, "gu-legend:claude").args[0].opacity, 0.4);

  byKey(soloPage, "gu-legend:opencode").args[0].onPress();
  const restored = draw();
  assert.equal(chartSvg(restored), allSvg);
  assert.equal(byKey(restored, "gu-legend:claude").args[0].opacity, 1);
  assert.deepEqual(host.errors, []);
});

test("hover tooltip flips to the opposite side of the hovered slot and shows a total", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const draw = () => host.render(host.pages.report);
  const page = await host.settle(draw);
  const hover = (tree, key, entered) =>
    find(tree, (n) => n.args[0]?.key === key && typeof n.args[0].onHover === "function").args[0].onHover({ entered });

  // Slot 3 is on the left half -> tooltip pins to right.
  hover(page, "3", true);
  const leftHover = draw();
  const rightCard = find(leftHover, (n) => n.type === "col" && n.args[0]?.pin?.right === 8);
  assert.ok(rightCard, "tooltip pins right when hovering left half");
  assert.ok(plain(rightCard).includes("report.total"), "tooltip shows total across multiple providers");

  // Slot 28 is on the right half -> tooltip pins to left.
  hover(leftHover, "3", false);
  hover(leftHover, "28", true);
  const rightHover = draw();
  const leftCard = find(rightHover, (n) => n.type === "col" && n.args[0]?.pin?.left === 8);
  assert.ok(leftCard, "tooltip pins left when hovering right half");
  assert.deepEqual(host.errors, []);
});
