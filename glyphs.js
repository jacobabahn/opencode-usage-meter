// The title bar's quota glyphs, 16 points square. Each plan has a shape of its own, so it is told apart without colour:
// Go a ring with the month as a pie inside, Claude upright bars, GPT lying bars, Antigravity two small rings.
//
// They are SVG images because the host's progress circle only looks like a spinner. Each distinct drawing is one image.

const { clamp } = require("./lib");
const Windows = require("./windows");

const SIZE = 16;
const MIDDLE = SIZE / 2;
const KEPT = 24; // images; Rune allows a plugin 32

// Up to three decimals, without trailing zeros.
const short = (n) => String(Number(n.toFixed(3)));

function tag(name, attributes) {
  const written = Object.entries(attributes).map(([key, value]) => ` ${key}="${typeof value === "number" ? short(value) : value}"`);
  return `<${name}${written.join("")}/>`;
}

const picture = (shapes) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}" fill="none">${shapes.join("")}</svg>`;

const filled = ({ rgb, opacity }) => ({ fill: rgb, "fill-opacity": opacity });
const stroked = ({ rgb, opacity }, width) => ({ stroke: rgb, "stroke-opacity": opacity, "stroke-width": width });

// A circular track, and the arc over it that starts at twelve o'clock.
function gauge({ cx, r, width }, percent, track, ink) {
  const circle = { cx, cy: MIDDLE, r };
  const shapes = [tag("circle", { ...circle, ...stroked(track, width) })];
  if (percent > 0) {
    const around = 2 * Math.PI * r;
    shapes.push(
      tag("circle", {
        ...circle,
        ...stroked(ink, width),
        "stroke-linecap": "round",
        "stroke-dasharray": `${short(around)} ${short(around)}`,
        "stroke-dashoffset": around * (1 - percent / 100),
        transform: `rotate(-90 ${cx} ${MIDDLE})`,
      }),
    );
  }
  return shapes;
}

// The outline of a pie slice from twelve o'clock. An arc cannot end where it starts, so a full pie is two halves.
function slice(r, percent) {
  const at = (x, y) => `${short(x)} ${short(y)}`;
  const arc = (large, x, y) => `A${at(r, r)} 0 ${large} 1 ${at(x, y)}`;
  const top = MIDDLE - r;
  if (percent >= 100) return `M${at(MIDDLE, top)}${arc(1, MIDDLE, MIDDLE + r)}${arc(1, MIDDLE, top)}Z`;
  const turn = (percent / 100) * 2 * Math.PI;
  const end = arc(percent > 50 ? 1 : 0, MIDDLE + r * Math.sin(turn), MIDDLE - r * Math.cos(turn));
  return `M${at(MIDDLE, MIDDLE)}L${at(MIDDLE, top)}${end}Z`;
}

function pie(r, percent, track, ink) {
  const shapes = [tag("circle", { cx: MIDDLE, cy: MIDDLE, r, ...filled(track) })];
  if (percent > 0) shapes.push(tag("path", { d: slice(r, percent), ...filled(ink) }));
  return shapes;
}

const block = (x, y, width, height, rx, paint) => tag("rect", { x, y, width, height, rx, ...filled(paint) });

// How much of `full` a window fills. One near its limit keeps a stub, so its colour shows even with nothing left.
const extent = (window, mode, full, stub) =>
  Math.max((clamp(Windows.shown(window, mode)) / 100) * full, window.level >= 1 ? stub : 0);

// The shapes of each plan's glyph. `paint` has the `track` and the `ink` of a level.
const SHAPES = {
  go(windows, mode, paint) {
    const [outer, month] = Windows.headerPair(windows);
    const percent = (window) => clamp(Windows.shown(window, mode));
    return [
      ...gauge({ cx: MIDDLE, r: 7, width: 2 }, percent(outer), paint.track, paint.ink(outer.level)),
      ...(month ? pie(3.75, percent(month), paint.track, paint.ink(month.level)) : []),
    ];
  },

  claude(windows, mode, paint) {
    const [width, height, step, radius] = [5, 14, 7, 1.5];
    const left = (SIZE - (windows.length * step - (step - width))) / 2;
    return windows.flatMap((window, index) => {
      const x = left + index * step;
      const tall = extent(window, mode, height, 2);
      const bar = tall > 0 ? [block(x, 1 + height - tall, width, tall, Math.min(radius, tall / 2), paint.ink(window.level))] : [];
      return [block(x, 1, width, height, radius, paint.track), ...bar];
    });
  },

  gpt(windows, mode, paint) {
    const [width, height, radius] = [14, 4, 2];
    return windows.slice(0, 2).flatMap((window, index) => {
      const y = [2.5, 9.5][index];
      const long = extent(window, mode, width, 2);
      const bar = long > 0 ? [block(1, y, long, height, Math.min(radius, long / 2), paint.ink(window.level))] : [];
      return [block(1, y, width, height, radius, paint.track), ...bar];
    });
  },

  agy(windows, mode, paint) {
    const centres = windows.length === 1 ? [MIDDLE] : [4, 12];
    return centres.flatMap((cx, index) => {
      const window = windows[index];
      return gauge({ cx, r: 3, width: 1.75 }, extent(window, mode, 100, 15), paint.track, paint.ink(window.level));
    });
  },
};

const LEVEL_INK = [
  ["text-base", 0.62],
  ["status-warning", 1],
  ["status-danger", 1],
];

module.exports = function createGlyphs({ ui, theme, images }) {
  const drawn = new Map(); // SVG text to image, the longest unused first

  // SVG takes no #rrggbbaa, so a theme colour's own alpha goes into the opacity.
  function paintOf(name, strength) {
    const colour = theme.Resolve(name);
    const alpha = colour.slice(7, 9);
    const own = /^[0-9a-f]{2}$/i.test(alpha) ? parseInt(alpha, 16) / 255 : 1;
    return { rgb: colour.slice(0, 7), opacity: own * strength };
  }

  const palette = () => ({ track: paintOf("text-base", 0.09), ink: (level) => paintOf(...LEVEL_INK[level]) });

  // Nothing when the host cannot draw it; that is not remembered.
  function imageOf(svg) {
    let image = drawn.get(svg);
    if (image === undefined) {
      if (drawn.size >= KEPT) {
        const [oldest, unused] = [...drawn.entries()][0];
        images.Release(unused);
        drawn.delete(oldest);
      }
      image = images.FromSvg(svg) ?? undefined;
      if (image === undefined) return undefined;
    }
    drawn.delete(svg);
    drawn.set(svg, image);
    return image;
  }

  // The drawing, or the host's plain circle in its place.
  function glyph(shapes, circle) {
    const image = imageOf(picture(shapes));
    return image === undefined
      ? ui.progressCircle({ percentage: 0, size: SIZE, strokeWidth: 2, ...circle })
      : ui.image({ image, w: SIZE, h: SIZE });
  }

  return {
    // `windows` must not be empty.
    quotaGlyph(kind, windows, mode) {
      const [lead] = Windows.headerPair(windows);
      return glyph(SHAPES[kind](windows, mode, palette()), {
        percentage: Windows.shown(lead, mode),
        progress: Windows.levelColor(lead.level),
      });
    },

    // Go's ring before there is anything to show.
    emptyGlyph: () => glyph(gauge({ cx: MIDDLE, r: 7, width: 2 }, 0, palette().track), {}),
  };
};
