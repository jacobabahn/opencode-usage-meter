// Antigravity quota integration across sidebar (expanded & compact), header chip, titlebar, popover, panel & report.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHost, byKey, plain, NOW } = require("../testing/host");

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const reset = (ms) => new Date(NOW + ms).toISOString();
const props = { sessionId: "s1", directory: "/w", width: 420 };

const AGY_JSON = JSON.stringify({
  status: "SUCCESS",
  command: {
    name: "usage",
    data: {
      groups: [
        {
          name: "Gemini Models",
          buckets: [
            { id: "gemini-5h", window: "5h", remaining_fraction: 0.7, reset_time: reset(2 * HOUR) },
            { id: "gemini-weekly", window: "weekly", remaining_fraction: 0.85, reset_time: reset(4 * DAY) },
          ],
        },
        {
          name: "Claude and GPT models",
          buckets: [
            { id: "3p-5h", window: "5h", remaining_fraction: 0.2, reset_time: reset(HOUR) },
            { id: "3p-weekly", window: "weekly", remaining_fraction: 0.5, reset_time: reset(3 * DAY) },
          ],
        },
      ],
    },
  },
});

function agyHost(options = {}) {
  return createHost({
    ...options,
    request: (url) => {
      if (url.includes("/api/provider")) return { ok: true, status: 200, json: { data: [{ id: "oc-agy", name: "Antigravity (ACP)" }] } };
      return options.request?.(url);
    },
    process: async (spec) => {
      const cmd = spec.args.join(" ");
      if (cmd.includes("agy usage")) return { ok: true, stdout: options.agyStdout ?? AGY_JSON };
      return { ok: true, stdout: "none" };
    },
  });
}

test("expanded sidebar shows both Antigravity groups; compact sidebar collapses them to the tighter one", async (t) => {
  const host = agyHost();
  t.after(() => host.dispose());
  const expanded = await host.settle(() => host.render(host.slots.sidebar, props));
  assert.deepEqual(host.errors, []);
  assert.ok(byKey(expanded, "agy-gemini-head"));
  assert.ok(byKey(expanded, "agy-gemini-rolling"));
  assert.ok(byKey(expanded, "agy-gemini-weekly"));
  assert.ok(byKey(expanded, "agy-3p-head"));
  assert.ok(byKey(expanded, "agy-3p-rolling"));
  assert.ok(byKey(expanded, "agy-3p-weekly"));

  const compactHost = agyHost({ stores: { sidebarQuota: { showQuota: true, compact: true } } });
  t.after(() => compactHost.dispose());
  const compact = await compactHost.settle(() => compactHost.render(compactHost.slots.sidebar, props));
  assert.deepEqual(compactHost.errors, []);
  const cell = byKey(compact, "meter-agy");
  assert.ok(cell, "single Antigravity cell in compact sidebar");
  assert.match(plain(cell), /20%/, "compact cell shows tighter 3P 5h remaining (20%)");
  assert.match(plain(compact), /agy\.gemini\.name/, "tooltip still includes Gemini group");
  assert.match(plain(compact), /agy\.3p\.name/, "tooltip still includes 3P group");
});

test("session header chip matches the selected Antigravity model's quota group", async (t) => {
  const geminiHost = agyHost({ provider: "oc-agy", model: "gemini-neon" });
  t.after(() => geminiHost.dispose());
  const geminiChip = await geminiHost.settle(() => geminiHost.render(geminiHost.slots.quota, props));
  assert.match(plain(geminiChip), /agy\.chip\.labelLeft\{\\"percent\\":70\}/);

  const tpHost = agyHost({ provider: "oc-agy", model: "claude-sonnet-5-5" });
  t.after(() => tpHost.dispose());
  const tpChip = await tpHost.settle(() => tpHost.render(tpHost.slots.quota, props));
  assert.match(plain(tpChip), /agy\.chip\.labelLeft\{\\"percent\\":20\}/);
});

test("titlebar, popover, panel and report show Antigravity groups and collapse errors cleanly", async (t) => {
  const host = agyHost({ stores: { displayPreferences: { titlebarMeters: true } } });
  t.after(() => host.dispose());

  const titlebar = await host.settle(() => host.render(host.slots["quota-titlebar"], props));
  assert.match(plain(titlebar), /agy\.gemini\.title/);
  assert.match(plain(titlebar), /agy\.3p\.title/);

  const popover = await host.settle(() => host.render(host.popovers.quota, { ...props, data: { directory: "/w" } }));
  assert.match(plain(popover), /agy\.gemini\.title/);
  assert.match(plain(popover), /agy\.3p\.title/);

  const panel = await host.settle(() => host.render(host.panels.usage, props));
  assert.match(plain(panel), /agy\.gemini\.title/);
  assert.match(plain(panel), /agy\.3p\.title/);

  const report = await host.settle(() => host.render(host.pages.report));
  byKey(report, "gu-view:limits").args[0].onPress();
  const limits = await host.settle(() => host.render(host.pages.report));
  assert.ok(byKey(limits, "gu-limits-agy-gemini"));
  assert.ok(byKey(limits, "gu-limits-agy-3p"));

  const missingHost = agyHost({ agyStdout: "none" });
  t.after(() => missingHost.dispose());
  const missingPopover = await missingHost.settle(() => missingHost.render(missingHost.popovers.quota, { ...props, data: { directory: "/w" } }));
  assert.match(plain(missingPopover), /agy\.title/);
  assert.match(plain(missingPopover), /agy\.error\.missing/);
  assert.doesNotMatch(plain(missingPopover), /agy\.gemini\.title/);
});
