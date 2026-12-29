// How the quota block at the foot of the sidebar is drawn: a line per plan, all of it one button.

const Windows = require("./windows");

const NAME = { size: 12, color: "text-base", noWrap: true, truncate: true, w: 70 };
const NOTE = { size: 11, color: "text-weak" };
const REST = { grow: 1, shrink: true, minW: 0 };
const HEIGHT = 18;
const STUB = 3; // percent of the bar that keeps its colour in sight with nothing left

// `window` is the one of the plan's limits to show. A plan that has used it up says when it is `back` instead.
function meterCells(ui, { window, label, back }, mode) {
  const { level, limited } = window;
  const share = Windows.shown(window, mode);
  const bar = ui.progressBar({ w: "full", value: level >= 1 ? Math.max(share, STUB) : share, max: 100, tone: Windows.levelTone(level), height: 4 });
  const color = Windows.levelColor(level, "text-strong");
  const figures = limited
    ? [ui.text(back, { size: 11, color, noWrap: true, textAlign: "end" })]
    : [
        ui.text(label, { ...NOTE, noWrap: true, w: 46 }),
        ui.text(Math.round(share) + "%", { size: 12, weight: "semibold", tabular: true, noWrap: true, textAlign: "end", w: 34, color }),
      ];
  return [ui.col(REST, [bar]), ...figures];
}

/**
 * `plans`: `{ id, name, window, label, back }`, or `{ id, name, note }` for one without figures. `message` stands in
 * for them while there are none.
 */
module.exports = function sidebarCard(ui, { plans, message, mode, label, help, open }) {
  const line = (plan) =>
    ui.row({ key: (plan.window ? "meter-" : "meter-note-") + plan.id, w: "full", h: HEIGHT, gap: 8, align: "center" }, [
      ui.text(plan.name, NAME),
      ...(plan.window ? meterCells(ui, plan, mode) : [ui.text(plan.note, { ...NOTE, ...REST, truncate: true, textAlign: "end" })]),
    ]);
  const frame = { w: "full", gap: 2, px: 8, py: 6, fill: "bg-base", border: "border-weak", radius: 8 };
  const press = { role: "button", focusable: true, hover: "surface-hover", press: "surface-press", label, help, onPress: open };
  return ui.col({ key: "gu-sidebar-quota", ...frame, ...press }, plans.length > 0 ? plans.map(line) : [ui.text(message, { ...NOTE, wrap: true })]);
};
