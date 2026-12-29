// Adds up Codex's token use on Windows, from the session files under its home folder. OpenCode knows nothing of what
// ran in Codex itself. The files are read by a PowerShell script that prints only sums per hour and model, never
// what was said. Their format is undocumented; elsewhere `scripts/local-usage.cjs` does the same.

const DAYS = 91;
const PROVIDER = "openai";

// The figures of one step, in the order they are printed after the number of steps.
const COLUMNS = ["input_tokens", "cached_input_tokens", "cache_write_input_tokens", "output_tokens", "reasoning_output_tokens"];

// One line of a session file. A `turn_context` names the model of what follows. A `token_count` holds the last step's
// figures and the session's total; Codex sometimes repeats one, and then the total has not moved.
const READ_LINE = [
  "$head = $line.Substring(0, [Math]::Min(200, $line.Length))",
  "if ($head.Contains('turn_context')) { $named = $modelName.Match($line); if ($named.Success) { $model = $named.Groups[1].Value }; continue }",
  "if (-not $head.Contains('token_count')) { continue }",
  "$when = $stamp.Match($line)",
  "$figures = @{}",
  "foreach ($found in $usage.Matches($line)) { $figures[$found.Groups[1].Value] = $found.Groups[2].Value }",
  "if (-not $when.Success -or -not $figures['total'] -or -not $figures['last'] -or $figures['total'] -eq $total) { continue }",
  "$total = $figures['total']",
  "$hour = $when.Groups[1].Value",
  "if ([string]::CompareOrdinal($hour, $first) -lt 0) { continue }",
  "$key = $hour + $tab + $model",
  `if (-not $sums.ContainsKey($key)) { $sums[$key] = New-Object 'long[]' ${COLUMNS.length + 1} }`,
  "$sums[$key][0] += 1",
  "foreach ($count in $number.Matches($figures['last'])) { $column = [Array]::IndexOf($columns, $count.Groups[1].Value); if ($column -ge 0) { $sums[$key][$column + 1] += [long]$count.Groups[2].Value } }",
].join("; ");

// Travels as one argument, so it has no double quotes: \x22 stands for them in the patterns.
const SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$tab = [string][char]9",
  "$root = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $env:USERPROFILE '.codex' }",
  `$from = [DateTime]::UtcNow.AddDays(-${DAYS})`,
  "$first = $from.ToString('yyyy-MM-dd')",
  `$columns = @(${COLUMNS.map((name) => `'${name}'`).join(", ")})`,
  "$modelName = [regex]'\\x22model\\x22\\s*:\\s*\\x22([^\\x22]+)\\x22'",
  "$stamp = [regex]'^\\s*\\{\\s*\\x22timestamp\\x22\\s*:\\s*\\x22(\\d{4}-\\d\\d-\\d\\dT\\d\\d)'",
  "$usage = [regex]'\\x22(total|last)_token_usage\\x22\\s*:\\s*\\{([^}]*)\\}'",
  "$number = [regex]'\\x22(\\w+)\\x22\\s*:\\s*(\\d+)'",
  "$sums = @{}",
  "$folders = 'sessions', 'archived_sessions' | ForEach-Object { Join-Path $root $_ } | Where-Object { Test-Path -LiteralPath $_ }",
  "$files = $folders | ForEach-Object { Get-ChildItem -LiteralPath $_ -Recurse -File -Filter *.jsonl } | Where-Object { $_.LastWriteTimeUtc -ge $from }",
  "foreach ($file in $files) { " +
    // A file Codex is writing can still be read; one that cannot is left out.
    "try { $stream = New-Object IO.FileStream($file.FullName, 'Open', 'Read', 'ReadWrite, Delete') } catch { continue }; " +
    "$reader = New-Object IO.StreamReader($stream, [Text.Encoding]::UTF8); $model = 'unknown'; $total = ''; " +
    `try { while ($null -ne ($line = $reader.ReadLine())) { ${READ_LINE} } } finally { $reader.Dispose() } }`,
  "'ok'",
  "foreach ($key in $sums.Keys) { $key + $tab + ($sums[$key] -join $tab) }",
].join("; ");

// The script's table as `{ at, usage }` rows, or undefined when it did not finish. Codex counts cached tokens as input
// and reasoning as output; a usage has every token in one place only.
function parse(text) {
  const [status, ...table] = String(text).split("\n").map((line) => line.replace(/^\uFEFF|\r$/g, ""));
  if (status !== "ok") return undefined;
  return table.flatMap((line) => {
    const [hour, id, ...figures] = line.split("\t");
    const at = Date.parse(hour + ":00:00.000Z");
    const [steps, input, cached, written, output, reasoning] = figures.map(Number);
    if (figures.length !== COLUMNS.length + 1 || ![at, ...figures.map(Number)].every(Number.isFinite)) return [];
    const tokens = {
      input: Math.max(0, input - cached - written),
      output: Math.max(0, output - reasoning),
      reasoning,
      cache: { read: cached, write: written },
    };
    return [{ at, usage: { model: { id, providerID: PROVIDER }, steps, cost: 0, tokens } }];
  });
}

module.exports = { SCRIPT, parse };