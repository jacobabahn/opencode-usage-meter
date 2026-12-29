// What the usage report shows: the source and range chosen, and the report they give. The sources are this computer,
// the Console, and both together with the session files of other programs.

const Calendar = require("./calendar");
const Ledger = require("./ledger");
const LocalUsage = require("./localusage");
const { isTable, vals } = require("./lib");
const { createCatalog } = require("./reportcatalog");
const { createConsoleReports } = require("./reportconsole");
const { createLocalReports } = require("./reportlocal");

function createReportData({ ctx, deps, changed, localUsage }) {
  const server = ctx.GetService("Server");
  const sessions = ctx.GetService("Sessions");
  const system = ctx.GetService("System");
  if (typeof system.UtcOffset === "function") Calendar.setUtcOffset((ms) => system.UtcOffset(ms));

  // `source` is "all", "local" or "console", or undefined until one is picked. `localGen` counts the loads of this
  // computer's report; the chart is drawn again for each.
  const state = { range: "month", source: undefined, localGen: 0 };
  const account = createConsoleReports({ ctx, changed });
  const local = createLocalReports({
    ctx,
    changed,
    onStart: (run) => {
      state.localGen = run;
    },
  });
  let combined; // the last combined report, with the parts it was made of

  const source = () => state.source ?? (account.connected() ? "all" : "local");
  const directory = () => sessions.Routed()?.directory ?? undefined;

  // Codex's files count only where ChatGPT is connected in OpenCode, so where they are all there is to read, they are
  // read only then.
  const codexCounts = () => deps.gptLinked(directory());
  const readsFiles = () => !localUsage.codexOnly || codexCounts();

  function combinedReport() {
    const charged = account.report(state.range);
    const mine = local.report(state.range, true);
    // Until the Console answers, this computer's OpenCode usage would stand in for it, and then the figures would jump.
    const waiting = !charged && account.connected() && account.error === undefined;
    if (waiting || !(charged || mine)) return undefined;

    const parts = [charged, mine, codexCounts() ? localUsage.codex : undefined, localUsage.agy, localUsage.claude];
    if (!combined || parts.some((part, index) => part !== combined.parts[index])) {
      const { starts } = mine ?? charged;
      const [codex, agy, claude] = parts.slice(2).map((rows) => LocalUsage.perDay(rows, starts));
      const report = Ledger.combine(starts, { charged, local: mine, codex, agy, claude });
      combined = { parts, report: { ...report, range: state.range } };
    }
    return combined.report;
  }

  const REPORTS = {
    all: combinedReport,
    console: () => account.report(state.range),
    local: () => local.report(state.range, false),
  };
  const currentReport = () => REPORTS[source()]();

  function loading() {
    const from = source();
    return (from !== "console" && local.loading) || (from !== "local" && account.loading) || (from === "all" && localUsage.loading);
  }

  // The report on screen, once all of it has loaded for the current choices: the one to write to a file.
  function exportReport() {
    const failed = source() === "console" ? account.error !== undefined : local.failed;
    return failed || loading() ? undefined : currentReport();
  }

  // Whether a report lacks something: slots of this computer, or in the combined one a whole source.
  function incomplete(report) {
    if (report.perDay.some(Ledger.missing)) return true;
    if (source() !== "all") return false;
    return (account.connected() && account.error !== undefined) || (localUsage.failed && readsFiles());
  }

  // For renders: has what the current choices need read. Never waits.
  function ensure() {
    const from = source();
    if (from === "all" && readsFiles()) localUsage.want(false);
    if (from !== "console") local.want(state.range, from === "all");
    if (from !== "local") account.want(state.range);
  }

  function refresh(limitsOnly) {
    const dir = directory() ?? "";
    task.spawn(() => deps.refreshLimits(dir));
    if (limitsOnly) return;
    const from = source();
    if (from !== "local") account.refresh(state.range);
    if (from === "console") return;
    if (from === "all" && readsFiles()) localUsage.want(true);
    local.forget();
    changed.Fire();
  }

  // The host keeps these lists, so a render may ask for them.
  function catalog() {
    const dir = directory();
    const where = dir ? "?location%5Bdirectory%5D=" + server.EncodeUri(dir) : "";
    const [models, providers] = ["/api/model", "/api/provider"].map((path) => {
      const { json } = server.Resource(path + where, 1);
      return isTable(json) ? vals(json.data) : [];
    });
    return createCatalog(deps.fmt, models, providers);
  }

  return { state, local, account, source, directory, currentReport, exportReport, incomplete, loading, ensure, refresh, catalog };
}

module.exports = { createReportData };
