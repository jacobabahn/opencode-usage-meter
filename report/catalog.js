// Names and list prices for one draw of the report, from the server's lists of models and providers.

const { OPENCODE, CLAUDE, GPT, ANTIGRAVITY } = require("../usage/families");
const Pricing = require("../usage/pricing");

// The series the report names itself.
const OWN_NAMES = new Map([
  ["other", "report.other"],
  [OPENCODE, "provider.opencode"],
  [CLAUDE, "claude.name"],
  [GPT, "gpt.name"],
  [ANTIGRAVITY, "agy.name"],
]);

function createCatalog(f, models, providers) {
  const prices = new Map();

  // Every slot of a report asks for the same few prices, so each is looked up once, found or not.
  function priceOf(providerID, id) {
    const key = JSON.stringify([providerID, id]);
    if (!prices.has(key)) prices.set(key, Pricing.priceOf(models, providerID, id));
    return prices.get(key);
  }

  function modelName(providerID, id) {
    return models.find((model) => model.id === id && model.providerID === providerID)?.name ?? id;
  }

  function providerName(id) {
    if (OWN_NAMES.has(id)) return f.t(OWN_NAMES.get(id));
    return providers.find((provider) => provider.id === id)?.name ?? id;
  }

  return { priceOf, modelName, providerName };
}

module.exports = { createCatalog };
