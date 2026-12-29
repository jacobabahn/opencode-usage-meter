// Only return parsed subscription windows, never the full CLI transcript.
const { spawnSync } = require("node:child_process");
const claude = require("../plans/claude");
const result = spawnSync("/bin/sh", ["-c", require("../plans/unix").claude], {
  input: "", encoding: "utf8", timeout: 42000,
});
const reading = result.status === 0 ? claude.parse(result.stdout) : { error: "network" };
process.stdout.write(JSON.stringify(reading) + "\n");
