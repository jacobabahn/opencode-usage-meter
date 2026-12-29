// The year of activity as a graph: a column per week, a square per day, greener the more was done.

const { HOUR, clamp, vals } = require("./lib");

// Fill and opacity by level.
const SHADES = [
  ["surface-3", 1],
  ["status-success", 0.28],
  ["status-success", 0.52],
  ["status-success", 0.76],
  ["status-success", 1],
];
const DAY_NAMES = [undefined, "activity.mon", undefined, "activity.wed", undefined, "activity.fri", undefined];

const PANEL_PAD = 32; // the panel's own, both sides
const NAMES = 22; // the room for the days' names, left of the squares

const HEADING = Object.freeze({ size: 11, weight: "semibold", color: "text-weak" });
const SMALL = Object.freeze({ size: 10, color: "text-weak" });
const FAINT = Object.freeze({ size: 10, color: "text-weaker" });
const AXIS = Object.freeze({ size: 9, color: "text-weaker", noWrap: true });

// The squares stretch to fill the width; this works out what that comes to, for their height and the months' places.
function measure(width, columns) {
  const panel = Math.max(width ?? 420, 300);
  const gap = panel >= 460 ? 2 : 1;
  const column = (panel - PANEL_PAD - NAMES - (columns - 1) * gap) / columns;
  return { gap, pitch: column + gap, side: clamp(Math.floor(column + 0.5), 4, 9) };
}

module.exports = function createUsageHeatmap({ ui, f, layout, i18n, year, yearWant, heatWeeks, dayMs, connected }) {
  // Noon, so that no time zone makes it another day.
  const written = (date, style) => i18n.Date(dayMs(date) + 12 * HOUR, style);

  const shade = (level) => ({ radius: 2, fill: SHADES[level][0], opacity: SHADES[level][1] });

  function monthNames(weeks, { pitch }) {
    const names = weeks.map(({ month }, index) =>
      month ? ui.text(month, { ...AXIS, key: "m" + (index + 1), pin: { left: NAMES + index * pitch, top: 0 } }) : undefined,
    );
    return ui.box({ w: "full", h: 12 }, names.filter(Boolean));
  }

  function dayNames({ gap, side }) {
    const names = DAY_NAMES.map((name, index) =>
      ui.box({ key: "d" + (index + 1), h: side, justify: "center" }, name ? [ui.text(f.t(name), AXIS)] : []),
    );
    return ui.col({ w: 18, gap, pin: { left: 0, top: 0 } }, names);
  }

  function square({ date, steps, level }, key, side) {
    const help = f.t("activity.steps", { date: written(date, "monthDay"), count: steps });
    return ui.box({ key, w: "full", h: side, ...shade(level), help });
  }

  function squares(weeks, { gap, side }) {
    const columns = weeks.map(({ days }, index) => {
      const week = index + 1;
      return ui.col({ key: "w" + week, gap, grow: 1, minW: 0 }, days.map((day, at) => square(day, `${week}${at + 1}`, side)));
    });
    return ui.row({ w: "full", gap, pl: NAMES }, columns);
  }

  function legend() {
    const samples = SHADES.map((_, level) => ui.box({ key: "l" + level, w: 9, h: 9, ...shade(level) }));
    return ui.row({ gap: 3, align: "center" }, [
      ui.text(f.t("activity.less"), SMALL),
      ...samples,
      ui.text(f.t("activity.more"), SMALL),
    ]);
  }

  // Whose activity it is and since when, and without the Console the button that connects it.
  function source(first) {
    const everywhere = connected();
    const caption = [f.t(everywhere ? "activity.sourceBoth" : "activity.sourceLocal")];
    if (first) caption.push(f.t("activity.from", { date: written(first.date, "monthDayYear") }));
    const text = caption.join(" · ");
    if (everywhere) return [ui.text(text, FAINT, { grow: 1, shrink: true })];
    const label = f.t("activity.connectConsole");
    const openSettings = () => {
      layout.OpenSettings("report");
    };
    const look = { radius: 4, px: 3, py: 1, hover: "surface-hover" };
    const button = ui.box({ key: "gu-heat-connect", role: "button", label, ...look, onPress: openSettings }, [ui.text(label, SMALL)]);
    return [ui.text(text, FAINT), button];
  }

  // For renders. `width` is the panel's.
  function usageHeatmap(_view, width) {
    yearWant();
    const weeks = heatWeeks(vals(year.value?.activity));
    const days = weeks.flatMap((week) => week.days);
    const total = days.reduce((sum, day) => sum + day.steps, 0);
    const size = measure(width, weeks.length);
    return ui.col({ w: "full", gap: 6 }, [
      ui.row({ w: "full", gap: 8, align: "center" }, [
        ui.text(f.t("section.activity"), HEADING),
        ui.text(f.t("activity.total", { count: total }), FAINT),
      ]),
      monthNames(weeks, size),
      ui.box({ w: "full" }, [dayNames(size), squares(weeks, size)]),
      ui.row({ w: "full", gap: 8, align: "center", wrap: true, pt: 2 }, [
        ...source(days.find((day) => day.steps > 0)),
        ui.box({ grow: 1 }),
        legend(),
      ]),
    ]);
  }

  return { usageHeatmap };
};
