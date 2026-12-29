// Text for the interface: translated messages, and numbers in the user's language.

const SCALES = [
  { size: 1e3, letter: "k" },
  { size: 1e6, letter: "m" },
  { size: 1e9, letter: "b" },
];

const roundHalfUp = (value) => Math.floor(value + 0.5);

// Time left or passed in its two largest units: "2d 4h", "3h 12m", "45m", "<1m".
function duration(ms) {
  if (ms < 60_000) return "<1m";
  const total = roundHalfUp(ms / 60_000);
  const parts = [
    [Math.floor(total / 1440), "d"],
    [Math.floor(total / 60) % 24, "h"],
    [total % 60, "m"],
  ];
  const first = parts.findIndex(([amount]) => amount > 0);
  return parts
    .slice(first, first + 2)
    .filter(([amount]) => amount > 0)
    .map(([amount, unit]) => amount + unit)
    .join(" ");
}

function createFormat(ctx) {
  const i18n = ctx.GetService("I18n");
  let mark; // the decimal mark, asked of the host once

  const t = (key, args) => i18n.T(key, args);

  function localized(text) {
    if (mark === undefined) {
      // One and a half has a single decimal in every language, so what stands between the digits is the mark.
      const between = String(i18n.Number(1.5, { maxFraction: 1 })).match(/1(\D)5/);
      mark = between === null ? "." : between[1];
    }
    return text.replace(".", mark);
  }

  const whole = (value) => i18n.Number(roundHalfUp(value), { maxFraction: 0 });

  // A fixed number of decimals. Amounts here are never negative.
  const decimal = (value, digits) => localized(Math.max(0, value).toFixed(digits));

  // Up to `digits` decimals and a scale letter. Not the host's compact notation: some Rune builds ignore the
  // decimals asked for and turn 6.3b into 6b.
  function compactDigits(value, digits) {
    const size = Math.abs(value);
    let index = SCALES.filter((scale) => size >= scale.size).length - 1;
    if (index < 0) return whole(value);
    const step = Math.pow(10, digits);
    const rounded = (scale) => roundHalfUp((size / scale.size) * step) / step;
    // 999.96m would read 1000m: the next letter takes over.
    if (index < SCALES.length - 1 && rounded(SCALES[index]) >= 1000) index += 1;
    const { size: unit, letter } = SCALES[index];
    return localized(String(Number(Math.max(0, value / unit).toFixed(digits)))) + letter;
  }

  function money(value) {
    return i18n.Number(value, { style: "currency", currency: "USD", maxFraction: value < 1000 ? 2 : 0 });
  }

  return {
    t,
    whole,
    decimal,
    compactDigits,
    compact: (value) => compactDigits(value, Math.abs(value) < 1e9 ? 1 : 2),
    money,
    percent: (value) => (value > 0 && value < 0.1 ? "<0.1%" : decimal(value, 1) + "%"),
    tps: (value) => t("stats.speed", { tps: decimal(value, 1) }),
  };
}

module.exports = { createFormat, duration };