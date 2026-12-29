// The report's drawn chart is kept between redraws: what it is kept for has to match the figures beside it.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHost, byKey, find, plain } = require("../testing/host");

test("the cost chart is drawn again when the price list changes, and only then", async (t) => {
  const host = createHost();
  t.after(() => host.dispose());
  const draw = () => host.render(host.pages.report);
  byKey(await host.settle(draw), "gu-view:cost").args[0].onPress();
  const chart = (page) => find(page, (n) => n.type === "image" && n.args[0].label === "report.total").args[0].image;
  const headline = (page) => plain(find(page, (n) => n.type === "metric"));
  const before = await host.settle(draw);
  let drawn = 0;
  const fromSvg = host.services.Images.FromSvg;
  host.services.Images.FromSvg = (svg) => {
    drawn += 1;
    return fromSvg(svg);
  };
  assert.equal(chart(draw()), chart(before));
  assert.equal(drawn, 0, "a redraw keeps the drawn chart");

  // The provider that costs most still does, so its series keeps its place and colour.
  const resource = host.services.Server.Resource;
  const priced = structuredClone(resource("/api/model"));
  priced.json.data.find((m) => m.id === "ds").cost = [{ input: 500, output: 900 }];
  host.services.Server.Resource = (url) => (url.startsWith("/api/model") ? priced : resource(url));
  const after = draw();
  assert.notEqual(headline(after), headline(before), "the headline has the new price");
  assert.notEqual(chart(after), chart(before), "and so does the chart");
  assert.equal(drawn, 1);
  assert.deepEqual(host.errors, []);
});

