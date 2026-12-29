// The sections of the usage report, each as a node or a list of them. Its tables are in reporttables.js.
//
// They share a few inputs: `src` is where the report is from ("all", "local" or "console"), `whole` its sums as
// reported, `sum` the figures worked out from those by Ledger.totals, and `metric` what is shown, "cost" or "tokens".

const ui = require("@opencode/ui");
const Ledger = require("./ledger");
const { ACCENT } = require("./reportchart");
const { breakdown, tools } = require("./reporttables");
const { H2, WEAK, WEAKER, FIGURE, CARD } = require("./reportui");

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

// What the large figure is: a mix of charges and list prices has no better name than the total.
function headlineName({ f, src, metric }) {
  if (metric !== "cost") return f.t("report.processed");
  if (src === "all") return f.t("report.total");
  return f.t(src === "console" ? "report.charged" : "report.value");
}

function headline(options) {
  const { sum, metric, loading, format, unpricedNote, workspace } = options;
  const byCost = metric === "cost";
  const value = byCost ? sum.value : sum.processed;
  const place = workspace ? [workspace.name ?? workspace.id] : [];
  const lines = [[...place, ...activity(options)].join(DOT), byCost ? unpricedNote : undefined].filter((line) => line !== undefined);
  return ui.col({ gap: 2, ...freshness(loading) }, [
    ui.text(headlineName(options), WEAK),
    ui.metric({ value, text: format(value), size: 34, weight: "semibold", color: "text-strong" }),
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
  const { metric, loading, view, report, series, format, labelOf, providerName, chartUi } = options;
  const heading = ui.row({ w: "full", justify: "between", gap: 12, wrap: true, align: "center" }, [
    ui.text(chartTitle(options), H2),
    chartUi.kindPicker(),
  ]);
  const legend = chartUi.legend(series, { format, providerName });
  const plot = chartUi.chartBlock(view, report, series, metric, format, labelOf, providerName);
  return ui.col(CARD, { w: "full", gap: 10, ...freshness(loading) }, [heading, legend, plot]);
}

// Equal columns, for figures side by side. They wrap where a narrow page has no room.
const column = (props, children) => ui.col({ grow: 1, w: 0, minW: 112, gap: 3, ...props }, children);

// The figures that neither the headline nor the token mix below has.
function totals({ f, src, metric, sum, loading, compactUpper, unpricedNote }) {
  const byCost = metric === "cost";
  const charged = { label: f.t("report.charged"), value: f.money(chargedIn(sum)), help: f.t("report.charged.hint") };
  const listed = {
    label: f.t("report.value"),
    value: f.money(src === "all" ? sum.listed : sum.value),
    help: [f.t("report.value.hint"), unpricedNote].filter((line) => line !== undefined).join("\n\n"),
  };
  const worth = byCost && src !== "all" ? [] : { local: [listed], console: [charged], all: [charged, listed] }[src];
  const hits = Ledger.cacheHitRate(sum.cachedInput, sum.uncachedInput, sum.cacheWrite);

  const figures = [
    ...(byCost ? [{ label: f.t("report.processed"), value: compactUpper(sum.processed) }] : []),
    ...worth,
    { label: f.t("report.savings"), value: f.money(sum.savings), help: f.t("report.savings.hint") },
    ...(hits === undefined ? [] : [{ label: f.t("report.cacheHitRate"), value: f.percent(hits), help: f.t("report.cacheHitRate.hint") }]),
  ];
  const cells = figures.map(({ label, value, help }) =>
    column({ key: label, help }, [ui.text(label, WEAK, { truncate: true }), ui.text(value, H2, { size: 17, tabular: true })]),
  );
  return [ui.row(CARD, { w: "full", gap: 16, wrap: true, ...freshness(loading) }, cells)];
}

// One bar divided by type of token, and under it a column per type.
function types({ f, metric, sum, loading, compactUpper }) {
  const byCost = metric === "cost";
  const amountOf = ({ count, cost }) => (byCost ? sum.costByType?.[cost] : sum[count]) ?? 0;
  const parts = TYPES.map((type) => ({ ...type, name: f.t("report.type." + type.key), amount: amountOf(type) })).filter(({ amount }) => amount > 0);
  if (parts.length === 0) return [];
  const all = parts.reduce((total, { amount }) => total + amount, 0);
  const short = byCost ? f.money : compactUpper;
  const shareOf = (amount) => f.percent((amount / all) * 100);

  const bar = parts.map(({ key, name, amount, look }) =>
    ui.box({ key, h: 8, minW: 3, grow: (amount / all) * 1000, ...look, help: `${name}: ${short(amount)} (${shareOf(amount)})` }),
  );
  const legend = parts.map(({ key, name, amount, look }) =>
    column({ key, minW: 96 }, [
      ui.row({ gap: 6, align: "center" }, [ui.box({ w: 8, h: 8, radius: 2, ...look }), ui.text(name, WEAK, { truncate: true })]),
      ui.row({ gap: 6, align: "center" }, [ui.text(short(amount), FIGURE, { size: 13 }), ui.text(shareOf(amount), WEAKER, { tabular: true })]),
    ]),
  );
  return [
    ui.col(CARD, { w: "full", ...freshness(loading) }, [
      ui.text(f.t(byCost ? "report.costByType" : "report.types"), H2),
      ui.row({ w: "full", h: 8, radius: 4, clip: true, gap: 2 }, bar),
      ui.row({ w: "full", gap: 12, wrap: true }, legend),
    ]),
  ];
}
// Where the figures come from, and on how many days there were any.
function note({ f, src, whole }) {
  const days = f.t("stat.days", { count: whole.activeDays ?? 0 });
  const streak = whole.streak > 1 ? DOT + f.t("stat.streak", { count: whole.streak }) : "";
  return ui.text(`${f.t(NOTES[src])} ${days}${streak}`, WEAKER, { wrap: true });
}

module.exports = { headline, chart, totals, types, breakdown, tools, note };
