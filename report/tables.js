// The report's two tables: usage by model or by day, and how reliable each tool was.

const ui = require("@opencode/ui");
const { CLAUDE, GPT } = require("../usage/families");
const Ledger = require("../usage/ledger");
const { ACCENT } = require("./chart");
const { isTable, vals } = require("../shared/lib");
const { H2, BODY, WEAK, WEAKER, NUM, NUM_DIM, CARD, asciiUpper, segmented, tableRow, shareBar } = require("./ui");

const NOTHING = "—";
const SEPARATOR = "  ·  ";

const percentOf = (part, all) => (part / all) * 100;
// The part of the report's total, in the metric it shows, so the bars agree with the order of the rows.
function shareOf(sum, metric, tokens, value) {
  const [part, all] = metric === "cost" ? [value, sum.value] : [tokens, sum.processed];
  return all > 0 ? percentOf(part, all) : 0;
}
const capitalized = (name) => name.replace(/^[a-z]/, (letter) => asciiUpper(letter));

// A card: a heading with something at its right end, over rows with a hairline between them.
function tableSection(title, aside, rows) {
  const heading = ui.row({ w: "full", justify: "between", align: "center" }, [ui.text(title, H2), aside]);
  const lined = rows.flatMap((row, index) => (index === 0 ? [row] : [ui.divider(), row]));
  return [ui.col(CARD, { w: "full", gap: 4, pb: 7 }, [heading, ui.col({ gap: 0 }, lined)])];
}

function headRow(name, columns) {
  return tableRow("head", ui.text(name, WEAKER), undefined, columns.map((column) => ui.text(column, WEAKER, { textAlign: "end" })));
}

// The order of the chosen metric; equal costs fall back to tokens.
function ranked(rows, metric) {
  const byCost = (a, b) => (metric === "cost" ? b.value - a.value : 0);
  return rows.sort((a, b) => byCost(a, b) || Ledger.processed(b.tokens) - Ledger.processed(a.tokens));
}

// Where a model ran, how well its cache did and which variants it used.
function modelDetail(f, { providerIDs, tokens, variants }, providerName) {
  const { input, cache } = tokens;
  const hits = Ledger.cacheHitRate(cache.read, input, cache.write);
  const steps = variants.map((variant) => `${capitalized(variant.name)} ${f.whole(variant.steps)}`);
  return [
    providerIDs.map((id) => providerName(id)).join(" · "),
    ...(hits === undefined ? [] : [f.t("model.cacheHit", { rate: f.percent(hits) })]),
    ...(steps.length === 0 ? [] : [f.t("model.variants", { list: steps.join(" · ") })]),
  ].join(SEPARATOR);
}

function modelValue(f, { priced, free, value }, onPlan) {
  if (!priced) return ui.text(f.t("report.unpriced"), NUM_DIM);
  if (free) return ui.text(f.t(onPlan ? "report.included" : "report.free"), NUM_DIM);
  return ui.text(f.money(value), NUM);
}

function modelRows({ f, src, metric, whole, sum, valuation, compactUpper, providerName, modelName, colorFor, charted }) {
  return ranked(Ledger.modelRows(whole, valuation), metric).map((row) => {
    const detail = modelDetail(f, row, providerName);
    const tokens = Ledger.processed(row.tokens);
    const share = shareOf(sum, metric, tokens, row.value);
    const provider = row.providerIDs[0] ?? "";
    const name = ui.col({ gap: 2 }, [
      ui.text(modelName(row.providerID, row.id), BODY, { weight: "medium", color: "text-strong", truncate: true }),
      ui.text(detail, WEAKER, { truncate: true, help: detail }),
    ]);
    // Only this computer's own report can tell a free model from one that a plan pays for.
    const onPlan = src !== "local" || provider === CLAUDE || provider === GPT;
    return tableRow(row.id, name, shareBar(share, colorFor(charted[provider] ? provider : "other")), [
      ui.text(f.percent(share), NUM_DIM),
      ui.text(compactUpper(tokens), NUM),
      modelValue(f, row, onPlan),
    ]);
  });
}

// The slots worth a row, newest first: those with usage, and those nobody could read.
function slotFigures(report, count, valuation) {
  const slots = Array.from({ length: count }, (_, index) => {
    const slot = report.perDay[index];
    if (Ledger.missing(slot)) return { index, unread: true };
    const usages = vals(slot.models);
    return {
      index,
      tokens: usages.reduce((total, { tokens }) => total + Ledger.processed(tokens), 0),
      value: usages.reduce((total, usage) => total + Ledger.measure(usage, "cost", valuation), 0),
    };
  });
  return slots.filter(({ unread, tokens }) => unread || tokens > 0).reverse();
}

function slotRows({ f, metric, report, count, sum, valuation, compactUpper, labelOf }) {
  return slotFigures(report, count, valuation).map(({ index, unread, tokens, value }) => {
    const row = (bar, figures) => tableRow(String(index + 1), label, bar, figures);
    const label = ui.text(labelOf(index), BODY);
    if (unread) return row(undefined, [NOTHING, NOTHING, f.t("report.missing")].map((figure) => ui.text(figure, NUM_DIM)));
    const share = shareOf(sum, metric, tokens, value);
    return row(shareBar(share, ACCENT), [ui.text(f.percent(share), NUM_DIM), ui.text(compactUpper(tokens), NUM), ui.text(f.money(value), NUM)]);
  });
}

// `page.breakdown` is "model" or "day"; the latter means hours in a report of one day.
function breakdown(options) {
  const { f, page, range, changed } = options;
  const byModel = page.breakdown === "model";
  const hourly = range === "day";
  const rows = byModel ? modelRows(options) : slotRows(options);
  const slotHead = hourly ? f.t("report.col.hour") : f.t("report.col.day");
  const columns = [f.t("report.col.share"), f.t("report.col.tokens"), f.t("report.col.value")];
  const picker = segmented({
    key: "gu-breakdown",
    current: page.breakdown,
    options: [
      { value: "model", label: f.t("report.by.model") },
      { value: "day", label: f.t(hourly ? "report.by.hour" : "report.by.day") },
    ],
    pick(choice) {
      page.breakdown = choice;
    },
    changed,
  });
  return tableSection(f.t("report.breakdown"), picker, [
    headRow(byModel ? f.t("report.col.model") : slotHead, columns),
    ...(rows.length > 0 ? rows : [ui.text(f.t("stats.empty"), WEAK, { py: 8 })]),
  ]);
}

function durationText(f, ms) {
  if (typeof ms !== "number") return NOTHING;
  return ms < 1000 ? Math.floor(ms + 0.5) + "ms" : f.decimal(ms / 1000, 1) + "s";
}

function toolRow(f, tool, most) {
  const { calls, succeeded, failed } = { calls: tool.calls ?? 0, succeeded: tool.succeeded ?? 0, failed: tool.failed ?? 0 };
  const name = String(tool.name ?? "nil");
  const title = ui.row({ gap: 8 }, [
    ui.text(name, BODY, { mono: true, truncate: true, grow: 1 }),
    ui.text(durationText(f, tool.durationP50), WEAKER, { help: f.t("report.col.p50") }),
  ]);
  return tableRow(name, title, shareBar(percentOf(calls, most), ACCENT), [
    ui.text(f.whole(calls), NUM),
    ui.text(calls > 0 ? f.decimal(percentOf(succeeded, calls), 1) + "%" : NOTHING, NUM_DIM),
    ui.text(f.whole(failed), failed > 0 ? { ...NUM, color: "status-danger" } : NUM_DIM),
  ]);
}

// Nothing when the report came without tool figures; without details, only the totals.
function tools({ f, whole }) {
  const { mode, totals, usage } = isTable(whole.tools) ? whole.tools : {};
  if (mode === "none" || !isTable(totals)) return [];
  const calls = totals.calls ?? 0;
  const rate = calls > 0 ? f.decimal(percentOf(totals.succeeded ?? 0, calls), 1) : "100";
  const used = mode === "detail" ? [...vals(usage)].sort((a, b) => (b.calls ?? 0) - (a.calls ?? 0)) : [];
  const most = Math.max(1, used[0]?.calls ?? 1);
  return tableSection(f.t("section.tools"), ui.text(f.t("tools.calls", { calls: f.whole(calls), rate }), WEAK), [
    headRow(f.t("report.col.tool"), [f.t("report.col.calls"), f.t("report.col.success"), f.t("report.col.failed")]),
    ...used.map((tool) => toolRow(f, tool, most)),
  ]);
}

module.exports = { breakdown, tools };
