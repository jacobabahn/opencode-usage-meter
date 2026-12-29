// The quota in the session header, and the popover it opens.

const Antigravity = require("../plans/antigravity");
const { isTable, switchedOn } = require("../shared/lib");
const { KINDS, kindOf, createQuotaPlans } = require("../plans/survey");
const { LABEL, percentOf, createQuotaRows } = require("./rows");
const Windows = require("../plans/windows");

const CHIP_TEXT = Object.freeze({ size: 12, color: "text-muted", tabular: true, noWrap: true });
const CHIP_SHAPE = Object.freeze({ h: 28, radius: 6, align: "center" });

// Whose `.limited`, `.label` and `.labelLeft` messages the header chip uses.
const CHIP_KEYS = { go: "chip", claude: "claude.chip", gpt: "gpt.chip", agy: "agy.chip" };

module.exports = function createQuotaView(deps) {
  const {
    ui, f, display, sessions, composer, popover,
    headerHold, routedDir, openQuotas, popoverCard, popoverWidth,
  } = deps;
  const plans = createQuotaPlans(deps);
  const rows = createQuotaRows(ui, f);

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

  // The header chip's text: the limit closest to running out.
  function figure(kind, windows, mode, compact) {
    const window = Windows.tightest(windows);
    const percent = percentOf(window, mode);
    const sentence = () =>
      window.limited ? f.t(CHIP_KEYS[kind] + ".limited") : f.t(CHIP_KEYS[kind] + (mode === "used" ? ".label" : ".labelLeft"), { percent });
    return ui.text(compact ? percent + "%" : sentence(), CHIP_TEXT, { color: Windows.levelColor(window.level, "text-muted") });
  }

  function chip({ directory, sessionId }, { label, help }, text) {
    const key = "gu-quota-" + (sessionId ?? "");
    const onPress = () => {
      popover.Toggle({ id: "quota", anchorKey: key, triggerKey: key, side: "bottom", align: "end", data: { directory, sessionId } });
    };
    const press = { hover: "surface-hover", press: "surface-press", role: "button", focusable: true, label, help, onPress };
    return ui.row({ align: "center" }, [ui.row({ key, gap: 6, px: 6, ...CHIP_SHAPE, ...press }, [text])]);
  }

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

    const mode = Windows.modeOf(prefs);
    const help = [...describe(kind, found, mode), ...noteLines(kind, found)].join("\n");
    return chip(props, { label: f.t(kind === "go" ? "chip.title" : kind + ".title"), help }, figure(kind, windows, mode, compact));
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
    return popoverCard(quotaContent(popoverBody(found, sessionId, Windows.modeOf(display.Get())), 14), popoverWidth());
  }

  const { claudeFor, gptFor, agyFor, providerNote, reportProviders } = plans;
  const { resetText, shownText, lineRow } = rows;
  return {
    renderQuotaChip, renderQuotaPopover,
    claudeFor, gptFor, agyFor, providerNote, reportProviders, resetText, shownText, lineRow, modelInUse, quotaContent,
  };
};
