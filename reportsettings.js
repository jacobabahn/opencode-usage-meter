// The switches and choices at the end of the report: what the chips, the title bar and the sidebar show.

const ui = require("@opencode/ui");
const { switchedOn } = require("./lib");

// Controls that write to a stored set of preferences.
function controlsFor(f, store) {
  // Merged into what is stored by then: another control may have written since this one was drawn.
  const save = (name, value) => store.Set({ ...store.Get(), [name]: value });
  const row = ({ id, title, about }, control) => ui.settingsRow({ id, title: f.t(title), description: f.t(about) }, control);

  return {
    toggle: ({ key, name, checked, ...labels }) =>
      row(labels, ui.switch({ key, checked, label: f.t(labels.title), onChange: (ev) => save(name, ev.checked === true) })),
    choice: ({ key, name, value, options, more, ...labels }) =>
      row(labels, ui.select({ key, value, options, ...more, onChange: (ev) => save(name, ev.value) })),
  };
}

function chipRows(f, prefs, { toggle, choice }, usedOrLeft) {
  return [
    toggle({
      id: "show-stats-chip",
      key: "gu-show-stats-chip",
      name: "showStatsChip",
      title: "display.showStatsChip",
      about: "display.showStatsChip.description",
      checked: switchedOn(prefs, "showStatsChip"),
    }),
    toggle({
      id: "show-quota-chip",
      key: "gu-show-quota-chip",
      name: "showQuotaChip",
      title: "display.showQuotaChip",
      about: "display.showQuotaChip.description",
      checked: switchedOn(prefs, "showQuotaChip"),
    }),
    choice({
      id: "display",
      key: "gu-chip-shows",
      name: "chip",
      title: "display.chipShows",
      about: "display.chipShows.description",
      value: prefs.chip,
      options: usedOrLeft,
    }),
    choice({
      id: "number",
      key: "gu-chip-number",
      name: "number",
      title: "display.number",
      about: "display.number.description",
      value: prefs.number ?? "monthly",
      options: [
        { value: "monthly", label: f.t("display.number.monthly") },
        { value: "short", label: f.t("display.number.short") },
      ],
    }),
  ];
}

const titlebarRow = (prefs, { toggle }) =>
  toggle({
    id: "show-quota-titlebar",
    key: "gu-show-quota-titlebar",
    name: "titlebarMeters",
    title: "display.titlebarMeters",
    about: "display.titlebarMeters.description",
    checked: prefs.titlebarMeters === true, // unlike the chips, off until asked for
  });

function sidebarRows(f, { display, bottomPrefs }, usedOrLeft) {
  const shown = bottomPrefs.Get().showQuota !== false;
  return [
    controlsFor(f, bottomPrefs).toggle({
      id: "quota",
      key: "gu-show-quota",
      name: "showQuota",
      title: "sidebar.showQuota",
      about: "display.showQuota.description",
      checked: shown,
    }),
    controlsFor(f, display).choice({
      id: "quota-shows",
      key: "gu-sidebar-shows",
      name: "sidebar",
      title: "display.sidebarShows",
      about: "display.sidebarShows.description",
      value: display.Get().sidebar,
      options: usedOrLeft,
      more: { disabled: !shown },
    }),
  ];
}

function detailsRow(f, commands) {
  const open = ui.button({ key: "gu-open-builtin", text: f.t("chip.details"), size: "small", onPress: () => void commands.Run("usage.view") });
  return ui.settingsRow({ id: "details", title: f.t("display.details"), description: f.t("display.details.description") }, open);
}

// `showBottom` is false when the host turned the sidebar block down: its settings would do nothing.
function renderSettings({ f, display, bottomPrefs, showBottom, commands }) {
  const prefs = display.Get();
  const controls = controlsFor(f, display);
  const usedOrLeft = [
    { value: "used", label: f.t("display.used") },
    { value: "remaining", label: f.t("display.remaining") },
  ];
  const list = (key, title, rows) => ui.settingsList({ key, title }, rows);
  return [
    list("gu-display-chip", f.t("display.chip"), chipRows(f, prefs, controls, usedOrLeft)),
    list("gu-display-titlebar", f.t("display.titlebar"), [titlebarRow(prefs, controls)]),
    list("gu-display-bottom", f.t(showBottom ? "display.sidebar" : "section.limits"), [
      ...(showBottom ? sidebarRows(f, { display, bottomPrefs }, usedOrLeft) : []),
      detailsRow(f, commands),
    ]),
  ];
}

module.exports = renderSettings;
