// The sections of the usage report, each as a node or a list of them. Its tables are in reporttables.js.
//
// They share a few inputs: `src` is where the report is from ("all", "local" or "console"), `whole` its sums as
// reported, `sum` the figures worked out from those by Ledger.totals, and `metric` what is shown, "cost" or "tokens".

const ui = require("@opencode/ui");
const Ledger = require("./ledger");
const { ACCENT } = require("./reportchart");
const { breakdown, tools } = require("./reporttables");
const { H2, BODY, WEAK, WEAKER, BLOCK } = require("./reportui");

const DOT = " · ";

// The kinds of token, with the name of each one's count and cost in `sum`. The provider bills reasoning as output.
const TYPES = [
  { key: "input", count: "uncachedInput", cost: "input", look: { fill: "text-strong", opacity: 0.78 } },
  { key: "cache", count: "cachedInput", cost: "cacheRead", look: { fill: "text-strong", opacity: 0.34 } },
  { key: "write", count: "cacheWrite", cost: "cacheWrite", look: { fill: "text-strong", opacity: 0.2 } },
  { key: "output", count: "output", cost: "output", look: { fill: ACCENT, opacity: 1 } },
  { key: "reasoning", count: "reasoning", look: { fill: ACCENT, opacity: 0.55 } },
];

const NOTES = { local: "report.note", all: "report.note.all", console: "report.note.console" };

// Dimmed while newer figures are on their way.
const freshness = (loading) => ({ opacity: loading ? 0.6 : 1 });

// What the Console charged; the rest of the value is an estimate.
const chargedIn = (sum) => sum.value - sum.listed;

function activity({ f, sum, whole, src, metric }) {
  const { steps, sessions, prompts } = whole;
  if (src === "local") {
    return [f.t("report.sessions", { count: sessions ?? 0 }), f.t("report.prompts", { count: prompts ?? 0 })];
  }
  const requests = f.t("report.requests", { count: steps ?? 0 });
  // An export has no sessions; that field holds its number of people.
  if (src === "console") return [requests, f.t("report.people", { count: sessions ?? 0 })];
  if (metric !== "cost") return [requests];
  return [requests, f.t("report.split", { charged: f.money(chargedIn(sum)), listed: f.money(sum.listed) })];
}

function headline(options) {
  const { sum, metric, loading, format, unpricedNote } = options;
  const byCost = metric === "cost";
  const value = byCost ? sum.value : sum.processed;
  const lines = [activity(options).join(DOT), byCost ? unpricedNote : undefined].filter((line) => line !== undefined);
  return ui.col(BLOCK, freshness(loading), [
    ui.metric({ value, text: format(value), size: 46, weight: "semibold", color: "text-strong" }),
    ...lines.map((line) => ui.text(line, WEAK, { wrap: true })),
  ]);
}

function chartTitle({ f, src, metric, hourly }) {
  if (metric === "cost" && src === "all") return f.t("report.chart.mixed.daily");
  if (metric === "cost" && src === "console") return f.t("report.chart.charged.daily");
  const slots = hourly ? "hourly" : "daily";
  return f.t("report.chart." + metric + "." + slots);
}

function chart(options) {
  const { src, metric, loading, view, report, series, format, labelOf, providerName, colorFor, chartUi } = options;
  // With all sources together there is room for each provider's total only here.
  const legend = series.map(({ key, total }) =>
    ui.row({ key, gap: 6, align: "center" }, [
      ui.box({ w: 8, h: 8, radius: 4, fill: colorFor(key) }),
      ui.text(providerName(key), WEAK),
      ...(src === "all" ? [ui.text(format(total), BODY, { weight: "medium", tabular: true })] : []),
    ]),
  );
  const heading = ui.row({ w: "full", justify: "between", gap: 24, wrap: true, align: "center" }, [
    ui.text(chartTitle(options), H2),
    ui.row({ gap: 14, wrap: true }, legend),
  ]);
  const plot = chartUi.chartBlock(view, report, series, metric, format, labelOf, providerName);
  return ui.col(BLOCK, { w: "full", ...freshness(loading) }, [heading, plot]);
}

function totalTile({ label, value, help }) {
  return ui.col(BLOCK, { key: label, w: 170, gap: 4, help }, [ui.text(label, WEAK), ui.text(value, H2, { size: 20, tabular: true })]);
}

// Token counts are compact whichever metric is chosen: the report's own `format` may be the one for money.
function totals({ f, src, sum, compactUpper, unpricedNote }) {
  const tokens = [
    { label: f.t("report.processed"), value: sum.processed },
    { label: f.t("report.cached"), value: sum.cachedInput },
    { label: f.t("report.uncached"), value: sum.uncachedInput },
    { label: f.t("report.output"), value: sum.output + sum.reasoning },
  ].map(({ label, value }) => ({ label, value: compactUpper(value) }));

  const charged = { label: f.t("report.charged"), value: f.money(chargedIn(sum)), help: f.t("report.charged.hint") };
  const listed = {
    label: f.t("report.value"),
    value: f.money(src === "all" ? sum.listed : sum.value),
    help: [f.t("report.value.hint"), unpricedNote].filter((line) => line !== undefined).join("\n\n"),
  };
  const worth = { local: [listed], console: [charged], all: [charged, listed] }[src];
  const savings = { label: f.t("report.savings"), value: f.money(sum.savings), help: f.t("report.savings.hint") };

  const hits = Ledger.cacheHitRate(sum.cachedInput, sum.uncachedInput, sum.cacheWrite);
  const hitRate = hits !== undefined && { label: f.t("report.cacheHitRate"), value: f.percent(hits), help: f.t("report.cacheHitRate.hint") };

  const tiles = [...tokens, ...worth, savings, ...(hitRate ? [hitRate] : [])];
  return [ui.divider(), ui.text(f.t("report.totals"), H2), ui.row({ gap: 10, wrap: true }, tiles.map(totalTile))];
}

// One bar divided by type of token, and its legend.
function types({ f, metric, sum, compactUpper }) {
  const byCost = metric === "cost";
  const amountOf = ({ count, cost }) => (byCost ? sum.costByType?.[cost] : sum[count]) ?? 0;
  const parts = TYPES.map((type) => ({ ...type, name: f.t("report.type." + type.key), amount: amountOf(type) })).filter(({ amount }) => amount > 0);
  const all = Math.max(byCost ? 0.0001 : 1, parts.reduce((total, { amount }) => total + amount, 0));
  const short = byCost ? f.money : compactUpper;
  const spoken = byCost ? f.money : f.compact;

  const bar = parts.map(({ key, name, amount, look }) =>
    ui.box({ key, h: 10, grow: (amount / all) * 1000, ...look, help: `${name}: ${spoken(amount)}` }),
  );
  const legend = parts.map(({ key, name, amount, look }) =>
    ui.row({ key, gap: 6, align: "center" }, [
      ui.box({ w: 8, h: 8, radius: 2, ...look }),
      ui.text(name, WEAK),
      ui.text(short(amount), BODY, { weight: "medium", tabular: true }),
    ]),
  );
  return [
    ui.divider(),
    ui.text(f.t(byCost ? "report.costByType" : "report.types"), H2),
    ui.col({ gap: 8 }, [ui.row({ h: 10, maxW: 640, radius: 5, clip: true, gap: 2 }, bar), ui.row({ gap: 18, wrap: true }, legend)]),
  ];
}

// Where the figures come from, and on how many days there were any.
function note({ f, src, whole }) {
  const days = f.t("stat.days", { count: whole.activeDays ?? 0 });
  const streak = whole.streak > 1 ? DOT + f.t("stat.streak", { count: whole.streak }) : "";
  return ui.text(`${f.t(NOTES[src])} ${days}${streak}`, WEAKER, { wrap: true });
}

module.exports = { headline, chart, totals, types, breakdown, tools, note };
