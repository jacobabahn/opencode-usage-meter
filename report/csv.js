// The usage report as a CSV file: one row per time slot. A slot that could not be read has empty figures, not zeros.

const Ledger = require("../usage/ledger");
const { vals } = require("../shared/lib");
const { valuation } = require("../usage/valuation");

const HEADER = "bucket,tokens,value_usd,steps";

// To the second; a slot without a time goes by its number.
function label(start, index) {
  return Number.isFinite(start) ? new Date(Math.floor(start / 1000) * 1000).toISOString() : String(index + 1);
}

function figures(slot, value) {
  if (Ledger.missing(slot)) return ["", "", ""];
  const total = (metric) => vals(slot.models).reduce((sum, usage) => sum + Ledger.measure(usage, metric, value), 0);
  return [Math.round(total("tokens")), total("cost").toFixed(4), slot.steps ?? 0];
}

function toCsv({ starts, perDay, count = starts.length }, value) {
  const rows = Array.from({ length: count }, (_, index) => [label(starts[index], index), ...figures(perDay[index], value)].join(","));
  return [HEADER, ...rows, ""].join("\n");
}

function createCsvExport({ data, app, system }) {
  // Older hosts cannot write a file or show it.
  const available = () => typeof app.WriteDataFileAsync === "function" && typeof system.Reveal === "function";

  async function save() {
    const report = available() ? data.exportReport() : undefined;
    if (!report) return;
    const source = data.source();
    const csv = toCsv(report, valuation(source, data.catalog().priceOf));
    const name = ["usage-report", source, data.state.range, ...(data.incomplete(report) ? ["incomplete"] : [])].join("-") + ".csv";
    try {
      const written = await app.WriteDataFileAsync(name, csv, { createDirs: true });
      if (written?.ok) system.Reveal(`${app.PluginDataDir()}/${name}`);
    } catch {
      // Nothing was written, so there is nothing to show.
    }
  }

  return { available, save };
}

module.exports = { createCsvExport };
