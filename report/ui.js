// What the report's cards and sections are drawn with: text styles, a segmented control and table rows.

const ui = require("@opencode/ui");
const { clamp } = require("../shared/lib");

const text = (size, color, more) => Object.freeze({ size, color, ...more });
const figure = { tabular: true, textAlign: "end" };

const H2 = text(13, "text-strong", { weight: "semibold" });
const BODY = text(13, "text-base");
const WEAK = text(12, "text-weak");
const WEAKER = text(11, "text-weak"); // the theme's own "weaker" is too faint to read at this size
const NUM = text(12, "text-base", figure);
const NUM_DIM = text(12, "text-weak", figure);
const FIGURE = text(12, "text-strong", { weight: "medium", tabular: true });

// A hairline frame on the page's own background, as the app's Usage dialog has it.
const CARD = Object.freeze({ gap: 14, pad: 16, radius: 8, border: "border-base", borderWidth: 0.5 });

// Widths in a table's row. On a narrow page the share bar gives way first, before the name.
const NAME = 100;
const BAR = 72;
const COLUMNS = [48, 60, 96]; // the figures, left to right

// Capitals for plain letters only, so a translated label keeps its other characters.
const asciiUpper = (value) => String(value).replace(/[a-z]+/g, (letters) => letters.toUpperCase());

// Made of buttons. `plain` has no track behind it: for the page's own tabs, so they differ from the filters.
function segmented({ key, current, options, pick, changed, plain }) {
  const choice = ({ value, label }) =>
    ui.button({
      key: `${key}:${value}`,
      text: label,
      size: "small",
      variant: value === current ? "neutral" : "ghost-muted",
      onPress() {
        pick(value);
        changed.Fire();
      },
    });
  const track = plain ? {} : { pad: 2, radius: 8, fill: "surface-2" };
  return ui.row({ key, gap: 2, ...track }, options.map(choice));
}

// Children of a `ui.box` lie side by side at their full width, so what must truncate is in a `ui.col`.
// A column at a time: `name` takes the room left over, then the bar, then one node per figure.
function tableRow(key, name, bar, figures) {
  return ui.row({ key, gap: 12, align: "center", py: 9 }, [
    ui.col({ grow: 1, w: 0, shrink: true, minW: NAME }, [name]),
    ui.box({ w: BAR, shrink: true, minW: 0, clip: true }, bar ? [bar] : []),
    ...figures.map((node, column) => ui.row({ w: COLUMNS[column], justify: "end" }, [node])),
  ]);
}

// `share` is in percent. Something always shows, and the rest never has zero width to grow by.
function shareBar(share, color) {
  const filled = clamp(share, 3);
  return ui.row({ w: "full", h: 4, radius: 2, clip: true, fill: "surface-3" }, [
    ui.box({ h: 4, radius: 2, grow: filled, fill: color }),
    ui.box({ h: 4, grow: 100 - filled + 0.0001 }),
  ]);
}

module.exports = { H2, BODY, WEAK, WEAKER, NUM, NUM_DIM, FIGURE, CARD, asciiUpper, segmented, tableRow, shareBar };