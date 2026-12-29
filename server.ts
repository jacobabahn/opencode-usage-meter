// OpenCode's server entry. Return only the fields Usage Meter needs; a single tool result
// can exceed Rune's heap when represented as both response text and decoded JSON.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { basename } from "node:path";
import stats from "./session/stats.js";

const run = promisify(execFile);
const input = {
  type: "object",
  properties: {
    sessionID: { type: "string", maxLength: 128 },
    limit: { type: "integer", minimum: 1, maximum: 10 },
    order: { type: "string", enum: ["asc", "desc"] },
    cursor: { type: "string", maxLength: 4096 },
  },
  required: ["sessionID", "limit", "order"],
  additionalProperties: false,
};
const rpc = {
  id: "opencode-usage-meter",
  methods: { page: { input, output: { type: "object" } } },
  events: {},
};

export default {
  id: "opencode-usage-meter",
  async setup(ctx) {
    // The CLI connects to the managed service. Never redirect a standalone
    // server's session requests to a different instance.
    if (!process.argv.includes("--service") || !/^opencode(\.exe)?$/.test(basename(process.execPath))) return;
    let active = 0;
    await ctx.rpc.register(rpc, {
      async page({ sessionID, limit, order, cursor }, { signal }) {
        if (!/^ses[a-zA-Z0-9_-]+$/.test(sessionID)) throw new Error("Invalid session ID");
        // ctx.session.context stops at compaction. The paged message API also
        // includes earlier turns and lets us read just the tail after startup.
        const query = cursor ? "cursor=" + encodeURIComponent(cursor) : "order=" + order;
        const path = `/api/session/${encodeURIComponent(sessionID)}/message?${query}&limit=${limit}`;
        if (active >= 3) throw new Error("Session reader busy");
        active++;
        try {
          const { stdout } = await run(process.execPath, [
            "api", "get", path, "--header", "X-OpenCode-Capabilities:experimental-media-uri",
          ], { signal, timeout: 15000, maxBuffer: 32 * 1024 * 1024 });
          const result = JSON.parse(stdout);
          const messages = result.data.map(stats.compact).filter(Boolean);
          // RPC validates before serialization, so omit missing optional timestamps.
          return { messages: JSON.parse(JSON.stringify(messages)), count: result.data.length, next: result.cursor?.next ?? null };
        } catch {
          // Keep CLI diagnostic text and partial message bodies out of RPC errors.
          throw new Error("Session page unavailable");
        } finally {
          active--;
        }
      },
    });
  },
};
