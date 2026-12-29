// The report's chart as drawn on the page: the image from report/areachart.js between its axes, a legend that can single out
// a provider, and over the slot under the pointer a highlight and a card with its figures.

const ui = require("@opencode/ui");
const { HEIGHT, PAD_TOP, PLOT, height, stackedChart } = require("./areachart");
const { OPENCODE, CLAUDE, GPT, ANTIGRAVITY } = require("../usage/families");
const Ledger = require("../usage/ledger");
const { WEAK, WEAKER, FIGURE, segmented } = require("./ui");

// The palette's bright blue. The avatar blue is darker, and the theme's accent cannot be resolved for an image.
const ACCENT = "status-info";
const KINDS = ["bar", "area"];

// A provider keeps its colour whatever its rank. Pairs are for dark and light: the theme's own orange and green are
// avatar backgrounds, too dark to read as a line or a dot on a dark page.
const COLORS = new Map([
  [OPENCODE, ACCENT],
  [CLAUDE, ["#E28B66", "#D96F43"]],
  [GPT, ["#58BE9C", "#249B78"]],
  [ANTIGRAVITY, "status-warning"],
  ["other", "surface-4"],
]);
const UNKNOWN = ["#B49AE8", "#7E5FC4"];

const COVER = Object.freeze({ left: 0, right: 0, top: 0, bottom: 0 });
const AXIS = 44; // the room for the amounts, left of the plot
const LINE = 14; // the height of an axis label
const MOST_LABELS = 7;

const dot = (size, color) => ui.box({ w: size, h: size, radius: size / 2, fill: color });

// `node` over one slot of the plot.
function overSlot(index, count, node) {
  const side = (slots) => (slots > 0 ? [ui.box({ grow: slots })] : []);
  return ui.row({ pin: COVER }, [...side(index), ui.row({ grow: 1, h: "full", justify: "center" }, [node]), ...side(count - 1 - index)]);
}

const highlight = () => ui.box({ w: "full", h: PLOT, mt: PAD_TOP, radius: 4, fill: "text-strong", opacity: 0.07 });

// A hairline through the slot with a ringed dot on each band's edge.
function crosshair(marks) {
  const line = ui.box({ pin: { left: 0, top: PAD_TOP }, w: 1, h: PLOT, fill: "text-strong", opacity: 0.3 });
  const dots = marks.map(({ share, color }) =>
    ui.box({ pin: { left: -4.5, top: height(share) - 5 }, w: 10, h: 10, radius: 5, fill: "bg-base", center: true }, [dot(6, color)]),
  );
  return ui.box({ w: 1, h: "full" }, [line, ...dots]);
}

// On the side away from the pointer, so the card never covers its slot.
function tooltip(title, lines, right) {
  const card = { w: 184, pad: 10, gap: 5, radius: 8, fill: "surface-1", border: "border-base", borderWidth: 0.5, shadow: "floating" };
  const pin = { top: PAD_TOP, ...(right ? { right: 8 } : { left: 8 }) };
  return ui.col({ pin, ...card }, [ui.text(title, { size: 12, weight: "medium", color: "text-strong" }), ...lines]);
}

const tooltipLine = (color, name, value) =>
  ui.row({ gap: 7, align: "center" }, [
    dot(6, color),
    ui.text(name, { size: 12, color: "text-base", grow: 1, shrink: true, truncate: true }),
    ui.text(value, { size: 12, color: "text-strong", tabular: true }),
  ]);

const tooltipTotal = (label, value) => [
  ui.divider(),
  ui.row({ gap: 7, align: "center" }, [
    ui.text(label, { size: 12, color: "text-base", grow: 1 }),
    ui.text(value, { size: 12, weight: "semibold", color: "text-strong", tabular: true }),
  ]),
];

// Invisible cells that say which slot is under the pointer.
function hitCells(count, onHover) {
  const cells = Array.from({ length: count }, (_, index) =>
    ui.box({ key: String(index + 1), grow: 1, h: "full", onHover: (ev) => onHover(index, Boolean(ev.entered)) }),
  );
  return ui.row({ pin: COVER }, cells);
}

// The amounts, each level with its gridline. Cents show only where a step has some.
function amountAxis(ticks, top, format) {
  const short = ticks.every(Number.isInteger) ? (tick) => format(tick).replace(/\D00(?=\D*$)/, "") : format;
  const labels = ticks.map((tick) =>
    ui.row({ key: "yt" + tick, pin: { left: 0, right: 0, top: height(tick / top) - LINE / 2 }, h: LINE, justify: "end" }, [
      ui.text(short(tick), WEAKER, { lineHeight: LINE, tabular: true, noWrap: true }),
    ]),
  );
  return ui.box({ w: AXIS, h: HEIGHT }, labels);
}

// The slots in equal groups, each named under its middle one. What does not fill a group is left blank at the start.
function timeAxis(count, labelOf) {
  let size = 1;
  while (count / size > MOST_LABELS) size += 2;
  const groups = Math.floor(count / size);
  const blank = count - groups * size;
  const labels = Array.from({ length: groups }, (_, group) => {
    const index = blank + group * size + (size - 1) / 2;
    return ui.row({ key: "xt" + index, grow: size, w: 0, justify: "center" }, [ui.text(labelOf(index), WEAKER, { noWrap: true })]);
  });
  return ui.row({ w: "full", pl: AXIS + 10 }, [...(blank > 0 ? [ui.box({ grow: blank, w: 0 })] : []), ...labels]);
}
function createChart({ ctx, data, changed, f }) {
  const images = ctx.GetService("Images");
  const theme = ctx.GetService("Theme");
  // The view's memos outlive a hot reload, but the images in them do not: a new instance must not match old versions.
  const instance = ctx.GetService("System").RandomId();
  let drawn = { image: undefined, ticks: [], top: 1 };
  let hovered; // index of the slot under the pointer
  let kind = "bar";
  let focused; // key of the provider singled out in the legend
  let lastReport;
  let reports = 0;

  function colorFor(key) {
    const color = COLORS.get(key) ?? UNKNOWN;
    return Array.isArray(color) ? color[theme.IsDark() ? 0 : 1] : color;
  }

  // A number that changes whenever another report object is shown.
  function reportNumber(report) {
    if (report !== lastReport) {
      lastReport = report;
      reports += 1;
    }
    return reports;
  }

  function activeSeries(series) {
    if (focused === undefined) return series;
    const match = series.filter(({ key }) => key === focused);
    return match.length > 0 ? match : series;
  }

  // Everything the image depends on. The values are part of it, as prices change them within one report.
  function versionOf(report, count, shown, metric) {
    const look = [theme.IsDark(), theme.Current().id ?? ""];
    const lines = shown.map(({ key, values }) => `${colorFor(key)}=${values}`);
    return [instance, kind, data.state.localGen, data.source(), report.range, metric, ...look, count, lines.join(";"), reportNumber(report)].join(":");
  }

  function drawImage(shown, count, missing) {
    const lines = shown.map(({ key, values }) => ({ color: theme.Resolve(colorFor(key)), values }));
    const { svg, ticks, top } = stackedChart({ kind, series: lines, count, gridColor: theme.Resolve("border-base"), missing });
    if (drawn.image !== undefined && drawn.image !== null) images.Release(drawn.image);
    drawn = { image: images.FromSvg(svg), ticks, top };
    return ui.image({ image: drawn.image, w: "full", h: HEIGHT, fit: "fill", label: f.t("report.total") });
  }

  // The slot just left reports so after the next one was entered, and must not clear that one.
  function onHover(index, entered) {
    if ((hovered === index) === entered) return;
    hovered = entered ? index : undefined;
    changed.Fire();
  }

  function hoverNodes({ count, shown, missing, format, labelOf, providerName }) {
    if (hovered === undefined || hovered >= count) return [];
    const right = hovered < count / 2;
    if (missing(hovered)) {
      const unread = ui.text(f.t("report.missing"), WEAK);
      return [overSlot(hovered, count, kind === "bar" ? highlight() : crosshair([])), tooltip(labelOf(hovered), [unread], right)];
    }
    let total = 0;
    const points = shown.map(({ key, values }) => {
      const value = values[hovered] ?? 0;
      total += value;
      return { key, color: colorFor(key), value, share: total / drawn.top };
    });
    const used = points.filter(({ value }) => value > 0);
    // From the top down, as the pile is drawn.
    const lines = (used.length > 0 ? used : points).reverse().map(({ key, color, value }) => tooltipLine(color, providerName(key), format(value)));
    if (used.length > 1) lines.push(...tooltipTotal(f.t("report.total"), format(total)));
    return [overSlot(hovered, count, kind === "bar" ? highlight() : crosshair(used)), tooltip(labelOf(hovered), lines, right)];
  }

  function kindPicker() {
    return segmented({
      key: "gu-chart-kind",
      current: kind,
      options: KINDS.map((value) => ({ value, label: f.t("report.chart.kind." + value) })),
      pick(value) {
        kind = value;
      },
      changed,
    });
  }

  // A provider's name and total. With several of them, a press shows that one alone and another press all again.
  function legendItem({ key, total }, { alone, dimmed, format, providerName }) {
    const name = providerName(key);
    const press = {
      role: "button",
      label: name,
      help: f.t("report.chart.filterHint"),
      hover: "surface-hover",
      onPress() {
        focused = focused === key ? undefined : key;
        changed.Fire();
      },
    };
    return ui.row({ key: "gu-legend:" + key, gap: 6, align: "center", px: 6, h: 24, radius: 6, opacity: dimmed ? 0.4 : 1, ...(alone ? {} : press) }, [
      dot(8, colorFor(key)),
      ui.text(name, WEAK, { color: "text-base" }),
      ui.text(format(total), FIGURE),
    ]);
  }

  function legend(series, { format, providerName }) {
    const focus = series.some(({ key }) => key === focused);
    const items = series.map((one) =>
      legendItem(one, { alone: series.length < 2, dimmed: focus && one.key !== focused, format, providerName }),
    );
    // The items' own padding is for their hover fill; without it the first dot lines up with the title.
    return ui.row({ gap: 4, wrap: true, align: "center", offset: { x: -6, y: 0 } }, items);
  }

  function chartBlock(view, report, series, metric, format, labelOf, providerName) {
    const count = report.count ?? report.starts.length;
    const shown = activeSeries(series);
    const missing = (index) => Ledger.missing(report.perDay[index]);
    // The image comes first: drawing it settles the ticks and the scale the rest uses.
    const image = view.Memo("gu-chart-image", versionOf(report, count, shown, metric), () => drawImage(shown, count, missing));
    const cells = view.Memo("gu-chart-hover", `${instance}:${count}`, () => hitCells(count, onHover));
    return ui.col({ w: "full", gap: 6 }, [
      ui.row({ w: "full", gap: 10, h: HEIGHT }, [
        amountAxis(drawn.ticks, drawn.top, format),
        ui.box({ grow: 1, h: HEIGHT }, [image, ...hoverNodes({ count, shown, missing, format, labelOf, providerName }), cells]),
      ]),
      timeAxis(count, labelOf),
    ]);
  }

  return { chartBlock, kindPicker, legend, colorFor };
}

module.exports = { ACCENT, new: createChart };