// Plan limits in the usage report: a banner for the one about to stop the user, a row per window with its pace, the
// Console's budgets, and a strip that sums the windows up under the other views. The side panel shows the rows too.

const ui = require("@opencode/ui");
const { duration } = require("./format");
const { vals, clamp } = require("./lib");
const Windows = require("./windows");
const { H2, BODY, WEAK, WEAKER, NUM, CARD } = require("./reportui");

const BAR = 6;
const EMPHASIS = { weight: "medium" };
const WRAP = { wrap: true };
const FILL_ROW = { grow: 1, shrink: true, minW: 0 };

const LIMITED = { title: "banner.limited", icon: "circle-ban-sign", color: "status-danger" };
const CLOSE = { title: "banner.close", icon: "warning", color: "status-warning" };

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

// `goName` is what the Go plan is called where other plans are shown beside it.
function createLimitsUi({ ctx, f, goName }) {
  const i18n = ctx.GetService("I18n");
  const resetsIn = (ms) => f.t("resets.in", { duration: duration(ms) });

  // `expected` puts a mark where an even pace would be by now.
  function bar(used, level, expected) {
    const progress = ui.progressBar({ w: "full", value: used, max: 100, tone: Windows.levelTone(level), height: BAR });
    const marked = expected > 0 && expected < 100;
    const mark = () =>
      ui.row({ pin: { left: 0, right: 0, top: 0 }, w: "full", h: BAR }, [
        ui.box({ h: BAR, grow: expected }),
        ui.box({ w: 2, h: BAR, fill: "text-strong", help: f.t("pace.marker", { percent: nearest(expected) }) }),
        ui.box({ h: BAR, grow: 100 - expected }),
      ]);
    return ui.box({ w: "full", h: BAR }, marked ? [progress, mark()] : [progress]);
  }

  function windowRow({ key, used, left, elapsed, limited, level, pace, resetsAt, runsOutAt }, now) {
    const wait = resetsAt - now;
    const date = i18n.Date(resetsAt, "monthDayTime");
    const nodes = [
      ends(ui.text(f.t("window." + key), BODY, EMPHASIS), ui.text(limited ? f.t("pace.limited") : f.t("left", { percent: nearest(left) }), NUM)),
      bar(used, level, limited ? undefined : elapsed),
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

  function bannerBody({ limited, used, resetsAt, runsOutAt }, now, name) {
    if (limited) {
      const own = name === undefined || name === goName;
      return f.t(own ? "banner.limited.body" : "banner.limited.other", { duration: duration(resetsAt - now) });
    }
    const [key, until] = runsOutAt === undefined ? ["banner.close.reset", resetsAt] : ["banner.close.body", runsOutAt];
    return f.t(key, { percent: nearest(used), duration: duration(until - now) });
  }

  // Undefined while no window is limited or close to it. `name` says whose limit it is.
  function bannerView(windows, now, name) {
    const worst = Windows.tightest(windows);
    if (!worst || !(worst.limited || worst.level >= 1)) return undefined;
    const { title, icon, color } = worst.limited ? LIMITED : CLOSE;
    const heading = f.t(title, { window: f.t("window." + worst.key + ".adj") });
    const box = { key: "gu-banner" + (name ?? ""), gap: 10, pad: 10, radius: 8, align: "start", fill: color + "-bg", border: color };
    return ui.row(box, [
      ui.icon(icon, { size: 16, color }),
      ui.col({ gap: 2, ...FILL_ROW }, [
        ui.text(name === undefined ? heading : `${name}: ${heading}`, { size: 12, weight: "semibold", color: "text-strong", wrap: true }),
        ui.text(bannerBody(worst, now, name), { size: 11.5, color: "text-weak", wrap: true }),
      ]),
    ]);
  }

  // A plan other than Go: `{ id, name, title, windows, note }`.
  function providerLimits({ id, name, title, windows, note }, now) {
    const banner = bannerView(windows, now, name);
    const rows = windows.map((window) => windowRow(window, now));
    if (note !== undefined) rows.push(ui.text(note, WEAK, WRAP));
    else if (rows.length === 0) rows.push(ui.shimmer(f.t(id + ".loading"), WEAK));
    return ui.col({ key: "gu-limits-" + id, gap: 12 }, [
      ui.text(title, H2),
      ...(banner ? [banner] : []),
      ui.col(CARD, { gap: 16 }, rows),
    ]);
  }

  function budgetRow(budget, index, now) {
    const { spent, limit, resetsAt } = budget;
    const used = limit > 0 ? clamp(((spent ?? 0) / limit) * 100) : 0;
    const amounts = { spent: f.money(spent ?? 0), limit: f.money(limit ?? 0) };
    return ui.col({ key: "gu-budget-" + (index + 1), gap: 6 }, [
      ui.row({ justify: "between", gap: 12 }, [
        ui.text(budgetName(budget), BODY, { truncate: true, ...FILL_ROW }),
        ui.text(f.t("budget.spent", amounts), NUM),
      ]),
      bar(used, budgetLevel(used)),
      ends(ui.box({}), ui.text(resetsIn((resetsAt ?? now) - now), WEAK)),
    ]);
  }

  // The Go plan. `plain` leaves out the cards, for the side panel.
  function limitsView(entry, now, plain) {
    const group = (rows, cardGap, plainGap) => (plain ? ui.col({ w: "full", gap: plainGap }, rows) : ui.col(CARD, { gap: cardGap }, rows));
    const { error, updatedAt, info } = entry;
    const windows = goWindows(entry, now);
    const banner = bannerView(windows, now);
    const nodes = banner ? [banner] : [];
    if (windows.length === 0) {
      nodes.push(ui.text(f.t(emptyReason(entry)), WEAK, WRAP));
    } else {
      nodes.push(group(windows.map((window) => windowRow(window, now)), 16, 18));
      if (error !== undefined && updatedAt !== undefined) {
        nodes.push(ui.text(f.t("limits.stale", { ago: duration(now - updatedAt) }), WEAK, WRAP));
      }
    }
    const budgets = vals(info?.budgets);
    if (budgets.length > 0) {
      nodes.push(ui.text(f.t("section.budgets"), H2));
      nodes.push(group(budgets.map((budget, index) => budgetRow(budget, index, now)), 14, 16));
    }
    return ui.col({ gap: 12 }, nodes);
  }

  function stripItem({ key, limited, used, level, resetsAt }, now) {
    const amount = limited ? f.t("pace.limited") : f.t("used", { percent: nearest(used) });
    return ui.col({ key, grow: 1, w: 0, minW: 150, gap: 7 }, [
      ends(ui.text(f.t("window." + key), WEAK), ui.text(amount, NUM, { ...EMPHASIS, color: Windows.levelColor(level, "text-strong") })),
      ui.progressBar({ w: "full", value: used, max: 100, tone: Windows.levelTone(level), height: 4 }),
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
  const banner = (entry, now, name) => bannerView(goWindows(entry, now), now, name);

  return { banner, bannerView, providerLimits, limitsView, strip };
}

module.exports = { createLimitsUi };
