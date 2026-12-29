// The report's chart as an SVG string for `Images.FromSvg`: the providers piled up, as bars or as smooth bands, over
// horizontal gridlines. It holds no text, so it needs no font: the report draws labels and tooltips over it.

const { clamp, toNumberText } = require("../shared/lib");

// About as wide as the report, which stretches the image to fit; as high as it is drawn.
const WIDTH = 640;
const HEIGHT = 220;
const PAD_TOP = 8;
const PAD_BOTTOM = 2;
const PLOT = HEIGHT - PAD_TOP - PAD_BOTTOM;
const GRID_STEPS = 3;
const NICE = [1, 2, 2.5, 5, 10];
const CAP = 3; // the radius of a bar's top corners
const WIDEST = 40; // a bar's width with few slots

const at = (n) => n.toFixed(2);
const pair = ([x, y]) => at(x) + "," + at(y);

// Where a share (0 to 1) of the axis sits, in points from the top.
const height = (share) => PAD_TOP + PLOT - share * PLOT;

// Round values up the axis, from zero to the first one that covers `peak`.
function axis(peak) {
  if (peak <= 0) return [0, 1];
  const rough = peak / GRID_STEPS;
  const power = Math.pow(10, Math.floor(Math.log10(rough)));
  const step = power * (NICE.find((n) => n * power >= rough) ?? 10);
  const count = Math.ceil(peak / step);
  return Array.from({ length: count + 1 }, (_, index) => index * step);
}

// Slopes for a monotone cubic through the points (Fritsch and Carlson, 1980): flat at every turn, elsewhere the
// weighted harmonic mean of the slopes on both sides. The curve never leaves the range of its points.
function slopes(points) {
  const segments = points.slice(1).map((to, index) => {
    const width = to[0] - points[index][0];
    return { width, slope: (to[1] - points[index][1]) / (width || 1) };
  });
  return points.map((_, index) => {
    const before = segments[index - 1];
    const after = segments[index];
    if (!before || !after) return (before ?? after).slope;
    if (before.slope * after.slope <= 0) return 0;
    const near = 2 * after.width + before.width;
    const far = after.width + 2 * before.width;
    return (near + far) / (near / before.slope + far / after.slope);
  });
}

// The points as a path. One alone gets a hair of length, so its round cap shows as a dot.
function curve(points) {
  const start = "M" + pair(points[0]);
  if (points.length === 1) return start + "h0.01";
  const slope = slopes(points);
  return points.slice(1).reduce((path, to, index) => {
    const from = points[index];
    const third = (to[0] - from[0]) / 3;
    const leave = [from[0] + third, from[1] + slope[index] * third];
    const arrive = [to[0] - third, to[1] - slope[index + 1] * third];
    return path + "C" + [leave, arrive, to].map(pair).join(",");
  }, start);
}

// A theme colour, "#RRGGBB", "#RRGGBBAA" or "rgb(a)(...)", as the solid colour and opacity every SVG renderer reads.
function paint(color) {
  const hex = /^(#[\da-f]{6})([\da-f]{2})?/i.exec(color);
  if (hex) return { rgb: hex[1], alpha: hex[2] === undefined ? 1 : parseInt(hex[2], 16) / 255 };
  const list = /^rgba?\((.*)\)$/.exec(color);
  if (!list) return { rgb: color, alpha: 1 };
  const parts = list[1].split(",").map(toNumberText);
  const channels = [0, 1, 2].map((index) => clamp(Math.floor((parts[index] ?? 0) + 0.5), 0, 255));
  return { rgb: "#" + channels.map((n) => (n + 256).toString(16).slice(1)).join(""), alpha: parts[3] ?? 1 };
}

// Where the middle of a slot lies. Both kinds of chart use it, so the labels and the pointer's cells fit either.
const middle = (index, count) => ((index + 0.5) / count) * WIDTH;

// The stretches of slots between gaps, as lists of indexes.
function stretches(count, missing) {
  const runs = [];
  let open;
  for (let index = 0; index < count; index++) {
    if (missing(index)) {
      open = undefined;
      continue;
    }
    if (!open) {
      open = [];
      runs.push(open);
    }
    open.push(index);
  }
  return runs;
}

// The series piled up: each with the height it starts from and the one it reaches, per slot.
function stack(series, count) {
  let floor = new Array(count).fill(0);
  return series.map(({ color, values }) => {
    const from = floor;
    floor = from.map((base, index) => base + (values[index] ?? 0));
    return { color: paint(color), from, to: floor };
  });
}

// A solid line at zero, fainter ones above.
function gridline(value, top, { rgb, alpha }) {
  const y = at(height(value / top));
  const opacity = (value === 0 ? alpha : 0.55 * alpha).toFixed(3);
  return `<line x1="0" x2="${WIDTH}" y1="${y}" y2="${y}" stroke="${rgb}" stroke-opacity="${opacity}" stroke-width="1"/>`;
}

// A faint column where a slot could not be read, so it does not pass for one without usage.
function unread(index, count, { rgb, alpha }) {
  const w = (WIDTH / count) * 0.7;
  const place = `x="${at(middle(index, count) - w / 2)}" y="${at(PAD_TOP)}" width="${at(w)}" height="${at(PLOT)}"`;
  return `<rect ${place} fill="${rgb}" fill-opacity="${(0.6 * alpha).toFixed(3)}"/>`;
}

// A rectangle whose top corners are rounded.
function cappedBar(x, y, w, h) {
  const r = Math.min(CAP, w / 2, h);
  const [right, floor] = [x + w, y + h];
  return (
    `M${pair([x, floor])}L${pair([x, y + r])}Q${pair([x, y])},${pair([x + r, y])}` +
    `L${pair([right - r, y])}Q${pair([right, y])},${pair([right, y + r])}L${pair([right, floor])}Z`
  );
}

// One slot's bar: a piece per series with a hairline between them, the last one rounded.
function bar(layers, index, count, top) {
  const slot = WIDTH / count;
  const w = Math.min(slot * 0.7, WIDEST);
  const x = middle(index, count) - w / 2;
  const pieces = layers.filter(({ from, to }) => to[index] > from[index]);
  return pieces.map(({ from, to, color }, rank) => {
    const y = height(to[index] / top);
    const full = height(from[index] / top) - y;
    const h = Math.max(0.5, rank > 0 && full > 2 ? full - 1 : full);
    const shape = rank === pieces.length - 1 ? cappedBar(x, y, w, h) : `M${pair([x, y])}h${at(w)}v${at(h)}h${at(-w)}Z`;
    return `<path d="${shape}" fill="${color.rgb}" fill-opacity="${color.alpha}"/>`;
  });
}

// One series' band between what is under it and its own line.
function band({ from, to, color }, runs, count, top) {
  const points = (run, heights) => run.map((index) => [middle(index, count), height(heights[index] / top)]);
  const lines = runs.map((run) => curve(points(run, to)));
  const fills = runs.map((run, index) => `${lines[index]}L${curve(points(run, from).reverse()).slice(1)}Z`);
  return [
    `<path d="${fills.join("")}" fill="${color.rgb}" fill-opacity="${(0.28 * color.alpha).toFixed(3)}"/>`,
    `<path d="${lines.join("")}" fill="none" stroke="${color.rgb}" stroke-opacity="${color.alpha}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>`,
  ];
}

/**
 * `series` is a list of `{ color, values }`, piled up in that order, over `count` slots; `missing(index)` says which
 * slots have no reading; `kind` is "bar" or "area". Returns the image, the axis values it has gridlines for from the
 * bottom up, and the last of them.
 */
function stackedChart({ kind, series, count, gridColor, missing }) {
  const layers = stack(series, count);
  const runs = stretches(count, missing);
  const read = runs.flat();
  const ticks = axis(Math.max(0, ...read.map((index) => layers[layers.length - 1]?.to[index] ?? 0)));
  const top = ticks[ticks.length - 1];
  const grid = paint(gridColor);
  const shapes = kind === "bar" ? read.flatMap((index) => bar(layers, index, count, top)) : layers.flatMap((layer) => band(layer, runs, count, top));
  const lost = Array.from({ length: count }, (_, index) => index).filter(missing);
  const parts = [...ticks.map((value) => gridline(value, top, grid)), ...lost.map((index) => unread(index, count, grid)), ...shapes];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">${parts.join("")}</svg>`;
  return { svg, ticks, top };
}

module.exports = { HEIGHT, PAD_TOP, PLOT, height, stackedChart };