// Days as the user lives them. Psychoscript's Date only knows UTC, so the local offset is the host's to say.

const { HOUR, DAY } = require("../shared/lib");

const DAYS = { week: 7, month: 30 };
const LONGEST = 90;

let offsetAt = () => 0;

// `ask(ms)` returns the seconds local time is ahead of UTC at `ms`. A host that cannot say leaves it at UTC.
function setUtcOffset(ask) {
  if (typeof ask !== "function") return;
  offsetAt = (ms) => {
    try {
      const seconds = Number(ask(ms));
      return Number.isFinite(seconds) ? seconds * 1000 : 0;
    } catch {
      return 0; // No answer reads as UTC.
    }
  };
}

function localMidnight(ms) {
  const second = ms - (((ms % 1000) + 1000) % 1000);
  const offset = offsetAt(second);
  const wall = Math.floor((second + offset) / DAY) * DAY; // midnight on the wall clock, as if it were UTC
  // The clocks may have changed since midnight, so its own offset is the one that counts.
  return wall - offsetAt(wall - offset);
}

// Midnight `days` away from the local midnight `from`. Aims at noon: a day that is an hour short or long still holds it.
const midnightFrom = (from, days) => localMidnight(from + days * DAY + 12 * HOUR);

// The time slots of a report, oldest first and the last still open: 24 hours for "day", local days for the others.
// `limit` stops after that many, for callers that only need to know where the report begins.
function buckets(range, now, limit = Infinity) {
  const hourly = range === "day";
  const count = hourly ? 24 : (DAYS[range] ?? LONGEST);
  const hour = now - (now % HOUR);
  const today = hourly ? 0 : localMidnight(now);
  const start = hourly ? (back) => hour - back * HOUR : (back) => midnightFrom(today, -back);
  const list = [];
  for (let back = count - 1; back >= 0 && list.length < limit; back--) {
    const from = start(back);
    list.push({ from, to: Math.min(now, hourly ? from + HOUR : midnightFrom(from, 1)) });
  }
  return list;
}

module.exports = { setUtcOffset, localMidnight, buckets };