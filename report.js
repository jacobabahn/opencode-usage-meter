// The usage report, a page in Settings. Its bar picks a source, a range and one of three views: value, tokens or plan
// limits. The display options follow under each.

const ui = require("@opencode/ui");
const { FAST } = require("./golimits");
const Ledger = require("./ledger");
const { DAY, isTable } = require("./lib");
const LocalUsage = require("./localusage");
const ReportChart = require("./reportchart");
const { connectCard, disconnectButton } = require("./reportconnect");
const { createCsvExport } = require("./reportcsv");
const { createReportData } = require("./reportdata");
const { createLimitsUi } = require("./reportlimits");
const Sections = require("./reportsections");
const settingsNodes = require("./reportsettings");
const { H2, BODY, WEAK, WEAKER, CARD, segmented } = require("./reportui");
const { valuation } = require("./valuation");

const SOURCES = ["all", "local", "console"];
const RANGES = ["day", "week", "month", "quarter"];
const VIEWS = ["cost", "tokens", "limits"];

const choose = (choices, name) => (value) => {
  choices[name] = value;
};
const present = (nodes) => nodes.filter((node) => node !== undefined);

function workspaceOf({ info }) {
  return isTable(info) && isTable(info.workspace) ? info.workspace : undefined;
}

// The workspace's usage page in the Console.
function usageURL(entry) {
  const url = workspaceOf(entry)?.usageURL;
  return typeof url === "string" ? url : undefined;
}

/**
 * `deps`: `fmt`, the Go `limits` and `refreshLimits(dir)`, the `display` and `bottom` settings and whether to
 * `showBottom`, `providers(dir, now)` for the other plans and `gptLinked(dir)`.
 */
function createReport(ctx, deps) {
  const { fmt: f, limits, display, bottom: bottomPrefs } = deps;
  const app = ctx.GetService("App");
  const commands = ctx.GetService("Commands");
  const i18n = ctx.GetService("I18n");
  const system = ctx.GetService("System");
  const goName = f.t("report.breadcrumb.provider");
  const keyEditor = ctx.CreateEditor("");
  const changed = ctx.CreateSignal();
  const localUsage = LocalUsage.new(ctx, () => changed.Fire());
  const data = createReportData({ ctx, deps, changed, localUsage });
  const { state, account } = data;
  const csv = createCsvExport({ data, app, system });
  const chartUi = ReportChart.new({ ctx, data, changed, f });
  const limitsUi = createLimitsUi({ ctx, f, goName });
  const page = { view: "tokens", breakdown: "model" };

  // The report's compact numbers have a capital letter: 1.51B, 82.1M.
  const compactUpper = (value) => f.compact(value).replace(/[kmbt]$/, (letter) => letter.toUpperCase());

  const consoleLink = (key, url) => ({
    key,
    icon: "outline-arrow-up-right",
    onPress: () => {
      system.OpenExternal(url);
    },
  });

  function breadcrumb({ src, entry }) {
    const parts = [
      ui.text(f.t("report.title"), WEAK),
      ui.text(f.t(src === "all" ? "report.breadcrumb.all" : "report.breadcrumb.provider"), BODY, { weight: "medium" }),
    ];
    const workspace = src === "all" ? undefined : workspaceOf(entry);
    if (workspace) parts.push(ui.text(workspace.name ?? workspace.id, WEAK, { truncate: true }));
    const separated = parts.flatMap((part, index) => (index === 0 ? [part] : [ui.text("/", WEAKER), part]));
    return ui.row({ w: "full", gap: 6, align: "center" }, separated);
  }

  // One group of the bar.
  function picker(key, current, values, label, pick) {
    return segmented({
      key,
      current,
      options: values.map((value) => ({ value, label: label(value) })),
      pick,
      changed,
    });
  }

  function controls({ src, entry, loading }) {
    const url = usageURL(entry);
    const iconButton = (label, props) => ui.iconButton({ ...props, label, help: label });
    return ui.row(
      { gap: 8, wrap: true, align: "center" },
      present([
        picker("gu-source", src, SOURCES, (source) => f.t("report.source." + source), choose(state, "source")),
        picker("gu-range", state.range, src === "local" ? RANGES : RANGES.slice(1), (range) => f.t("report.range." + range), choose(state, "range")),
        picker("gu-view", page.view, VIEWS, (view) => f.t("report.view." + view), choose(page, "view")),
        iconButton(f.t("refresh"), {
          key: "gu-refresh",
          icon: "refresh",
          disabled: loading,
          onPress: () => data.refresh(page.view === "limits"),
        }),
        url === undefined ? undefined : iconButton(f.t("console"), consoleLink("gu-open-console-bar", url)),
      ]),
    );
  }

  function consoleNotice(src) {
    if (src === "console" && (account.replacing || !account.connected())) {
      const onConnected = () => {
        state.source = "console";
      };
      return connectCard({ f, account, keyEditor, system, onConnected });
    }
    if (src === "local" || account.error === undefined || !account.connected()) return undefined;
    return ui.col(CARD, { fill: "status-danger-bg", border: "status-danger" }, [
      ui.text(f.t("console.failed"), H2),
      ui.text(f.t("console.error." + account.error), WEAK, { wrap: true }),
    ]);
  }

  // What the user should know before reading the figures.
  function notices({ src, dir, entry, now, others }, report) {
    const lostSlots = report !== undefined && report.perDay.some(Ledger.missing);
    const lostCodex = src === "all" && localUsage.codexOnly && localUsage.failed && deps.gptLinked(dir);
    return present([
      limitsUi.banner(entry, now, others.length > 0 ? goName : undefined),
      ...others.map(({ windows, name }) => limitsUi.bannerView(windows, now, name)),
      consoleNotice(src),
      src !== "console" && data.local.failed ? ui.text(f.t("stats.error"), WEAK) : undefined,
      lostSlots ? ui.text(f.t("report.incomplete"), WEAK, { key: "gu-incomplete", wrap: true }) : undefined,
      lostCodex ? ui.text(f.t("report.codex.failed"), WEAK, { wrap: true }) : undefined,
    ]);
  }

  // The name of each slot. The Console's days are UTC: at noon the date is the same nearly everywhere.
  function slotLabels({ starts }, src, hourly) {
    const [shift, style] = hourly ? [0, "time"] : [src === "local" ? 0 : DAY / 2, "monthDay"];
    return (index) => i18n.Date(starts[index] + shift, style);
  }

  function sections({ src, view, loading, catalog }, report) {
    const { whole, perDay, starts, count = starts.length } = report;
    const { providerName, modelName } = catalog;
    const { colorFor } = chartUi;
    const metric = page.view;
    const format = metric === "cost" ? f.money : compactUpper;
    const value = valuation(src, catalog.priceOf);
    const sum = Ledger.totals(whole, value);
    const series = Ledger.providerSeries(perDay, count, metric, value);
    const hourly = src === "local" && report.range === "day";
    const labelOf = slotLabels(report, src, hourly);
    const unpricedNote = sum.unpriced > 0 ? f.t("report.unpricedTokens", { tokens: compactUpper(sum.unpriced) }) : undefined;
    // A model has its provider's colour in the chart, if that has a line of its own there.
    const charted = {};
    for (const { key } of series) charted[key] = true;

    const shared = { f, src, metric, sum, whole, loading, format, compactUpper, unpricedNote, report, series, labelOf, providerName, colorFor };
    return [
      Sections.headline(shared),
      Sections.chart({ ...shared, hourly, view, chartUi }),
      ...Sections.totals(shared),
      ...Sections.types(shared),
      ...Sections.breakdown({ ...shared, page, range: state.range, count, valuation: value, modelName, charted, changed }),
      ...Sections.tools(shared),
      Sections.note(shared),
    ];
  }

  function figures(scene, report) {
    const { src, loading } = scene;
    if (src === "local" && data.local.failed) return [];
    if (report) return sections(scene, report);
    return loading ? [ui.shimmer(f.t(src === "console" ? "console.loading" : "usage.loading"), WEAK)] : [];
  }

  function usageView(scene) {
    const { src, entry, now } = scene;
    const report = data.currentReport();
    const strip = limitsUi.strip(entry, now, () => {
      page.view = "limits";
      changed.Fire();
    });
    return [
      ...notices(scene, report),
      ...figures(scene, report),
      ...(src === "console" && account.connected() ? [disconnectButton({ f, account })] : []),
      ...(strip ? [ui.divider(), strip] : []),
    ];
  }

  function limitsPage({ entry, now, others }) {
    return [
      ...(others.length > 0 ? [ui.text(goName, H2)] : []),
      limitsUi.limitsView(entry, now),
      ...others.map((plan) => limitsUi.providerLimits(plan, now)),
    ];
  }

  function render(view, _props) {
    const now = system.Now();
    const src = data.source();
    const showsLimits = page.view === "limits";
    // The Console counts whole days, so only this computer has the last 24 hours.
    if (src !== "local" && state.range === "day") state.range = "week";
    if (!showsLimits) data.ensure();

    const dir = data.directory();
    const entry = limits.want(dir, FAST);
    const scene = { view, now, src, dir, entry, others: deps.providers(dir, now), loading: data.loading(), catalog: data.catalog() };
    const body = [
      breadcrumb(scene),
      controls(scene),
      ui.divider(),
      ...(showsLimits ? limitsPage(scene) : usageView(scene)),
      ...settingsNodes({ f, display, bottomPrefs, showBottom: deps.showBottom, commands }),
    ];
    const _ = [changed, limits.changed, display, bottomPrefs].map((signal) => signal.Version());
    return ui.col({ gap: 14, pb: 24 }, body);
  }

  // The buttons beside the page's title.
  function renderActions() {
    const _ = [changed, limits.changed].map((signal) => signal.Version());
    const url = usageURL(limits.peek(data.directory()));
    const button = (props) => ui.button({ ...props, variant: "ghost", size: "small" });
    const actions = present([
      url === undefined ? undefined : button({ ...consoleLink("gu-open-console", url), text: f.t("console") }),
      csv.available()
        ? button({ key: "gu-export-csv", text: f.t("report.exportCsv"), disabled: data.exportReport() === undefined, onPress: csv.save })
        : undefined,
    ]);
    return actions.length > 1 ? ui.row({ key: "gu-report-actions", gap: 6, align: "center" }, actions) : actions[0];
  }

  return { render, renderActions, limitsView: limitsUi.limitsView };
}

module.exports = { new: createReport };
