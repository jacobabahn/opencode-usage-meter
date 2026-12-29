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
    ui, f, display, sessions, composer, popover,
    headerHold, routedDir, openQuotas, popoverCard, popoverWidth, glyphs,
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
    const { directory, sessionId } = props;
    const onPress = () => {
      popover.Toggle({ id: "quota", anchorKey: key, triggerKey: key, side: "bottom", align: "end", data: { directory, sessionId } });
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

  // The plan the popover is about: the one behind the model in use, or else the first that has something to say.
  function currentSection({ sections, agyGroups }, sessionId) {
    const model = modelInUse(sessionId);
    const own = kindOf(model?.providerId);
    const known = sections.filter(({ reading, windows }) => reading || windows.length > 0);
    const agyWindows = own === "agy" ? Antigravity.windowsForModel(agyGroups, model?.modelId) : undefined;
    return (
      known.find(({ kind, windows }) => kind === own && (agyWindows === undefined || windows === agyWindows)) ??
      known.find(({ kind }) => kind === own) ??
      known.find(({ windows }) => windows.length > 0) ??
      known[0] ??
      sections[0]
    );
  }

  const noteOf = ({ kind, reading }, now) => (reading ? plans.providerNote(kind, reading, now) : undefined);

  // That plan's windows, and why they are missing or old.
  function currentPlan(section, now, mode) {
    const { kind, title, reading, windows } = section;
    const note = noteOf(section, now);
    const nodes = [ui.text(f.t(title), { size: 13, weight: "semibold", color: "text-strong" }), ...windows.map((window) => rows.windowRow(window, now, mode))];
    if (note !== undefined) nodes.push(ui.text(note, { size: 11, color: "text-weak", wrap: true, w: "full" }));
    else if (reading && windows.length === 0) nodes.push(ui.shimmer(f.t(kind + ".loading"), LABEL));
    return ui.col({ key: "gu-quota-current", w: "full", gap: 10 }, nodes);
  }

  function popoverBody(found, sessionId, mode) {
    const { sections, now } = found;
    const current = currentSection(found, sessionId);
    const others = sections.filter((section) => section !== current && (section.reading || section.windows.length > 0));
    if (others.length === 0) return [currentPlan(current, now, mode)];
    const lines = others.map((section) => rows.planRow(section, now, mode, noteOf(section, now)));
    return [currentPlan(current, now, mode), ui.divider(), ui.col({ key: "gu-quota-others", w: "full", gap: 8 }, lines)];
  }

  // What a popover holds: `body`, with `px` at its sides, and the way to the quotas page.
  function quotaContent(body, px) {
    const all = ui.button({
      key: "gu-quota-all",
      text: f.t("chip.allQuotas"),
      variant: "ghost-muted",
      size: "small",
      onPress: () => {
        popover.Close();
        openQuotas();
      },
    });
    // In a window too low for it the limits scroll, and the button stays in view.
    return ui.col({ w: "full", shrink: true, minH: 0 }, [
      ui.col({ key: "gu-quota-scroll", w: "full", shrink: true, minH: 0, scrollY: true }, [
        ui.col({ w: "full", px, pt: 12, gap: 12 }, body),
      ]),
      ui.row({ w: "full", px: px - 6, pt: 8, pb: 8, justify: "end" }, [all]),
    ]);
  }

  function renderQuotaPopover(view, { data }) {
    const { directory, sessionId } = isTable(data) ? data : {};
    const found = plans.survey(directory ?? routedDir());
    return popoverCard(quotaContent(popoverBody(found, sessionId, modeOf(display.Get())), 14), popoverWidth());
  }

  const { claudeFor, gptFor, agyFor, providerNote, reportProviders } = plans;
  const { resetText, shownText, lineRow } = rows;
  return {
    renderQuotaChip, renderTitlebarPill, titlebarInputs, renderQuotaPopover,
    claudeFor, gptFor, agyFor, providerNote, reportProviders, resetText, shownText, lineRow, modelInUse, quotaContent,
  };
};
