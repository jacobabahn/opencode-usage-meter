// Model list-price lookup (USD per million tokens): T3 Code / LiteLLM list rates for known models, then
// OpenCode's catalog, then normalized aliases and family fallbacks for CLI / bridge models (such as Antigravity)
// whose catalog entries carry no prices.

const { isTable, vals } = require("./lib");

const M = {};

const EFFORT_SUFFIX = /-(?:xhigh|high|medium|low|minimal)$/;
const ALIASES = { opus: "claude-opus-5-6", sonnet: "claude-sonnet-5-6", fable: "claude-fable-5-2", haiku: "claude-haiku-5-5" };

// [input, output, cache read, cache write] per million tokens. Claude cache writes use the 1-hour rate
// (input × 2), matching Claude Code transcripts and T3 Code's estimate.
const RATES = {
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
};

// Strips effort/thinking suffixes (`gemini-4-neon-high` -> `gemini-4-neon`) so variants share a model row and price.
M.normalizeModelId = function normalizeModelId(id) {
  if (typeof id !== "string") {
    return "";
  }
  const trimmed = id.trim();
  const slash = trimmed.lastIndexOf("/");
  const bare = slash >= 0 ? trimmed.slice(slash + 1) : trimmed;
  return bare.replace(EFFORT_SUFFIX, "");
};

// Extract the base-tier cost object from an OpenCode `/api/model` entry, or undefined if none is present.
M.extractCost = function extractCost(entry) {
  if (!entry || !isTable(entry.cost)) {
    return undefined;
  }
  let cost = undefined;
  for (const tier of vals(entry.cost)) {
    if (isTable(tier) && (tier.tier === undefined || tier.tier === null)) {
      cost = tier;
      break;
    }
  }
  cost = cost ?? (Array.isArray(entry.cost) ? entry.cost[0] : undefined);
  if (!isTable(cost)) {
    return undefined;
  }
  const cache = isTable(cost.cache) ? cost.cache : {};
  return { input: cost.input ?? 0, output: cost.output ?? 0, cacheRead: cache.read ?? 0, cacheWrite: cache.write ?? 0 };
};

function fromName(name) {
  if (typeof name !== "string") {
    return "";
  }
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/^(claude-(?:opus|sonnet|fable|haiku)-\d+)\.(\d+)$/, "$1-$2");
}

M.curatedPrice = function curatedPrice(id, name) {
  const norm = M.normalizeModelId(id).toLowerCase();
  const candidates = [norm, ALIASES[norm], fromName(name)].filter(Boolean);
  for (const key of candidates) {
    if (RATES[key]) {
      const [input, output, cacheRead, cacheWrite] = RATES[key];
      return { input, output, cacheRead, cacheWrite };
    }
  }
  return undefined;
};

// Fallback API list prices (USD per 1M tokens) for unpriced models not in the table above.
const FALLBACK_RULES = [
  [/^gemini-.*(?:flash|lite)/, { input: 0.75, output: 3.75, cacheRead: 0.075, cacheWrite: 0 }],
  [/^gemini-/, { input: 3.0, output: 15.0, cacheRead: 0.15, cacheWrite: 0 }],
  [/^claude-opus-(?:4-[01]|4$)/, { input: 15.0, output: 75.0, cacheRead: 1.5, cacheWrite: 30.0 }],
  [/^claude-opus-/, { input: 4.0, output: 20.0, cacheRead: 0.2, cacheWrite: 8.0 }],
  [/^claude-fable-/, { input: 8.0, output: 40.0, cacheRead: 0.2, cacheWrite: 16.0 }],
  [/^claude-sonnet-/, { input: 2.0, output: 10.0, cacheRead: 0.1, cacheWrite: 4.0 }],
  [/^claude-haiku-/, { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.2 }],
  [/^gpt-6\.3-astra(?:-fast)?$/, { input: 8.0, output: 40.0, cacheRead: 0.4, cacheWrite: 10.0 }],
  [/^(?:gpt-|codex-)/, { input: 2.0, output: 10.0, cacheRead: 0.2, cacheWrite: 2.5 }],
  [/^deepseek-v4\.1-flash(?:-fast)?$/, { input: 0.3, output: 1.2, cacheRead: 0.006, cacheWrite: 0 }],
];

M.fallbackPrice = function fallbackPrice(id) {
  const norm = M.normalizeModelId(id).toLowerCase();
  const key = ALIASES[norm] ?? norm;
  if (!key) {
    return undefined;
  }
  const curated = M.curatedPrice(key);
  if (curated) {
    return curated;
  }
  for (const [pattern, price] of FALLBACK_RULES) {
    if (pattern.test(key)) {
      return { ...price };
    }
  }
  return undefined;
};

// The model's list price per million tokens (its base tier), or undefined.
M.priceOf = function priceOf(models, providerID, id) {
  const list = vals(models);
  let exact = undefined;
  for (const m of list) {
    if (m.providerID === providerID && m.id === id) {
      exact = m;
      break;
    }
  }
  // 1. List rates matching T3 Code / LiteLLM for known models and Claude aliases (`opus`, `sonnet`, ...).
  const curated = M.curatedPrice(id, exact && exact.name);
  if (curated) {
    return curated;
  }
  // 2. Exact provider + model match with a non-empty cost. An empty `cost: []` falls through to
  // cross-provider and fallback pricing; an entry without `cost` at all stays unpriced unless a fallback exists.
  if (exact) {
    const c = M.extractCost(exact);
    if (c) {
      return c;
    }
    const emptyArray = Array.isArray(exact.cost) && exact.cost.length === 0;
    if (!emptyArray) {
      return M.fallbackPrice(id);
    }
  }
  // 3. Any provider with the exact model id and a non-empty cost (Console Go exports, oc-agy, claude-agent).
  for (const m of list) {
    if (m.id === id) {
      const c = M.extractCost(m);
      if (c) {
        return c;
      }
    }
  }
  // 4. Normalized model id (effort suffix stripped) against any priced catalog entry.
  const norm = M.normalizeModelId(id);
  if (norm && norm !== id) {
    for (const m of list) {
      if (m.id === norm || M.normalizeModelId(m.id) === norm) {
        const c = M.extractCost(m);
        if (c) {
          return c;
        }
      }
    }
  }
  // 5. Built-in fallback list price for unpriced CLI / bridge models.
  return M.fallbackPrice(id);
};

M.listBreakdown = function listBreakdown(tokens, price) {
  if (!price || !isTable(tokens)) {
    return { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
  }
  const cache = isTable(tokens.cache) ? tokens.cache : {};
  return {
    input: ((tokens.input ?? 0) * price.input) / 1_000_000,
    cacheRead: ((cache.read ?? 0) * price.cacheRead) / 1_000_000,
    cacheWrite: ((cache.write ?? 0) * price.cacheWrite) / 1_000_000,
    output: (((tokens.output ?? 0) + (tokens.reasoning ?? 0)) * price.output) / 1_000_000,
  };
};

M.listValue = function listValue(tokens, price) {
  const b = M.listBreakdown(tokens, price);
  return b.input + b.cacheRead + b.cacheWrite + b.output;
};

M.cacheSavings = function cacheSavings(tokens, price) {
  if (!price || !isTable(tokens)) {
    return 0;
  }
  const cache = isTable(tokens.cache) ? tokens.cache : {};
  return ((cache.read ?? 0) * Math.max(0, price.input - price.cacheRead)) / 1_000_000;
};

M.scaledBreakdown = function scaledBreakdown(usage, price) {
  const cost = usage.cost ?? 0;
  if (cost <= 0) {
    return { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
  }
  const b = M.listBreakdown(usage.tokens, price);
  const sum = b.input + b.cacheRead + b.cacheWrite + b.output;
  if (sum > 0) {
    const k = cost / sum;
    return { input: b.input * k, cacheRead: b.cacheRead * k, cacheWrite: b.cacheWrite * k, output: b.output * k };
  }
  return { input: cost, cacheRead: 0, cacheWrite: 0, output: 0 };
};

module.exports = M;
