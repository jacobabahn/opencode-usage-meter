const Windows = require("./windows");

// The compact card expands as a single button. Expanded meters open details.
module.exports = function sidebarCard(ui, props) {
  const { providers, compact, mode } = props;
  const frame = {
    key: "gu-sidebar-quota", w: "full", gap: 4, px: 8, py: compact ? 6 : 8,
    fill: "bg-base", border: "border-weak", radius: 8,
  };
  const details = {
    key: "meter-details", role: "button", focusable: true, hover: "surface-hover",
    label: props.label + " · " + props.heading, help: props.help, onPress: props.open,
  };
  if (!providers.length) return ui.col({ ...frame, ...details }, props.rows);
  if (!compact) {
    const toggle = ui.iconButton({
      key: "meter-size", icon: "minus", variant: "ghost",
      label: props.toggleLabel, help: props.toggleLabel, onPress: props.toggle,
    });
    return ui.col(frame, [
      ui.row({ justify: "between", align: "center" }, [
        ui.text(props.heading, { size: 11, color: "text-weak" }), toggle,
      ]),
      ui.col({ ...details, gap: 4, w: "full" }, props.rows),
    ]);
  }
  const cells = providers.map(([id, title, windows]) => {
    const w = windows.find(({ key }) => key === "rolling")
      ?? windows.find(({ key }) => key === "weekly")
      ?? windows[0];
    const share = Windows.shown(w, mode);
    return ui.col({ key: "meter-" + id, w: 0, grow: 1, shrink: true, minW: 0, gap: 2 }, [
      ui.text(id === "go" ? props.goName : title, { size: 11, color: "text-weak", truncate: true }),
      ui.text(Math.round(share) + "%", {
        size: 12, weight: "semibold", tabular: true, noWrap: true,
        color: Windows.levelColor(w.level, "text-strong"),
      }),
      ui.progressBar({ w: "full", value: share, max: 100, tone: Windows.levelTone(w.level), height: 3 }),
    ]);
  });
  return ui.row({
    ...frame, align: "center", gap: 10, role: "button", focusable: true,
    hover: "surface-hover", press: "surface-press",
    label: props.toggleLabel, help: [props.toggleLabel, props.help].join("\n\n"),
    onPress: props.toggle,
  }, cells);
};
