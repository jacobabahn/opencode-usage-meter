// The report's display settings: how quotas read, and which badges and blocks are there.

const ui = require("@opencode/ui");
const { switchedOn } = require("../shared/lib");
const Windows = require("../plans/windows");

// Merged into what is stored by then: another control may have written since this one was drawn.
const save = (store, name, value) => store.Set({ ...store.Get(), [name]: value });

// `showBottom` is false when the host turned the sidebar block down: its switch would do nothing.
function renderSettings({ f, display, bottomPrefs, showBottom }) {
  const row = (id, title, control) => ui.settingsRow({ id, title, description: f.t("display." + id + ".about") }, control);

  function toggle({ id, key, store, name }) {
    const title = f.t("display." + id);
    const onChange = (ev) => save(store, name, ev.checked === true);
    return row(id, title, ui.switch({ key, checked: switchedOn(store.Get(), name), label: title, onChange }));
  }

  const mode = ui.select({
    key: "gu-quota-shows",
    value: Windows.modeOf(display.Get()),
    options: [
      { value: "remaining", label: f.t("display.remaining") },
      { value: "used", label: f.t("display.used") },
    ],
    onChange: (ev) => save(display, "chip", ev.value),
  });

  return [
    ui.settingsList({ key: "gu-display" }, [
      row("display", f.t("display.display"), mode),
      toggle({ id: "speed", key: "gu-show-stats-chip", store: display, name: "showStatsChip" }),
      toggle({ id: "badge", key: "gu-show-quota-chip", store: display, name: "showQuotaChip" }),
      ...(showBottom ? [toggle({ id: "quota", key: "gu-show-quota", store: bottomPrefs, name: "showQuota" })] : []),
    ]),
  ];
}

module.exports = renderSettings;
