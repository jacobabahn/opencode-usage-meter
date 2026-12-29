const test = require("node:test");
const assert = require("node:assert/strict");
const { createHost, byKey, plain } = require("../testing/host");

const CSV = "day,user_id,provider,model,requests,input_tokens\n2026-12-20,u1,opencode-go,ds,2,100\n";

async function openConsole(t, response) {
  const host = createHost({
    stores: { "console-key": "stored-ciphertext" },
    process: async () => ({ ok: true, stdout: "console-secret" }),
  });
  t.after(() => host.dispose());
  host.services.App.Platform = "windows";
  host.services.Http.FetchAsync = response;
  const draw = () => host.render(host.pages.report, { directory: "/w", width: 420 });
  const tree = await host.settle(draw);
  return { host, tree, draw };
}

test("a refused Console key can be replaced without first losing the stored key", async (t) => {
  const { host, tree, draw } = await openConsole(t, () => ({ ok: false, status: 401 }));
  byKey(tree, "gu-source:console").args[0].onPress();
  const refused = await host.settle(draw);
  assert.ok(byKey(refused, "gu-console-disconnect"));
  const field = byKey(refused, "gu-console-key").args[0];
  assert.equal(field.secure, true);
  field.editor.Text = () => "replacement";
  await field.onSubmit();
  assert.ok(byKey(draw(), "gu-console-disconnect"));
  host.services.Http.FetchAsync = async () => ({ ok: true, text: CSV });
  const inputs = [];
  host.services.Process.RunAsync = async ({ stdin }) => {
    inputs.push(stdin);
    return { ok: true, stdout: stdin === "replacement" ? "new-ciphertext" : "replacement" };
  };
  await byKey(draw(), "gu-console-connect").args[0].onPress();
  const connected = await host.settle(draw);
  assert.deepEqual(inputs, ["replacement", "new-ciphertext"]);
  assert.equal(byKey(connected, "gu-console-key"), undefined);
  assert.ok(plain(connected).includes("report.people"));
});

test("Disconnect survives a failed Console read on the next UTC day", async (t) => {
  let response = { ok: true, text: CSV };
  const { host, tree, draw } = await openConsole(t, () => response);
  byKey(tree, "gu-source:console").args[0].onPress();
  assert.ok(plain(await host.settle(draw)).includes("report.people"));
  response = { ok: false, status: 500 };
  host.advance(86_400_000);
  const failed = await host.settle(draw);
  assert.ok(plain(failed).includes("console.failed"));
  assert.equal(byKey(failed, "gu-console-key"), undefined);
  assert.ok(byKey(failed, "gu-console-disconnect"));
  byKey(failed, "gu-console-disconnect").args[0].onPress();
  assert.equal(byKey(draw(), "gu-console-disconnect"), undefined);
});

test("the activity graph follows the Console connection, not the account it was read with", async (t) => {
  let requests = 73;
  const csv = () => "day,user_id,provider,model,requests\n2026-12-20,u1,opencode-go,ds," + requests + "\n";
  const { host } = await openConsole(t, () => ({ ok: true, text: csv() }));
  const total = async () => /activity\.total\{\\"count\\":(\d+)\}/.exec(plain(await host.settle(() => host.render(host.panels.usage, { directory: "/w", width: 420 }))))[1];
  const report = () => host.render(host.pages.report);
  assert.equal(await total(), "82", "73 from the Console and today's 9 from this computer");
  const reads = () => host.requests.filter((url) => url.includes("timezone=UTC")).length;
  const before = reads();
  await total();
  assert.equal(reads(), before, "an unchanged connection keeps its reading");

  byKey(report(), "gu-source:console").args[0].onPress();
  byKey(await host.settle(report), "gu-console-disconnect").args[0].onPress();
  assert.equal(host.stores["console-key"].Get(), "");
  assert.equal(await total(), "14", "only this computer's activity");

  requests = 30;
  host.stores["console-key"].Set("another-account");
  assert.equal(await total(), "39");
});
