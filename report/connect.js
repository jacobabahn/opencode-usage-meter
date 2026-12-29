// The usage report's Console account: the card that asks for a key, and the button that forgets it.

const ui = require("@opencode/ui");
const { KEYS_DOCS } = require("../usage/console");
const { H2, WEAK, WEAKER, CARD } = require("./ui");

const DANGER = { color: "status-danger", wrap: true };
const LINK = { variant: "ghost", size: "small" };

function keyForm({ f, account, keyEditor, onConnected }) {
  const secure = account.secure();
  const submit = () =>
    account.connect(keyEditor.Text(), () => {
      keyEditor.SetText("");
      onConnected();
    });
  const field = ui.field({
    key: "gu-console-key",
    editor: keyEditor,
    secure: true,
    placeholder: "oc_sk_…",
    label: f.t("console.key"),
    invalid: account.error !== undefined,
    disabled: account.connecting || !secure,
    grow: 1,
    onSubmit: submit,
  });
  const button = ui.button({
    key: "gu-console-connect",
    text: f.t(account.replacing ? "console.replace" : "console.connect"),
    variant: "contrast",
    loading: account.connecting,
    disabled: !secure,
    onPress: submit,
  });
  return ui.row({ gap: 8, align: "center" }, [field, button]);
}

// `account` is the report's Console account; `onConnected` runs once a key was accepted.
function connectCard(options) {
  const { f, account, system } = options;
  const paragraph = (text) => ui.text(text, WEAK, { wrap: true });
  const problem = (code) => ui.text(f.t("console.error." + code), WEAK, DANGER);
  return ui.col(CARD, { key: "gu-connect" }, [
    ui.text(f.t("console.title"), H2),
    paragraph(f.t("console.body")),
    ...[1, 2].map((step) => paragraph(`${step}. ${f.t("console.step" + step)}`)),
    ...(account.secure() ? [] : [problem("insecure")]),
    keyForm(options),
    ...(account.error === undefined ? [] : [problem(account.error)]),
    ui.row({ gap: 6, align: "center" }, [
      ui.icon("lock", { color: "icon-weak" }),
      ui.text(f.t("console.privacy"), WEAKER, { wrap: true, shrink: true }),
    ]),
    ui.button({ key: "gu-console-docs", text: f.t("console.docs"), ...LINK, onPress: () => void system.OpenExternal(KEYS_DOCS) }),
  ]);
}

function disconnectButton({ f, account }) {
  return ui.row({}, [
    ui.button({ key: "gu-console-disconnect", text: f.t("console.disconnect"), ...LINK, onPress: () => account.disconnect() }),
  ]);
}

module.exports = { connectCard, disconnectButton };
