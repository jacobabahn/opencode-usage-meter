// Installed alongside gpt.js on the server. Never forward raw CLI responses.
const { readFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const gpt = require("./gpt");
const identity = readFileSync(0, "utf8").trim();
const result = spawnSync("/bin/sh", ["-c", require("./unix").codex], {
  input: gpt.requests(), encoding: "utf8", timeout: 30000,
});
const reading = result.status === 0 ? gpt.parse(result.stdout, identity) : { error: "network" };
process.stdout.write(JSON.stringify(reading) + "\n");
