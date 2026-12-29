// The usage report's arithmetic. A usage is what one model did in one time slot: `{ model, steps, cost, tokens }`. A
// report is `{ starts, perDay, whole }`: the slots, the usages in each, and all of them summed.

const { isTable, vals } = require("../shared/lib");
const { OPENCODE, ANTIGRAVITY, familyOf, isPlan } = require("./families");

const noTokens = () => ({ input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } });

function addTokens(sum, tokens) {
  for (const kind of ["input", "output", "reasoning"]) sum[kind] += tokens[kind] ?? 0;
  for (const way of ["read", "write"]) sum.cache[way] += tokens.cache[way] ?? 0;
}

const usagesOf = (slot) => vals(isTable(slot) ? slot.models : undefined);

// The entry of a map, made on first use.
function entry(map, key, make) {
  if (!map.has(key)) map.set(key, make());
  return map.get(key);
}

const bump = (map, key, amount) => map.set(key, (map.get(key) ?? 0) + amount);
const byAmount = (map) => [...map.entries()].sort((a, b) => b[1] - a[1]);

// A slot nobody could read, unlike one that was read and is empty.
const missing = (slot) => !isTable(slot) || slot.missing === true;

// All the tokens a provider handled, cached ones included.
function processed(tokens) {
  if (!isTable(tokens)) return 0;
  const { read, write } = isTable(tokens.cache) ? tokens.cache : {};
  return [tokens.input, tokens.output, tokens.reasoning, read, write].reduce((sum, n) => sum + (n ?? 0), 0);
}

/**
 * Several sources as one report over the same UTC days:
 * - `charged`, the Console's report: OpenCode's own usage on every device, at its actual cost;
 * - `local`, this computer's report from OpenCode;
 * - `codex`, `agy` and `claude`, usages per day from those programs' session files.
 * Usage that two sources know of counts once, from the first here that has it: the Console's over this computer's, and
 * a program's own files over what OpenCode saw of it. All but the Console's is marked `listed`, for its list price.
 */
function combine(starts, { charged, local, codex, agy, claude }) {
  const slotAt = (report, from) => (report ? report.perDay[report.starts.indexOf(from)] : undefined);

  function knownElsewhere({ model: { providerID } }) {
    const name = familyOf(providerID);
    return (charged && name === OPENCODE) || (agy && name === ANTIGRAVITY) || (claude && providerID === "claude-agent");
  }

  const perDay = starts.map((from, day) => {
    const mine = slotAt(local, from);
    const actual = usagesOf(slotAt(charged, from)).map((usage) => ({ ...usage, listed: false }));
    const estimated = [
      ...usagesOf(mine).filter((usage) => !knownElsewhere(usage)),
      ...[codex, agy, claude].flatMap((days) => vals(days ? days[day] : undefined)),
    ].map((usage) => ({ ...usage, listed: true }));
    const models = [...actual, ...estimated];
    return {
      steps: models.reduce((sum, usage) => sum + (usage.steps ?? 0), 0),
      models,
      missing: local !== undefined && missing(mine),
    };
  });
  return { whole: summarize(perDay), perDay, starts, count: starts.length };
}

// Every slot of a combined report as one, with how many days had activity and how many up to the last in a row.
function summarize(perDay) {
  const sums = new Map();
  const whole = { steps: 0, sessions: 0, activeDays: 0, streak: 0, models: [], tools: { mode: "none" } };
  for (const { steps, models } of perDay) {
    whole.steps += steps;
    whole.activeDays += steps > 0 ? 1 : 0;
    whole.streak = steps > 0 ? whole.streak + 1 : 0;
    for (const { model, listed, steps: count, cost, tokens } of models) {
      const key = JSON.stringify([listed, model.providerID, model.id, model.variant ?? ""]);
      const sum = entry(sums, key, () => ({ model, listed, steps: 0, cost: 0, tokens: noTokens() }));
      sum.steps += count ?? 0;
      sum.cost += cost ?? 0;
      addTokens(sum.tokens, tokens);
    }
  }
  whole.models = [...sums.values()];
  return whole;
}

const measure = (usage, metric, value) => (metric === "tokens" ? processed(usage.tokens) : value.value(usage));

/**
 * What the chart draws: `{ key, values, total }` per provider, largest first. Past `most` of them the small ones
 * become a single "other", but never a subscription, and never one alone: naming it takes no more room.
 */
function providerSeries(slots, count, metric, value, most = 3) {
  const lines = new Map();
  slots.slice(0, count).forEach((slot, index) => {
    for (const usage of usagesOf(slot)) {
      const line = entry(lines, familyOf(usage.model.providerID), () => new Array(count).fill(0));
      line[index] += measure(usage, metric, value);
    }
  });
  const total = (values) => values.reduce((sum, n) => sum + n, 0);
  const all = [...lines.entries()].map(([key, values]) => ({ key, values, total: total(values) })).sort((a, b) => b.total - a.total);
  if (all.length <= most + 1) return all;

  const named = (series, rank) => rank < most || isPlan(series.key);
  const rest = all.filter((series, rank) => !named(series, rank));
  const values = Array.from({ length: count }, (_, index) => total(rest.map((series) => series.values[index])));
  const other = { key: "other", values, total: total(values) };
  return [...all.filter(named), ...(other.total > 0 ? [other] : [])];
}

// One row per model, over all the providers and variants it ran through.
function modelRows(stats, value) {
  const models = new Map();
  for (const usage of usagesOf(stats)) entry(models, usage.model.id, () => []).push(usage);

  return [...models.entries()].map(([id, usages]) => {
    const tokens = noTokens();
    const providers = new Map();
    const names = new Map();
    const variants = new Map();
    for (const { model, steps, tokens: used } of usages) {
      addTokens(tokens, used);
      bump(providers, model.providerID, processed(used));
      bump(names, familyOf(model.providerID), processed(used));
      bump(variants, model.variant ?? "default", steps ?? 0);
    }
    return {
      id,
      providerID: byAmount(providers)[0][0] ?? "",
      providerIDs: byAmount(names).map(([name]) => name),
      variants: variants.size > 1 ? byAmount(variants).map(([name, steps]) => ({ name, steps })) : [],
      tokens,
      value: usages.reduce((sum, usage) => sum + value.value(usage), 0),
      priced: usages.some(value.priced),
      free: usages.every(value.free),
    };
  });
}

// The report's headline figures. `listed` is the part of `value` that is an estimate, `unpriced` the tokens without a price.
function totals(stats, value) {
  const usages = usagesOf(stats);
  const add = (amount) => usages.reduce((sum, usage) => sum + amount(usage), 0);
  const tokens = noTokens();
  const costByType = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
  for (const usage of usages) {
    addTokens(tokens, usage.tokens);
    const costs = value.breakdown(usage);
    for (const type of Object.keys(costByType)) costByType[type] += costs[type];
  }
  return {
    processed: processed(tokens),
    uncachedInput: tokens.input,
    cachedInput: tokens.cache.read,
    cacheWrite: tokens.cache.write,
    output: tokens.output,
    reasoning: tokens.reasoning,
    value: add(value.value),
    listed: add((usage) => (usage.listed ? value.value(usage) : 0)),
    savings: add(value.savings),
    unpriced: add((usage) => (value.priced(usage) ? 0 : processed(usage.tokens))),
    costByType,
  };
}

// The share of input that came from the prompt cache, in percent. Undefined for models that report no cache use.
function cacheHitRate(cached = 0, uncached = 0, written = 0) {
  if (!(cached > 0 || written > 0)) return undefined;
  const input = cached + uncached + written;
  return input > 0 ? (100 * cached) / input : undefined;
}

module.exports = { missing, processed, combine, measure, providerSeries, modelRows, totals, cacheHitRate };