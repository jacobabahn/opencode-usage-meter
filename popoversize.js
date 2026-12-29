// How large the quota popover's card is. Rune gives a popover that draws its own card no width, so the card sets one.

const CARD = 340;
const EDGES = 2 * 8; // the host's gap to the window on the left and right
const ROOMY = { width: 960, height: 640 }; // below either, each limit takes a single line

const known = (side) => Number.isFinite(side) && side > 0;

// `window` holds the sides the host reports, in points; without them its own idea of `narrow` decides.
function popoverSize({ width, height }, narrow) {
  const cramped = (known(width) && width < ROOMY.width) || (known(height) && height < ROOMY.height);
  const room = known(width) ? Math.max(1, Math.floor(width) - EDGES) : CARD;
  return { width: Math.min(CARD, room), dense: narrow === true || cramped };
}

module.exports = { CARD, popoverSize };