// A session's speed and times: the chip in its header, the popover under it, and the same content for the side panel.

const { isTable, switchedOn } = require("./lib");
const { sessionTps, formatDuration } = require("./sessionstats");

const CHART = { w: 84, h: 24, height: 24 };
const FEWEST_POINTS = 5; // with fewer, a chart is just a slanted line
const SAME = 5; // percent from the average that still count as average

const FIGURE = { weight: "semibold", color: "text-strong", tabular: true, noWrap: true };
const FILL = { grow: 1, shrink: true, minW: 0 };

module.exports = function createStatsView({ ui, f, display, statsStore, sessions, headerHold, clock, popover, popoverCard }) {
  const whole = (tps) => f.decimal(tps, 0);
  const counts = ({ partial, turns, steps }) => f.t(partial ? "stats.countsPartial" : "stats.counts", { turns, steps });

  // `[stats, turn]` from the store. While a session is busy its version moves with every bit of text, so then the
  // usage record stands in for it: that is new once per step. Going idle reads once more, for the last tools' times.
  function statsFor(sessionId) {
    const session = sessions.Get(sessionId);
    if (!session) return [undefined, undefined];
    const { busy, usageMessageId, messagesVersion, serverId } = session;
    return statsStore.get(serverId, sessionId, busy ? "busy:" + (usageMessageId ?? "") : messagesVersion);
  }

  function chipHelp(label, turn) {
    if (!turn) return label;
    const lines = [
      ["stats.recent", f.tps(turn.recentTps)],
      ["stats.turnAvg", f.tps(turn.turnTps)],
      ["stats.turnOutput", f.t("stats.tokens", { tokens: f.compact(turn.outputTokens) })],
      ["stats.peak", f.tps(turn.peakTps)],
    ];
    return [label, ...lines.map(([key, value]) => f.t(key) + ": " + value)].join("\n");
  }

  function renderStatsChip(_view, { sessionId, compact }) {
    const _ = statsStore.changed.Version() + clock.Version() + display.Version();
    if (!sessionId || !switchedOn(display.Get(), "showStatsChip")) return undefined;
    const [stats, turn] = statsFor(sessionId);
    if (!stats?.steps) return undefined;

    const tight = headerHold.compact("stats:" + sessionId, compact === true);
    const tps = turn ? turn.recentTps : sessionTps(stats);
    const speed = tps === undefined ? undefined : f.tps(tps);
    const label = speed === undefined ? counts(stats) : counts(stats) + " · " + speed;
    const key = "gu-stats-" + sessionId;
    const chip = {
      key,
      label,
      help: chipHelp(label, turn),
      role: "button",
      focusable: true,
      align: "center",
      h: 28,
      px: tight ? 2 : 6,
      radius: 6,
      hover: "surface-hover",
      press: "surface-press",
      onPress: () => {
        popover.Toggle({ id: "stats", anchorKey: key, triggerKey: key, side: "bottom", align: "end", data: { sessionId } });
      },
    };
    const text = ui.text(speed ?? counts(stats), { size: 12, color: "text-muted", tabular: true, noWrap: true });
    // The host gives a slot's outermost element its own key, so the one the popover hangs from is inside another.
    return ui.row({ align: "center" }, [ui.row(chip, [text])]);
  }

  function heading(title, stats, props) {
    return ui.row({ gap: 6, align: "center", ...props }, [
      ui.icon("gauge", { color: "icon-weak" }),
      ui.text(title, { size: 12, color: "text-weak", truncate: true, ...FILL }),
      ui.text(counts(stats), { size: 11, color: "text-weaker", noWrap: true }),
    ]);
  }

  function trendChart(speeds) {
    if (speeds.length < FEWEST_POINTS) return [];
    const series = [{ values: speeds, color: "text-base" }];
    return [ui.chart({ kind: "sparkline", key: "gu-spark", label: f.t("stats.recent"), series, shrink: false, ...CHART })];
  }

  // How the last step compares with the session's average.
  function comparison(recent, average) {
    if (!(average > 0)) return [];
    const change = Math.round((recent / average - 1) * 100);
    const percent = Math.abs(change);
    const faster = change < 0 ? "stats.vsBelow" : "stats.vsAbove";
    return [ui.text(f.t(percent < SAME ? "stats.vsSame" : faster, { percent }), { size: 11, color: "text-weak", wrap: true })];
  }

  // The last step's speed in large type, with the trend beside it.
  function hero(stats, { recentTps, trendSpeeds }) {
    const figure = ui.row({ gap: 6, align: "end" }, [
      ui.text(whole(recentTps), { ...FIGURE, size: 30, lineHeight: 34 }),
      ui.text(f.t("stats.tpsUnit"), { size: 13, color: "text-weak", pb: 5 }),
    ]);
    return ui.col({ key: "gu-turn", gap: 4 }, [
      heading(f.t("stats.recent"), stats),
      ui.row({ gap: 12, align: "center", justify: "between" }, [figure, ...trendChart(trendSpeeds)]),
      ...comparison(recentTps, sessionTps(stats)),
    ]);
  }

  // A row of small figures from `[key, title, value]`, or nothing if there are none.
  function figures(cells) {
    if (cells.length === 0) return [];
    const cell = ([key, title, value]) =>
      ui.col({ key, gap: 3, w: 0, ...FILL }, [
        ui.text(title, { size: 11, color: "text-weak", truncate: true }),
        ui.text(value, { ...FIGURE, size: 12 }),
      ]);
    return [ui.row({ gap: 12, align: "start" }, cells.map(cell))];
  }

  function speedCells(stats, turn) {
    const average = sessionTps(stats);
    return [
      ...(turn ? [["turn-avg", f.t("stats.cellTurn"), whole(turn.turnTps)]] : []),
      ...(average === undefined ? [] : [["session-avg", f.t("stats.cellSession"), whole(average)]]),
      ...(turn ? [["turn-peak", f.t("stats.peak"), whole(turn.peakTps)]] : []),
    ];
  }

  // Separate figures, not shares of one whole: a step's time can include that of the tools it ran.
  function timeCells({ ttftMs, ttftSteps, llmMs, toolMs }) {
    return [
      ["ttft", f.t("stats.cellFirst"), ttftSteps > 0 ? ttftMs / ttftSteps : undefined],
      ["llm", f.t("stats.cellModel"), llmMs > 0 ? llmMs : undefined],
      ["tools", f.t("stats.cellTools"), toolMs > 0 ? toolMs : undefined],
    ].filter(([, , ms]) => ms !== undefined).map(([key, title, ms]) => [key, title, formatDuration(ms)]);
  }

  // Without a frame. `withTitle` names the content where nothing around it does; a measured turn brings its own title.
  function statsContent(stats, turn, withTitle) {
    const title = withTitle ? [heading(f.t("stats.title"), stats, { shrink: true, minW: 0 })] : [];
    const speeds = [...(turn ? [hero(stats, turn)] : title), ...figures(speedCells(stats, turn))];
    const times = figures(timeCells(stats));
    const divider = speeds.length > 0 && times.length > 0 ? [ui.divider()] : [];
    return ui.col({ gap: 12 }, [...speeds, ...divider, ...times]);
  }

  function renderStatsPopover(_view, { data }) {
    const _ = statsStore.changed.Version();
    const sessionId = isTable(data) ? data.sessionId : undefined;
    if (typeof sessionId !== "string") return undefined;
    const [stats, turn] = statsFor(sessionId);
    if (stats) return popoverCard(ui.col({ pad: 14 }, [statsContent(stats, turn, true)]));
    return popoverCard(ui.col({ pad: 12 }, [ui.shimmer(f.t("stats.title"), { size: 12, color: "text-weak" })]));
  }

  return { renderStatsChip, renderStatsPopover, statsFor, statsContent };
};
