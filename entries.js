// Where Usage Meter can be opened from: its settings page, commands, menu items and side panel. The order in which they are
// added is the order the host lists them in.

const optional = require("./optional");

// The usage report's page. `hasSidebar` tells whether there is a sidebar block whose switch search should find.
function addReportPage(ctx, f, { render, renderActions }, hasSidebar) {
  const display = {
    id: "display",
    title: f.t("display.title"),
    keywords: "chip header used remaining monthly weekly bottom usado restante mensual semanal barra",
  };
  ctx.AddSettingsPage({
    id: "report",
    icon: "usage",
    title: f.t("report.nav"),
    description: f.t("report.description"),
    entries: hasSidebar ? [display, { id: "quota", title: f.t("sidebar.showQuota") }] : [display],
    render,
    renderActions,
  });
}

function addReportCommands(ctx, f, { openReport, refreshQuota }) {
  ctx.AddCommand({
    id: "report",
    title: f.t("command.report"),
    description: f.t("report.description"),
    keywords: "usage report tokens cost chart opencode go console informe uso coste grafico",
    run: openReport,
  });
  ctx.AddCommand({
    id: "refresh",
    title: f.t("command.refresh"),
    keywords: "opencode go usage limits quota refresh uso limites cuota actualizar",
    run: refreshQuota,
  });
}

// The fork draws this as a round button at the foot of its sidebar.
function addReportButton(ctx, f, openReport) {
  const button = { label: f.t("report.nav"), title: f.t("command.report"), icon: "usage", variant: "icon" };
  ctx.AddTitlebarItem({ id: "usage", show: () => ({ ...button }), run: openReport });
}

function addMenus(ctx, f, { layout, openReport, refreshQuota }) {
  const showSession = (sessionId) => {
    layout.OpenPanel("usage", { sessionId });
  };
  const items = [
    { menu: "session.row", id: "session-usage", order: 40, title: f.t("menu.sessionUsage"), icon: "usage", run: showSession },
    { menu: "composer.add", id: "composer-report", order: 40, title: f.t("menu.usageReport"), icon: "usage", run: openReport },
    { menu: "composer.add", id: "composer-refresh-quota", order: 41, title: f.t("menu.refreshQuota"), icon: "refresh", run: refreshQuota },
  ];
  for (const item of items) optional(() => ctx.AddMenuItem(item));
}

// The panel, its command, and its card in a session's New tab list.
function addPanel(ctx, f, layout, render) {
  const title = f.t("panel.go");
  ctx.AddPanel({
    id: "usage",
    title,
    description: f.t("panel.description"),
    icon: "usage",
    width: 420,
    order: 40, // between Tasks (35) and Side chat (90)
    launcher: false, // the menu item below is its card, and one is enough
    mobile: { title, order: 46, kind: "drawer", icon: "usage" },
    render,
  });
  ctx.AddCommand({
    id: "open",
    title: f.t("command.open"),
    keywords: "opencode go usage limits quota panel uso limites cuota panel",
    bind: "mod+alt+u",
    requiresSession: true,
    run: () => {
      layout.TogglePanel("usage");
    },
  });
  // Like the app's own cards: a title and the shortcut. A description would leave no room for the shortcut.
  ctx.AddMenuItem({
    menu: "session.panel",
    id: "open",
    order: 40,
    title,
    icon: "usage",
    keybind: ctx.id + ".open",
    opened: (sessionId) => layout.PanelState("usage", sessionId) !== "closed",
    run: () => {
      layout.OpenPanel("usage");
    },
  });
}

module.exports = { addReportPage, addReportCommands, addReportButton, addMenus, addPanel };
