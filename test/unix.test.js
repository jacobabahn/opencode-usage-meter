const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const scripts = require("../unix");
const gpt = require("../gpt");
const claude = require("../claude");
const agy = require("../antigravity");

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
