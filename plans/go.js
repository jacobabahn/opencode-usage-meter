// OpenCode Go's limits, one reading per workspace folder. OpenCode's server has them for a folder with a Console
// account; on a Mac with a server configured, that server's own Go key fills in for a folder without one.
//
// Drawing keeps readings fresh: `want` notes that a folder is on screen and never waits, and a loop reads again what
// was drawn lately. A successful read redraws whatever shows it, so once nothing does, reading ends.

const { isTable } = require("../shared/lib");
const Loader = require("../shared/loader");

const TICK = 10;
const SLOW = 120; // seconds between reads for the header and the sidebar
const FAST = 30; // and for the open report
const URL = "/api/experimental/usage/limits";

const seconds = (n) => n * 1000;

// The reading of the server's Go key. Every folder shares it, so it is asked for once at a time and kept a while.
function serverKey(ctx, destination) {
  const system = ctx.GetService("System");
  let answer;
  let answeredAt;
  let asking;
  async function ask() {
    try {
      answer = await require("./lookup")(ctx.GetService("Process"), destination, "go");
    } catch {
      answer = { error: "network" }; // Not the helper's format: as good as no answer.
    }
    answeredAt = system.Now();
    asking = undefined;
    return answer;
  }
  return async () => {
    if (asking === undefined && answeredAt !== undefined && system.Now() - answeredAt < seconds(FAST)) return answer;
    if (asking === undefined) asking = ask();
    return asking;
  };
}

/**
 * @typedef {{ info?: any, error?: string, updatedAt?: number, triedAt?: number, loading: boolean }} Reading
 * What a surface draws. `info` is the last good answer, from `updatedAt`; `error` says why the last try failed.
 */

function createGoLimits(ctx) {
  const server = ctx.GetService("Server");
  const system = ctx.GetService("System");
  const changed = ctx.CreateSignal();
  const { destination } = require("../remote");
  const askKey = destination && ctx.GetService("App").Platform === "macos" ? serverKey(ctx, destination) : undefined;
  const folders = new Map();
  let lastPlan; // the folder that last answered with a plan
  let disposed = false;

  function folderFor(dir) {
    if (!folders.has(dir)) folders.set(dir, { reading: { loading: false }, answered: false, drawnAt: 0, reportAt: 0 });
    return folders.get(dir);
  }

  function show(folder, { info, error, updatedAt, triedAt } = {}) {
    Object.assign(folder.reading, { info, error, updatedAt, triedAt });
  }

  // `{ info, account }`, where `account` tells whose figures they are, or `{ error }`.
  async function ask(dir) {
    const answer = await Loader.request(server, "GET", dir ? `${URL}?location%5Bdirectory%5D=${server.EncodeUri(dir)}` : URL);
    const info = answer.json?.data;
    if (askKey && answer.ok && (info === null || info === undefined) && !disposed) {
      const { meters, error } = await askKey();
      if (meters) return { info: { go: meters }, account: "server" };
      return { error: error === "network" ? "request" : error };
    }
    if (!answer.ok || !isTable(answer.json)) return { error: answer.error ?? String(answer.status) };
    const workspace = info?.workspace?.id;
    return { info, account: workspace === undefined ? undefined : "workspace:" + workspace };
  }

  function accept(folder, { info, account }) {
    show(folder, { info, updatedAt: folder.reading.triedAt, triedAt: folder.reading.triedAt });
    folder.account = account;
    if (!isTable(info)) {
      if (lastPlan === folder) lastPlan = undefined;
      return;
    }
    lastPlan = folder;
    // Other folders on the account get the newer figures too, so going back to one never shows older ones.
    for (const other of folders.values()) {
      if (other !== folder && other.answered && account !== undefined && other.account === account) show(other, folder.reading);
    }
  }

  // Reads a folder's limits now. For handlers and tasks.
  async function refresh(dir) {
    const folder = folderFor(dir);
    const { reading } = folder;
    if (reading.loading || disposed) return;
    reading.loading = true;
    const result = await ask(dir);
    reading.loading = false;
    if (disposed) return;
    // Figures borrowed from another folder end with this folder's first answer, good or bad.
    if (!folder.answered) show(folder);
    folder.answered = true;
    reading.triedAt = system.Now();
    if (result.error === undefined) accept(folder, result);
    else reading.error = result.error;
    changed.Fire();
  }

  // For renders: a folder's reading, noting that something on screen shows it. `every` is SLOW or FAST. A folder that
  // has not answered yet shows the last plan found, most likely its own, and is read when the loop gets to it.
  function want(dir = "", every = SLOW) {
    const folder = folderFor(dir);
    const { reading } = folder;
    const now = system.Now();
    folder.drawnAt = now;
    if (every <= FAST) folder.reportAt = now;
    if (folder.firstDrawnAt === undefined) folder.firstDrawnAt = now;
    if (!folder.answered) show(folder, lastPlan?.reading);
    const borrowed = reading.updatedAt !== undefined && now - reading.updatedAt < seconds(2 * SLOW);
    if (!folder.answered && !borrowed && !reading.loading && !disposed) {
      reading.loading = true; // so the other surfaces drawn now do not start one too
      task.defer(() => {
        reading.loading = false;
        return refresh(dir);
      });
    }
    return reading;
  }

  function isDue(folder) {
    const now = system.Now();
    const every = now - folder.reportAt < seconds(3 * FAST) ? FAST : SLOW;
    const since = folder.answered ? folder.reading.triedAt : folder.firstDrawnAt;
    return now - folder.drawnAt < seconds(2 * SLOW) && !(now - since < seconds(every)) && !folder.reading.loading;
  }

  async function keepCurrent() {
    while (!disposed) {
      await task.wait(TICK);
      for (const [dir, folder] of [...folders]) {
        if (!disposed && isDue(folder)) await refresh(dir);
      }
    }
  }

  ctx.Disposing.Connect(() => {
    disposed = true;
  });
  task.spawn(keepCurrent);

  // `peek` is `want` without keeping the folder fresh.
  return { changed, want, refresh, peek: (dir = "") => folderFor(dir).reading };
}

module.exports = { SLOW, FAST, createGoLimits };