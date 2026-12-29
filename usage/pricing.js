// Dollars per million tokens for the models Usage Meter knows. Rates come from published API price lists, in four
// columns: input, output, prompt-cache read and prompt-cache write. A model missing from the catalog still gets a
// sensible estimate from its family.

const { isTable, vals } = require("../shared/lib");

const EFFORT = /-(?:xhigh|high|medium|low|minimal)$/;
const ALIAS = { opus: "claude-opus-5-6", sonnet: "claude-sonnet-5-6", fable: "claude-fable-5-2", haiku: "claude-haiku-5-5" };

// Family names as shown by Claude Code map onto the current release of that family.
const price = (input, output, read, write) => ({ input, output, cacheRead: read, cacheWrite: write });

const LISTED = new Map(
  Object.entries({
    "claude-opus-5-6": [4, 20, 0.2, 8],
    "claude-opus-5-5": [4, 20, 0.2, 8],
    "claude-opus-5": [5, 25, 0.5, 10],
    "claude-opus-4-8": [5, 25, 0.5, 10],
    "claude-opus-4-7": [5, 25, 0.5, 10],
    "claude-opus-4-6": [5, 25, 0.5, 10],
    "claude-opus-4-5": [5, 25, 0.5, 10],
    "claude-opus-4-1": [15, 75, 1.5, 30],
    "claude-opus-4": [15, 75, 1.5, 30],
    "claude-fable-5-2": [8, 40, 0.2, 16],
    "claude-fable-5-1": [10, 50, 0.25, 20],
    "claude-fable-5": [10, 50, 1, 20],
    "claude-sonnet-5-6": [2, 10, 0.1, 4],
    "claude-sonnet-5-5": [2, 10, 0.1, 4],
    "claude-sonnet-5": [2, 10, 0.2, 4],
    "claude-sonnet-4-6": [3, 15, 0.3, 6],
    "claude-haiku-5-5": [0.1, 0.5, 0.01, 0.2],
    "claude-haiku-4-5-20251001": [1, 5, 0.1, 2],
    "claude-haiku-4-5": [1, 5, 0.1, 2],
    "gpt-6.3-astra": [8, 40, 0.4, 10],
    "gpt-6.3-astra-fast": [8, 40, 0.4, 10],
    "gpt-6.2-astra": [8, 40, 0.4, 10],
    "gpt-6.2-sol": [2, 10, 0.1, 2.5],
    "gpt-6.1-terra": [1, 5, 0.05, 1.25],
    "gpt-6.1-sol": [2, 10, 0.1, 2.5],
    "gpt-6-sol": [2, 10, 0.2, 2.5],
    "gpt-6-astra": [10, 50, 1, 12.5],
    "gpt-6-luna": [0.1, 0.5, 0.01, 0.125],
    "gpt-5.6-luna": [0.2, 1.2, 0.02, 0.25],
    "deepseek-v4.1-flash": [0.3, 1.2, 0.006, 0],
    "deepseek-v4.1-flash-fast": [0.6, 2.4, 0.012, 0],
    "deepseek-v4-pro": [1.32, 3.96, 0.044, 0],
    "gemini-4-neon": [3, 15, 0.15, 0],
    "gemini-4-carbon": [4, 20, 0.2, 0],
    "gemini-4-hydrogen": [1.5, 7.5, 0.075, 0],
    "gemini-helium": [1.5, 7.5, 0.075, 0],
    "gemini-4-argon": [4, 20, 0.2, 0],
    "gemini-3.8-flash": [0.75, 3.75, 0.075, 0],
  }),
);

// Prices for families when the exact entry is missing. Order matters: narrower patterns first.
const FAMILIES = [
  [/^gemini-.*(?:flash|lite)/, [0.75, 3.75, 0.075, 0]],
  [/^gemini-/, [3, 15, 0.15, 0]],
  [/^claude-opus-(?:4-[01]|4$)/, [15, 75, 1.5, 30]],
  [/^claude-opus-/, [4, 20, 0.2, 8]],
  [/^claude-fable-/, [8, 40, 0.2, 16]],
  [/^claude-sonnet-/, [2, 10, 0.1, 4]],
  [/^claude-haiku-/, [0.1, 0.5, 0.01, 0.2]],
  [/^gpt-6\.3-astra(?:-fast)?$/, [8, 40, 0.4, 10]],
  [/^(?:gpt-|codex-)/, [2, 10, 0.2, 2.5]],
  [/^deepseek-v4\.1-flash(?:-fast)?$/, [0.3, 1.2, 0.006, 0]],
];

const emptyBreakdown = () => ({ input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });

function normalizeModelId(id) {
  if (typeof id !== "string") return "";
  const text = id.trim();
  const afterSlash = text.slice(text.lastIndexOf("/") + 1);
  return afterSlash.replace(EFFORT, "");
}

// A readable model name to its catalogue spelling: lowercase, dashes for spaces, dots inside a family version replaced.
function catalogKey(name) {
  if (typeof name !== "string") return "";
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/^(claude-(?:opus|sonnet|fable|haiku)-\d+)\.(\d+)$/, "$1-$2");
}

// The base tier of an OpenCode model's cost, whatever shape its `cost` list has.
function extractCost(entry) {
  const raw = entry?.cost;
  if (!isTable(raw)) return undefined;
  const tiers = vals(raw);
  const base = tiers.find((tier) => isTable(tier) && (tier.tier === undefined || tier.tier === null)) ?? tiers[0];
  if (!isTable(base)) return undefined;
  const cached = isTable(base.cache) ? base.cache : {};
  return price(base.input ?? 0, base.output ?? 0, cached.read ?? 0, cached.write ?? 0);
}

function curatedPrice(id, name) {
  const normalized = normalizeModelId(id).toLowerCase();
  const keys = [normalized, ALIAS[normalized], catalogKey(name)].filter(Boolean);
  for (const key of keys) {
    if (LISTED.has(key)) {
      const [input, output, read, write] = LISTED.get(key);
      return price(input, output, read, write);
    }
  }
  return undefined;
}

function fallbackPrice(id) {
  let key = normalizeModelId(id).toLowerCase();
  key = ALIAS[key] ?? key;
  if (!key) return undefined;
  const known = curatedPrice(key);
  if (known) return known;
  const family = FAMILIES.find(([pattern]) => pattern.test(key));
  return family === undefined ? undefined : price(...family[1]);
}

// Listed price for a model, trying known tables first and the catalog's own figures after.
function priceOf(models, providerID, id) {
  const catalog = vals(models);
  const matched = catalog.find((entry) => entry.providerID === providerID && entry.id === id);
  const curated = curatedPrice(id, matched?.name);
  if (curated) return curated;

  if (matched) {
    const cost = extractCost(matched);
    if (cost) return cost;
    // A missing `cost` array means the catalog doesn't price it; an explicit empty array asks for cross-provider rates.
    if (!(Array.isArray(matched.cost) && matched.cost.length === 0)) return fallbackPrice(id);
  }

  const crossProvider = catalog.find((entry) => entry.id === id && extractCost(entry) !== undefined);
  if (crossProvider) return extractCost(crossProvider);

  const normalized = normalizeModelId(id);
  if (normalized && normalized !== id) {
    const alias = catalog.find((entry) => (entry.id === normalized || normalizeModelId(entry.id) === normalized) && extractCost(entry) !== undefined);
    if (alias) return extractCost(alias);
  }
  return fallbackPrice(id);
}

// Split a token count's list value across input, cache read, cache write and output. Reasoning bills as output.
function listBreakdown(tokens, rate) {
  if (!rate || !isTable(tokens)) return emptyBreakdown();
  const cached = isTable(tokens.cache) ? tokens.cache : {};
  const perMillion = (count, unit) => ((count ?? 0) * unit) / 1_000_000;
  return {
    input: perMillion(tokens.input, rate.input),
    cacheRead: perMillion(cached.read, rate.cacheRead),
    cacheWrite: perMillion(cached.write, rate.cacheWrite),
    output: perMillion((tokens.output ?? 0) + (tokens.reasoning ?? 0), rate.output),
  };
}

function listValue(tokens, rate) {
  const split = listBreakdown(tokens, rate);
  return split.input + split.cacheRead + split.cacheWrite + split.output;
}

function cacheSavings(tokens, rate) {
  if (!rate || !isTable(tokens)) return 0;
  const cached = tokens.cache?.read ?? 0;
  return (cached * Math.max(0, rate.input - rate.cacheRead)) / 1_000_000;
}

// A charged amount has to be broken down by kind, even when that charge doesn't match today's list prices: scale the
// list-price split so it adds up to the charge, or put the whole amount under input when no prices are known.
function scaledBreakdown(usage, rate) {
  const total = usage.cost ?? 0;
  if (total <= 0) return emptyBreakdown();
  const split = listBreakdown(usage.tokens, rate);
  const listed = split.input + split.cacheRead + split.cacheWrite + split.output;
  if (listed > 0) {
    const factor = total / listed;
    return {
      input: split.input * factor,
      cacheRead: split.cacheRead * factor,
      cacheWrite: split.cacheWrite * factor,
      output: split.output * factor,
    };
  }
  return { ...emptyBreakdown(), input: total };
}

module.exports = { normalizeModelId, extractCost, curatedPrice, fallbackPrice, priceOf, listBreakdown, listValue, cacheSavings, scaledBreakdown };