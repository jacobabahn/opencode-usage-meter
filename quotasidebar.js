// The quota block at the foot of the sidebar: what it says. sidebar.js draws the card around it.

const Antigravity = require("./antigravity");
const { duration } = require("./format");
const { SLOW } = require("./golimits");
const { vendorSections, goSection } = require("./quotaplans");
const { LABEL } = require("./quotarows");
const sidebarCard = require("./sidebar");
const Windows = require("./windows");

module.exports = function createQuotaSidebar(deps) {
  const {
    ui, f, display, bottomPrefs, gpt, agy, limits, sessions, system, layout, clock, routedDir, openReport,
    claudeFor, gptFor, agyFor, providerNote, shownText, resetText, barCells,
  } = deps;

  // When the window that matters most resets.
  function nextReset(windows, now) {
    const { key, resetsAt } = Windows.tightest(windows);
    const window = f.t("window." + key + ".short");
    const wait = resetsAt - now;
    return wait > 0 ? f.t("sidebar.windowResets", { window, duration: duration(wait) }) : f.t("sidebar.windowResetsSoon", { window });
  }

  // A plan's name and next reset, then a bar for each window.
  function planRows({ id, name, windows }, index, now, mode) {
    const head = ui.row({ key: `${id}-head`, gap: 8, justify: "between", align: "center", mt: index > 0 ? 8 : 0 }, [
      ui.text(f.t(name), { size: 12, weight: "semibold", color: "text-base", noWrap: true }),
      ui.text(nextReset(windows, now), { size: 11, color: "text-weaker", truncate: true, shrink: true, minW: 0, textAlign: "end" }),
    ]);
    const bars = windows.map((window) => ui.row({ key: `${id}-${window.key}`, gap: 8, align: "center" }, barCells(window, mode)));
    return [head, ...bars];
  }

  // The compact card has one cell per plan, so Antigravity's shows the tighter of its quotas.
  function compactCells({ claude, gpt: chatgpt, agy: antigravity }, go) {
    return [
      ["claude", "claude.name", claude[1]],
      ["gpt", "gpt.name", chatgpt[1]],
      ["agy", "agy.name", Antigravity.tightestGroup(antigravity[1])],
      ["go", go.name, go.windows],
    ]
      .filter(([, , windows]) => windows.length > 0)
      .map(([id, name, windows]) => [id, f.t(name), windows]);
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
    const prefs = bottomPrefs.Get();
    if (prefs.showQuota === false) return undefined; // Older stores lack the key, and show it.

    const dir = props.directory ?? routedDir();
    const { info, error, loading } = limits.want(dir, SLOW);
    const now = system.Now();
    const vendors = { claude: claudeFor(dir, now), gpt: gptFor(dir, now), agy: agyFor(dir, now) };
    const go = goSection(Windows.readAll(info?.go, now));
    const plans = [...vendorSections(vendors), go].filter(({ windows }) => windows.length > 0);
    const empty = plans.length === 0;
    const compact = prefs.compact === true && !empty;
    const mode = display.Get().sidebar ?? "remaining";
    const heading = f.t(mode === "used" ? "sidebar.used" : "sidebar.remaining");

    // Only a missing key is worth telling apart: the user can do something about it.
    const keyless = error === "signin" ? f.t("go.error.signin") : undefined;
    const goError = error ? keyless ?? f.t("error.title") : undefined;

    const rows = compact ? [] : plans.flatMap((plan, index) => planRows(plan, index, now, mode));
    if (empty || (error && go.windows.length === 0)) {
      rows.push(ui.text(loading ? f.t("loading") : keyless ?? f.t("sidebar.unavailable"), LABEL));
    }
    const [claudeReading, claudeWindows] = vendors.claude;
    if (claudeReading?.error === "signin" && claudeWindows.length === 0) {
      rows.push(ui.text(f.t("sidebar.claudeLogin"), { size: 11, color: "text-weak" }));
    }

    return sidebarCard(ui, {
      compact,
      mode,
      heading,
      rows,
      providers: compactCells(vendors, go),
      goName: f.t("sidebar.goShort"),
      label: f.t("plugin.title"),
      help: tooltip({ vendors, plans, goError, heading, now, mode }),
      toggleLabel: f.t(compact ? "sidebar.expand" : "sidebar.collapse"),
      toggle: () => bottomPrefs.Set({ ...bottomPrefs.Get(), compact: !compact }),
      // The panel belongs to a session, and is of no use without limits.
      open: () => (empty || !sessions.Routed() ? openReport() : layout.TogglePanel("usage")),
    });
  }

  return { renderSidebarQuota };
};
