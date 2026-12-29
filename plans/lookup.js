// The SSH destination is configured locally. Only fixed commands run remotely.
const Loader = require("../shared/loader");

const HELPERS = { go: "go-quota.cjs", claude: "claude-quota.cjs", gpt: "codex-quota.cjs", agy: "agy-quota.cjs" };

async function lookup(process, destination, provider, identity) {
  const helper = HELPERS[provider] ?? "codex-quota.cjs";
  const result = await Loader.run(process, {
    program: "/usr/bin/ssh",
    args: ["-T", "-oBatchMode=yes", "-oStrictHostKeyChecking=yes", "-oConnectTimeout=6",
      "-oClearAllForwardings=yes", "-oForwardAgent=no", "--", destination,
      "exec ~/.local/bin/node ~/.local/lib/opencode-usage-meter/scripts/" + helper],
    stdin: (typeof identity === "string" ? identity : "") + "\n",
    timeout: provider === "claude" ? 55 : 40,
  });
  if (!result.ok) return { error: "network" };
  const data = JSON.parse(result.stdout);
  if (data?.meters && typeof data.meters === "object") return { meters: data.meters };
  return { error: ["account", "apikey", "signin", "missing"].includes(data?.error) ? data.error : "network" };
}

lookup.usage = async function usage(process, destination) {
  return Loader.run(process, {
    program: "/usr/bin/ssh",
    args: ["-T", "-oBatchMode=yes", "-oStrictHostKeyChecking=yes", "-oConnectTimeout=6",
      "-oClearAllForwardings=yes", "-oForwardAgent=no", "--", destination,
      "exec ~/.local/bin/node ~/.local/lib/opencode-usage-meter/scripts/local-usage.cjs"],
    stdin: "",
    timeout: 60,
  });
};

module.exports = lookup;
