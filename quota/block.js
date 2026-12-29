// How the quota block at the foot of the sidebar is drawn: a column per plan, all of it one button.

const Windows = require("../plans/windows");

const SMALL = { size: 11, color: "text-weak", truncate: true };
const CURRENT = { ...SMALL, color: "text-strong", weight: "medium" };
const STUB = 3; // percent of the bar that keeps its colour in sight with nothing left

// `window` is the one of the plan's limits to show. A plan that has used it up shows the `wait` for its reset instead.
function meter(ui, { window, wait }, mode) {
  const { level, limited } = window;
  const share = Windows.shown(window, mode);
  const look = { size: 12, weight: "semibold", tabular: true, noWrap: true, truncate: true, color: Windows.levelColor(level, "text-strong") };
  return [
    ui.text(limited ? wait : Math.round(share) + "%", look),
    ui.progressBar({ w: "full", value: level >= 1 ? Math.max(share, STUB) : share, max: 100, tone: Windows.levelTone(level), height: 3 }),
  ];
}

/**
 * `plans`: `{ id, name, window, wait }`, or `{ id, name, note }` for one without figures. `message` stands in for them
 * while there are none. `current` is the id of the plan behind the model in use, whose name stands out.
 */
module.exports = function sidebarCard(ui, { key, plans, current, message, mode, label, help, open, measure }) {
  const column = (plan) =>
    ui.col({ key: (plan.window ? "meter-" : "meter-note-") + plan.id, w: 0, grow: 1, shrink: true, minW: 0, gap: 2 }, [
      ui.text(plan.name, plan.id === current ? CURRENT : SMALL),
      ...(plan.window ? meter(ui, plan, mode) : [ui.text(plan.note, SMALL)]),
    ]);
  const frame = { w: "full", gap: 10, px: 8, py: 6, fill: "bg-base", border: "border-weak", radius: 8 };
  const press = { role: "button", focusable: true, hover: "surface-hover", press: "surface-press", label, help, onPress: open, onDrag: measure };
  return ui.row({ key, ...frame, ...press }, plans.length > 0 ? plans.map(column) : [ui.text(message, SMALL)]);
};
