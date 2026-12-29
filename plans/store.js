// The limits of plans that are read through a vendor's own program, and only for an account connected in OpenCode.
//
// Two things are remembered. For each workspace folder, the account connected there, asked of the OpenCode server. For
// each account, its last reading, which every folder on that account shares. Asking the server is cheap; a reading
// starts a process, so those are far apart.

const { HOUR, DAY, isTable, vals } = require("../shared/lib");
const Loader = require("../shared/loader");
const Windows = require("./windows");

const TICK = 10; // seconds
const ACCOUNT_AGE = 60_000;
const READING_AGE = 600_000;
const PRESS_GAP = 30_000; // refresh pressed again sooner does not start another process
const SLOWEST = HOUR;
const FORGOTTEN = 240_000; // a folder nothing has drawn for this long is left alone

const LENGTH = { rolling: 5 * HOUR, weekly: 7 * DAY, monthly: 30 * DAY };

// The credential an integration is connected with, in OpenCode's list of them, if it was made with `method`.
function connection(integrations, id, method) {
  const entry = vals(integrations?.data).find((one) => isTable(one) && one.id === id && Array.isArray(one.connections));
  return entry?.connections.find((one) => one?.type === "credential" && one.method === method);
}

// Windows for `now` from meters read a while ago. One that has since reset is empty again, and one without a reset
// has not started: both have their full length ahead.
function currentWindows(meters, now) {
  const current = {};
  for (const [name, meter] of Object.entries(isTable(meters) ? meters : {})) {
    const running = meter.resetsAt > now;
    const expired = !running && meter.resetsAt !== undefined;
    current[name] = running ? meter : { ...meter, ...(expired ? { percent: 0, limited: false } : {}), resetsAt: now + LENGTH[name] };
  }
  return Windows.readAll(current, now);
}

// The wait after so many failures in a row.
const backoff = (failures) => Math.min(SLOWEST, READING_AGE * Math.pow(2, Math.max(0, failures - 1)));

/**
 * `locate(get)` resolves to the connected account, `{ key, ... }`, or undefined; `get(path)` asks the OpenCode server
 * about the folder. `read(account)` resolves to `{ meters }` or `{ error }`. A "network" error may pass, so the last
 * figures stay and the waits grow; any other says they are not this account's.
 */
function createPlanStore(ctx, { locate, read }) {
  const server = ctx.GetService("Server");
  const system = ctx.GetService("System");
  const changed = ctx.CreateSignal();
  const folders = new Map();
  const readings = new Map();
  let lastConnected; // the folder that last turned out to have an account
  let lastAnswer; // when any folder last got an answer
  let disposed = false;

  function folderFor(dir) {
    if (!folders.has(dir)) folders.set(dir, { settled: false, busy: false, queued: false });
    return folders.get(dir);
  }

  // Folders seldom differ in account, so one that has not answered yet borrows the last known.
  const accountOf = (folder) => (folder.settled ? folder.account : lastConnected?.account);

  async function identify(dir, folder) {
    const where = dir && "?location%5Bdirectory%5D=" + server.EncodeUri(dir);
    folder.askedAt = system.Now();
    const account = await locate(async (path) => {
      const answer = await Loader.request(server, "GET", path + where);
      if (!answer.ok) throw new Error("The OpenCode server did not answer");
      return answer.json;
    });
    const before = accountOf(folder)?.key;
    folder.account = account;
    folder.settled = true;
    lastAnswer = folder.askedAt;
    if (account) {
      lastConnected = folder;
      if (!readings.has(account.key)) readings.set(account.key, { loading: false, failures: 0, dueAt: 0 });
    } else if (lastConnected === folder) {
      lastConnected = undefined;
    }
    if (before !== account?.key) changed.Fire();
  }

  function record(reading, { meters, error }) {
    const now = system.Now();
    const passing = error === "network";
    reading.loading = false;
    reading.error = error;
    if (meters || !passing) {
      reading.meters = meters;
      reading.updatedAt = meters && now;
    }
    reading.failures = passing ? reading.failures + 1 : 0;
    reading.dueAt = now + (passing ? backoff(reading.failures) : READING_AGE);
  }

  async function measure(account, pressed) {
    const reading = readings.get(account.key);
    const now = system.Now();
    const due = now >= reading.dueAt || (pressed && now - (reading.triedAt ?? 0) >= PRESS_GAP);
    if (!due || reading.loading) return;
    reading.loading = true;
    reading.triedAt = now;
    changed.Fire();
    let result;
    try {
      result = await read(account);
    } catch {
      result = { error: "network" }; // An answer that made no sense may do so next time.
    }
    record(reading, result);
    if (!disposed) changed.Fire();
  }

  async function visit(dir, folder, pressed) {
    if (folder.busy || disposed) return;
    folder.busy = true;
    if (pressed || folder.askedAt === undefined || system.Now() - folder.askedAt >= ACCOUNT_AGE) {
      try {
        await identify(dir, folder);
      } catch {
        // No answer: the folder keeps the account it had, and stops borrowing one it may not have.
        if (!folder.settled) {
          folder.settled = true;
          changed.Fire();
        }
      }
    }
    if (folder.account && !disposed) await measure(folder.account, pressed);
    folder.busy = false;
  }

  // For renders: the reading of the account connected in `dir`, or undefined without one. Starts a visit only when
  // no folder has answered lately; otherwise this one has its turn in the loop, and changing sessions costs nothing.
  function want(dir = "") {
    const folder = folderFor(dir);
    const now = system.Now();
    folder.drawnAt = now;
    if (folder.firstDrawnAt === undefined) folder.firstDrawnAt = now;
    const known = lastAnswer !== undefined && now - lastAnswer < 2 * ACCOUNT_AGE;
    if (folder.askedAt === undefined && !known && !folder.busy && !folder.queued && !disposed) {
      folder.queued = true;
      task.defer(async () => {
        folder.queued = false;
        await visit(dir, folder, false);
      });
    }
    const account = accountOf(folder);
    return account && readings.get(account.key);
  }

  async function keepCurrent() {
    while (!disposed) {
      await task.wait(TICK);
      for (const [dir, folder] of [...folders]) {
        const now = system.Now();
        const turn = folder.askedAt !== undefined || now - (folder.firstDrawnAt ?? now) >= ACCOUNT_AGE;
        if (turn && now - (folder.drawnAt ?? 0) < FORGOTTEN) await visit(dir, folder, false);
      }
    }
  }

  ctx.Disposing.Connect(() => {
    disposed = true;
  });
  task.spawn(keepCurrent);

  // `refresh` reads now; for handlers and tasks.
  return { changed, want, refresh: (dir = "") => visit(dir, folderFor(dir), true) };
}

module.exports = { connection, currentWindows, backoff, createPlanStore };