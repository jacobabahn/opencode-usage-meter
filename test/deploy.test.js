const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const root = path.join(__dirname, "..");
const deployPromise = import(pathToFileURL(path.join(root, "scripts", "deploy.mjs")).href);

test("plugin file list is derived from tracked files", async () => {
  const deploy = await deployPromise;
  const files = deploy.selectPluginFiles([
    "README.md",
    "AGENTS.md",
    "LICENSE",
    "init.js",
    "remote.js",
    "icons/usage.svg",
    "locales/en.json",
    "plugin.toml",
    "test/deploy.test.js",
    "testing/host.js",
    "scripts/deploy.mjs",
    "scripts/go-quota.cjs",
    "package.json",
    "package-lock.json",
    "eslint.config.mjs",
    ".github/workflows/ci.yml",
    ".gitignore",
    "docs/architecture.md",
  ]);
  assert.deepEqual(files, [
    "LICENSE",
    "README.md",
    "icons/usage.svg",
    "init.js",
    "locales/en.json",
    "plugin.toml",
    "remote.js",
  ]);
});

test("server file list follows require() transitively and flattens", async () => {
  const deploy = await deployPromise;
  const files = deploy.selectServerFiles(root);
  for (const expected of [
    "scripts/claude-quota.cjs",
    "scripts/codex-quota.cjs",
    "scripts/go-quota.cjs",
    "claude.js",
    "gpt.js",
    "plans.js",
    "windows.js",
    "lookup.js",
    "unix.js",
    "remote.js",
  ]) {
    assert.ok(files.includes(expected), expected + " is in the server set");
  }
  assert.ok(!files.includes("test/deploy.test.js"));
  assert.ok(!files.includes("scripts/check.mjs"));
  const entries = deploy.fileEntries(files, true);
  const names = entries.map((entry) => entry.dest);
  assert.equal(new Set(names).size, names.length, "flattened names are unique");
  assert.ok(names.includes("claude-quota.cjs"));
  assert.ok(names.includes("plans.js"));
});

test("local install keeps remote.js, removes only the stale files it is given and verifies hashes", async (t) => {
  const deploy = await deployPromise;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usage-meter-deploy-test-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const target = path.join(temp, "opencode-usage-meter");
  fs.mkdirSync(path.join(target, "icons"), { recursive: true });
  fs.mkdirSync(path.join(target, "old"), { recursive: true });
  const customRemote = 'module.exports = { destination: "example.invalid" };\n';
  fs.writeFileSync(path.join(target, "remote.js"), customRemote);
  const shipped = ["stale.js", "icons/old.svg", "old/stale.js"];
  const foreign = ["data.json", "notes.md", "icons/mine.svg", "keep.txt"];
  for (const stale of [...shipped, ...foreign]) {
    fs.writeFileSync(path.join(target, stale), "stale\n");
  }

  const files = ["windows.js", "remote.js", "icons/usage.svg", "locales/en.json"];
  const entries = deploy.fileEntries(files);
  const stale = deploy.staleNames([...shipped, "never-installed.js", ...files], entries);
  assert.ok(!stale.includes("remote.js"));
  const result = deploy.installLocal({ root, entries, stale, destination: target, log: () => {} });

  assert.equal(fs.readFileSync(path.join(target, "remote.js"), "utf8"), customRemote);
  assert.equal(deploy.sha256File(path.join(target, "windows.js")), deploy.sha256File(path.join(root, "windows.js")));
  assert.equal(deploy.sha256File(path.join(target, "icons/usage.svg")), deploy.sha256File(path.join(root, "icons/usage.svg")));
  assert.equal(deploy.sha256File(path.join(target, "locales/en.json")), deploy.sha256File(path.join(root, "locales/en.json")));
  for (const name of shipped) assert.ok(!fs.existsSync(path.join(target, name)), name + " was removed");
  for (const name of foreign) assert.ok(fs.existsSync(path.join(target, name)), name + " was kept");
  assert.equal(result.hashes["remote.js"], deploy.sha256File(path.join(target, "remote.js")));
});

test("local install detects a sha256 mismatch", async (t) => {
  const deploy = await deployPromise;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usage-meter-deploy-mismatch-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const target = path.join(temp, "opencode-usage-meter");
  const entries = deploy.fileEntries(["windows.js"]);
  assert.throws(
    () => deploy.installLocal({
      root,
      entries,
      destination: target,
      log: () => {},
      copyFile: (src, dst) => {
        fs.copyFileSync(src, dst);
        fs.writeFileSync(dst, "corrupted\n");
      },
    }),
    /sha256 mismatch/,
  );
});

test("zip has a top-level opencode-usage-meter folder", async (t) => {
  const deploy = await deployPromise;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "usage-meter-zip-test-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const out = path.join(temp, "usage-meter.zip");
  const entries = deploy.fileEntries(["plugin.toml", "icons/usage.svg"]);
  deploy.createZip({ root, entries, output: out, log: () => {} });
  const names = execFileSync("python3", [
    "-c",
    "import sys, zipfile\nprint('\\n'.join(zipfile.ZipFile(sys.argv[1]).namelist()))",
    out,
  ], { encoding: "utf8" }).trim().split("\n").sort();
  assert.deepEqual(names, ["opencode-usage-meter/icons/usage.svg", "opencode-usage-meter/plugin.toml"]);
});

// A repository with one commit per version. Each version lists every file it has.
function repository(t, versions) {
  for (const name of Object.keys(process.env)) {
    if (name.startsWith("GIT_")) delete process.env[name]; // a hook's GIT_DIR would point at the real repository
  }
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "usage-meter-history-test-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", [
    "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false",
    "-c", "core.hooksPath=/dev/null", ...args,
  ], { cwd: repo, stdio: "ignore" });
  git("init");
  for (const files of versions) {
    for (const name of fs.readdirSync(repo)) {
      if (name !== ".git") fs.rmSync(path.join(repo, name), { recursive: true });
    }
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
      fs.writeFileSync(path.join(repo, name), text);
    }
    git("add", "-A");
    git("commit", "-m", "version");
  }
  return repo;
}

const historyVersions = [
  // Before the deploy script: nothing here was ever installed by it.
  { "CHANGELOG.md": "", "ancient.js": "", "init.js": "" },
  {
    "scripts/deploy.mjs": "", "scripts/check.mjs": "", "scripts/old-quota.cjs": 'require("./shared");',
    "scripts/go-quota.cjs": 'require("./shared"); require("./remote");', "scripts/notes.json": "",
    "shared.js": 'require("./deep");', "deep.js": "", "remote.js": "", "init.js": "", "view.js": "", "panel.js": "",
    "icons/old.svg": "", "README.md": "", "test/golden/report.json": "", "docs/guide.md": "", "package.json": "",
  },
  // A version that could not be deployed to the server.
  { "scripts/deploy.mjs": "", "scripts/go-quota.cjs": 'require("./missing"); require("./broken");', "broken.js": "", "init.js": "" },
  // Now: helpers, modules, an icon, docs and fixtures are gone, view.js was renamed and panel.js stayed.
  { "scripts/deploy.mjs": "", "scripts/go-quota.cjs": "", "init.js": "", "views.js": "", "panel.js": "" },
];

function installOver(deploy, t, repo, entries, installed, names) {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), "usage-meter-history-target-"));
  t.after(() => fs.rmSync(target, { recursive: true, force: true }));
  for (const name of names) {
    fs.mkdirSync(path.dirname(path.join(target, name)), { recursive: true });
    fs.writeFileSync(path.join(target, name), "existing\n");
  }
  const stale = deploy.staleNames(installed, entries);
  deploy.installLocal({ root: repo, entries, stale, destination: target, log: () => {} });
  return names.filter((name) => !fs.existsSync(path.join(target, name))).sort();
}

test("a plugin deploy removes only files an earlier version installed there", async (t) => {
  const deploy = await deployPromise;
  const repo = repository(t, historyVersions);
  const entries = deploy.fileEntries(deploy.selectPluginFiles(deploy.trackedFiles(repo)));
  const removed = installOver(deploy, t, repo, entries, deploy.installedPluginNames(repo), [
    "view.js", "icons/old.svg", "shared.js", "remote.js", "panel.js",
    // The user's own, though the repository once had files of the same path or name.
    "report.json", "test/golden/report.json", "docs/guide.md", "package.json", "CHANGELOG.md", "ancient.js", "mine.js",
  ]);
  assert.deepEqual(removed, ["icons/old.svg", "shared.js", "view.js"]);
});

test("a server deploy removes only helpers and modules an earlier version installed there", async (t) => {
  const deploy = await deployPromise;
  const repo = repository(t, historyVersions);
  const entries = deploy.fileEntries(deploy.selectServerFiles(repo), true);
  const removed = installOver(deploy, t, repo, entries, deploy.installedServerNames(repo), [
    "old-quota.cjs", "shared.js", "deep.js", "remote.js", "go-quota.cjs",
    // The user's own, though the repository once had files of the same name.
    "report.json", "README.md", "notes.json", "check.mjs", "old.svg", "guide.md", "view.js", "panel.js", "init.js", "broken.js",
  ]);
  assert.deepEqual(removed, ["deep.js", "old-quota.cjs", "shared.js"]);
});
test("every documented form parses, with --dry-run before or after the target", async () => {
  const { parseArgs } = await deployPromise;
  const targets = [
    [["mac.example.invalid"], { host: "mac.example.invalid" }],
    [["--opencode"], { opencode: true }],
    [["--server"], { server: true }],
    [["--zip", "out/usage-meter.zip"], { zip: "out/usage-meter.zip" }],
    [["--zip=out/usage-meter.zip"], { zip: "out/usage-meter.zip" }],
    [["--zip", "./-odd.zip"], { zip: "./-odd.zip" }],
  ];
  const none = { force: false, dryRun: false, opencode: false, server: false, zip: undefined, help: false, host: undefined };
  for (const [args, expected] of targets) {
    assert.deepEqual(parseArgs(args), { ...none, ...expected });
    assert.deepEqual(parseArgs([...args, "--force"]), { ...none, ...expected, force: true });
    assert.deepEqual(parseArgs(["--dry-run", ...args]), { ...none, ...expected, dryRun: true });
    assert.deepEqual(parseArgs([...args, "--dry-run"]), { ...none, ...expected, dryRun: true });
  }
  assert.equal(parseArgs(["--help"]).help, true);
  assert.equal(parseArgs(["-h"]).help, true);
});

test("--zip without a usable file is refused", async () => {
  const { parseArgs } = await deployPromise;
  for (const args of [
    ["--zip"], ["--zip", ""], ["--zip="], ["--zip", "--dry-run"], ["--dry-run", "--zip"], ["--zip", "--force"],
    ["--zip", "--dry-run", "usage-meter.zip"], ["--zip", "-h"], ["--zip=--dry-run"],
  ]) {
    assert.throws(() => parseArgs(args), /^Error: --zip needs a file/, args.join(" "));
  }
});

test("conflicting, repeated and missing targets are refused", async () => {
  const { parseArgs } = await deployPromise;
  for (const args of [
    ["--server", "--server"], ["--opencode", "--opencode"], ["--zip", "a.zip", "--zip", "b.zip"], ["--zip=a.zip", "--zip=a.zip"],
    ["one.example.invalid", "two.example.invalid"], ["--server", "--opencode"], ["--zip", "a.zip", "--server"],
    ["--zip", "a.zip", "mac.example.invalid"], ["mac.example.invalid", "--dry-run", "--opencode"],
  ]) {
    assert.throws(() => parseArgs(args), /^Error: Give only one target, not /, args.join(" "));
  }
  assert.throws(() => parseArgs(["--dry-run"]), /^Error: Choose one of /);
  assert.throws(() => parseArgs(["--unknown"]), /^Error: Unknown option: --unknown/);
});

test("a usage error exits nonzero and prints the usage", (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "usage-meter-usage-test-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  // Each form also holds a --dry-run that counts, so a parser that accepts one by mistake still changes nothing.
  for (const args of [["--zip=", "--dry-run"], ["--zip", "--force", "--dry-run"], ["--server", "--server", "--dry-run"]]) {
    const run = spawnSync(process.execPath, [path.join(root, "scripts", "deploy.mjs"), ...args], { cwd, encoding: "utf8" });
    assert.equal(run.status, 2, args.join(" "));
    assert.match(run.stderr, /^(--zip needs a file|Give only one target).*\nUsage:/);
    assert.equal(run.stdout, "");
  }
  assert.deepEqual(fs.readdirSync(cwd), []);
});

test("a server file list with a required file git does not track is refused", async (t) => {
  const deploy = await deployPromise;
  const tracked = deploy.trackedFiles(root);
  assert.ok(deploy.selectServerFiles(root, tracked).includes("lib.js"));
  assert.throws(() => deploy.selectServerFiles(root, tracked.filter((file) => file !== "lib.js")), /Cannot resolve \.\/lib required by .*tracked/);

  const repo = repository(t, [{ "scripts/deploy.mjs": "", "scripts/go-quota.cjs": 'require("./helper");' }]);
  fs.writeFileSync(path.join(repo, "helper.js"), "");
  assert.throws(() => deploy.selectServerFiles(repo), /Cannot resolve \.\/helper/);
  execFileSync("git", ["add", "helper.js"], { cwd: repo });
  assert.deepEqual(deploy.selectServerFiles(repo), ["helper.js", "scripts/go-quota.cjs"]);
});
