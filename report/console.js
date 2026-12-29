// The Console's part of the usage report: the connected account and its export for each range.

const Console = require("../usage/console");
const { DAY } = require("../shared/lib");

// The ranges an export exists for.
const EXPORTS = {
  week: { name: "7d", days: 7 },
  month: { name: "30d", days: 30 },
  quarter: { name: "90d", days: 90 },
};

const REFUSED = ["unauthorized", "forbidden"];

const utcDay = (ms) => Math.floor(ms / DAY);

function createConsoleReports({ ctx, changed }) {
  const system = ctx.GetService("System");
  const connection = Console.new(ctx);
  const reports = new Map(); // by range: `{ day, report }`, with the UTC day the report ends on
  let triedKey = "";
  let disposed = false;
  // `error` is the last failure, of an export or of connecting. `replacing`: the Console refused the stored key.
  const self = { loading: false, connecting: false, error: undefined, replacing: false };

  function accept(range, { csv, updatedAt = system.Now() }) {
    const { days } = EXPORTS[range];
    const report = { ...Console.toStats(Console.parse(csv), days, updatedAt), count: days, range };
    reports.set(range, { day: utcDay(updatedAt), report });
    self.replacing = false;
  }

  function reject(error = "server") {
    self.error = error;
    self.replacing = REFUSED.includes(error);
    if (self.replacing || error === "disconnected") reports.clear();
  }

  async function load(range, fresh) {
    self.loading = true;
    self.error = undefined;
    changed.Fire();
    const version = connection.version();
    const answer = await connection.export(EXPORTS[range].name, fresh);
    self.loading = false;
    if (disposed) return;
    // An answer for a key that has been replaced since is nobody's.
    if (version === connection.version()) {
      if (answer.ok && typeof answer.csv === "string") accept(range, answer);
      else reject(answer.error);
    }
    changed.Fire();
  }

  const readable = (range) => EXPORTS[range] !== undefined && connection.connected();

  // For renders: reads a range once per key and UTC day. Never waits.
  self.want = function want(range) {
    const key = [range, connection.version(), utcDay(system.Now())].join(":");
    if (!readable(range) || self.loading || key === triedKey) return;
    triedKey = key;
    self.loading = true;
    task.defer(() => load(range, false));
  };

  self.refresh = function refresh(range) {
    if (readable(range)) task.spawn(() => load(range, true));
  };

  // The report for a range, unless it is yesterday's.
  self.report = function report(range) {
    const read = connection.connected() ? reports.get(range) : undefined;
    return read && read.day === utcDay(system.Now()) ? read.report : undefined;
  };

  // Checks and stores a key. `onConnected` runs before the page is drawn with it.
  self.connect = async function connect(key, onConnected) {
    if (self.connecting) return;
    self.connecting = true;
    self.error = undefined;
    changed.Fire();
    const { ok, error = "server" } = await connection.connect(key);
    self.connecting = false;
    if (ok) {
      self.replacing = false;
      onConnected();
    } else {
      self.error = error;
    }
    changed.Fire();
  };

  self.disconnect = function disconnect() {
    connection.disconnect();
    reports.clear();
    triedKey = "";
    self.error = undefined;
    self.replacing = false;
    changed.Fire();
  };

  ctx.Disposing.Connect(() => {
    disposed = true;
  });
  return Object.assign(self, { connected: connection.connected, secure: connection.secure });
}

module.exports = { createConsoleReports };
