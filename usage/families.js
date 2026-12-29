// Which provider the reports count a model under. A subscription is one provider, whichever id it ran through, and
// so are OpenCode's Zen and Go.

const OPENCODE = "opencode";
const CLAUDE = "claude";
const GPT = "gpt";
const ANTIGRAVITY = "antigravity";

const MEMBERS = {
  [OPENCODE]: ["opencode-go"],
  [CLAUDE]: ["claude-agent", "claude-sub", "anthropic"],
  [GPT]: ["openai", "openai-codex"],
  [ANTIGRAVITY]: ["oc-agy"],
};

const family = new Map();
for (const [name, ids] of Object.entries(MEMBERS)) {
  for (const id of ids) family.set(id, name);
}

// Providers without a family stand for themselves. Antigravity adds a provider per account, "oc-agy-<name>".
function familyOf(providerID) {
  if (String(providerID).startsWith("oc-agy-")) return ANTIGRAVITY;
  return family.get(providerID) ?? providerID;
}

// The subscriptions a chart always names, however small.
const isPlan = (name) => name === CLAUDE || name === GPT || name === ANTIGRAVITY;

module.exports = { OPENCODE, CLAUDE, GPT, ANTIGRAVITY, familyOf, isPlan };