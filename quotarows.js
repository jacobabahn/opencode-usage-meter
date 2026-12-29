// Quota windows as text and as rows, for the header chip, the popover, the panel and the sidebar.

const { duration } = require("./format");
const Windows = require("./windows");

const LABEL = Object.freeze({ size: 12, color: "text-weak" });
const FIGURE = Object.freeze({ size: 12, color: "text-strong", tabular: true, textAlign: "end" });
const FOOTNOTE = Object.freeze({ size: 11, color: "text-weaker" });

// The window's share in whole percent.
const percentOf = (window, mode) => Math.floor(Windows.shown(window, mode) + 0.5);

function createQuotaRows(ui, f) {
  const nameOf = (window) => f.t("window." + window.key);
  const paceText = (window) => f.t("pace." + window.pace);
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

  // The cells of a single-line row: short name, bar, percentage.
  function barCells(window, mode) {
    const stub = window.level >= 1 ? 3 : 0; // keeps the colour in sight with nothing left
    return [
      ui.text(f.t("window." + window.key + ".short"), { ...LABEL, noWrap: true, w: 46 }),
      ui.col({ grow: 1, shrink: true, minW: 0 }, [meter(window, Math.max(Windows.shown(window, mode), stub))]),
      ui.text(`${percentOf(window, mode)}%`, { ...FIGURE, weight: "semibold", w: 34, noWrap: true, color: strong(window) }),
    ];
  }

  // What a single line leaves out is in its tooltip.
  function denseRow(window, now, mode) {
    const summary = [`${nameOf(window)}: ${shownText(window, mode)}`, paceText(window), resetText(window.resetsAt, now)].join(" · ");
    const wait = ui.text(duration(window.resetsAt - now), { ...FOOTNOTE, tabular: true, textAlign: "end", w: 50, noWrap: true });
    return ui.row({ key: window.key, w: "full", gap: 8, align: "center", label: summary, help: summary }, [...barCells(window, mode), wait]);
  }

  function roomyRow(window, now, mode) {
    const ends = (left, right) => ui.row({ justify: "between", gap: 16 }, [left, right]);
    return ui.col({ key: window.key, gap: 4 }, [
      ends(ui.text(nameOf(window), LABEL, { color: "text-base" }), ui.text(shownText(window, mode), FIGURE, { color: strong(window) })),
      meter(window, Windows.shown(window, mode)),
      ends(ui.text(paceText(window), FOOTNOTE), ui.text(resetText(window.resetsAt, now), FOOTNOTE)),
    ]);
  }

  // A plan's windows under each other, then `extra` nodes.
  function windowList(windows, now, mode, dense, extra = []) {
    const row = dense ? denseRow : roomyRow;
    return ui.col({ w: "full", gap: dense ? 4 : 10 }, [...windows.map((window) => row(window, now, mode)), ...extra]);
  }

  return { resetText, shownText, windowLine, barCells, windowList };
}

module.exports = { LABEL, percentOf, createQuotaRows };
