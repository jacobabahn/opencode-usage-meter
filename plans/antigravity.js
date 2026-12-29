// Antigravity plan limits, where OpenCode has its provider (`oc-agy`). The plan has two quotas, one for Gemini models
// and one for the Claude and GPT models it also offers, each with its own windows. `agy usage --json` reports both
// without running a model.

const { isTable, vals, clamp } = require("../shared/lib");
const { createPlanStore, currentWindows } = require("./store");
const { findOnWindows, askVendor, jsonLines, meter, isMissing, hasAny } = require("./vendorcli");
const { tightest } = require("./windows");

const PROVIDER = "oc-agy";
const WINDOWS = { "5h": "rolling", weekly: "weekly", monthly: "monthly" };

const SCRIPT = [...findOnWindows("agy"), "$null | & $program usage --json", "exit $LASTEXITCODE"].join("; ");

const hasProvider = (providers) =>
  vals(providers?.data).some((provider) => isTable(provider) && provider.id === PROVIDER && provider.enabled !== false);

// The quota a bucket counts against, by its id or else by the title of the group it is in.
function quotaOf(bucket, title) {
  const id = String(bucket.id ?? "").toLowerCase();
  if (/^gemini(-|$)/.test(id)) return "gemini";
  if (/^3p(-|$)/.test(id)) return "thirdParty";
  const name = String(title ?? "").toLowerCase();
  if (name.includes("gemini")) return "gemini";
  return /claude|gpt|3p/.test(name) ? "thirdParty" : undefined;
}

// The answer, which may be printed over several lines or come after status messages.
function answerIn(text) {
  try {
    return JSON.parse(text);
  } catch {
    return jsonLines(text).pop(); // Status messages before the answer.
  }
}

function parse(text) {
  if (isMissing(text)) return { error: "missing" };
  const answer = answerIn(String(text));
  if (!isTable(answer)) return { error: "network" };
  if (answer.status && String(answer.status).toUpperCase() !== "SUCCESS") {
    const reason = String(answer.error ?? answer.response ?? "");
    return { error: /sign.?in|auth|login/i.test(reason) ? "signin" : "network" };
  }
  const meters = {};
  for (const group of vals(answer.command?.data?.groups).filter(isTable)) {
    for (const bucket of vals(group.buckets).filter(isTable)) {
      const quota = quotaOf(bucket, group.name);
      const name = WINDOWS[bucket.window];
      if (!quota || !name || typeof bucket.remaining_fraction !== "number") continue;
      const used = clamp((1 - bucket.remaining_fraction) * 100);
      meters[quota] = { ...meters[quota], [name]: meter(used, Date.parse(bucket.reset_time)) };
    }
  }
  return hasAny(meters) ? { meters } : { error: "signin" };
}

// The windows of both quotas at `now`.
const windows = (meters, now) => ({
  gemini: currentWindows(meters?.gemini, now),
  thirdParty: currentWindows(meters?.thirdParty, now),
});

// The quota a model draws on, where its name tells.
function groupForModel(model) {
  if (typeof model !== "string") return undefined;
  if (/claude|opus|sonnet|haiku|gpt|\bo[134]\b|codex/i.test(model)) return "thirdParty";
  return /gemini|orchestrator/i.test(model) ? "gemini" : undefined;
}

// For places with room for one quota: the one that stops the user first.
function tightestGroup(groups) {
  const lists = [groups?.gemini, groups?.thirdParty].filter((list) => list?.length > 0);
  const first = tightest(lists.map(tightest));
  return lists.find((list) => list.includes(first)) ?? [];
}

// The quota behind the selected model, or the tightest when that is unknown.
function windowsForModel(groups, model) {
  const own = groups?.[groupForModel(model)];
  return own?.length > 0 ? own : tightestGroup(groups);
}

function createAntigravity(ctx) {
  return createPlanStore(ctx, {
    locate: async (get) => (hasProvider(await get("/api/provider")) ? { key: "agy" } : undefined),
    read: () => askVendor(ctx, "agy", { script: SCRIPT, shell: require("./unix").agy, parse }),
  });
}

module.exports = { PROVIDER, SCRIPT, hasProvider, parse, windows, groupForModel, tightestGroup, windowsForModel, new: createAntigravity };