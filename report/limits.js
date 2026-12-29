// Plan limits in the usage report: a row per window with its pace, the Console's budgets, and a strip that sums the
// windows up under the other views.

const ui = require("@opencode/ui");
const { duration } = require("../shared/format");
const { vals, clamp } = require("../shared/lib");
const Windows = require("../plans/windows");
const { H2, BODY, WEAK, WEAKER, NUM, CARD } = require("./ui");

const BAR = 6;
const EMPHASIS = { weight: "medium" };
const WRAP = { wrap: true };
const FILL_ROW = { grow: 1, shrink: true, minW: 0 };

const nearest = (percent) => Math.floor(percent + 0.5);
const goWindows = (entry, now) => Windows.readAll(entry.info?.go, now);

// A row of two texts at either end.
const ends = (left, right) => ui.row({ justify: "between" }, [left, right]);

const budgetLevel = (used) => [75, 90].filter((from) => used >= from).length;

// The vendors or models a budget is for.
function budgetName({ coverage, vendors, models }) {
  const names = coverage === "all" ? vals(vendors) : vals(models).map((model) => model.name ?? model.modelID ?? "");
  return names.join(", ") || "—";
}

// Why there are no windows to show.
function emptyReason({ error, info }) {
  if (error !== undefined) return error === "signin" ? "go.error.signin" : "error.title";
  return info === undefined ? "loading" : "none.body";
}

function createLimitsUi({ ctx, f, display }) {
  const i18n = ctx.GetService("I18n");
  const resetsIn = (ms) => f.t("resets.in", { duration: duration(ms) });

  const modeNow = () => Windows.modeOf(display.Get());

  function amountOf(window, mode) {
    if (window.limited) return f.t("pace.limited");
    return f.t(mode === "used" ? "used" : "left", { percent: nearest(Windows.shown(window, mode)) });
  }

  // `elapsed`, the percentage of the window gone by, puts a mark where an even pace would be by now.
  function bar(value, level, { elapsed, mode } = {}) {
    const expected = mode === "used" ? elapsed : 100 - elapsed;
    const progress = ui.progressBar({ w: "full", value, max: 100, tone: Windows.levelTone(level), height: BAR });
    const marked = expected > 0 && expected < 100;
    const mark = () =>
      ui.row({ pin: { left: 0, right: 0, top: 0 }, w: "full", h: BAR }, [
        ui.box({ h: BAR, grow: expected }),
        ui.box({ w: 2, h: BAR, fill: "text-strong", help: f.t("pace.marker", { percent: nearest(elapsed) }) }),
        ui.box({ h: BAR, grow: 100 - expected }),
      ]);
    return ui.box({ w: "full", h: BAR }, marked ? [progress, mark()] : [progress]);
  }

  function windowRow(window, now) {
    const { key, elapsed, limited, level, pace, resetsAt, runsOutAt } = window;
    const mode = modeNow();
    const wait = resetsAt - now;
    const date = i18n.Date(resetsAt, "monthDayTime");
    const nodes = [
      ends(
        ui.text(f.t("window." + key), BODY, EMPHASIS),
        ui.text(amountOf(window, mode), NUM, { color: Windows.levelColor(level, "text-strong") }),
      ),
      bar(Windows.shown(window, mode), level, limited ? undefined : { elapsed, mode }),
      ends(
        ui.text(f.t("pace." + pace), WEAK, { help: f.t("pace." + pace + ".hint") }),
        ui.text(wait < 60_000 ? f.t("resets.soon") : resetsIn(wait), WEAK, { help: f.t("resets.at", { date }) }),
      ),
    ];
    if (runsOutAt !== undefined) {
      nodes.push(ui.text(f.t("runs.out", { duration: duration(runsOutAt - now) }), WEAK, { color: "status-warning" }));
    }
    return ui.col({ key, gap: 6 }, nodes);
  }

  // A plan other than Go: `{ id, title, windows, note }`.
  function providerLimits({ id, title, windows, note }, now) {
    const rows = windows.map((window) => windowRow(window, now));
    if (note !== undefined) rows.push(ui.text(note, WEAK, WRAP));
    else if (rows.length === 0) rows.push(ui.shimmer(f.t(id + ".loading"), WEAK));
    return ui.col({ key: "gu-limits-" + id, gap: 12 }, [
      ui.text(title, H2),
      ui.col(CARD, { gap: 16 }, rows),
    ]);
  }

  function budgetRow(budget, index, now) {
    const { spent, limit, resetsAt } = budget;
    const used = limit > 0 ? clamp(((spent ?? 0) / limit) * 100) : 0;
    const showsUsed = modeNow() === "used";
    const amounts = {
      spent: f.money(spent ?? 0),
      left: f.money(Math.max(0, (limit ?? 0) - (spent ?? 0))),
      limit: f.money(limit ?? 0),
    };
    return ui.col({ key: "gu-budget-" + (index + 1), gap: 6 }, [
      ui.row({ justify: "between", gap: 12 }, [
        ui.text(budgetName(budget), BODY, { truncate: true, ...FILL_ROW }),
        ui.text(f.t(showsUsed ? "budget.spent" : "budget.left", amounts), NUM),
      ]),
      bar(showsUsed ? used : 100 - used, budgetLevel(used)),
      ends(ui.box({}), ui.text(resetsIn((resetsAt ?? now) - now), WEAK)),
    ]);
  }

  // The Go plan.
  function limitsView(entry, now) {
    const { error, updatedAt, info } = entry;
    const windows = goWindows(entry, now);
    const nodes = [];
    if (windows.length === 0) {
      nodes.push(ui.text(f.t(emptyReason(entry)), WEAK, WRAP));
    } else {
      nodes.push(ui.col(CARD, { gap: 16 }, windows.map((window) => windowRow(window, now))));
      if (error !== undefined && updatedAt !== undefined) {
        nodes.push(ui.text(f.t("limits.stale", { ago: duration(now - updatedAt) }), WEAK, WRAP));
      }
    }
    const budgets = vals(info?.budgets);
    if (budgets.length > 0) {
      nodes.push(ui.text(f.t("section.budgets"), H2));
      nodes.push(ui.col(CARD, budgets.map((budget, index) => budgetRow(budget, index, now))));
    }
    return ui.col({ gap: 12 }, nodes);
  }

  function stripItem(window, now) {
    const { key, level, resetsAt } = window;
    const mode = modeNow();
    return ui.col({ key, grow: 1, w: 0, minW: 150, gap: 7 }, [
      ends(ui.text(f.t("window." + key), WEAK), ui.text(amountOf(window, mode), NUM, { ...EMPHASIS, color: Windows.levelColor(level, "text-strong") })),
      ui.progressBar({ w: "full", value: Windows.shown(window, mode), max: 100, tone: Windows.levelTone(level), height: 4 }),
      ui.text(resetsIn(resetsAt - now), WEAKER),
    ]);
  }

  // The Go windows side by side; a press opens the limits view. Undefined without any.
  function strip(entry, now, onPress) {
    const windows = goWindows(entry, now);
    if (windows.length === 0) return undefined;
    return ui.row(
      { key: "gu-limits-strip", ...CARD, w: "full", gap: 20, wrap: true, hover: "surface-hover", role: "button", label: f.t("report.view.limits"), onPress },
      windows.map((window) => stripItem(window, now)),
    );
  }

  return { providerLimits, limitsView, strip };
}

module.exports = { createLimitsUi };
