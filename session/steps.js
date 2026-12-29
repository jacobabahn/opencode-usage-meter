// What a session's messages say about time and speed. Only a few numbers of each message matter, so `compact` reduces
// one to a record and the rest works on lists of records, oldest first. The server entry uses `compact` as well.

const { isTable, vals } = require("../shared/lib");

// No model writes this many tokens a second; a provider that holds its answer back and sends it in one piece seems to.
const FASTEST = 1000;
const TREND = 40; // steps in the chart

/**
 * @typedef {{ id: string, type: string, created: number, firstToken?: number, streamed?: number, completed?: number,
 *   tokens: number, toolMs: number }} Step
 * One message; most are not model steps. `tokens` counts output with reasoning, `toolMs` the time in finished tools.
 */

const number = (value) => (typeof value === "number" ? value : undefined);
const fields = (value) => (isTable(value) ? value : {});
const span = (from, to) => Math.max(0, to - from);
const perSecond = (tokens, ms) => tokens / (ms / 1000);

// How long a finished tool call ran; 0 for any other part of a message.
function toolTime(part) {
  if (!isTable(part) || part.type !== "tool") return 0;
  const { created, completed } = fields(part.time);
  return number(created) === undefined || number(completed) === undefined ? 0 : span(created, completed);
}

function compact(message) {
  if (!isTable(message) || typeof message.id !== "string") return undefined;
  const { id, type, content } = message;
  const time = fields(message.time);
  const { output, reasoning } = fields(message.tokens);
  const parts = type === "assistant" ? vals(content) : [];
  return {
    id,
    type: String(type ?? "nil"),
    created: number(time.created) ?? 0,
    firstToken: number(time.firstToken),
    streamed: number(time.streamed),
    completed: number(time.completed),
    tokens: (number(output) ?? 0) + (number(reasoning) ?? 0),
    toolMs: parts.reduce((sum, part) => sum + toolTime(part), 0),
  };
}

// The milliseconds a step's tokens took to write: from the first token on, as OpenCode measures it. If that makes the
// step faster than any model, the writing happened before the first token showed, and the wait for it counts too.
// Undefined until the step has streamed.
function decodeWindow({ created, firstToken, streamed, tokens }) {
  if (streamed === undefined) return undefined;
  const visible = span(firstToken ?? created, streamed);
  const heldBack = tokens > 0 && perSecond(tokens, Math.max(visible, 1)) > FASTEST;
  return heldBack ? Math.max(visible, streamed - created) : visible;
}

// Tokens per second of one step, if it wrote any and has streamed.
function speedOf(step) {
  const window = step.type === "assistant" && step.tokens > 0 ? decodeWindow(step) : undefined;
  return window > 0 ? perSecond(step.tokens, window) : undefined;
}

const speedsOf = (steps) => steps.map(speedOf).filter((speed) => speed !== undefined);

/**
 * The whole session: `turns` are prompts that got at least one step, `steps` the model's messages. Times are sums in
 * milliseconds: `llmMs` of requests, `toolMs` of tools, `ttftMs` of the waits for a first token in `ttftSteps` steps,
 * and `decodeMs` of writing `decodeTokens` tokens.
 */
function derive(messages) {
  const sums = { turns: 0, steps: 0, llmMs: 0, toolMs: 0, ttftMs: 0, ttftSteps: 0, decodeMs: 0, decodeTokens: 0 };
  let unanswered = true; // steps before the first prompt are a turn too
  for (const message of messages) {
    if (message.type === "user") unanswered = true;
    if (message.type !== "assistant") continue;
    const { created, firstToken, completed, tokens, toolMs } = message;
    const window = decodeWindow(message);
    sums.steps += 1;
    sums.toolMs += toolMs;
    if (unanswered) sums.turns += 1;
    unanswered = false;
    if (completed !== undefined) sums.llmMs += span(created, completed);
    if (firstToken !== undefined) {
      sums.ttftSteps += 1;
      sums.ttftMs += span(created, firstToken);
    }
    if (window !== undefined) {
      sums.decodeMs += window;
      sums.decodeTokens += tokens;
    }
  }
  return sums;
}

// The session's average speed.
const sessionTps = ({ decodeMs, decodeTokens }) => (decodeMs > 0 && decodeTokens > 0 ? perSecond(decodeTokens, decodeMs) : undefined);

// The position the turn ending at `last` starts after, or -1. As in OpenCode, that is the first prompt since the
// session was last idle, or simply the nearest one in older sessions, which have no idle markers. A turn that nobody
// prompted starts after the marker itself.
function turnStart(messages, last, marked) {
  let prompt = -1;
  for (let at = last; at >= 0; at--) {
    const { type } = messages[at];
    if (type === "idle") return prompt < 0 ? at : prompt;
    if (type !== "user" && type !== "synthetic") continue;
    prompt = at;
    if (!marked) break;
  }
  return prompt;
}

// A turn's figures, or undefined while one of its steps is still streaming or when it wrote nothing measurable.
function measureTurn(steps) {
  const windows = steps.map(decodeWindow);
  const speeds = speedsOf(steps);
  if (windows.includes(undefined) || speeds.length === 0) return undefined;
  const outputTokens = steps.reduce((sum, step) => sum + step.tokens, 0);
  return {
    turnTps: perSecond(outputTokens, windows.reduce((sum, ms) => sum + ms, 0)),
    recentTps: speeds[speeds.length - 1],
    peakTps: speeds.reduce((most, speed) => Math.max(most, speed)),
    outputTokens,
    stepSpeeds: speeds,
  };
}

// The newest turn that can be measured, with the speeds of the session's last steps: those span turns, so that a turn
// of one step has a trend as well.
function turnSummary(messages) {
  const marked = messages.some(({ type }) => type === "idle");
  let last = messages.length - 1;
  while (last >= 0) {
    if (messages[last].type !== "assistant") {
      last -= 1;
      continue;
    }
    const start = turnStart(messages, last, marked);
    const turn = measureTurn(messages.slice(start + 1, last + 1).filter(({ type }) => type === "assistant"));
    if (turn) return { ...turn, trendSpeeds: speedsOf(messages).slice(-TREND) };
    last = start - 1;
  }
  return undefined;
}

// "45.2s", and from a minute on "2m42s".
function formatDuration(ms) {
  const rounded = (n) => Math.floor(n + 0.5);
  if (ms / 1000 < 60) return rounded((ms / 1000) * 10) / 10 + "s";
  const total = rounded(ms / 1000);
  return Math.floor(total / 60) + "m" + (total % 60) + "s";
}

module.exports = { compact, decodeWindow, derive, sessionTps, turnSummary, formatDuration };
