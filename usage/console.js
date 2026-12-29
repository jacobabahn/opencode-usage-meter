// The connection to the OpenCode Console, whose export has the usage of every device and person on the account.
//
// It takes an API key, and Rune has no keychain to put one in. On Windows the key is stored encrypted by DPAPI, which
// only the same Windows user can undo; elsewhere none is accepted. PowerShell does the encrypting and gets the key on
// its standard input, because other programs can see arguments. The key is decrypted for each export and never logged.

const { DAY, clear } = require("../shared/lib");
const Loader = require("../shared/loader");
const { trimAscii, parse, utcDays, toStats } = require("./consoleexport");

const KEYS_DOCS = "https://opencode.ai/docs/console/api/usage-export/";
const EXPORT_URL = "https://opencode.ai/console/api/v2/usage/export";
const FRESH = 60_000;
const TIMEOUT = 20; // seconds

// Why an export failed, as the interface has messages for. What the Console itself said is never shown.
const REASONS = { 0: "network", 400: "request", 401: "unauthorized", 403: "forbidden", 429: "rate", 503: "unavailable" };

// PowerShell that prints `result`, an expression over the `$text` it is given.
const script = (result) =>
  ["Add-Type -AssemblyName System.Security", "$text = [Console]::In.ReadToEnd().Trim()", `[Console]::Out.Write(${result})`].join("; ");
const dpapi = (method, bytes) => `[Security.Cryptography.ProtectedData]::${method}(${bytes}, $null, 'CurrentUser')`;
const ENCRYPT = script(`[Convert]::ToBase64String(${dpapi("Protect", "[Text.Encoding]::UTF8.GetBytes($text)")})`);
const DECRYPT = script(`[Text.Encoding]::UTF8.GetString(${dpapi("Unprotect", "[Convert]::FromBase64String($text)")})`);

const refusal = (error) => ({ ok: false, error });

function connect(ctx) {
  const system = ctx.GetService("System");
  const http = ctx.GetService("Http");
  const process = ctx.GetService("Process");
  const app = ctx.GetService("App");
  const stored = ctx.GetService("Store").Value("console-key", "");
  const answers = {}; // the last good export of each range, `{ result, at }`
  let answersVersion = stored.Version(); // the stored key they were read with
  let attempts = 0;

  const secure = () => app.Platform === "windows";

  // What a script prints for `stdin`, or undefined.
  async function powershell(command, stdin) {
    const args = ["-NoProfile", "-NonInteractive", "-Command", command];
    const { ok, stdout } = await Loader.run(process, { program: "powershell.exe", args, stdin, timeout: TIMEOUT });
    return ok && stdout ? stdout : undefined;
  }

  async function download(key, range) {
    const headers = { Authorization: "Bearer " + key, Accept: "text/csv" };
    const { ok, status, text } = await Loader.fetch(http, { url: `${EXPORT_URL}?range=${range}`, headers, timeout: TIMEOUT });
    return ok ? { ok: true, csv: text, updatedAt: system.Now() } : { ...refusal(REASONS[status] ?? "server"), status };
  }

  function remember(range, result) {
    answers[range] = { result, at: system.Now() };
  }

  // Forgets every answer when the key is not the one they came from: the report and the panel each have a connection.
  function followKey() {
    if (answersVersion === stored.Version()) return;
    clear(answers);
    answersVersion = stored.Version();
  }

  // An export ends on the UTC day it was read, so an answer from before midnight is out of date however recent.
  function recent(range) {
    const answer = answers[range];
    const now = system.Now();
    const usable = answer && now - answer.at < FRESH && Math.floor(now / DAY) === Math.floor(answer.at / DAY);
    return usable ? answer.result : undefined;
  }

  // Tries a key and stores it if the Console takes it. The key before it stays until then.
  async function tryKey(input) {
    const key = trimAscii(input);
    if (key === "") return refusal("empty");
    if (!secure()) return refusal("insecure");
    attempts += 1;
    const attempt = attempts;
    const version = stored.Version();
    const result = await download(key, "7d");
    if (!result.ok) return result;
    const encrypted = await powershell(ENCRYPT, key);
    if (!encrypted) return refusal("insecure");
    // Disconnected, or connected with another key, in the meantime: that came later and stands.
    if (attempt !== attempts || version !== stored.Version()) return refusal("disconnected");
    stored.Set(encrypted);
    followKey();
    remember("7d", result);
    return { ok: true };
  }

  function disconnect() {
    attempts += 1;
    clear(answers);
    stored.Set("");
  }

  // The export of "7d", "30d" or "90d", at most a minute old, or new with `refresh`.
  async function exportRange(range, refresh) {
    const encrypted = stored.Get();
    const version = stored.Version();
    followKey();
    if (encrypted === "") return refusal("disconnected");
    const known = refresh ? undefined : recent(range);
    if (known) return known;
    const key = await powershell(DECRYPT, encrypted);
    if (!key) return refusal("disconnected");
    const result = await download(key, range);
    if (version !== stored.Version()) return refusal("disconnected");
    if (result.ok) remember(range, result);
    else if (result.error === "unauthorized" || result.error === "forbidden") clear(answers);
    return result;
  }

  return {
    secure,
    connected: () => stored.Get() !== "",
    version: () => stored.Version(), // changes with the key
    connect: tryKey,
    disconnect,
    export: exportRange,
  };
}

module.exports = { KEYS_DOCS, parse, utcDays, toStats, new: connect };
