// The quota popover's size for the window it opens in. No service tells the window's size, but the host hands it to
// whatever draws in the `window.overlay` slot; this one draws nothing and takes note.

const optional = require("./optional");
const { popoverSize } = require("./popoversize");

// Returns a function for renders. On a host without the slot, only its own idea of "narrow" counts.
module.exports = function trackWindow(ctx, layout, isDisposed) {
  const resized = ctx.CreateSignal();
  let size = {};

  function announce() {
    if (!isDisposed()) resized.Fire();
  }

  function note(_view, { width, height }) {
    const before = popoverSize(size, false);
    size = { width, height };
    const after = popoverSize(size, false);
    // Not during a render, and only when the popover would look different.
    if (after.width !== before.width || after.dense !== before.dense) setTimeout(announce, 0);
    return undefined;
  }

  optional(() => ctx.AddSlot({ id: "window-size", at: "window.overlay", render: note }));

  return () => {
    const _ = resized.Version();
    return popoverSize(size, layout.Narrow());
  };
};
