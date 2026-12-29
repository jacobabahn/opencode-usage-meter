// Quota windows as text and as rows, for the header chip, the popover and the sidebar.

const { duration } = require("../shared/format");
const Windows = require("../plans/windows");

const LABEL = Object.freeze({ size: 12, color: "text-weak" });
const FIGURE = Object.freeze({ size: 12, color: "text-strong", tabular: true, textAlign: "end" });
const FOOTNOTE = Object.freeze({ size: 11, color: "text-weak" });

// The window's share in whole percent.
const percentOf = (window, mode) => Math.floor(Windows.shown(window, mode) + 0.5);

function createQuotaRows(ui, f) {
  const nameOf = (window) => f.t("window." + window.key);
  const strong = (window) => Windows.levelColor(window.level, "text-strong");

  function resetText(resetsAt, now) {
    const wait = resetsAt - now;
    return wait >= 60_000 ? f.t("resets.in", { duration: duration(wait) }) : f.t("resets.soon");
  }

  function shownText(window, mode) {
    if (window.limited) return f.t("pace.limited");
    return f.t(mode === "used" ? "used" : "left", { percent: percentOf(window, mode) });
  }

  // "5-hour: 40% left · resets in 2h", a line of a tooltip.
  const windowLine = (window, now, mode) => `${nameOf(window)}: ${shownText(window, mode)} · ${resetText(window.resetsAt, now)}`;

  const meter = (window, value) =>
    ui.progressBar({ w: "full", value, max: 100, tone: Windows.levelTone(window.level), height: 4 });

  // A window in two lines, and a third while it is being spent faster than it lasts.
  function windowRow(window, now, mode) {
    const fades = { truncate: true, shrink: true, minW: 0 };
    const nodes = [
      ui.row({ w: "full", gap: 8, align: "center" }, [
        ui.text(nameOf(window), { ...LABEL, color: "text-base", noWrap: true }),
        ui.text(resetText(window.resetsAt, now), { ...FOOTNOTE, grow: 1, ...fades }),
        ui.text(shownText(window, mode), { ...FIGURE, noWrap: true, color: strong(window) }),
      ]),
      meter(window, Windows.shown(window, mode)),
    ];
    if (window.runsOutAt !== undefined) {
      const text = f.t("runs.out", { duration: duration(window.runsOutAt - now) });
      nodes.push(ui.text(text, { ...FOOTNOTE, color: "status-warning", wrap: true }));
    }
    return ui.col({ key: window.key, w: "full", gap: 6 }, nodes);
  }

  // A window in a single line: its short name, a bar, the percentage and the wait for its reset.
  function lineRow(window, now, mode) {
    return ui.row({ key: window.key, w: "full", gap: 8, align: "center", help: windowLine(window, now, mode) }, [
      ui.text(f.t("window." + window.key + ".short"), { ...LABEL, noWrap: true, w: 48 }),
      ui.col({ grow: 1, w: 0, shrink: true, minW: 0 }, [meter(window, Windows.shown(window, mode))]),
      ui.text(percentOf(window, mode) + "%", { ...FIGURE, weight: "semibold", noWrap: true, w: 36, color: strong(window) }),
      ui.text(duration(window.resetsAt - now), { ...FOOTNOTE, tabular: true, textAlign: "end", noWrap: true, w: 50 }),
    ]);
  }

  // A whole plan in one line: its name and what is left of the window that matters most.
  function planRow({ id, name, windows }, now, mode, note) {
    const worst = Windows.tightest(windows);
    const help = [...windows.map((window) => windowLine(window, now, mode)), ...(note === undefined ? [] : [note])].join("\n");
    const state = worst
      ? [ui.text(f.t("window." + worst.key + ".short"), { ...FOOTNOTE, noWrap: true }), ui.text(shownText(worst, mode), { ...FIGURE, noWrap: true, color: strong(worst) })]
      : [ui.text(note ?? f.t("loading"), { ...FOOTNOTE, truncate: true, shrink: true, minW: 0 })];
    return ui.row({ key: "plan-" + id, w: "full", gap: 8, align: "center", help }, [
      ui.text(f.t(name), { ...LABEL, color: "text-base", truncate: true, grow: 1, shrink: true, minW: 0 }),
      ...state,
    ]);
  }

  return { resetText, shownText, windowLine, windowRow, lineRow, planRow };
}

module.exports = { LABEL, percentOf, createQuotaRows };
