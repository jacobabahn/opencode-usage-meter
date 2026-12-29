#!/usr/bin/env node
// Deploy Usage Meter: the plugin to this machine's OpenCode server or a Mac over SSH, the quota helpers to this machine, or an install zip.
// File lists are derived from git and require() so there is no hand-maintained tar list.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SSH_OPTIONS = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10"];
const PLUGIN_EXCLUDED_PREFIXES = ["test/", "testing/", "scripts/", ".github/", "docs/"];
const PLUGIN_EXCLUDED_FILES = new Set([
  "package.json",
  "package-lock.json",
  "eslint.config.mjs",
  ".gitignore",
  "AGENTS.md",
]);
const REMOTE_TARGET = "~/Library/Application Support/rune-opencode/plugins/opencode-usage-meter";
const SERVER_TARGET = path.join(os.homedir(), ".local", "lib", "opencode-usage-meter");
// OpenCode serves the plugins in this folder to the desktop apps connected to it.
const OPENCODE_TARGET = path.join(os.homedir(), ".config", "opencode", "plugins", "opencode-usage-meter");

const USAGE = `Usage:
  node scripts/deploy.mjs <ssh-host> [--dry-run] [--force]
  node scripts/deploy.mjs --opencode [--dry-run] [--force]
  node scripts/deploy.mjs --server [--dry-run] [--force]
  node scripts/deploy.mjs --zip <file> [--dry-run] [--force]`;

export function trackedFiles(root = ROOT) {
  const out = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" });
  return out.split("\0").filter(Boolean);
}

// The checkout as selectServerFiles reads it; revisions() offers the same call for a commit.
function checkout(root) {
  return {
    read: (file) => fs.readFileSync(path.join(root, file), "utf8"),
  };
}

function git(root, ...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

// Every commit behind HEAD that has this script, with its files. Older commits could not deploy, so what they
// tracked was never installed by it. A shallow clone sees fewer commits and so removes less.
function* revisions(root) {
  const sources = new Map();
  for (const commit of git(root, "rev-list", "HEAD").split("\n").filter(Boolean)) {
    const blobs = new Map();
    for (const line of git(root, "ls-tree", "-r", "-z", commit).split("\0").filter(Boolean)) {
      const tab = line.indexOf("\t");
      blobs.set(line.slice(tab + 1), line.slice(0, tab).split(" ")[2]);
    }
    if (!blobs.has("scripts/deploy.mjs")) continue;
    yield {
      tracked: [...blobs.keys()],
      read: (file) => {
        const blob = blobs.get(file);
        if (!sources.has(blob)) sources.set(blob, git(root, "cat-file", "blob", blob));
        return sources.get(blob);
      },
    };
  }
}

// The names earlier versions installed: what the target's own selection picks from each of them. Only these may be
// removed from a target, so a user's report.json is not mistaken for a test fixture of that name. Files only an
// older selection rule would have picked are left in place.
export function installedPluginNames(root = ROOT) {
  const names = new Set();
  for (const revision of revisions(root)) {
    for (const file of selectPluginFiles(revision.tracked)) names.add(file);
  }
  return [...names];
}

export function installedServerNames(root = ROOT) {
  const names = new Set();
  for (const revision of revisions(root)) {
    for (const flat of [false, true]) {
      try {
        const entries = fileEntries(selectServerFiles(root, revision.tracked, revision, flat), flat);
        for (const entry of entries) names.add(entry.dest);
        break;
      } catch {
        // Not a version of this layout. One whose helpers resolve in neither could not be installed.
      }
    }
  }
  return [...names];
}

// Installed names from earlier versions that this one no longer has.
export function staleNames(installed, entries) {
  const keep = new Set(entries.map((entry) => entry.dest));
  return [...new Set(installed)].filter((name) => name !== "remote.js" && !keep.has(name)).sort();
}

// Every tracked file except tests, testing/, tooling, CI and docs.
export function selectPluginFiles(tracked) {
  return [...new Set(tracked)]
    .filter((file) => !PLUGIN_EXCLUDED_PREFIXES.some((prefix) => file.startsWith(prefix)))
    .filter((file) => !PLUGIN_EXCLUDED_FILES.has(file))
    .sort();
}

function parseRequires(source) {
  const specs = [];
  const pattern = /\brequire\(\s*["']([^"']+)["']\s*\)/g;
  for (const match of source.matchAll(pattern)) {
    if (match[1].startsWith(".")) specs.push(match[1]);
  }
  return specs;
}

function resolveRelative(tracked, from, spec, flat) {
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  const candidates = path.posix.extname(base) ? [base] : [base, base + ".js", base + ".cjs", base + ".json"];
  // Versions before the modules had folders required the root ones as if they were in scripts/.
  const bare = spec.replace(/^\.\//, "");
  if (flat && !bare.includes("/")) {
    candidates.push(...(path.posix.extname(bare) ? [bare] : [bare + ".js", bare + ".cjs", bare + ".json"]));
  }
  for (const candidate of candidates) {
    if (tracked.has(candidate)) return candidate;
  }
  throw new Error(`Cannot resolve ${spec} required by ${from} among the tracked files`);
}

// scripts/*-quota.cjs and scripts/*-usage.cjs plus everything they require(), followed transitively through tracked files only.
export function selectServerFiles(root = ROOT, tracked = trackedFiles(root), version = checkout(root), flat = false) {
  const entries = tracked.filter((file) => /^scripts\/[^/]+-(?:quota|usage)\.cjs$/.test(file)).sort();
  const known = new Set(tracked);
  const seen = new Set();
  const queue = [...entries];
  while (queue.length > 0) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const spec of parseRequires(version.read(file))) {
      const target = resolveRelative(known, file, spec, flat);
      if (!seen.has(target)) queue.push(target);
    }
  }
  return [...seen].sort();
}

export function fileEntries(files, flatten = false) {
  const seen = new Set();
  return files.map((source) => {
    const dest = flatten ? path.posix.basename(source) : source;
    if (seen.has(dest)) throw new Error(`Duplicate install path: ${dest}`);
    seen.add(dest);
    return { source, dest };
  });
}

export function sha256File(file) {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

export function verifyInstalled(destination, expected) {
  for (const [rel, hash] of Object.entries(expected)) {
    const file = path.join(destination, rel);
    if (!fs.existsSync(file)) throw new Error(`sha256 mismatch: ${rel} is missing`);
    const actual = sha256File(file);
    if (actual !== hash) throw new Error(`sha256 mismatch for ${rel}: expected ${hash}, got ${actual}`);
  }
}

function removeStale(destination, stale) {
  for (const name of stale) fs.rmSync(path.join(destination, name), { force: true });
}

function stageFiles(root, entries) {
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), "usage-meter-stage-"));
  for (const entry of entries) {
    const staged = path.join(staging, entry.dest);
    fs.mkdirSync(path.dirname(staged), { recursive: true });
    fs.copyFileSync(path.join(root, entry.source), staged);
  }
  return staging;
}

function stagedHashes(staging, entries) {
  const hashes = {};
  for (const entry of entries) hashes[entry.dest] = sha256File(path.join(staging, entry.dest));
  return hashes;
}

export function installLocal({
  root = ROOT,
  entries,
  stale = [],
  destination,
  dryRun = false,
  log = console.log,
  copyFile = fs.copyFileSync,
}) {
  const dest = path.resolve(destination);
  if (dryRun) {
    log(`Would install ${entries.length} files into ${dest}`);
    for (const entry of entries) log(`  ${entry.source} -> ${path.join(dest, entry.dest)}`);
    return { destination: dest, installed: entries.map((entry) => entry.dest), hashes: {} };
  }
  const staging = stageFiles(root, entries);
  try {
    fs.mkdirSync(dest, { recursive: true });
    const expected = {};
    for (const entry of entries) {
      const dst = path.join(dest, entry.dest);
      const staged = path.join(staging, entry.dest);
      if (entry.dest === "remote.js" && fs.existsSync(dst)) {
        expected[entry.dest] = sha256File(dst);
        continue;
      }
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      copyFile(staged, dst);
      expected[entry.dest] = sha256File(staged);
    }
    verifyInstalled(dest, expected);
    removeStale(dest, stale);
    log(`Installed ${entries.length} files into ${dest}`);
    return { destination: dest, installed: entries.map((entry) => entry.dest), hashes: expected };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

function shellQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'";
}

function remoteScript(remoteTemp, entries, stale, hashes) {
  const lines = [
    "set -eu",
    `tmp=${shellQuote(remoteTemp)}`,
    'target="$HOME/Library/Application Support/rune-opencode/plugins/opencode-usage-meter"',
    'mkdir -p "$target"',
    'remote_hash=""',
    'if [ -e "$target/remote.js" ]; then',
    '  remote_hash=$(shasum -a 256 "$target/remote.js" | awk \'{print $1}\')',
    "fi",
  ];
  for (const entry of entries) {
    const rel = shellQuote(entry.dest);
    lines.push(
      `rel=${rel}`,
      'if [ "$rel" = "remote.js" ] && [ -e "$target/$rel" ]; then',
      "  :",
      "else",
      '  mkdir -p "$(dirname "$target/$rel")"',
      '  cp "$tmp/$rel" "$target/$rel"',
      "fi",
      `expected=${shellQuote(hashes[entry.dest])}`,
      'if [ "$rel" = "remote.js" ] && [ -n "$remote_hash" ]; then expected="$remote_hash"; fi',
      'actual=$(shasum -a 256 "$target/$rel" | awk \'{print $1}\')',
      'if [ "$actual" != "$expected" ]; then echo "sha256 mismatch for $rel" >&2; exit 1; fi',
    );
  }
  // Last, so a failed copy never leaves the folder without the files it had.
  for (const name of stale) lines.push(`rm -f "$target"/${shellQuote(name)}`);
  return lines.join("\n") + "\n";
}

export function installRemote({ host, root = ROOT, entries, stale = [], dryRun = false, log = console.log }) {
  if (dryRun) {
    log(`Would install ${entries.length} files into ${REMOTE_TARGET} on ${host}`);
    for (const entry of entries) log(`  ${entry.source} -> ${REMOTE_TARGET}/${entry.dest}`);
    return;
  }
  const staging = stageFiles(root, entries);
  let remoteTemp;
  try {
    const hashes = stagedHashes(staging, entries);
    const archive = execFileSync("tar", ["-cf", "-", "-C", staging, "."], { maxBuffer: 64 * 1024 * 1024 });
    remoteTemp = execFileSync(
      "ssh",
      [...SSH_OPTIONS, host, 'mktemp -d "${TMPDIR:-/tmp}/opencode-usage-meter.XXXXXX"'],
      { encoding: "utf8" },
    ).trim();
    if (!remoteTemp) throw new Error("ssh did not return a temporary folder");
    execFileSync("ssh", [...SSH_OPTIONS, host, `tar -xf - -C ${shellQuote(remoteTemp)}`], {
      input: archive,
      maxBuffer: 64 * 1024 * 1024,
    });
    const script = remoteScript(remoteTemp, entries, stale, hashes);
    execFileSync("ssh", [...SSH_OPTIONS, host, "sh", "-s"], {
      input: script,
      encoding: "utf8",
      stdio: ["pipe", "inherit", "inherit"],
    });
    log(`Installed ${entries.length} files into ${REMOTE_TARGET} on ${host}`);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
    if (remoteTemp) {
      try {
        execFileSync("ssh", [...SSH_OPTIONS, host, `rm -rf ${shellQuote(remoteTemp)}`], { stdio: "ignore" });
      } catch {
        // Best effort cleanup of the temporary folder.
      }
    }
  }
}

export function createZip({ root = ROOT, entries, output, dryRun = false, log = console.log }) {
  const out = path.resolve(output);
  if (dryRun) {
    log(`Would write ${out} with ${entries.length} files under opencode-usage-meter/`);
    for (const entry of entries) log(`  opencode-usage-meter/${entry.dest}`);
    return;
  }
  const staging = stageFiles(root, entries);
  try {
    const top = path.join(staging, "opencode-usage-meter");
    fs.mkdirSync(top, { recursive: true });
    for (const entry of entries) {
      const staged = path.join(staging, entry.dest);
      const dest = path.join(top, entry.dest);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.renameSync(staged, dest);
    }
    // The zip command is not always installed; python3 is.
    const script = [
      "import os, sys, zipfile",
      "out, root = sys.argv[1], sys.argv[2]",
      'with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:',
      "    for dirpath, dirnames, filenames in os.walk(root):",
      "        dirnames.sort()",
      "        filenames.sort()",
      "        for name in filenames:",
      "            full = os.path.join(dirpath, name)",
      "            rel = os.path.relpath(full, root)",
      '            z.write(full, rel.replace(os.sep, "/"))',
    ].join("\n");
    fs.mkdirSync(path.dirname(out), { recursive: true });
    execFileSync("python3", ["-c", script, out, staging], { stdio: "inherit" });
    log(`Wrote ${out} with ${entries.length} files under opencode-usage-meter/`);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

export function parseArgs(argv) {
  const opts = { force: false, dryRun: false, opencode: false, server: false, zip: undefined, help: false, host: undefined };
  const targets = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--force") opts.force = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--opencode") {
      opts.opencode = true;
      targets.push(arg);
    } else if (arg === "--server") {
      opts.server = true;
      targets.push(arg);
    } else if (arg === "--zip" || arg.startsWith("--zip=")) {
      opts.zip = arg === "--zip" ? argv[++i] : arg.slice("--zip=".length);
      if (!opts.zip || opts.zip.startsWith("-")) {
        throw new Error("--zip needs a file (write ./-name for one that starts with a dash)");
      }
      targets.push("--zip");
    } else if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}`);
    else {
      opts.host = arg;
      targets.push(arg);
    }
  }
  if (opts.help) return opts;
  if (targets.length === 0) throw new Error("Choose one of <ssh-host>, --opencode, --server or --zip <file>");
  if (targets.length > 1) throw new Error(`Give only one target, not ${targets.join(" and ")}`);
  return opts;
}

function preflight({ force, dryRun }) {
  if (dryRun || force) return;
  const status = execFileSync("git", ["status", "--porcelain"], { cwd: ROOT, encoding: "utf8" });
  if (status.trim() !== "") {
    throw new Error("Working tree has uncommitted changes; commit them or pass --force.");
  }
  try {
    execFileSync("npm", ["run", "check"], { cwd: ROOT, stdio: "inherit" });
  } catch (err) {
    throw new Error("npm run check failed; fix it or pass --force.", { cause: err });
  }
}

export function main(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error(err.message);
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  if (opts.help) {
    console.log(USAGE);
    return;
  }
  try {
    const tracked = trackedFiles(ROOT);
    if (opts.server) {
      const entries = fileEntries(selectServerFiles(ROOT, tracked));
      preflight(opts);
      installLocal({ root: ROOT, entries, stale: staleNames(installedServerNames(), entries), destination: SERVER_TARGET, dryRun: opts.dryRun });
    } else if (opts.opencode) {
      const entries = fileEntries(selectPluginFiles(tracked));
      preflight(opts);
      installLocal({ root: ROOT, entries, stale: staleNames(installedPluginNames(), entries), destination: OPENCODE_TARGET, dryRun: opts.dryRun });
    } else if (opts.zip !== undefined) {
      const entries = fileEntries(selectPluginFiles(tracked));
      preflight(opts);
      createZip({ root: ROOT, entries, output: opts.zip, dryRun: opts.dryRun });
    } else {
      const entries = fileEntries(selectPluginFiles(tracked));
      preflight(opts);
      installRemote({ host: opts.host, root: ROOT, entries, stale: staleNames(installedPluginNames(), entries), dryRun: opts.dryRun });
    }
  } catch (err) {
    console.error(err.message ?? String(err));
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invokedPath === fileURLToPath(import.meta.url)) {
  main();
}
