// The quota in the session header, in the title bar, and in the popover both of them open.

const Antigravity = require("./antigravity");
const { isTable, switchedOn } = require("./lib");
const { KINDS, kindOf, createQuotaPlans } = require("./quotaplans");
const { LABEL, percentOf, createQuotaRows } = require("./quotarows");
const Windows = require("./windows");

const CHIP_TEXT = Object.freeze({ size: 12, color: "text-muted", tabular: true, noWrap: true });
const CHIP_SHAPE = Object.freeze({ h: 28, radius: 6, align: "center" });
const PILL_PADDING = 8;

// Whose `.limited`, `.label` and `.labelLeft` messages the header chip uses.
const CHIP_KEYS = { go: "chip", claude: "claude.chip", gpt: "gpt.chip", agy: "agy.chip" };

module.exports = function createQuotaView(deps) {
  const {
    ui, f, display, sessions, composer, popover, commands,
    headerHold, routedDir, openReport, popoverCard, quotaPopoverLayout, glyphs,
  } = deps;
  const plans = createQuotaPlans(deps);
  const rows = createQuotaRows(ui, f);

  const chipKey = ({ sessionId }) => "gu-quota-" + (sessionId ?? "");
  const modeOf = (prefs) => prefs.chip ?? "remaining";

  // The composer's model, so that picking another shows at once. A session the composer is not on has the model it
  // last ran with.
  function modelInUse(sessionId) {
    const routed = sessions.Routed();
    const picked = !sessionId || routed?.id === sessionId ? composer.Model() : undefined;
    if (picked) return { providerId: picked.providerId, modelId: picked.modelId ?? picked.id };
    return sessionId ? sessions.Get(sessionId) ?? undefined : undefined;
  }

  // The tooltip's lines about one plan.
  const describe = (kind, { sections, now }, mode) =>
    sections
      .filter((section) => section.kind === kind && section.windows.length > 0)
      .flatMap(({ title, windows }) => [f.t(title), ...windows.map((window) => rows.windowLine(window, now, mode))]);

  function noteLines(kind, { sections, now }) {
    const { reading } = sections.find((section) => section.kind === kind);
    const note = reading && plans.providerNote(kind, reading, now);
    return note ? [`${f.t(kind + ".name")}: ${note}`] : [];
  }

  // The header chip's text. A limit reached in either window counts, whichever one is chosen to be shown.
  function figure(kind, windows, prefs, compact) {
    const mode = modeOf(prefs);
    const [short, month] = Windows.headerPair(windows);
    const pair = month ? [short, month] : [short];
    const chosen = prefs.number === "short" ? short : month ?? short;
    const limited = pair.some((window) => window.limited);
    const color = Windows.levelColor(Math.max(...pair.map((window) => window.level)), "text-muted");
    const percent = percentOf(chosen, mode);
    const usedUp = mode === "used" ? 100 : 0;
    const sentence = () =>
      limited ? f.t(CHIP_KEYS[kind] + ".limited") : f.t(CHIP_KEYS[kind] + (mode === "used" ? ".label" : ".labelLeft"), { percent });
    return ui.text(compact ? `${limited ? usedUp : percent}%` : sentence(), CHIP_TEXT, { color });
  }

  function opener(props, { px, label, help }, children) {
    const key = chipKey(props);
    const { directory } = props;
    const onPress = () => {
      popover.Toggle({ id: "quota", anchorKey: key, triggerKey: key, side: "bottom", align: "end", data: { directory } });
    };
    return ui.row({ align: "center" }, [
      ui.row(
        { key, gap: 6, px, ...CHIP_SHAPE, hover: "surface-hover", press: "surface-press", role: "button", focusable: true, label, help, onPress },
        children,
      ),
    ]);
  }

  const titleOf = (kind) => f.t(kind === "go" ? "chip.title" : kind + ".title");

  // Only for the plan whose model is in use, and nothing for a provider without limits here.
  function renderQuotaChip(view, props) {
    display.Version();
    const prefs = display.Get();
    if (!switchedOn(prefs, "showQuotaChip")) return undefined;

    const compact = headerHold.compact("quota:" + (props.sessionId ?? ""), props.compact === true);
    const found = plans.survey(props.directory ?? routedDir());
    const model = modelInUse(props.sessionId);
    const own = kindOf(model?.providerId);
    if (model?.providerId !== undefined && own === undefined) return undefined;

    const windowsOf = (kind) =>
      kind === "agy"
        ? Antigravity.windowsForModel(found.agyGroups, model?.modelId)
        : found.sections.find((section) => section.kind === kind).windows;
    const kind = own ?? KINDS.find((one) => windowsOf(one).length > 0);
    const windows = kind ? windowsOf(kind) : [];
    if (windows.length === 0) return undefined;

    const help = [...describe(kind, found, modeOf(prefs)), ...noteLines(kind, found)].join("\n");
    return opener(props, { px: 6, label: titleOf(kind), help }, [figure(kind, windows, prefs, compact)]);
  }

  function emptyPill(props, error) {
    const label = f.t("chip.title");
    const help = error === undefined ? label : f.t("error.title");
    return ui.row({ align: "center" }, [
      ui.row({ key: chipKey(props), px: PILL_PADDING, ...CHIP_SHAPE, role: "button", label, help }, [glyphs.emptyGlyph()]),
    ]);
  }

  // A glyph for every plan with limits, also outside a session. It has a switch of its own.
  function renderTitlebarPill(view, props) {
    display.Version();
    const prefs = display.Get();
    if (prefs.titlebarMeters !== true) return undefined;

    const found = plans.survey(props.directory ?? routedDir());
    const kinds = KINDS.filter((kind) => found.sections.some((section) => section.kind === kind && section.windows.length > 0));
    if (kinds.length === 0) return emptyPill(props, found.error);

    const mode = modeOf(prefs);
    const windowsOf = (kind) =>
      kind === "agy" ? Antigravity.tightestGroup(found.agyGroups) : found.sections.find((section) => section.kind === kind).windows;
    const [first, ...others] = kinds;
    const help = [
      ...describe(first, found, mode),
      ...noteLines(first, found),
      ...others.flatMap((kind) => describe(kind, found, mode)),
    ].join("\n");
    const drawn = kinds.map((kind) => glyphs.quotaGlyph(kind, windowsOf(kind), mode));
    return opener(props, { px: PILL_PADDING, label: titleOf(first), help }, drawn);
  }

  // Reads what the pill reads and shows nothing: this is what makes the host redraw its title bar (see init.js).
  function titlebarInputs() {
    display.Version();
    if (display.Get().titlebarMeters === true) plans.survey(routedDir());
    return undefined;
  }

  // The windows of a vendor's plan, and why they are missing or old.
  function providerBody(kind, reading, windows, now, mode, dense) {
    const note = plans.providerNote(kind, reading, now);
    const extra = [];
    if (note !== undefined) {
      extra.push(ui.text(note, { size: 11, color: "text-weak", wrap: true, w: "full" }));
    } else if (windows.length === 0) {
      extra.push(ui.shimmer(f.t(kind + ".loading"), LABEL));
    }
    return rows.windowList(windows, now, mode, dense, extra);
  }

  function heading({ title, windows }, mode, dense) {
    const name = ui.text(f.t(title), { size: 13, weight: "semibold", color: "text-strong" });
    if (!dense || windows.length === 0) return name;
    // Single lines have two bare figures at their end; this says what they are.
    const columns = f.t(mode === "used" ? "popover.columnsUsed" : "popover.columnsLeft");
    return ui.row({ w: "full", gap: 8, justify: "between", align: "center" }, [
      name,
      ui.text(columns, { size: 11, color: "text-weaker", truncate: true, shrink: true, minW: 0, textAlign: "end" }),
    ]);
  }

  // Go is there without a reading of its own, unless it has nothing to show and another plan does.
  function popoverBody({ sections, now }, mode, dense) {
    const connected = sections.filter(({ reading }) => reading);
    const [go] = sections;
    const listed = go.windows.length > 0 || connected.length === 0 ? [go, ...connected] : connected;
    return listed.flatMap((section, index) => {
      const { kind, reading, windows } = section;
      const content = reading ? providerBody(kind, reading, windows, now, mode, dense) : rows.windowList(windows, now, mode, dense);
      return [...(index > 0 ? [ui.divider()] : []), heading(section, mode, dense), content];
    });
  }

  function action(key, text, variant, run) {
    const onPress = () => {
      popover.Close();
      run();
    };
    return ui.button({ key, text: f.t(text), variant, size: "small", onPress });
  }

  // The dialog of the app's own Usage plugin, with the whole allowance and budgets, where there is one.
  function openDetails() {
    if (!commands.Run("usage.view")) openReport();
  }

  function renderQuotaPopover(view, { data }) {
    const found = plans.survey((isTable(data) ? data.directory : undefined) ?? routedDir());
    const { width, dense } = quotaPopoverLayout();
    const gap = dense ? 6 : 10;
    const body = popoverBody(found, modeOf(display.Get()), dense);
    const actions = [
      action("gu-quota-details", "chip.details", "ghost-muted", openDetails),
      action("gu-quota-report", "chip.report", "neutral", openReport),
    ];
    // Where even single lines are too many the limits scroll, and the actions stay in view.
    const content = ui.col({ w: "full", shrink: true, minH: 0 }, [
      ui.col({ key: "gu-quota-scroll", w: "full", shrink: true, minH: 0, scrollY: true }, [
        ui.col({ w: "full", px: 12, pt: 12, gap }, body),
      ]),
      ui.row({ w: "full", px: 12, pt: gap, pb: 12, gap: 6, justify: "end", wrap: true }, actions),
    ]);
    return popoverCard(content, width);
  }

  const { claudeFor, gptFor, agyFor, providerNote, reportProviders } = plans;
  const { resetText, shownText, barCells } = rows;
  return {
    renderQuotaChip, renderTitlebarPill, titlebarInputs, renderQuotaPopover, providerBody,
    claudeFor, gptFor, agyFor, providerNote, reportProviders, resetText, shownText, barCells,
  };
};
