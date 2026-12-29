// Server installs can remove message bodies before they reach Rune. The direct
// reader is for desktop installs connected to servers without Usage Meter's RPC.
const Loader = require("../shared/loader");
const { isTable, vals } = require("../shared/lib");

module.exports = async function sessionPage(server, compact, sessionID, order, cursor, limit) {
  if (typeof server.RpcAsync === "function") {
    const input = { sessionID, order, limit };
    if (cursor !== undefined) input.cursor = cursor;
    const res = await Loader.request(server, "POST", "/api/rpc/opencode-usage-meter/page", { input });
    if (res.ok) {
      const page = res.json?.output;
      if (!Array.isArray(page?.messages) || typeof page.count !== "number") return undefined;
      // JSON omits missing times. Restore them so a merge can also clear an old time.
      const messages = page.messages.map((m) => ({ firstToken: undefined, streamed: undefined, completed: undefined, ...m }));
      return { messages, count: page.count, next: page.next, filtered: true };
    }
    // A transient failure must not turn into a second request for the full payload.
    if (res.json?.type !== "rpc.unavailable") return undefined;
  }
  const query = cursor === undefined ? "order=" + order : "cursor=" + server.EncodeUri(cursor);
  const path = "/api/session/" + server.EncodeUri(sessionID) + "/message?" + query + "&limit=" + limit;
  const res = await Loader.request(server, "GET", path);
  if (!res.ok || !isTable(res.json?.data)) return undefined;
  const data = vals(res.json.data);
  return { messages: data.map(compact).filter(Boolean), count: data.length, next: res.json.cursor?.next, filtered: false };
};
