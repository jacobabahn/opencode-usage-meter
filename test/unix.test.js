const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const scripts = require("../plans/unix");
const gpt = require("../plans/gpt");
const claude = require("../plans/claude");
const agy = require("../plans/antigravity");

function run(t, name, stub, input = "", status = 0) {
  const home = fs.mkdtempSync(os.tmpdir() + "/usage-meter test ");
  t.after(() => fs.rmSync(home, { recursive: true }));
  fs.mkdirSync(home + "/.local/bin", { recursive: true });
  fs.writeFileSync(home + "/.local/bin/" + name, "#!/bin/sh\nset -eu\n" + stub, { mode: 0o700 });
  const result = spawnSync("/bin/sh", ["-c", scripts[name]], {
    env: { HOME: home, PATH: process.env.PATH }, input, encoding: "utf8", timeout: 5000,
  });
  assert.equal(result.status, status, result.stderr);
  return result.stdout;
}

test("Codex waits for initialize, ignores events and handles reversed replies", t => {
  const text = run(t, "codex", `
    test "$1" = app-server
    read -r init
    echo '{"id":1,"result":{}}'
    read -r ready
    read -r account
    read -r limits
    echo '{"method":"event","id":2}'
    echo '{"id":3,"result":{"rateLimits":{"secondary":{"usedPercent":18}}}}'
    echo '{"id":2,"result":{"account":{"type":"chatgpt"}}}'
  `, gpt.requests());
  assert.equal(text.includes("event"), false);
  assert.equal(gpt.parse(text).meters.weekly.percent, 18);
});

test("Claude forwards only the usage report", t => {
  const text = run(t, "claude", `
    test "$2" = /usage
    echo '{"type":"init"}'
    echo '{"usage_report":{"rate_limits":{"limits":[{"kind":"session","percent":22}]}}}'
  `);
  assert.equal(text.includes("init"), false);
  assert.equal(claude.parse(text).meters.rolling.percent, 22);
});

test("a failed Claude run keeps its exit status; signed out is still a clean run without a report", t => {
  const init = "echo '{\"type\":\"init\"}'\n";
  const report = `echo '{"usage_report":{"rate_limits":{"limits":[{"kind":"session","percent":22}]}}}'\n`;
  for (const body of ["", init, init + report]) {
    run(t, "claude", body + "exit 12", "", 12);
  }
  assert.deepEqual(claude.parse(run(t, "claude", init)), { error: "signin" });
  const special = run(t, "claude", String.raw`printf '%s\n' '{"usage_report":{"text":"a\\n%s 100%","rate_limits":null}}'`);
  assert.equal(JSON.parse(special).usage_report.text, "a\\n%s 100%", "the report arrives unchanged");
});

test("Antigravity runs agy usage --json and parses both quota groups", t => {
  const text = run(t, "agy", `
    test "$1" = usage
    test "$2" = --json
    echo '{"status":"SUCCESS","command":{"name":"usage","data":{"groups":[{"name":"Gemini Models","buckets":[{"id":"gemini-5h","window":"5h","remaining_fraction":0.75}]},{"name":"Claude and GPT models","buckets":[{"id":"3p-weekly","window":"weekly","remaining_fraction":0.9}]}]}}}'
  `);
  const parsed = agy.parse(text);
  assert.equal(Math.round(parsed.meters.gemini.rolling.percent), 25);
  assert.equal(Math.round(parsed.meters.thirdParty.weekly.percent), 10);
});

test("the embedded copy of the session scan is up to date", async () => {
  const { embedded } = await import("../scripts/embed.mjs");
  assert.equal(fs.readFileSync(require.resolve("../usage/localscan"), "utf8"), embedded(), "run node scripts/embed.mjs");
});

test("the session scan runs in Node without anything installed, or else in OpenCode's own program", (t) => {
  const home = fs.mkdtempSync(os.tmpdir() + "/usage-meter test ");
  t.after(() => fs.rmSync(home, { recursive: true }));
  const sessions = home + "/.codex/sessions";
  fs.mkdirSync(sessions, { recursive: true });
  const at = new Date().toISOString();
  const usage = { input_tokens: 100, cached_input_tokens: 80, output_tokens: 20, reasoning_output_tokens: 5 };
  fs.writeFileSync(sessions + "/one.jsonl", [
    { timestamp: at, type: "turn_context", payload: { model: "gpt" } },
    { timestamp: at, type: "event_msg", payload: { type: "token_count", info: { total_token_usage: usage, last_token_usage: usage } } },
  ].map((line) => JSON.stringify(line)).join("\n"));
  // The machine may have its own Node in the folders the script adds.
  const script = scripts.usage.replace("/opt/homebrew/bin:/usr/local/bin:", "");
  assert.notEqual(script, scripts.usage);
  const scan = (env) => {
    const result = spawnSync("/bin/sh", ["-c", script], { env: { HOME: home, ...env }, input: require("../usage/localscan"), encoding: "utf8", timeout: 20_000 });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const expected = [[at.slice(0, 10), "gpt", "", 1, 20, 80, 0, 15, 5]];
  assert.deepEqual(JSON.parse(scan({ PATH: process.env.PATH })).codex, expected);

  // A folder of tools without Node, and an `opencode` that is Node in disguise.
  const bin = home + "/tools";
  fs.mkdirSync(bin);
  assert.equal(scan({ PATH: bin }), "none");
  fs.mkdirSync(home + "/.opencode/bin", { recursive: true });
  fs.writeFileSync(home + "/.opencode/bin/opencode", `#!/bin/sh\ntest "$BUN_BE_BUN $*" = "1 run -" && exec "${process.execPath}" -\n`, { mode: 0o700 });
  assert.deepEqual(JSON.parse(scan({ PATH: bin })).codex, expected);
});
