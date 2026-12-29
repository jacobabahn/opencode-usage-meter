// Small value helpers shared by every module. Host answers are untrusted JSON, so these accept anything.

const HOUR = 60 * 60 * 1000;
const DAY = HOUR * 24;

// Objects and arrays alike; everything a property can safely be read from.
const isTable = (value) => value !== null && typeof value === "object";

// Lists arrive either as arrays or keyed by id. Anything else is an empty list.
function vals(list) {
  if (!isTable(list)) return [];
  return Array.isArray(list) ? list : Object.values(list);
}

// A number written as text; blank or malformed text is undefined.
function toNumberText(text) {
  const parsed = typeof text === "string" && /\S/.test(text) ? Number(text) : NaN;
  return Number.isNaN(parsed) ? undefined : parsed;
}

// As above, and numbers count too.
function toNumber(value) {
  if (typeof value !== "number") return toNumberText(value);
  return Number.isNaN(value) ? undefined : value;
}

function clear(record) {
  Object.keys(record).forEach((key) => delete record[key]);
}

// Bounds default to a percentage's.
function clamp(value, low = 0, high = 100) {
  if (value < low) return low;
  return value > high ? high : value;
}

// The UTC calendar day `ms` falls on, as YYYY-MM-DD.
function utcDate(ms) {
  const [day] = new Date(Math.floor(ms / DAY) * DAY).toISOString().split("T");
  return day;
}

// Settings saved by an earlier version lack newer switches, which start on: only a stored `false` is off.
const switchedOn = (settings, name) => !isTable(settings) || settings[name] !== false;

module.exports = { HOUR, DAY, isTable, vals, toNumber, toNumberText, clear, clamp, utcDate, switchedOn };