// The usage export of the OpenCode Console: its CSV as rows, and the rows as the report's numbers.
// Format: https://opencode.ai/docs/console/api/usage-export/

const { DAY, toNumberText, utcDate } = require("../shared/lib");

const MICRO_CENTS = 100_000_000; // in a dollar

// Not `trim()`, which takes more than ASCII white space.
const trimAscii = (text) => String(text).replace(/^[ \t\n\r\f\v]+|[ \t\n\r\f\v]+$/g, "");

// The fields of a CSV line. Cut at the quotes, every second piece is quoted text, where a comma is only a comma. An
// empty piece between two quoted ones is a doubled quote, which stands for a quote.
function fieldsOf(line) {
  const fields = [""];
  line.split('"').forEach((piece, index, pieces) => {
    const quoted = index % 2 === 1;
    const doubled = !quoted && piece === "" && index > 0 && index < pieces.length - 1;
    const [end, ...more] = quoted || doubled ? [doubled ? '"' : piece] : piece.split(",");
    fields[fields.length - 1] += end;
    fields.push(...more);
  });
  return fields;
}

/**
 * @typedef {{ day: string, userId: string, provider: string, model: string, requests: number, input: number,
 *   output: number, cacheRead: number, cacheWrite: number, cost: number }} Row
 * What one person did with one model on one UTC day.
 */

// Columns are found by name, so the Console may add or move some.
function parse(csv) {
  const [header, ...lines] = String(csv).split(/[\r\n]+/).filter((line) => /\S/.test(line)).map(fieldsOf);
  const columns = new Map((header ?? []).map((name, index) => [trimAscii(name), index]));
  return lines.map((fields) => {
    const text = (name) => fields[columns.get(name)] ?? "";
    const number = (name) => toNumberText(text(name)) ?? 0;
    return {
      day: text("day"),
      userId: text("user_id"),
      provider: text("provider") || "opencode",
      model: text("model"),
      requests: number("requests"),
      input: number("input_tokens"),
      output: number("output_tokens"),
      cacheRead: number("cache_read_tokens"),
      cacheWrite: number("cache_write_5m_tokens") + number("cache_write_1h_tokens"),
      // The exact amount where there is one; the dollars are rounded.
      cost: columns.has("cost_micro_cents") ? number("cost_micro_cents") / MICRO_CENTS : number("cost_usd"),
    };
  });
}

// The last `count` UTC days, today's included and last. The export counts by these, whatever the user's time zone.
function utcDays(count, now) {
  const today = Math.floor(now / DAY) * DAY;
  return Array.from({ length: Math.max(0, count) }, (_, index) => {
    const from = today - (count - 1 - index) * DAY;
    return { name: utcDate(from), from };
  });
}

// Rows summed per model, in the shape of the server's own statistics.
function tally() {
  const stats = { steps: 0, models: [] };
  const usages = new Map();
  function usageFor({ provider, model }) {
    const key = JSON.stringify([provider, model]);
    if (!usages.has(key)) {
      const tokens = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };
      const usage = { model: { id: model, providerID: provider }, steps: 0, tokens, cost: 0 };
      usages.set(key, usage);
      stats.models.push(usage);
    }
    return usages.get(key);
  }
  function add(row) {
    const usage = usageFor(row);
    const { tokens } = usage;
    stats.steps += row.requests;
    usage.steps += row.requests;
    usage.cost += row.cost;
    tokens.input += row.input;
    tokens.output += row.output;
    tokens.cache.read += row.cacheRead;
    tokens.cache.write += row.cacheWrite;
  }
  return { stats, add };
}

// The rows of the last `count` days as a report: one tally per day and one of them all. The export knows no sessions,
// so `sessions` is the number of people.
function toStats(rows, count, now) {
  const days = utcDays(count, now).map((day) => ({ ...day, ...tally(), active: false }));
  const byName = new Map(days.map((day) => [day.name, day]));
  const whole = tally();
  const people = new Set();
  for (const row of rows) {
    const day = byName.get(row.day);
    if (!day) continue;
    day.add(row);
    whole.add(row);
    if (row.requests > 0) day.active = true;
    if (row.userId !== "") people.add(row.userId);
  }
  return {
    whole: {
      ...whole.stats,
      activeDays: days.filter((day) => day.active).length,
      streak: days.reduce((run, day) => (day.active ? run + 1 : 0), 0),
      sessions: people.size,
    },
    perDay: days.map((day) => day.stats),
    starts: days.map((day) => day.from),
  };
}

module.exports = { trimAscii, parse, utcDays, toStats };
