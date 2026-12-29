// The report's chart as an SVG string for `Images.FromSvg`: a smooth line per series over a dashed grid, with a fading
// area under the first. It holds no text, so it needs no font: the report draws labels and tooltips over it.

const { clamp, toNumberText } = require("./lib");

// As wide as the report, which stretches the image to fit.
const WIDTH = 880;
const HEIGHT = 300;
const PAD = 8; // above and below the plot, so a peak's stroke is not cut
const PLOT = HEIGHT - 2 * PAD;
const GRID_STEPS = 3;
const NICE = [1, 2, 2.5, 5, 10];

const at = (n) => n.toFixed(2);
const pair = ([x, y]) => at(x) + "," + at(y);

// Where a share (0 to 1) of the axis sits, in points from the top.
const height = (share) => PAD + PLOT - share * PLOT;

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

// The stretches of points between gaps.
function stretches(values, count, top, missing) {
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
    open.push([(index / (count - 1)) * WIDTH, height((values[index] ?? 0) / top)]);
  }
  return runs;
}

function gridline(value, top, { rgb, alpha }) {
  const y = at(height(value / top));
  return `<line x1="0" x2="${WIDTH}" y1="${y}" y2="${y}" stroke="${rgb}" stroke-opacity="${alpha}" stroke-width="1" stroke-dasharray="3 4"/>`;
}

function area(runs, { rgb, alpha }) {
  const floor = at(height(0));
  const shapes = runs.map((points) => `${curve(points)}L${at(points[points.length - 1][0])},${floor}L${at(points[0][0])},${floor}Z`);
  return (
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${rgb}" stop-opacity="${0.34 * alpha}"/>` +
    `<stop offset="1" stop-color="${rgb}" stop-opacity="0"/></linearGradient></defs><path d="${shapes.join("")}" fill="url(#g)"/>`
  );
}

function stroke(runs, { rgb, alpha }) {
  return `<path d="${runs.map(curve).join("")}" fill="none" stroke="${rgb}" stroke-opacity="${alpha}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`;
}

/**
 * `series` is a list of `{ color, values }`, largest first, over `count` buckets; `missing(index)` says which buckets
 * have no reading. Returns the image, the axis values it has gridlines for from the bottom up, and the last of them.
 */
function areaChart({ series, count, gridColor, missing }) {
  const peak = series.reduce((most, one) => one.values.reduce((a, b) => Math.max(a, b), most), 0);
  const ticks = axis(peak);
  const top = ticks[ticks.length - 1];
  const grid = paint(gridColor);
  const lines = series.map((one) => ({ runs: stretches(one.values, count, top, missing), color: paint(one.color) }));
  const parts = ticks.map((value) => gridline(value, top, grid));
  if (lines.length > 0 && lines[0].runs.length > 0) parts.push(area(lines[0].runs, lines[0].color));
  // The largest goes on last but one layer down: a thin line stays visible where it crosses a big one.
  for (const line of lines.reverse()) parts.push(stroke(line.runs, line.color));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">${parts.join("")}</svg>`;
  return { svg, ticks, top };
}

module.exports = { HEIGHT, height, areaChart };