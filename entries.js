// Where Usage Meter can be opened from: its settings page, commands and menu items. The order in which they are added is the
// order the host lists them in.

const optional = require("./shared/optional");

// The usage report's page. `hasSidebar` tells whether there is a sidebar block whose switch search should find.
function addReportPage(ctx, f, { render, renderActions }, hasSidebar) {
  const display = {
    id: "display",
    title: f.t("display.title"),
    keywords: "chip badge header sidebar speed quota left used spent remaining",
  };
  ctx.AddSettingsPage({
    id: "report",
    icon: "usage",
    title: f.t("report.nav"),
    description: f.t("report.description"),
    entries: hasSidebar ? [display, { id: "quota", title: f.t("display.quota") }] : [display],
    render,
    renderActions,
  });
}

function addReportCommands(ctx, f, { openReport, refreshQuota }) {
  ctx.AddCommand({
    id: "report",
    title: f.t("command.report"),
    description: f.t("report.description"),
    keywords: "usage report tokens cost chart opencode go console",
    bind: "mod+alt+u",
    run: openReport,
  });
  ctx.AddCommand({
    id: "refresh",
    title: f.t("command.refresh"),
    keywords: "opencode go usage limits quota refresh",
    run: refreshQuota,
  });
}

// The fork draws this as a round button at the foot of its sidebar.
function addReportButton(ctx, f, openReport) {
  const button = { label: f.t("report.nav"), title: f.t("command.report"), icon: "usage", variant: "icon" };
  ctx.AddTitlebarItem({ id: "usage", show: () => ({ ...button }), run: openReport });
}

function addMenus(ctx, f, { openReport, refreshQuota }) {
  const items = [
    { menu: "composer.add", id: "composer-report", order: 40, title: f.t("menu.usageReport"), icon: "usage", run: openReport },
    { menu: "composer.add", id: "composer-refresh-quota", order: 41, title: f.t("menu.refreshQuota"), icon: "refresh", run: refreshQuota },
  ];
  for (const item of items) optional(() => ctx.AddMenuItem(item));
}

module.exports = { addReportPage, addReportCommands, addReportButton, addMenus };
