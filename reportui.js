// What the report's cards and sections are drawn with: text styles, a segmented control and table rows.

const ui = require("@opencode/ui");
const { clamp } = require("./lib");

const text = (size, color, more) => Object.freeze({ size, color, ...more });
const figure = { tabular: true, textAlign: "end" };

const H2 = text(13, "text-strong", { weight: "semibold" });
const BODY = text(13, "text-base");
const WEAK = text(12, "text-weak");
const WEAKER = text(11, "text-weaker");
const NUM = text(12, "text-base", figure);
const NUM_DIM = text(12, "text-weak", figure);

// Sections lie flat on the page, as in Desktop's report; only callouts have a frame.
const BLOCK = Object.freeze({ gap: 10 });
const CARD = Object.freeze({ ...BLOCK, pad: 14, radius: 10, fill: "surface-1", border: "border-weak" });

// Widths of a table's figures, left to right.
const COLUMNS = [90, 64, 72];

// Capitals for plain letters only, so a translated label keeps its other characters.
const asciiUpper = (value) => String(value).replace(/[a-z]+/g, (letters) => letters.toUpperCase());

// Made of buttons, because the host's own segmented control takes icons and no text.
function segmented({ key, current, options, pick, changed }) {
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
  return ui.row({ key, gap: 2, pad: 2, radius: 8, fill: "surface-2" }, options.map(choice));
}

// `name` is the node that takes the room left over, `figures` one node per column.
function tableRow(key, rank, name, figures) {
  return ui.row({ key, gap: 10, align: "center", py: 6 }, [
    ui.text(rank, WEAKER, { w: 24 }),
    ui.box({ grow: 1, shrink: true, minW: 0 }, [name]),
    ...figures.map((node, column) => ui.box({ w: COLUMNS[column], align: "end" }, [node])),
  ]);
}

// `share` is in percent. Something always shows, and the rest never has zero width to grow by.
function shareBar(share, color) {
  const filled = clamp(share, 2);
  return ui.row({ w: "full", h: 3, radius: 2, clip: true }, [
    ui.box({ h: 3, grow: filled, fill: color }),
    ui.box({ h: 3, grow: 100 - filled + 0.0001 }),
  ]);
}

module.exports = { H2, BODY, WEAK, WEAKER, NUM, NUM_DIM, CARD, BLOCK, asciiUpper, segmented, tableRow, shareBar };
