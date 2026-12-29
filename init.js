// Usage Meter's entry point: creates the stores and views, hands them to each other and registers them with the host.

const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");
const Antigravity = require("./antigravity");
const Claude = require("./claude");
const Console = require("./console");
const Entries = require("./entries");
const { createFormat } = require("./format");
const createGlyphs = require("./glyphs");
const { createGoLimits } = require("./golimits");
const GPT = require("./gpt");
const { createHeaderHold } = require("./headerhold");
const optional = require("./optional");
const { CARD } = require("./popoversize");
const createQuotaSidebar = require("./quotasidebar");
const createQuotaView = require("./quotaview");
const Report = require("./report");
const { newStore } = require("./sessionstats");
const createStatsView = require("./statsview");
const titlebarMeters = require("./titlebar");
const trackWindow = require("./windowsize");
const createYearData = require("./yeardata");
const createYearGraph = require("./yeargraph");

const REDRAW = 30; // seconds between redraws of the countdowns

// Settings and their first values. Code that reads a switch must cope with a store saved before the switch existed.
const DISPLAY = {
  chip: "remaining",
  sidebar: "remaining",
  number: "monthly",
  showStatsChip: true,
  showQuotaChip: true,
  titlebarMeters: false,
};
// Not `sidebarPreferences`: that name held the switch of an older strip, and its "off" is not meant for this block.
const SIDEBAR = { name: "sidebarQuota", initial: { showQuota: true } };

// Whether this is the Rune fork, which can do more than the contract number says. Only it has `Layout.OpenSession`;
// the official app may throw when asked for something it does not have.
const isFork = (layout) => optional(() => typeof layout.OpenSession === "function") === true;

// Frames a popover's content. The fork does so itself, for popovers with `surface` set; the official app draws no
// frame, so there this one imitates its cards. A card with a `width` gives way in a low window, for content that scrolls.
function cardMaker(fork) {
  if (fork) return (content) => content;
  const look = { fill: "surface-1", border: "border-weak", radius: 12, shadow: "floating" };
  return (content, width) =>
    width === undefined ? ui.box(look, [content]) : ui.col({ ...look, w: width, minH: 0, shrink: true }, [content]);
}

async function keepTicking(clock, isDisposed) {
  while (!isDisposed()) {
    await task.wait(REDRAW);
    if (!isDisposed()) clock.Fire();
  }
}

module.exports = plugin.defineWindow((ctx) => {
  const layout = ctx.GetService("Layout");
  const sessions = ctx.GetService("Sessions");
  const system = ctx.GetService("System");
  const store = ctx.GetService("Store");
  const f = createFormat(ctx);
  const fork = isFork(layout);
  const display = store.Value("displayPreferences", DISPLAY);
  const bottomPrefs = store.Value(SIDEBAR.name, SIDEBAR.initial);

  const limits = createGoLimits(ctx);
  const claude = Claude.new(ctx);
  const gpt = GPT.new(ctx);
  const agy = Antigravity.new(ctx);
  const statsStore = newStore(ctx, (filtered) => {
    ctx.GetService("Console")?.Log(f.t(filtered ? "stats.serverRead" : "stats.directRead"));
  });

  const clock = ctx.CreateSignal();
  const headerHold = createHeaderHold({
    now: () => Date.now(),
    later: setTimeout,
    cancel: clearTimeout,
    redraw: () => clock.Fire(), // both chips in the header read it
  });
  let disposed = false;
  const isDisposed = () => disposed;
  ctx.Disposing.Connect(() => {
    disposed = true;
    headerHold.dispose();
  });
  task.spawn(() => keepTicking(clock, isDisposed));

  const routedDir = () => sessions.Routed()?.directory ?? undefined;
  const refreshLimits = (dir) => Promise.all([limits, claude, gpt, agy].map((plan) => plan.refresh(dir)));
  const openReport = () => {
    report.showUsage();
    layout.OpenSettings("report");
  };
  const openQuotas = () => {
    report.showLimits();
    layout.OpenSettings("report");
  };
  const refreshQuota = () => {
    const dir = routedDir() ?? "";
    task.spawn(() => refreshLimits(dir));
  };

  // What the views have in common; each takes from it what it needs.
  const shared = {
    ui, f, layout, sessions, system, display, bottomPrefs, clock, headerHold, statsStore, limits, claude, gpt, agy,
    composer: ctx.GetService("Composer"),
    popover: ctx.GetService("Popover"),
    commands: ctx.GetService("Commands"),
    server: ctx.GetService("Server"),
    i18n: ctx.GetService("I18n"),
    popoverCard: cardMaker(fork),
    glyphs: createGlyphs({ ui, theme: ctx.GetService("Theme"), images: ctx.GetService("Images") }),
    isDisposed, routedDir, openReport, openQuotas,
  };

  const statsView = createStatsView(shared);
  const quotaView = createQuotaView({ ...shared, popoverWidth: trackWindow(ctx, isDisposed) });
  const { renderSidebarQuota, renderSidebarCard } = createQuotaSidebar({ ...shared, ...quotaView });

  // A host without this place for it also gets no settings for the sidebar block.
  const hasSidebar = optional(() => {
    ctx.AddSlot({ id: "sidebar", at: "sidebar.footer", render: renderSidebarQuota });
    return true;
  }) === true;
  // With a Console client of its own, for the days other devices were used; the report has another, for its export.
  const yearChanged = ctx.CreateSignal();
  const yearData = createYearData({ ...shared, con: Console.new(ctx), changed: yearChanged });
  const report = Report.new(ctx, {
    fmt: f, limits, refreshLimits, display, bottom: bottomPrefs, showBottom: hasSidebar,
    providers: quotaView.reportProviders,
    gptLinked: (dir) => gpt.want(dir) !== undefined,
    yearGraph: createYearGraph({ ...shared, ...yearData, changed: yearChanged }),
  });

  ctx.AddSlot({ id: "stats", at: "session.header", order: -20, render: statsView.renderStatsChip });
  ctx.AddSlot({ id: "quota", at: "session.header", order: -10, render: quotaView.renderQuotaChip });
  titlebarMeters(ctx, display, { render: quotaView.renderTitlebarPill, inputs: quotaView.titlebarInputs, isDisposed });

  const framed = fork ? { surface: true } : {};
  ctx.AddPopover({ id: "stats", title: f.t("stats.title"), width: 320, render: statsView.renderStatsPopover, ...framed });
  ctx.AddPopover({ id: "quota", title: f.t("section.limits"), width: CARD, render: quotaView.renderQuotaPopover, ...framed });
  if (hasSidebar) ctx.AddPopover({ id: "sidebar-quota", title: f.t("section.limits"), width: CARD, render: renderSidebarCard, ...framed });

  const actions = { openReport, refreshQuota };
  Entries.addReportPage(ctx, f, report, hasSidebar);
  Entries.addReportCommands(ctx, f, actions);
  if (fork) Entries.addReportButton(ctx, f, openReport);
  Entries.addMenus(ctx, f, actions);
});
