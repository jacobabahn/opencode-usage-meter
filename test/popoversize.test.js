const test = require("node:test");
const assert = require("node:assert/strict");
const { CARD, popoverWidth } = require("../quota/popoversize");

for (const [name, window, width] of [
  ["wide", 1440, CARD],
  ["exactly the card and its edges", CARD + 16, CARD],
  ["narrower than the card", 300.7, 284],
  ["no room at all", 4, 1],
  ["unknown to the host", undefined, CARD],
  ["nonsense", 0, CARD],
]) {
  test(`a window that is ${name}`, () => assert.equal(popoverWidth(window), width));
}
