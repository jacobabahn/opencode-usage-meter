// What usage is worth. The Console says what was charged; everything else is valued at the API's list price.
//
// A valuation answers for one usage: `value` in dollars, its `breakdown` by token type, the `savings` from the prompt
// cache, whether it is `priced` at all and whether it was `free`.

const Pricing = require("./pricing");

function charged(priceOf) {
  const cost = (usage) => usage.cost ?? 0;
  return {
    value: cost,
    breakdown: (usage) => Pricing.scaledBreakdown(usage, priceOf(usage)),
    savings: (usage) => Pricing.cacheSavings(usage.tokens, priceOf(usage)),
    priced: () => true,
    free: (usage) => cost(usage) === 0,
  };
}

function listed(priceOf) {
  return {
    value: (usage) => Pricing.listValue(usage.tokens, priceOf(usage)),
    breakdown: (usage) => Pricing.listBreakdown(usage.tokens, priceOf(usage)),
    savings: (usage) => Pricing.cacheSavings(usage.tokens, priceOf(usage)),
    priced: (usage) => priceOf(usage) !== undefined,
    free: (usage) => {
      const price = priceOf(usage);
      return price !== undefined && price.input === 0 && price.output === 0;
    },
  };
}

// `source` is the report's: "console", "local", or "all" for one that mixes both and marks each usage. `lookup` finds
// a price by provider and model id.
function valuation(source, lookup) {
  const priceOf = ({ model }) => lookup(model.providerID, model.id);
  if (source === "console") return charged(priceOf);
  if (source !== "all") return listed(priceOf);
  const actual = charged(priceOf);
  const estimate = listed(priceOf);
  const by = (question) => (usage) => (usage.listed ? estimate : actual)[question](usage);
  return { value: by("value"), breakdown: by("breakdown"), savings: by("savings"), priced: by("priced"), free: by("free") };
}

module.exports = { valuation };