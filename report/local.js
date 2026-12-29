// This computer's part of the usage report: OpenCode's statistics for a whole range and for each of its time slots.

const Calendar = require("../usage/calendar");
const { utcDays } = require("../usage/console");
const { DAY, isTable } = require("../shared/lib");
const Loader = require("../shared/loader");

const URL = "/api/experimental/session/stats";
const READERS = 6; // requests on their way at a time
const SETTLED = 600_000; // a slot that ended this long ago gets no more usage, so its answer is kept
const RETRIES = [5, 20, 60]; // seconds before slots that failed are tried again; then only Refresh does

const LENGTH = { week: 7, month: 30, quarter: 90 };

// Local days, or hours for the range "day". Beside the Console, whose days are UTC, whole UTC days instead.
function slotsOf(range, utc, now) {
  if (!utc) return Calendar.buckets(range, now);
  return utcDays(LENGTH[range], now).map(({ from }) => ({ from, to: Math.min(now, from + DAY) }));
}

// Names a report by its range and the day (or hour) it starts or ends on, so a new day gives a new one. Computed on
// every redraw, so it asks for a single slot.
function keyOf(range, utc, now) {
  return utc ? `utc:${range}:${Math.floor(now / DAY)}` : `${range}:${Calendar.buckets(range, now, 1)[0].from}`;
}

function createStatsReader(server) {
  const settled = new Map();

  async function ask(from, to) {
    const answer = await Loader.request(server, "GET", `${URL}?from=${Math.floor(from)}&to=${Math.floor(to)}&tools=none`);
    const stats = answer.ok ? answer.json?.data : undefined;
    return isTable(stats) ? stats : undefined;
  }

  async function slot({ from, to }, now) {
    const key = from + ":" + to;
    if (settled.has(key)) return settled.get(key);
    const stats = await ask(from, to);
    if (stats && to < now - SETTLED) settled.set(key, stats);
    return stats;
  }

  return { ask, slot, forget: () => settled.clear() };
}

// `onStart(run)` hears the number of each load as it begins.
function createLocalReports({ ctx, changed, onStart }) {
  const system = ctx.GetService("System");
  const reader = createStatsReader(ctx.GetService("Server"));
  const self = { loading: false, failed: false };
  let current; // the last report read: `{ key, range, utc, report }`
  let wantedKey = ""; // of the choices last drawn
  let triedKey = ""; // of the last load that ended, well or not
  let run = 0;
  let disposed = false;

  async function load({ key, range, utc }) {
    run += 1;
    const mine = run;
    const stale = () => disposed || mine !== run;
    self.failed = false;
    onStart(mine);
    changed.Fire();

    const now = system.Now();
    const slots = slotsOf(range, utc, now);
    const starts = slots.map(({ from }) => from);
    const answers = slots.map(() => undefined);
    const unread = () => [...answers.keys()].filter((index) => !answers[index]);

    async function readUnread() {
      const queue = unread();
      async function next() {
        while (queue.length > 0 && !stale()) {
          const index = queue.shift();
          answers[index] = await reader.slot(slots[index], now);
        }
      }
      await Promise.all(Array.from({ length: READERS }, next));
    }

    const [whole] = await Promise.all([reader.ask(starts[0], now), readUnread()]);
    if (stale()) return;

    // The chart and the combined report are kept per report object, so newer figures need a new one.
    function publish() {
      current = { key, range, utc, report: { whole, perDay: [...answers], starts, range, count: slots.length } };
    }
    self.loading = false;
    self.failed = whole === undefined;
    triedKey = key;
    if (whole) publish();
    changed.Fire();
    if (!whole) return;

    // The report is on screen without the slots that failed while those are tried again.
    for (const seconds of RETRIES) {
      const lost = unread().length;
      if (lost === 0) return;
      await task.wait(seconds);
      await readUnread();
      if (stale()) return;
      if (unread().length < lost) {
        publish();
        changed.Fire();
      }
    }
  }

  // For renders: starts a load when the report for these choices has not been tried. Never waits.
  self.want = function want(range, utc) {
    const key = keyOf(range, utc, system.Now());
    wantedKey = key;
    if (self.loading || key === triedKey) return;
    self.loading = true;
    task.defer(() => load({ key, range, utc }));
  };

  // The report for these choices, if it is the one that was read. They may have changed since the last draw.
  self.report = function report(range, utc) {
    const fits = current && current.key === wantedKey && current.range === range && current.utc === utc;
    return fits ? current.report : undefined;
  };

  // Has the next draw read everything again.
  self.forget = function forget() {
    reader.forget();
    triedKey = "";
  };

  ctx.Disposing.Connect(() => {
    disposed = true;
  });
  return self;
}

module.exports = { createLocalReports };
