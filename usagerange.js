// The usage part of the panel: what this computer did today, this week or this month, and the year's graph.

const { isTable, vals } = require("./lib");
const { processed } = require("./ledger");

const RANGES = ["today", "week", "month"];
const TOP_TOOLS = 4;
const SLIVER = 0.0001; // a share of nothing: `grow: 0` would leave the others without a measure

const TITLE = Object.freeze({ size: 12, weight: "semibold", color: "text-weak" });
const HEADING = Object.freeze({ size: 11, weight: "semibold", color: "text-weak" });
const NAME = Object.freeze({ size: 12, color: "text-base", grow: 1, shrink: true, truncate: true });
const MESSAGE = Object.freeze({ size: 12, color: "text-weak" });
const LABEL = Object.freeze({ size: 11, color: "text-weak" });
const FIGURE = Object.freeze({ size: 11, color: "text-strong", tabular: true });
const NOTE = Object.freeze({ size: 11, color: "text-weaker" });
const HINT = Object.freeze({ size: 10, color: "text-weaker" });

// The tokens that were not read from the cache, by how they are drawn. The cache has no part in the bar: it is often
// tens of times the rest and would leave nothing else to see.
const FRESH = [
  { key: "input", fill: "text-strong", opacity: 0.7 },
  { key: "output", fill: "status-info", opacity: 1 },
  { key: "reasoning", fill: "status-info", opacity: 0.45 },
];
const CACHE = { fill: "surface-3", opacity: 1, border: "text-weaker" };

const freshTokens = (tokens) => FRESH.reduce((sum, { key }) => sum + (tokens?.[key] ?? 0), 0);

// The usages of one model through several providers as one row, the most tokens first. Cached ones count, being
// traffic too; without them a model that keeps sending a long context again would rank by a fraction of its use.
function modelRows(models) {
  const rows = new Map();
  for (const { model, steps, tokens } of vals(models)) {
    if (!rows.has(model.id)) rows.set(model.id, { id: model.id, providerID: model.providerID, steps: 0, fresh: 0, tokens: 0 });
    const row = rows.get(model.id);
    row.name = row.name ?? model.name;
    row.steps += steps ?? 0;
    row.fresh += freshTokens(tokens);
    row.tokens += processed(tokens);
  }
  return [...rows.values()].sort((a, b) => b.tokens - a.tokens || b.steps - a.steps || (a.id < b.id ? -1 : 1));
}

module.exports = function createUsageRange(deps) {
  const { ui, f, clock, usage, usageChanged, usageWant, usagePick, usageModelName, usageHeatmap } = deps;

  function tab(range) {
    const pressed = range === usage.range;
    return ui.button({
      key: "gu-usage-" + range,
      text: f.t("range." + range),
      variant: pressed ? "neutral" : "ghost",
      size: "small",
      pressed,
      onPress: () => usagePick(range),
    });
  }

  function header() {
    return ui.row({ w: "full", gap: 8, align: "center" }, [
      ui.text(f.t("section.usage"), TITLE, { grow: 1 }),
      ui.row({ gap: 2 }, RANGES.map(tab)),
    ]);
  }

  function tile(name, value, hint) {
    const lines = [
      ui.text(f.t("stat." + name), LABEL),
      ui.text(value, { size: 15, weight: "semibold", color: "text-strong", tabular: true }),
    ];
    if (hint !== undefined) lines.push(ui.text(hint, HINT));
    return ui.col({ gap: 2, grow: 1, shrink: true, minW: 0 }, lines);
  }

  function tiles({ prompts, steps, tokens, sessions, subagents }) {
    const helpers = subagents > 0 ? f.t("stat.subagents", { count: subagents }) : undefined;
    return ui.col({ gap: 10 }, [
      ui.row({ gap: 10 }, [tile("prompts", f.whole(prompts ?? 0)), tile("steps", f.whole(steps ?? 0))]),
      ui.row({ gap: 10 }, [tile("tokens", f.compact(freshTokens(tokens))), tile("sessions", f.whole(sessions ?? 0), helpers)]),
    ]);
  }

  // How many of the days had activity. Of a single day there is nothing to say.
  function activeDays({ activeDays: count, streak }) {
    if (usage.range === "today") return undefined;
    const parts = [f.t("stat.days", { count: count ?? 0 })];
    if (streak > 1) parts.push(f.t("stat.streak", { count: streak }));
    return ui.text(parts.join(" · "), NOTE);
  }

  function legendRow(key, look, value, help) {
    return ui.row({ key, gap: 6, align: "center", help }, [
      ui.box({ w: 8, h: 8, radius: 2, ...look }),
      ui.text(f.t("tokens." + key), LABEL, { grow: 1, shrink: true }),
      ui.text(f.compact(value), FIGURE),
    ]);
  }

  function tokenSplit(tokens) {
    const amount = (key) => tokens?.[key] ?? 0;
    const bar = FRESH.map(({ key, ...look }) => ui.box({ key, h: 8, grow: Math.max(amount(key), SLIVER), ...look }));
    const legend = FRESH.map(({ key, ...look }) => legendRow(key, look, amount(key)));
    legend.push(legendRow("cache", CACHE, tokens?.cache?.read ?? 0, f.t("tokens.cacheHint")));
    return ui.col({ gap: 6 }, [
      ui.text(f.t("section.tokens"), HEADING),
      ui.row({ w: "full", h: 8, radius: 4, clip: true, gap: 2 }, bar),
      ui.col({ gap: 3 }, legend),
    ]);
  }

  function modelRow({ id, providerID, name, steps, fresh, tokens }, peak) {
    const cached = tokens - fresh;
    const share = (tokens / peak) * 100;
    const notes = [f.t("model.steps", { count: steps })];
    if (cached > 0) notes.push(f.t("model.cache", { value: f.compact(cached) }));
    const help = f.t("model.breakdown", { fresh: f.compact(fresh), cache: f.compact(cached) });
    return ui.col({ key: id, gap: 3, help }, [
      ui.row({ w: "full", gap: 8, align: "center" }, [
        ui.text(name ?? usageModelName(providerID, id), NAME),
        ui.text(f.compact(tokens), FIGURE),
      ]),
      ui.row({ w: "full", h: 3, radius: 2, fill: "surface-3", clip: true }, [
        ui.box({ h: 3, grow: Math.max(share, SLIVER), fill: "status-info" }),
        ui.box({ h: 3, grow: Math.max(100 - share, SLIVER) }),
      ]),
      ui.text(notes.join(" · "), HINT),
    ]);
  }

  function modelList(models) {
    const rows = modelRows(models);
    if (rows.length === 0) return undefined;
    const peak = Math.max(1, rows[0].tokens);
    return ui.col({ gap: 8 }, [
      ui.text(f.t("section.models"), HEADING),
      ui.col({ gap: 8 }, rows.map((row) => modelRow(row, peak))),
    ]);
  }

  function toolRow({ name, calls, failed }) {
    return ui.row({ key: name, gap: 8, align: "center" }, [
      ui.text(name, NAME, { mono: true }),
      ui.text(f.whole(calls ?? 0), LABEL, { tabular: true }),
      ui.text(failed > 0 ? f.t("tools.failed", { count: failed }) : "", { size: 10, color: "status-danger" }),
    ]);
  }

  // Only for an answer that counts tool calls. The panel asks for none, since counting them is slow.
  function toolCalls(tools) {
    const { calls = 0, succeeded = 0 } = tools?.totals ?? {};
    if (!isTable(tools) || tools.mode === "none" || !calls) return undefined;
    const used = tools.mode === "detail" ? [...vals(tools.usage)] : [];
    const top = used.sort((a, b) => (b.calls ?? 0) - (a.calls ?? 0)).slice(0, TOP_TOOLS);
    const rate = f.decimal((succeeded / calls) * 100, 1);
    return ui.col({ w: "full", gap: 6 }, [
      ui.text(f.t("section.tools"), HEADING),
      ui.text(f.t("tools.calls", { calls: f.whole(calls), rate }), NOTE),
      ...top.map(toolRow),
    ]);
  }

  // For renders. `width` is the panel's.
  return function renderUsageRange(view, width) {
    const _ = usageChanged.Version() + clock.Version();
    usageWant();
    const data = usage.value;
    if (data === undefined) {
      const message = f.t(usage.failed ? "stats.error" : "usage.loading");
      return ui.col({ gap: 8 }, [header(), ui.text(message, MESSAGE)]);
    }
    const parts = [
      header(),
      tiles(data),
      activeDays(data),
      usageHeatmap(view, width), // also when the range itself is empty
      tokenSplit(data.tokens),
      modelList(data.models),
      toolCalls(data.tools),
    ];
    return ui.col({ w: "full", gap: 14 }, parts.filter(Boolean));
  };
};
