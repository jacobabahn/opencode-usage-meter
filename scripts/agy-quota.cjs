// Only return parsed Antigravity quota groups, never the full CLI response.
const { spawnSync } = require("node:child_process");
const agy = require("../plans/antigravity");
const result = spawnSync("/bin/sh", ["-c", require("../plans/unix").agy], {
  input: "", encoding: "utf8", timeout: 25000,
});
const reading = result.status === 0 ? agy.parse(result.stdout) : { error: "network" };
process.stdout.write(JSON.stringify(reading) + "\n");
