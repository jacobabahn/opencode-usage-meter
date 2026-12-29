// The quota block at the foot of the sidebar, which quota/block.js draws, and the card a press opens above it.

const { duration } = require("../shared/format");
const { isTable } = require("../shared/lib");
const { SLOW } = require("../plans/go");
const { kindOf, vendorSections, goSection } = require("../plans/survey");
const sidebarCard = require("./block");
const Windows = require("../plans/windows");

// The columns, always in this order: a plan keeps its place however little it has left.
const PLANS = [
  ["claude", "claude.name"],
  ["gpt", "gpt.name"],
  ["agy", "sidebar.agyShort"],
  ["go", "sidebar.goShort"],
];

const KEY = "gu-sidebar-quota";
const WIDTH = 226; // the block's in a sidebar that was never resized, for a press by keyboard before any by pointer
const CARD = Object.freeze({ fill: "surface-1", border: "border-weak", radius: 8, shadow: "floating", minH: 0, shrink: true });
const NAME = Object.freeze({ size: 12, weight: "semibold", truncate: true });
const NOTE = Object.freeze({ size: 11, color: "text-weak", wrap: true });

module.exports = function createQuotaSidebar(deps) {
  const { ui, f, display, bottomPrefs, gpt, agy, limits, sessions, system, clock, routedDir, openQuotas, popover } = deps;
  const { claudeFor, gptFor, agyFor, providerNote, shownText, resetText, lineRow, modelInUse, quotaContent } = deps;

  // Why a connected plan has no figures. A program that is not installed here is left to the tooltip: it may be so for good.
  function missing(error, loading) {
    if (error === "missing") return undefined;
    if (error !== undefined) return f.t(error === "signin" ? "sidebar.signin" : "sidebar.failed");
    return loading ? f.t("sidebar.loading") : undefined;
  }

  // A plan's column shows the limit closest to running out, of Antigravity's two quotas too.
  function planColumns(sections, notes, now) {
    return PLANS.flatMap(([id, key]) => {
      const name = f.t(key);
      const window = Windows.tightest(sections.filter(({ kind }) => kind === id).flatMap(({ windows }) => windows));
      if (window === undefined) return notes[id] === undefined ? [] : [{ id, name, note: notes[id] }];
      return [{ id, name, window, wait: duration(window.resetsAt - now) }];
    });
  }

  // What the block has no room for: why a plan failed, which of its limits are low, and which is the next to reset.
  // The card has the rest.
  function tooltip({ vendors, plans, goError, now, mode }) {
    const failures = ["gpt", "claude", "agy"].flatMap((kind) => {
      const [reading] = vendors[kind];
      const note = reading?.error ? providerNote(kind, reading, now) : undefined;
      return note === undefined ? [] : [`${f.t(kind + ".name")}: ${note}`];
    });
    const limitsOf = ({ name, windows }) =>
      windows.map((window) => ({ window, limit: `${f.t(name)} · ${f.t("window." + window.key + ".short")}` }));
    const all = plans.flatMap(limitsOf);
    const low = all.filter(({ window }) => window.level >= 1);
    const lines = low.map(({ window, limit }) => `${limit}: ${shownText(window, mode)} · ${resetText(window.resetsAt, now)}`);

    // A reset changes nothing for a limit that was not touched.
    const [next] = all
      .filter(({ window }) => window.used >= 1 && window.resetsAt > now)
      .sort((a, b) => a.window.resetsAt - b.window.resetsAt);
    if (next && !low.includes(next)) {
      lines.push(f.t("sidebar.nextReset", { limit: next.limit, duration: duration(next.window.resetsAt - now) }));
    }
    return [...failures, ...(goError ? [goError] : []), ...lines].join("\n");
  }

  const planInUse = () => kindOf(modelInUse(sessions.Routed()?.id)?.providerId);

  // No service tells an element's size, but a press says where it is on the block, in points and as a share of the
  // width. It comes before the press itself runs. Close to the left edge the two are too small to divide.
  let blockWidth = WIDTH;
  function measure({ phase, x, fx }) {
    if (phase === "down" && x >= 1 && fx > 0) blockWidth = Math.round(x / fx);
  }

  // For renders: what both the block and its card are drawn from.
  function survey(dir) {
    for (const source of [limits.changed, clock, display, bottomPrefs, gpt.changed, agy.changed]) source.Version();
    const { info, error, loading } = limits.want(dir, SLOW);
    const now = system.Now();
    const vendors = { claude: claudeFor(dir, now), gpt: gptFor(dir, now), agy: agyFor(dir, now) };
    const sections = [...vendorSections(vendors), goSection(Windows.readAll(info?.go, now))];
    const mode = Windows.modeOf(display.Get());
    const goError = error ? f.t(error === "signin" ? "go.error.signin" : "error.title") : undefined;
    return { error, loading, now, vendors, sections, mode, goError };
  }

  // Every window of every plan, a line each, and in full why a plan has none.
  function renderSidebarCard(_view, { data }) {
    const { directory, width = WIDTH } = isTable(data) ? data : {};
    const { now, sections, mode, goError } = survey(directory ?? routedDir());
    const current = planInUse();
    const groups = sections.flatMap(({ kind, id, name, reading, windows }) => {
      const loading = reading && windows.length === 0 ? f.t(kind + ".loading") : undefined;
      const note = kind === "go" ? goError : (reading && providerNote(kind, reading, now)) ?? loading;
      if (windows.length === 0 && note === undefined) return [];
      const lines = windows.map((window) => lineRow(window, now, mode));
      return [ui.col({ key: "card-" + id, w: "full", gap: 5 }, [ui.text(f.t(name), NAME, { color: kind === current ? "text-strong" : "text-weak" }), ...lines, ...(note === undefined ? [] : [ui.text(note, NOTE)])])];
    });
    return ui.col({ ...CARD, w: width }, [quotaContent(groups, 8)]);
  }

  function renderSidebarQuota(view, props) {
    bottomPrefs.Version();
    if (bottomPrefs.Get().showQuota === false) return undefined; // Older stores lack the key, and show it.

    const directory = props.directory ?? routedDir();
    const { error, loading, now, vendors, sections, mode, goError } = survey(directory);
    const plans = sections.filter(({ windows }) => windows.length > 0);
    const heading = f.t(mode === "used" ? "sidebar.used" : "sidebar.remaining");

    const notes = { go: missing(error, false) };
    for (const [kind, [reading]] of Object.entries(vendors)) notes[kind] = reading && missing(reading.error, true);

    const columns = planColumns(plans, notes, now);
    // Without a plan there is nothing to say here. A connected one whose program is not installed still gets the block.
    const connected = Object.values(vendors).some(([reading]) => reading !== undefined);
    if (columns.length === 0 && !connected && !loading) return undefined;

    const openCard = () => {
      // As wide as the block and centred on it, so that it grows straight up out of it.
      const data = { directory, width: blockWidth };
      popover.Toggle({ id: "sidebar-quota", anchorKey: KEY, triggerKey: KEY, side: "top", align: "center", gap: 6, data });
    };
    const block = sidebarCard(ui, {
      key: KEY,
      plans: columns,
      current: planInUse(),
      message: f.t(loading ? "loading" : "sidebar.unavailable"),
      mode,
      label: f.t("plugin.title") + " · " + heading,
      help: tooltip({ vendors, plans, goError, now, mode }) || undefined,
      open: columns.length > 0 ? openCard : openQuotas,
      measure,
    });
    // The host gives a slot's outermost element its own key, so the one the card hangs from is inside another.
    return ui.col({ w: "full" }, [block]);
  }

  return { renderSidebarQuota, renderSidebarCard };
};
