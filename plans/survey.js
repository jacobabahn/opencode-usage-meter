// The plans a workspace folder has limits for: Go, and those read through a vendor's own program.
//
// Views show a plan as sections, `{ kind, id, name, title, reading, windows }`, with `name` and `title` as message
// keys. Every plan is one section but Antigravity, which has one for each of its two quotas.

const Antigravity = require("./antigravity");
const Claude = require("./claude");
const { duration } = require("../shared/format");
const { SLOW } = require("./go");
const GPT = require("./gpt");
const { currentWindows } = require("./store");
const Windows = require("./windows");

const STALE = 900_000; // a reading older than this says its age

// In the order the header tries them while no model is known.
const KINDS = ["go", "claude", "gpt", "agy"];

const SERVES = {
  go: (provider) => provider === "opencode-go",
  claude: (provider) => provider === Claude.PROVIDER,
  gpt: GPT.isProvider,
  agy: (provider) => provider === Antigravity.PROVIDER,
};

// The plan behind a provider of OpenCode's, if it is one of these.
const kindOf = (provider) => KINDS.find((kind) => SERVES[kind](provider));

const section = (kind, id, keys, reading, windows) => ({ kind, id, name: `${keys}.name`, title: `${keys}.title`, reading, windows });

// The quotas that have windows. With neither, one section stands for the plan and carries its error.
function agySections(reading, { gemini, thirdParty }) {
  const quotas = [
    section("agy", "agy-gemini", "agy.gemini", reading, gemini),
    section("agy", "agy-3p", "agy.3p", reading, thirdParty),
  ].filter(({ windows }) => windows.length > 0);
  return quotas.length > 0 ? quotas : [section("agy", "agy", "agy", reading, [])];
}

const vendorSections = ({ claude, gpt, agy }) => [
  section("claude", "claude", "claude", ...claude),
  section("gpt", "gpt", "gpt", ...gpt),
  ...agySections(...agy),
];

const goSection = (windows) => ({ kind: "go", id: "go", name: "sidebar.title", title: "chip.title", windows });

function createQuotaPlans({ f, display, limits, claude, gpt, agy, system, clock }) {
  // All of these are for renders: they subscribe to what they read.
  function follow(store, dir, windowsOf) {
    const reading = store.want(dir);
    store.changed.Version();
    return [reading, windowsOf(reading?.meters)];
  }

  const claudeFor = (dir, now) => follow(claude, dir, (meters) => currentWindows(meters, now));
  const gptFor = (dir, now) => follow(gpt, dir, (meters) => currentWindows(meters, now));
  const agyFor = (dir, now) => follow(agy, dir, (meters) => Antigravity.windows(meters, now));

  const vendorsFor = (dir, now) => ({ claude: claudeFor(dir, now), gpt: gptFor(dir, now), agy: agyFor(dir, now) });

  function survey(dir) {
    const { info, error } = limits.want(dir, SLOW);
    for (const signal of [limits.changed, clock, display]) signal.Version();
    const now = system.Now();
    const vendors = vendorsFor(dir, now);
    const go = goSection(Windows.readAll(info?.go, now));
    return { now, error, agyGroups: vendors.agy[1], sections: [go, ...vendorSections(vendors)] };
  }

  // Why a plan's figures are missing or old. Undefined while they are current, and while a passing failure has not
  // yet made them old.
  function providerNote(kind, { updatedAt, error }, now) {
    const old = updatedAt !== undefined && now - updatedAt >= STALE;
    const passing = error === "network" && updatedAt !== undefined && !old;
    const parts = [
      ...(error !== undefined && !passing ? [f.t(kind + ".error." + error)] : []),
      ...(old ? [f.t("updated", { ago: duration(now - updatedAt) })] : []),
    ];
    return parts.length > 0 ? parts.join(" ") : undefined;
  }

  // The vendors' plans as the report's limits show them.
  function reportProviders(dir, now) {
    return vendorSections(vendorsFor(dir, now))
      .filter(({ reading }) => reading)
      .map(({ kind, id, name, title, reading, windows }) => ({
        id,
        name: f.t(name),
        title: f.t(title),
        windows,
        note: providerNote(kind, reading, now),
      }));
  }

  return { claudeFor, gptFor, agyFor, survey, providerNote, reportProviders };
}

module.exports = { KINDS, kindOf, vendorSections, goSection, createQuotaPlans };
