// The statistics of the sessions on screen. A session's messages are read once, from the newest back, and after that
// only its newest few whenever it has moved on. Drawing never waits: `get` answers with what is known and starts the
// read that is missing.

const Steps = require("./steps");
const sessionPage = require("./page");

const PAGE = 10; // messages per request; a server without Usage Meter's own method sends them whole
const GLANCE = 4; // and in the first request for what is new
const LONGEST = 10_000; // messages read of one session; older ones are left out
const CALM = 1.5; // seconds between reads while a session streams
const RETRY = 5; // seconds after a failed read
const MOST_SESSIONS = 50;
const MOST_MESSAGES = 12_000; // held in detail, over all sessions

// What the statistics depend on, besides the order of the messages.
const COUNTED = ["type", "firstToken", "streamed", "completed", "tokens", "toolMs"];

const chronological = (a, b) => a.created - b.created || (a.id < b.id ? -1 : 1);

/**
 * @typedef {{ sessionId: string, messages?: Map<string, import("./steps").Step>, ordered?: import("./steps").Step[],
 *   stats?: any, turn?: any, loaded: boolean, partial: boolean, busy: boolean, wanted?: any, seen?: any, nextAt: number }} Session
 * `messages` is gone once released to save memory, with `stats` and `turn` kept. `loaded`: read to its start, or to
 * LONGEST, and then `partial`. `busy` from when a read is planned until it ends. `wanted` and `seen` are versions.
 */

const heldBy = ({ messages }) => (messages ? messages.size : 0);

function outdate(session) {
  session.stats = undefined;
  session.turn = undefined;
}

function summarize(session) {
  if (session.stats) return;
  if (!session.ordered) session.ordered = [...session.messages.values()].sort(chronological);
  session.stats = Steps.derive(session.ordered);
  if (session.partial) session.stats.partial = true;
  session.turn = Steps.turnSummary(session.ordered);
}

// Most updates while text streams in change nothing that counts, and then the summaries stay as they are.
function merge(session, list) {
  for (const message of list) {
    const known = session.messages.get(message.id);
    if (!known || known.created !== message.created) {
      session.messages.set(message.id, message);
      session.ordered = undefined;
      outdate(session);
    } else if (COUNTED.some((name) => known[name] !== message[name])) {
      Object.assign(known, message); // `ordered` holds the same object
      outdate(session);
    }
  }
}

// Drops the messages but keeps the figures. Without them, two long sessions side by side would push each other out
// and be read again forever.
function release(session) {
  summarize(session);
  session.messages = undefined;
  session.ordered = undefined;
}

// Runs one piece of work at a time, in the order asked. With nothing before it, work starts at once.
function createQueue() {
  const waiting = [];
  let free = true;
  return async (work) => {
    if (!free) await new Promise((go) => waiting.push(go));
    free = false;
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next(); // `free` stays false, so nobody gets in between
      else free = true;
    }
  };
}
// `onSource(filtered)` hears whether pages come reduced by the server or whole, at first and when that changes.
function newStore(ctx, onSource) {
  const server = ctx.GetService("Server");
  const system = ctx.GetService("System");
  const changed = ctx.CreateSignal();
  const sessions = new Map(); // the least recently drawn first
  const inTurn = createQueue(); // page by page, so that a long history does not hold up the other sessions
  let source;
  let disposed = false;
  ctx.Disposing.Connect(() => {
    disposed = true;
  });

  // Makes room, oldest first, but never at the cost of `current` or of a session being read.
  function trim(current) {
    let messages = [...sessions.values()].reduce((sum, session) => sum + heldBy(session), 0);
    for (const [key, session] of [...sessions]) {
      const crowded = sessions.size > MOST_SESSIONS;
      if (!crowded && messages <= MOST_MESSAGES) return;
      const held = heldBy(session);
      if (session === current || session.busy || (!crowded && held === 0)) continue;
      messages -= held;
      if (crowded || !session.loaded) sessions.delete(key);
      else release(session);
    }
  }

  function readPage(sessionId, cursor, limit) {
    return inTurn(async () => {
      if (disposed) return undefined;
      const page = await sessionPage(server, Steps.compact, sessionId, "desc", cursor, limit);
      if (disposed || !page) return undefined;
      if (source !== page.filtered) {
        source = page.filtered;
        onSource?.(source);
      }
      return page;
    });
  }

  // Reads back from the newest message: a loaded session until it meets one it knows, any other to its start.
  // Resolves to whether every page came.
  async function readBack(session) {
    const { loaded, messages, sessionId } = session;
    const news = [];
    let cursor;
    let room = LONGEST;
    let more = true;
    while (more && room > 0) {
      const size = loaded && cursor === undefined ? GLANCE : PAGE;
      const page = await readPage(sessionId, cursor, Math.min(size, room));
      if (!page) return false;
      // News is kept apart until it is complete: added piecemeal, a failure would leave a gap no later read notices.
      if (loaded) news.push(...page.messages);
      else merge(session, page.messages);
      const met = loaded && page.messages.some(({ id }) => messages.has(id));
      more = !met && page.count > 0 && typeof page.next === "string" && page.next !== cursor;
      if (more) {
        cursor = page.next;
        room -= page.count;
      }
    }
    merge(session, news);
    session.partial = more || (loaded && session.partial);
    return true;
  }

  // Reads what is missing of a session whose turn has come.
  async function update(session) {
    session.busy = false;
    if (disposed) return;
    session.busy = true;
    const target = session.wanted;
    if (!session.messages) {
      session.messages = new Map();
      session.loaded = false;
      outdate(session);
    }
    const wasLoaded = session.loaded;
    let complete = false;
    try {
      complete = await readBack(session);
    } catch {
      // The host refused something: tried again later, like a page that did not come.
    }
    session.loaded = wasLoaded || complete;
    session.busy = false;
    if (complete) session.seen = target;
    if (disposed) return;
    trim(session);
    const moved = session.wanted !== target;
    if (complete) session.nextAt = wasLoaded ? system.Now() + CALM * 1000 : 0;
    else session.nextAt = system.Now() + RETRY * 1000;
    if (!session.stats || moved) changed.Fire();
    if (!complete) retryLater(session);
    else if (moved) followUp(session);
  }

  // Only wakes whatever shows the session, which then asks again; one that nothing shows is left alone.
  function retryLater(session) {
    task.delay(RETRY, () => {
      session.nextAt = 0;
      if (!disposed) changed.Fire();
    });
  }

  // For a session that moved on during its read, unless a redraw has seen to it by then.
  function followUp(session) {
    task.delay(CALM, async () => {
      const kept = [...sessions.values()].includes(session);
      if (kept && !session.busy && session.wanted !== session.seen) await update(session);
    });
  }

  function plan(session) {
    session.busy = true;
    const wait = session.nextAt - system.Now();
    const start = () => update(session);
    if (wait > 0) task.delay(wait / 1000, start);
    else task.defer(start);
  }

  // The session, now the most recently drawn one.
  function draw(key, sessionId) {
    const known = sessions.get(key);
    const session = known ?? { sessionId, messages: new Map(), loaded: false, partial: false, busy: false, nextAt: 0 };
    sessions.delete(key);
    sessions.set(key, session);
    if (!known) trim(session);
    return session;
  }

  // For renders: `[stats, turn]`, as `derive` and `turnSummary` in session/steps.js return them, both undefined until the
  // history is read. `version` is anything that changes when the session does.
  function get(serverId, sessionId, version) {
    const session = draw(serverId + "\n" + sessionId, sessionId);
    session.wanted = version;
    const due = session.loaded ? session.seen !== version : system.Now() >= session.nextAt;
    if (due && !session.busy && !disposed) plan(session);
    if (!session.loaded) return [undefined, undefined];
    summarize(session);
    return [session.stats, session.turn];
  }

  return { changed, get };
}

module.exports = { ...Steps, newStore };
