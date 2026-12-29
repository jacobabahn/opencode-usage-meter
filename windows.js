// Quota windows. Every plan reports meters, `{ percent, limited, resetsAt }` by window name; this turns them into the
// readings the interface shows, with how fast the quota is going and how urgent that is.

const { HOUR, DAY, isTable, toNumber, clamp } = require("./lib");

// Shortest first, the order they are drawn in.
const NAMES = ["rolling", "weekly", "monthly"];

// Urgency, from calm to critical.
const CALM = 0;
const WARN = 1;
const CRITICAL = 2;

// The same day of the month before, or that month's last day when it is shorter. Counted in whole UTC days.
function monthBefore(ms) {
  const today = Math.floor(ms / DAY);
  const date = new Date(today * DAY).getUTCDate();
  const lastOfPrevious = today - date;
  const length = new Date(lastOfPrevious * DAY).getUTCDate();
  return ms - (today - (lastOfPrevious - length + Math.min(date, length))) * DAY;
}

const OPENED = {
  rolling: (resetsAt) => resetsAt - 5 * HOUR,
  weekly: (resetsAt) => resetsAt - 7 * DAY,
  monthly: monthBefore,
};

// When the quota is gone at the average rate so far, if that comes before the reset. A rate taken from a barely
// opened or barely used window says nothing yet.
function exhaustion(used, elapsed, opened, resetsAt, now) {
  if (used < 20 || used >= 100 || elapsed < 10) return undefined;
  const at = now + ((100 - used) * Math.max(1, now - opened)) / used;
  return at < resetsAt ? at : undefined;
}

// Usage against the time gone by, with ten points of slack either way.
function paceOf(used, elapsed) {
  if (used < 1) return "idle";
  if (used - elapsed > 10) return "ahead";
  return elapsed - used > 10 ? "under" : "even";
}

function urgency(used, limited, runsOutAt) {
  if (limited || used >= 90) return CRITICAL;
  return used >= 75 || (used >= 50 && runsOutAt !== undefined) ? WARN : CALM;
}

function read(key, meter, now) {
  const limited = meter.limited === true;
  const used = clamp(toNumber(meter.percent) ?? 0);
  const resetsAt = toNumber(meter.resetsAt) ?? now;
  const opened = OPENED[key](resetsAt);
  const elapsed = clamp(((now - opened) / Math.max(1, resetsAt - opened)) * 100);
  const runsOutAt = limited ? undefined : exhaustion(used, elapsed, opened, resetsAt, now);
  return {
    key,
    used,
    left: 100 - used,
    elapsed,
    limited,
    resetsAt,
    runsOutAt,
    pace: limited ? "limited" : paceOf(used, elapsed),
    level: urgency(used, limited, runsOutAt),
  };
}

// The windows a plan reports, in drawing order.
function readAll(meters, now) {
  if (!isTable(meters)) return [];
  return NAMES.filter((key) => isTable(meters[key])).map((key) => read(key, meters[key], now));
}

// Sorts what stops the user first to the front.
function byUrgency(a, b) {
  return (
    Number(b.limited) - Number(a.limited) ||
    b.level - a.level ||
    b.used - a.used ||
    Math.sign((a.runsOutAt ?? Number.MAX_VALUE) - (b.runsOutAt ?? Number.MAX_VALUE))
  );
}

const tightest = (list) => [...list].sort(byUrgency)[0];

// The session header has room for two: the tighter of the short windows, then the month. A plan with only a month
// leads with it.
function headerPair(list) {
  const month = list.find((window) => window.key === "monthly");
  const lead = tightest(list.filter((window) => window !== month));
  return lead ? [lead, month] : [month, undefined];
}

// The user's choice of "used" or "remaining", for every number and bar. It is stored as `chip`, from when the header
// chip and the sidebar each had their own.
const modeOf = (prefs) => (prefs.chip === "used" ? "used" : "remaining");

// The percentage to print in that mode.
function shown(window, mode) {
  const used = window.limited ? 100 : clamp(window.used);
  return mode === "used" ? used : 100 - used;
}

// Theme colour for text and icons, and tone for `ui.progressBar`.
const levelColor = (level, calm = "icon-base") => [calm, "status-warning", "status-danger"][level];
const levelTone = (level) => ["neutral", "warning", "danger"][level];

module.exports = { read, readAll, tightest, headerPair, modeOf, shown, levelColor, levelTone };