// The report's chart as drawn on the page: the image from areachart.js between its axes, and over it a crosshair with
// the figures of the slot under the pointer.

const ui = require("@opencode/ui");
const { HEIGHT, height, areaChart } = require("./areachart");
const { OPENCODE, CLAUDE, GPT, ANTIGRAVITY } = require("./families");
const Ledger = require("./ledger");
const { WEAKER, asciiUpper } = require("./reportui");

// The palette's bright blue. The avatar blue is darker, and the theme's accent cannot be resolved for an image.
const ACCENT = "status-info";

// A provider keeps its colour whatever its rank.
const COLORS = new Map([
  [OPENCODE, ACCENT],
  [CLAUDE, "avatar-orange"],
  [GPT, "avatar-green"],
  [ANTIGRAVITY, "status-warning"],
  ["other", "text-weaker"],
]);
const colorFor = (key) => COLORS.get(key) ?? "status-warning";

const COVER = Object.freeze({ left: 0, right: 0, top: 0, bottom: 0 });
const DASH = 3;
const SLIVER = 0.0001; // something to grow by, where a side has no width

const dot = (size, color) => ui.box({ w: size, h: size, radius: size / 2, fill: color });

function dashedLine() {
  const pieces = Array.from({ length: Math.ceil(HEIGHT / DASH) }, (_, index) => {
    const y = index * DASH;
    const piece = { w: 1, h: Math.min(DASH, HEIGHT - y) };
    return ui.box(index % 2 === 0 ? { key: "d" + y, ...piece, fill: "text-strong", opacity: 0.35 } : { key: "g" + y, ...piece });
  });
  return ui.col({ pin: { left: 0, top: 0 }, w: 1 }, pieces);
}

// A line through the slot's points, which lie at index / (count - 1) of the width, with a dot on each series.
function crosshair(index, count, marks) {
  const side = (slots) => ui.box({ grow: count <= 1 ? 1 : Math.max(slots, SLIVER) });
  const dots = marks.map(({ share, color }) =>
    ui.box({ pin: { left: -5.5, top: height(share) - 6 }, w: 12, h: 12, radius: 6, fill: "bg-base", center: true }, [dot(8, color)]),
  );
  return ui.row({ pin: COVER }, [side(index), ui.box({ w: 1, h: "full" }, [dashedLine(), ...dots]), side(count - 1 - index)]);
}

function tooltip(title, lines) {
  const card = { w: 176, pad: 8, gap: 3, radius: 8, fill: "surface-2", border: "border-weak", shadow: "floating" };
  return ui.col({ pin: { left: 8, top: 8 }, ...card }, [ui.text(title, { size: 11, weight: "medium", color: "text-strong" }), ...lines]);
}

const tooltipLine = (color, name, value) =>
  ui.row({ gap: 6, align: "center" }, [
    dot(6, color),
    ui.text(name, { size: 11, color: "text-weak", grow: 1, shrink: true, truncate: true }),
    ui.text(value, { size: 11, color: "text-strong", tabular: true }),
  ]);

// Invisible cells that say which slot's point is nearest to the pointer: the outer two have only half a gap to cover.
function hitCells(count, onHover) {
  const outer = (index) => index === 0 || index === count - 1;
  const cells = Array.from({ length: count }, (_, index) =>
    ui.box({
      key: String(index + 1),
      grow: count > 1 && outer(index) ? 0.5 : 1,
      h: "full",
      cursor: "crosshair",
      onHover: (ev) => onHover(index, Boolean(ev.entered)),
    }),
  );
  return ui.row({ pin: COVER }, cells);
}

function createChart({ ctx, data, changed, f }) {
  const images = ctx.GetService("Images");
  const theme = ctx.GetService("Theme");
  // The view's memos outlive a hot reload, but the images in them do not: a new instance must not match old versions.
  const instance = ctx.GetService("System").RandomId();
  let drawn = { image: undefined, ticks: [], top: 1 };
  let hovered; // index of the slot under the pointer
  let lastReport;
  let reports = 0;

  // A number that changes whenever another report object is shown.
  function reportNumber(report) {
    if (report !== lastReport) {
      lastReport = report;
      reports += 1;
    }
    return reports;
  }

  // Everything the image depends on. The values are part of it, as prices change them within one report.
  function versionOf(report, count, series, metric) {
    const look = [theme.IsDark(), theme.Current().id ?? ""];
    const lines = series.map(({ key, values }) => `${colorFor(key)}=${values}`);
    return [instance, data.state.localGen, data.source(), report.range, metric, ...look, count, lines.join(";"), reportNumber(report)].join(":");
  }

  function drawImage(series, count, missing) {
    const lines = series.map(({ key, values }) => ({ color: theme.Resolve(colorFor(key)), values }));
    const { svg, ticks, top } = areaChart({ series: lines, count, gridColor: theme.Resolve("border-base"), missing });
    if (drawn.image !== undefined && drawn.image !== null) images.Release(drawn.image);
    drawn = { image: images.FromSvg(svg), ticks, top: top > 0 ? top : 1 };
    return ui.image({ image: drawn.image, w: "full", h: HEIGHT, fit: "fill", label: f.t("report.total") });
  }

  // The slot just left reports so after the next one was entered, and must not clear that one.
  function onHover(index, entered) {
    if ((hovered === index) === entered) return;
    hovered = entered ? index : undefined;
    changed.Fire();
  }

  function hoverNodes({ count, series, missing, format, labelOf, providerName }) {
    if (hovered === undefined || hovered >= count) return [];
    if (missing(hovered)) {
      const unread = ui.text(f.t("report.missing"), { size: 11, color: "text-weak" });
      return [crosshair(hovered, count, []), tooltip(labelOf(hovered), [unread])];
    }
    const points = series.map(({ key, values }) => ({ key, color: colorFor(key), value: values[hovered] ?? 0 }));
    return [
      crosshair(hovered, count, points.map(({ color, value }) => ({ color, share: value / drawn.top }))),
      tooltip(labelOf(hovered), points.map(({ key, color, value }) => tooltipLine(color, providerName(key), format(value)))),
    ];
  }

  function chartBlock(view, report, series, metric, format, labelOf, providerName) {
    const count = report.count ?? report.starts.length;
    const missing = (index) => Ledger.missing(report.perDay[index]);
    const version = versionOf(report, count, series, metric);
    // The image comes first: drawing it settles the ticks and the scale the rest uses.
    const image = view.Memo("gu-chart-image", version, () => drawImage(series, count, missing));
    const cells = view.Memo("gu-chart-hover", version, () => hitCells(count, onHover));
    const amounts = drawn.ticks.map((tick) => ui.text(format(tick), WEAKER, { textAlign: "end" })).reverse();
    const times = [0, Math.floor((count - 1) / 2), count - 1].map((index) => ui.text(asciiUpper(labelOf(index)), WEAKER));
    return ui.col({ w: "full", gap: 6 }, [
      ui.row({ w: "full", gap: 8, h: HEIGHT }, [
        ui.col({ w: 52, h: HEIGHT, justify: "between", py: 1, align: "end" }, amounts),
        ui.box({ grow: 1, h: HEIGHT }, [image, cells, ...hoverNodes({ count, series, missing, format, labelOf, providerName })]),
      ]),
      ui.row({ w: "full", justify: "between", pl: 60 }, times),
    ]);
  }

  return { chartBlock, colorFor };
}

module.exports = { ACCENT, new: createChart };
