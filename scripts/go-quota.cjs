// Run only on the Go account's server. Return no credential or response metadata.
const { execFileSync } = require("node:child_process");
const { homedir } = require("node:os");

function normalize(usage) {
  const meters = {};
  for (const key of ["rolling", "weekly", "monthly"]) {
    const meter = usage?.[key];
    if (!meter) continue;
    const resetsAt = Date.parse(meter.resetsAt);
    if (!Number.isFinite(resetsAt) || !Number.isFinite(meter.percent) ||
        meter.percent < 0 || meter.percent > 100 || !["ok", "rate-limited"].includes(meter.status)) {
      return { error: "network" };
    }
    meters[key] = { percent: meter.percent, limited: meter.status === "rate-limited" || meter.percent === 100, resetsAt };
  }
  return Object.keys(meters).length ? { meters } : { error: "network" };
}

async function read() {
  const records = JSON.parse(execFileSync(`${homedir()}/.opencode/bin/opencode`, ["auth", "export", "opencode-go"], {
    timeout: 8000, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
  }));
  const key = records.find(r => r.integrationID === "opencode-go" && r.active && r.value?.type === "key")?.value.key;
  if (!key) return { error: "signin" };
  const response = await fetch("https://opencode.ai/inference/go/v1/usage", {
    headers: { Authorization: `Bearer ${key}` }, redirect: "error", signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) return { error: [401, 403].includes(response.status) ? "signin" : "network" };
  return normalize((await response.json()).usage);
}

if (require.main === module) {
  read().catch(() => ({ error: "network" })).then(value => console.log(JSON.stringify(value)));
}
module.exports = { normalize };
