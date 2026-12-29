// The quota block at the foot of the sidebar: what it says. sidebar.js draws it.

const { duration } = require("./format");
const { SLOW } = require("./golimits");
const { vendorSections, goSection } = require("./quotaplans");
const sidebarCard = require("./sidebar");
const Windows = require("./windows");

// The lines, always in this order: a plan keeps its place however little it has left.
const PLANS = [
  ["claude", "claude.name"],
  ["gpt", "gpt.name"],
  ["agy", "agy.name"],
  ["go", "sidebar.goShort"],
];

module.exports = function createQuotaSidebar(deps) {
  const { ui, f, display, bottomPrefs, gpt, agy, limits, system, clock, routedDir, openQuotas } = deps;
  const { claudeFor, gptFor, agyFor, providerNote, shownText, resetText } = deps;

  // Why a connected plan has no figures. A program that is not installed here is left to the tooltip: it may be so for good.
  function missing(error, loading) {
    if (error === "missing") return undefined;
    if (error !== undefined) return f.t(error === "signin" ? "sidebar.signin" : "sidebar.failed");
    return loading ? f.t("sidebar.loading") : undefined;
  }

  // A plan's line shows the limit closest to running out, of Antigravity's two quotas too.
  function planLines(sections, notes, now) {
    return PLANS.flatMap(([id, key]) => {
      const name = f.t(key);
      const window = Windows.tightest(sections.filter(({ kind }) => kind === id).flatMap(({ windows }) => windows));
      if (window === undefined) return notes[id] === undefined ? [] : [{ id, name, note: notes[id] }];
      const wait = window.resetsAt - now;
      const back = wait >= 60_000 ? f.t("sidebar.back", { duration: duration(wait) }) : f.t("resets.soon");
      return [{ id, name, window, label: f.t("window." + window.key + ".short"), back }];
    });
  }

  // Failures first, then every window in words.
  function tooltip({ vendors, plans, goError, heading, now, mode }) {
    const failures = ["gpt", "claude", "agy"].flatMap((kind) => {
      const [reading] = vendors[kind];
      const note = reading?.error ? providerNote(kind, reading, now) : undefined;
      return note === undefined ? [] : [`${f.t(kind + ".name")}: ${note}`];
    });
    const figures = plans.flatMap(({ name, windows }) =>
      windows.map((window) => {
        const label = `${f.t(name)} · ${f.t("window." + window.key)}`;
        return `${label}: ${shownText(window, mode)} · ${resetText(window.resetsAt, now)}`;
      }),
    );
    return [...failures, ...(goError ? [goError] : []), ...(plans.length > 0 ? [heading] : []), ...figures].join("\n");
  }

  function renderSidebarQuota(view, props) {
    for (const source of [limits.changed, clock, display, bottomPrefs, gpt.changed, agy.changed]) source.Version();
    if (bottomPrefs.Get().showQuota === false) return undefined; // Older stores lack the key, and show it.

    const dir = props.directory ?? routedDir();
    const { info, error, loading } = limits.want(dir, SLOW);
    const now = system.Now();
    const vendors = { claude: claudeFor(dir, now), gpt: gptFor(dir, now), agy: agyFor(dir, now) };
    const plans = [...vendorSections(vendors), goSection(Windows.readAll(info?.go, now))].filter(({ windows }) => windows.length > 0);
    const mode = display.Get().sidebar ?? "remaining";
    const heading = f.t(mode === "used" ? "sidebar.used" : "sidebar.remaining");
    const goError = error ? f.t(error === "signin" ? "go.error.signin" : "error.title") : undefined;

    const notes = { go: missing(error, false) };
    for (const [kind, [reading]] of Object.entries(vendors)) notes[kind] = reading && missing(reading.error, true);

    return sidebarCard(ui, {
      plans: planLines(plans, notes, now),
      message: f.t(loading ? "loading" : "sidebar.unavailable"),
      mode,
      label: f.t("plugin.title") + " · " + heading,
      help: tooltip({ vendors, plans, goError, heading, now, mode }),
      open: openQuotas,
    });
  }

  return { renderSidebarQuota };
};
