const test = require("node:test");
const assert = require("node:assert/strict");
const { createHeaderHold } = require("../session/headerhold");

// A header under a hand-turned clock. `ask(compact, key)` is one redraw; `pass(ms)` runs what falls due.
function header(options) {
  let time = 0;
  let serial = 0;
  let redraws = 0;
  const due = new Map();
  const hold = createHeaderHold({
    now: () => time,
    later: (fn, ms) => { due.set(++serial, { fn, at: time + ms }); return serial; },
    cancel: (id) => due.delete(id),
    redraw: () => { redraws += 1; },
    hold: 100, bounce: 500, longest: 1000,
    ...options,
  });
  return {
    ask: (compact, key = "chip") => hold.compact(key, compact),
    dispose: hold.dispose,
    redraws: () => redraws,
    waiting: () => due.size,
    pass(ms) {
      const end = time + ms;
      const next = () => [...due.entries()].filter(([, job]) => job.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      for (let job = next(); job; job = next()) {
        due.delete(job[0]);
        time = job[1].at;
        job[1].fn();
      }
      time = end;
    },
  };
}

// How long the chip stays compact after the host takes the full form back at once.
function bounce(chip) {
  chip.pass(1);
  assert.equal(chip.ask(true), true);
  const before = chip.redraws();
  let stayed = 0;
  while (chip.ask(false)) {
    chip.pass(1);
    stayed += 1;
  }
  assert.equal(chip.redraws(), before + 1, "one redraw ends the hold");
  return stayed;
}

test("a chip shrinks at once and grows only after the hold", () => {
  const chip = header();
  assert.equal(chip.ask(true), true);
  assert.equal(chip.waiting(), 0, "nothing to wait for while the host wants it compact");
  for (let redraw = 0; redraw < 5; redraw++) assert.equal(chip.ask(false), true);
  assert.equal(chip.waiting(), 1, "redraws share one timer");
  chip.pass(99);
  assert.equal(chip.ask(false), true);
  chip.pass(1);
  assert.equal(chip.redraws(), 1);
  assert.equal(chip.ask(false), false);
});

test("the defaults hold for 800 ms", () => {
  const chip = header({ hold: 800, bounce: 1500, longest: 60_000 });
  chip.ask(true);
  chip.pass(799);
  assert.equal(chip.ask(false), true);
  chip.pass(1);
  assert.equal(chip.ask(false), false);
});

test("a full form that does not fit is retried less and less often", () => {
  const chip = header();
  chip.ask(false);
  assert.deepEqual([bounce(chip), bounce(chip), bounce(chip), bounce(chip)], [400, 800, 1000, 1000]);
});

test("a full form that lasted, or a long narrow spell, starts over", () => {
  const resized = header();
  resized.ask(false);
  bounce(resized);
  resized.pass(500);
  resized.ask(true);
  resized.pass(100);
  assert.equal(resized.ask(false), false);

  const narrow = header();
  narrow.ask(false);
  bounce(narrow);
  bounce(narrow);
  narrow.pass(1);
  narrow.ask(true);
  narrow.pass(1001);
  narrow.ask(true);
  assert.equal(narrow.ask(false), false, "held long enough already");
  assert.equal(bounce(narrow), 400);
});

test("asking for compact again drops the pending redraw", () => {
  const chip = header();
  chip.ask(true);
  chip.ask(false);
  chip.ask(true);
  assert.equal(chip.waiting(), 0);
});

test("chips do not affect each other, and nothing fires after dispose", () => {
  const chips = header();
  chips.ask(true, "speed");
  assert.equal(chips.ask(false, "quota"), false);
  assert.equal(chips.ask(false, "speed"), true);
  chips.ask(true, "quota");
  chips.ask(false, "quota");
  assert.equal(chips.waiting(), 2);
  chips.dispose();
  chips.pass(5000);
  assert.equal(chips.redraws(), 0);
});

test("a header that never fits both forms calms down", () => {
  const chip = header();
  let asked = false;
  let full = 0;
  for (let frame = 0; frame < 400; frame++) {
    const compact = chip.ask(asked);
    full += compact ? 0 : 1;
    asked = !compact;
    chip.pass(16);
  }
  assert.ok(full < 10, `${full} of 400 frames drew the full form`);
});