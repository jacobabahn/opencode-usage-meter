// Adds something that not every host has a place for. Returns what the host answered, or undefined if it refused.
module.exports = function optional(add) {
  try {
    return add();
  } catch {
    // Usage Meter works without it.
    return undefined;
  }
};
