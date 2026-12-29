// The quota popover's width for the window it opens in. No service tells the window's size, but the host hands it to
// whatever draws in the `window.overlay` slot; this one draws nothing and takes note.

const optional = require("../shared/optional");
const { popoverWidth } = require("./popoversize");

// Returns a function for renders.
module.exports = function trackWindow(ctx, isDisposed) {
  const resized = ctx.CreateSignal();
  let current = popoverWidth();

  function announce() {
    if (!isDisposed()) resized.Fire();
  }

  function note(_view, { width }) {
    const before = current;
    current = popoverWidth(width);
    // Not during a render, and only when the popover would look different.
    if (current !== before) setTimeout(announce, 0);
    return undefined;
  }

  optional(() => ctx.AddSlot({ id: "window-size", at: "window.overlay", render: note }));

  return () => {
    const _ = resized.Version();
    return current;
  };
};
