// Steadies the session header. The host asks a chip for its compact form when the title does not fit, and for the
// full one when it does; near the limit each answer causes the other. Once compact, a chip stays so for a while, and
// longer each time the full form is taken straight back.

const DEFAULTS = {
  hold: 800, // the shortest stay in the compact form
  bounce: 1500, // a full form withdrawn sooner than this did not fit
  longest: 60_000,
};

// `now`, `later(fn, ms)` and `cancel(id)` are the clock; `redraw` is called when a held chip may grow again.
function createHeaderHold(options) {
  const { now, later, cancel, redraw, hold, bounce, longest } = { ...DEFAULTS, ...options };
  const chips = new Map();

  function chipFor(key) {
    if (!chips.has(key)) chips.set(key, { form: undefined, since: 0, stay: hold, wake: undefined });
    return chips.get(key);
  }

  function settle(chip) {
    if (chip.wake === undefined) return;
    cancel(chip.wake);
    chip.wake = undefined;
  }

  function change(chip, form) {
    chip.form = form;
    chip.since = now();
  }

  function shrink(chip) {
    settle(chip);
    const age = now() - chip.since;
    if (chip.form !== "compact") {
      const bounced = chip.form === "full" && age < bounce;
      const longer = chip.stay > hold ? chip.stay * 2 : hold * 4;
      chip.stay = bounced ? Math.min(longer, longest) : hold;
      change(chip, "compact");
    } else if (age > longest) {
      // Compact this long at the host's own request: the window is simply narrow.
      chip.stay = hold;
    }
  }

  // Whether the chip has to wait before it may grow.
  function held(chip) {
    const left = chip.form === "compact" ? chip.since + chip.stay - now() : 0;
    if (left <= 0) return false;
    if (chip.wake === undefined) {
      chip.wake = later(() => {
        chip.wake = undefined;
        redraw();
      }, left);
    }
    return true;
  }

  return {
    // Whether to draw the chip compact, given what the host asks for.
    compact(key, asked) {
      const chip = chipFor(key);
      if (asked) {
        shrink(chip);
        return true;
      }
      if (held(chip)) return true;
      settle(chip);
      if (chip.form !== "full") change(chip, "full");
      return false;
    },
    dispose() {
      chips.forEach(settle);
      chips.clear();
    },
  };
}

module.exports = { createHeaderHold };