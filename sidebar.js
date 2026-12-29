// How the quota block at the foot of the sidebar is drawn: a column per plan, or every limit once expanded.

const Windows = require("./windows");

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

const FRAME = { w: "full", px: 8, py: 6, fill: "bg-base", border: "border-weak", radius: 8 };
const button = (label, onPress) => ({ role: "button", focusable: true, hover: "surface-hover", label, onPress });

/**
 * `plans`: `{ id, name, window, wait }`, or `{ id, name, note }` for one without figures. `message` stands in for them
 * while there are none. `current` is the id of the plan behind the model in use, whose name stands out.
 */
function compact(ui, { plans, current, message, mode, label, help, press }) {
  const column = (plan) =>
    ui.col({ key: (plan.window ? "meter-" : "meter-note-") + plan.id, w: 0, grow: 1, shrink: true, minW: 0, gap: 2 }, [
      ui.text(plan.name, plan.id === current ? CURRENT : SMALL),
      ...(plan.window ? meter(ui, plan, mode) : [ui.text(plan.note, SMALL)]),
    ]);
  const look = { ...FRAME, gap: 10, press: "surface-press", help };
  return ui.row({ key: "gu-sidebar-quota", ...look, ...button(label, press) }, plans.length > 0 ? plans.map(column) : [ui.text(message, SMALL)]);
}

// Every limit. A press on them shrinks the block again; the `footer` under them has a button of its own.
function expanded(ui, { groups, label, press, footer }) {
  return ui.col({ key: "gu-sidebar-expanded", ...FRAME, px: 0, py: 0 }, [
    ui.col({ key: "gu-sidebar-quota", w: "full", px: 8, py: 6, gap: 9, radius: 8, ...button(label, press) }, groups),
    ui.row({ w: "full", px: 2, pb: 2, justify: "end" }, [footer]),
  ]);
}

module.exports = { compact, expanded };
