const test = require("node:test");
const assert = require("node:assert/strict");
const lib = require("../shared/lib");

test("isTable accepts objects and arrays, not null or primitives", () => {
  assert.equal(lib.isTable({}), true);
  assert.equal(lib.isTable([]), true);
  assert.equal(lib.isTable(null), false);
  assert.equal(lib.isTable(undefined), false);
  assert.equal(lib.isTable("x"), false);
  assert.equal(lib.isTable(1), false);
  assert.equal(lib.isTable(true), false);
});

test("vals walks arrays and keyed tables, and treats other values as empty", () => {
  const keyed = { a: 1, b: 2 };
  assert.deepEqual(lib.vals([1, 2]), [1, 2]);
  assert.deepEqual(lib.vals(keyed), [1, 2]);
  assert.deepEqual(lib.vals(null), []);
  assert.deepEqual(lib.vals(undefined), []);
  assert.deepEqual(lib.vals("12"), []);
  assert.deepEqual(lib.vals(12), []);
  assert.deepEqual(lib.vals(NaN), []);
});

test("toNumber keeps numbers and parses numeric strings", () => {
  assert.equal(lib.toNumber(5), 5);
  assert.equal(lib.toNumber(0), 0);
  assert.equal(lib.toNumber("42"), 42);
  assert.equal(lib.toNumber(" 3.5 "), 3.5);
  assert.equal(lib.toNumber("0x10"), 16);
  assert.equal(lib.toNumber(NaN), undefined);
  assert.equal(lib.toNumber("abc"), undefined);
  assert.equal(lib.toNumber(""), undefined);
  assert.equal(lib.toNumber("   "), undefined);
  assert.equal(lib.toNumber(null), undefined);
  assert.equal(lib.toNumber(undefined), undefined);
  assert.equal(lib.toNumber([]), undefined);
  assert.equal(lib.toNumber([1]), undefined);
  assert.equal(lib.toNumber({}), undefined);
  assert.equal(lib.toNumber(true), undefined);
});

test("toNumberText parses only numeric strings", () => {
  assert.equal(lib.toNumberText("42"), 42);
  assert.equal(lib.toNumberText(" 3.5 "), 3.5);
  assert.equal(lib.toNumberText("0x10"), 16);
  assert.equal(lib.toNumberText("abc"), undefined);
  assert.equal(lib.toNumberText(""), undefined);
  assert.equal(lib.toNumberText("   "), undefined);
  assert.equal(lib.toNumberText(NaN), undefined);
  assert.equal(lib.toNumberText(null), undefined);
  assert.equal(lib.toNumberText(undefined), undefined);
  assert.equal(lib.toNumberText([]), undefined);
  assert.equal(lib.toNumberText(5), undefined);
});

test("clamp bounds values and defaults to 0..100", () => {
  assert.equal(lib.clamp(150), 100);
  assert.equal(lib.clamp(-5), 0);
  assert.equal(lib.clamp(50), 50);
  assert.equal(lib.clamp(150, 0, 100), 100);
  assert.equal(lib.clamp(1, 2, 100), 2);
});

test("clear empties a map in place", () => {
  const map = { a: 1, b: 2 };
  lib.clear(map);
  assert.deepEqual(map, {});
});

test("utcDate floors to the UTC day", () => {
  assert.equal(lib.utcDate(0), "1970-01-01");
  assert.equal(lib.utcDate(Date.UTC(2026, 11, 21, 23, 59, 59, 999)), "2026-12-21");
  assert.equal(lib.utcDate(Date.UTC(2026, 11, 22, 0, 0, 0, 0)), "2026-12-22");
});

test("time constants", () => {
  assert.equal(lib.HOUR, 3_600_000);
  assert.equal(lib.DAY, 86_400_000);
});
