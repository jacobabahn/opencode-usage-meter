// The year of activity as a graph: a column per week, a square per day, greener the more was done.

const { HOUR, vals } = require("../shared/lib");
const { H2, WEAKER, CARD } = require("./ui");

// Fill and opacity by level.
const SHADES = [
  ["surface-3", 1],
  ["status-success", 0.28],
  ["status-success", 0.52],
  ["status-success", 0.76],
  ["status-success", 1],
];
const DAY_NAMES = [undefined, "activity.mon", undefined, "activity.wed", undefined, "activity.fri", undefined];

const NAMES = 28; // the room for the days' names, left of the squares
const SIDE = 10; // a square's height; its width is its share of the page's
const GAP = 2;

const AXIS = Object.freeze({ size: 10, color: "text-weak", noWrap: true });

module.exports = function createYearGraph({ ui, f, i18n, changed, year, yearWant, firstDay, heatWeeks, dayMs, connected }) {
  // Noon, so that no time zone makes it another day.
  const written = (date, style) => i18n.Date(dayMs(date) + 12 * HOUR, style);

  const shade = (level) => ({ radius: 2, fill: SHADES[level][0], opacity: SHADES[level][1] });

  // Each name takes the room of the weeks up to the next one.
  function monthNames(weeks) {
    const starts = weeks.flatMap(({ month }, index) => (month ? [index] : []));
    const names = starts.map((start, at) => {
      const span = (starts[at + 1] ?? weeks.length) - start;
      return ui.row({ key: "m" + (start + 1), grow: span, w: 0, minW: 0 }, [ui.text(weeks[start].month, AXIS)]);
    });
    return ui.row({ w: "full", h: 14, gap: GAP, pl: NAMES }, names);
  }

  function dayNames() {
    const names = DAY_NAMES.map((name, index) =>
      ui.row({ key: "d" + (index + 1), h: SIDE, align: "center" }, name ? [ui.text(f.t(name), AXIS)] : []),
    );
    return ui.col({ w: NAMES, gap: GAP }, names);
  }

  function square({ date, steps, level }, key) {
    const help = f.t("activity.steps", { date: written(date, "monthDay"), count: steps });
    return ui.box({ key, w: "full", h: SIDE, ...shade(level), help });
  }

  function squares(weeks) {
    const columns = weeks.map(({ days }, index) => {
      const week = index + 1;
      return ui.col({ key: "w" + week, gap: GAP, grow: 1, w: 0, minW: 0 }, days.map((day, at) => square(day, `${week}.${at + 1}`)));
    });
    return ui.row({ grow: 1, w: 0, minW: 0, gap: GAP }, columns);
  }

  function legend() {
    const samples = SHADES.map((_, level) => ui.box({ key: "l" + level, w: 9, h: 9, ...shade(level) }));
    return ui.row({ gap: 3, align: "center" }, [ui.text(f.t("activity.less"), WEAKER), ...samples, ui.text(f.t("activity.more"), WEAKER)]);
  }

  // Whose activity it is and since when, and without the Console the button that connects it.
  function source(first, connect) {
    const everywhere = connected();
    const caption = [f.t(everywhere ? "activity.sourceBoth" : "activity.sourceLocal")];
    if (first) caption.push(f.t("activity.from", { date: written(first.date, "monthDayYear") }));
    const text = ui.text(caption.join(" · "), WEAKER);
    if (everywhere) return [text];
    return [text, ui.button({ key: "gu-heat-connect", text: f.t("activity.connectConsole"), variant: "ghost-muted", size: "small", onPress: connect })];
  }

  function draw(connect) {
    const weeks = heatWeeks(vals(year.value?.activity));
    const days = weeks.flatMap((week) => week.days);
    const total = days.reduce((sum, day) => sum + day.steps, 0);
    return ui.col(CARD, { key: "gu-year", w: "full", gap: 10 }, [
      ui.row({ w: "full", gap: 8, align: "center", justify: "between" }, [
        ui.text(f.t("section.activity"), H2),
        ui.text(f.t("activity.total", { count: total }), WEAKER),
      ]),
      ui.col({ w: "full", gap: 4 }, [monthNames(weeks), ui.row({ w: "full" }, [dayNames(), squares(weeks)])]),
      ui.row({ w: "full", gap: 8, align: "center", justify: "between", wrap: true }, [
        ui.row({ gap: 4, align: "center" }, source(days.find((day) => day.steps > 0), connect)),
        legend(),
      ]),
    ]);
  }

  // For renders. Hovering over the page's chart draws the page again, and these are hundreds of nodes.
  return function yearGraph(view, connect) {
    yearWant();
    const version = [changed.Version(), year.gen, connected(), firstDay()].join(":");
    return view.Memo("gu-year", version, () => draw(connect));
  };
};
