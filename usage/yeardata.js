// A year of activity for the usage report's graph: steps per day, from the server and the Console.

const consoleLib = require("./console");
const { HOUR, DAY, isTable, vals, clamp, utcDate } = require("../shared/lib");
const Loader = require("../shared/loader");

const STATS = "/api/experimental/session/stats";
const RETRY = 10_000;
const YEAR_AGE = 300_000;

const WEEKS = 52;
const LEVELS = 4;
const LABEL_GAP = 3; // columns a month's name needs
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// The graph counts in whole UTC days since 1970. Its first day was a Thursday; Sunday is 0.
const weekday = (day) => ((day % 7) + 11) % 7;
const dayMs = (date) => Date.parse(date + "T00:00:00Z");

// Steps per date. A date listed twice counts as it was listed last.
const stepsByDate = (activity) =>
  new Map(activity.filter((day) => typeof day.date === "string").map((day) => [day.date, day.steps ?? 0]));

// Requests per day in a Console export, over all its people and models.
function requestsByDate(csv) {
  const counts = new Map();
  for (const { day, requests } of consoleLib.parse(csv)) {
    if (day !== "") counts.set(day, (counts.get(day) ?? 0) + requests);
  }
  return counts;
}

module.exports = function createYearData({ server, system, i18n, con, changed, isDisposed }) {
  const year = Loader.resource({ ttl: YEAR_AGE, retry: RETRY, isDisposed, now: () => system.Now(), onChange: () => changed.Fire() });
  let yearConnection = con.version(); // the Console connection the year was read with

  const today = () => Math.floor(system.Now() / DAY);

  // The Sunday the graph starts on. Its last column is the current week.
  function firstDay() {
    const day = today();
    return day - weekday(day) - (WEEKS - 1) * 7;
  }

  // `{ activity, merged }`. The Console knows every device but only 90 days, this computer's server the whole year but
  // only itself. What both saw is in both counts, so a day takes the larger one, not their sum.
  async function readYear() {
    const query = `?from=${firstDay() * DAY}&to=${Math.floor(system.Now())}&tools=none&timezone=UTC`;
    const { ok, json } = await Loader.request(server, "GET", STATS + query);
    if (!ok || !isTable(json?.data)) return undefined;
    const activity = vals(json.data.activity);
    if (!con.connected()) return { activity, merged: false };

    const exported = await con.export("90d");
    if (exported.ok && typeof exported.csv === "string") {
      const steps = stepsByDate(activity);
      requestsByDate(exported.csv).forEach((count, date) => steps.set(date, Math.max(steps.get(date) ?? 0, count)));
      return { activity: [...steps].map(([date, count]) => ({ date, steps: count })), merged: true };
    }
    // Without an export this time, the last merged year is still the better one.
    return con.connected() && year.value?.merged ? year.value : { activity, merged: false };
  }

  function yearWant() {
    const connection = con.version();
    if (connection !== yearConnection) {
      yearConnection = connection;
      year.reset();
    }
    year.want(readYear);
  }

  // The month's name as the user's language writes it in "Nov 3" or "3 nov". Asked for noon, so that no time zone
  // makes it the day before or after.
  function monthName(date) {
    const words = /[A-Za-z]+/.exec(String(i18n.Date(dayMs(date) + 12 * HOUR, "monthDay")));
    return words ? words[0] : MONTHS[Number(date.slice(5, 7)) - 1];
  }

  // Names the first column, and every other one that a month's first Sunday starts, where the name before leaves room.
  function nameMonths(weeks) {
    let last = { index: -LABEL_GAP, name: "" };
    weeks.forEach((week, index) => {
      const [{ date }] = week.days;
      const starts = index === 0 || Number(date.slice(8)) <= 7;
      if (!starts || index - last.index < LABEL_GAP) return;
      const name = monthName(date);
      if (name === last.name) return;
      week.month = name;
      last = { index, name };
    });
  }

  // The graph's columns, `{ month?, days: [{ date, steps, level }] }`, each from Sunday to Saturday. The current week
  // is whole too: its days to come are empty. The busiest day sets the scale of the levels.
  function heatWeeks(activity) {
    const steps = stepsByDate(activity);
    const start = firstDay();
    const days = Array.from({ length: WEEKS * 7 }, (_, index) => {
      const date = utcDate((start + index) * DAY);
      return { date, steps: steps.get(date) ?? 0 };
    });
    const peak = days.reduce((most, day) => Math.max(most, day.steps), 1);
    const cells = days.map((day) => ({
      ...day,
      level: day.steps === 0 ? 0 : clamp(Math.ceil((day.steps / peak) * LEVELS), 1, LEVELS),
    }));
    const weeks = Array.from({ length: WEEKS }, (_, index) => ({ days: cells.slice(index * 7, index * 7 + 7) }));
    nameMonths(weeks);
    return weeks;
  }

  return { year, yearWant, firstDay, heatWeeks, dayMs, connected: () => con.connected() };
};
