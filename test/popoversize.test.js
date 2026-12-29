const test = require("node:test");
const assert = require("node:assert/strict");
const { CARD, popoverSize } = require("../popoversize");

const cases = [
  ["roomy", { width: 1440, height: 900 }, false, CARD, false],
  ["just roomy enough", { width: 960, height: 640 }, false, CARD, false],
  ["a point too narrow", { width: 959, height: 900 }, false, CARD, true],
  ["a point too short", { width: 1440, height: 639 }, false, CARD, true],
  ["exactly the card and its edges", { width: CARD + 16, height: 900 }, false, CARD, true],
  ["narrower than the card", { width: 320.7, height: 900 }, false, 304, true],
  ["no room at all", { width: 4, height: 900 }, false, 1, true],
  ["unknown to the host", {}, false, CARD, false],
  ["unknown but narrow", {}, true, CARD, true],
  ["nonsense sides", { width: 0, height: NaN }, false, CARD, false],
];

for (const [name, window, narrow, width, dense] of cases) {
  test(`a window that is ${name}`, () => assert.deepEqual(popoverSize(window, narrow), { width, dense }));
}