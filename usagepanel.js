// The side panel: every connected plan's limits, the usage of this computer and the open session's statistics.

const { duration } = require("./format");
const { SLOW } = require("./golimits");
const { isTable } = require("./lib");
const createUsageRange = require("./usagerange");

const HEADING = Object.freeze({ size: 12, weight: "semibold", color: "text-weak" });
const TITLE = Object.freeze({ size: 14, weight: "semibold", color: "text-strong", truncate: true });
const SUBTITLE = Object.freeze({ size: 11, color: "text-weak", truncate: true });
const FOOTNOTE = Object.freeze({ size: 11, color: "text-weaker" });
const SHIMMER = Object.freeze({ size: 12, color: "text-weak" });

module.exports = function createUsagePanel(deps) {
  const { ui, f, display, limits, refreshLimits, system, commands, report, statsStore, clock, routedDir, openReport } = deps;
  const { statsFor, statsContent, claudeFor, gptFor, agyFor, providerBody } = deps;
  const renderUsageRange = createUsageRange(deps);

  const folderOf = (props) => props.directory ?? routedDir();

  const section = (title, body) => ui.col({ gap: 8 }, [ui.text(f.t(title), HEADING), body]);

  function iconButton(key, icon, label, more) {
    return ui.iconButton({ key, icon, label: f.t(label), help: f.t(label), variant: "ghost", ...more });
  }

  // The Go plan's name, with its workspace and a way to the Console when they are known.
  function header(go, props) {
    const workspace = isTable(go.info) ? go.info.workspace : undefined;
    const url = workspace?.usageURL;
    const name = workspace && f.t("header.workspace", { name: workspace.name ?? workspace.id });
    const openConsole = () => {
      system.OpenExternal(url);
    };
    const refresh = async () => {
      await refreshLimits(folderOf(props) ?? "");
    };
    return ui.row({ gap: 10, align: "center" }, [
      ui.icon("status", { color: "icon-base" }),
      ui.col({ gap: 1, grow: 1, shrink: true, minW: 0 }, [
        ui.text(f.t("panel.go"), TITLE),
        workspace ? ui.text(name, SUBTITLE) : undefined,
      ]),
      url ? iconButton("gu-panel-console", "outline-arrow-up-right", "console", { onPress: openConsole }) : undefined,
      iconButton("gu-panel-refresh", "refresh", "refresh", { disabled: go.loading, onPress: refresh }),
    ]);
  }

  // A section per plan connected besides Go. Antigravity has one for each of its groups of models with limits, or a
  // single one, to say what is wrong, when neither has any.
  function planSections(dir, now) {
    const mode = display.Get().chip ?? "remaining";
    const plan = (title, provider, reading, windows) => section(title, providerBody(provider, reading, windows, now, mode));
    const sections = [];
    const [claude, claudeWindows] = claudeFor(dir, now);
    if (claude) sections.push(plan("claude.title", "claude", claude, claudeWindows));
    const [gpt, gptWindows] = gptFor(dir, now);
    if (gpt) sections.push(plan("gpt.title", "gpt", gpt, gptWindows));
    const [agy, groups] = agyFor(dir, now);
    if (agy) {
      const limited = [["agy.gemini.title", groups.gemini], ["agy.3p.title", groups.thirdParty]].filter(([, windows]) => windows.length > 0);
      const shown = limited.length > 0 ? limited : [["agy.title", []]];
      sections.push(...shown.map(([title, windows]) => plan(title, "agy", agy, windows)));
    }
    return sections;
  }

  function sessionSection(sessionId) {
    const [stats, turn] = statsFor(sessionId);
    return section("section.session", stats ? statsContent(stats, turn, false) : ui.shimmer(f.t("stats.title"), SHIMMER));
  }

  function actions() {
    const button = (key, text, variant, onPress) => ui.button({ key, text: f.t(text), variant, size: "small", onPress });
    const openDetails = () => {
      commands.Run("usage.view");
    };
    return ui.row({ gap: 8, wrap: true }, [
      button("gu-panel-report", "command.report", "neutral", openReport),
      button("gu-panel-details", "chip.details", "ghost", openDetails),
    ]);
  }

  // How old the Go figures are. After a failed read their own section says so.
  function readAt({ updatedAt, error }, now) {
    if (updatedAt === undefined || error !== undefined) return undefined;
    const age = now - updatedAt;
    return ui.text(age < 60_000 ? f.t("updated.now") : f.t("updated", { ago: duration(age) }), FOOTNOTE);
  }

  function renderPanel(view, props) {
    const dir = folderOf(props);
    const go = limits.want(dir, SLOW);
    const _ = [limits.changed, clock, display, statsStore.changed].map((source) => source.Version());
    const now = system.Now();
    const sections = [
      header(go, props),
      section("section.limits", report.limitsView(go, now, true)),
      ...planSections(dir, now),
      renderUsageRange(view, props.width),
      ...(props.sessionId ? [sessionSection(props.sessionId)] : []),
      actions(),
    ];
    const content = sections.flatMap((one, index) => (index === 0 ? [one] : [ui.divider(), one]));
    const age = readAt(go, now);
    if (age) content.push(age);
    // The outer column takes the pane's height, so that the inner one scrolls instead of being cut off.
    return ui.col({ key: "gu-panel", w: "full", h: "full" }, [
      ui.col({ key: "gu-panel-scroll", w: "full", grow: 1, minH: 0, scrollY: true }, [ui.col({ w: "full", pad: 16, gap: 18 }, content)]),
    ]);
  }

  return { renderPanel };
};
