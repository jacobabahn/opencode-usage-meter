// The quota meters in the title bar, there only while switched on: on a Mac with the sidebar layout, Rune keeps a bar
// free at the top of the window for anything registered in it, even if that draws nothing.

const optional = require("./optional");

// `render` draws the meters, and `inputs` reads the same signals as it does.
module.exports = function titlebarMeters(ctx, display, { render, inputs, isDisposed }) {
  let parts = [];

  function add() {
    const meters = ctx.AddSlot({ id: "quota-titlebar", at: "titlebar.end", render });
    // Rune draws the title bar once and keeps it until something it depends on changes. What a slot reads is not
    // part of that, but what an item's `show` reads is. So this item, which never shows, brings new readings to the
    // meters. Without it they would wait for the next rebuild, such as when the sidebar opens.
    const waker = optional(() => ctx.AddTitlebarItem({ id: "quota-refresh", alwaysInTitlebar: true, show: inputs }));
    parts = waker ? [meters, waker] : [meters];
  }

  function remove() {
    const old = parts;
    parts = [];
    old.forEach((part) => part.Withdraw());
  }

  function sync() {
    // Read here, not taken from the event: after quick toggles the event's value may be an old one.
    const wanted = display.Get().titlebarMeters === true && !isDisposed();
    const present = parts.length > 0;
    if (wanted && !present) add();
    if (present && !wanted) remove();
  }

  display.Changed.Connect(sync);
  sync();
};
