// How wide the quota popover's card is. Rune gives a popover that draws its own card no width, so the card sets one.

const CARD = 320;
const EDGES = 2 * 8; // the host's gap to the window on the left and right

// `width` is the window's as the host reports it, in points, if it does.
const popoverWidth = (width) => (Number.isFinite(width) && width > 0 ? Math.min(CARD, Math.max(1, Math.floor(width) - EDGES)) : CARD);

module.exports = { CARD, popoverWidth };
