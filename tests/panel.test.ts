// @ts-nocheck -- this file was an untyped .mjs script. Its logic is kept as is; add types before you remove this line.
/**
 * Panel tests — ported to the SettingsPanel host of @maheidem/pi-panel-kit.
 *
 * The snapshot builder (ui/ctx-snapshot.ts) maps the application's panel
 * data onto PanelSnapshot; these tests keep every user-visible capability
 * of the retired bespoke CtxPanel covered: sections, paused suffixes,
 * inline editing, toggles, cycles, excluded-tool add/remove, the
 * double-press reset confirm, stats/doctor/paths shortcuts, close keys,
 * width discipline, and injected keybindings.
 */
import { SettingsPanel } from "@maheidem/pi-panel-kit";
import { buildCtxPanelSnapshot, CTX_EXCLUDED_ADD_KEY, CTX_RESET_KEY } from "../extensions/ui/ctx-snapshot.ts";
import { CURSOR_MARKER, visibleWidth } from "@earendil-works/pi-tui";

const theme = {
  fg: (_color, text) => text,
  bg: (_color, text) => text,
  bold: (text) => text,
  italic: (text) => text,
  strikethrough: (text) => text,
};

// Default bindings mirror Pi's stock tui.select.* actions.
const defaultKb = {
  matches: (data, action) =>
    ({ "tui.select.cancel": data === "\x1b", "tui.select.up": data === "\x1b[A", "tui.select.down": data === "\x1b[B", "tui.select.confirm": data === "\r" })[action] ?? false,
  getKeys: () => [],
};

let passed = 0;
let failed = 0;
function check(name, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`PASS ${name}`);
  } else {
    failed++;
    console.error(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function makeHarness(initialKey = "soft.at", keybindings = defaultKb) {
  const state = {
    master: true,
    soft: true,
    at: 50,
    keep: 5,
    batch: "64.0KB",
    min: "4.0KB",
    thinking: true,
    mode: "auto",
    thinkingKeep: 1,
    thinkingBatch: "64.0KB",
    immediate: false,
    general: "10.0KB",
    read: "50.0KB",
    excluded: [],
    reset: 0,
  };
  const closed = [];
  let renders = 0;
  let resetArmed = false;
  const view = () => ({
    usageLine: `qwen3.8-flash · context 59.6% · 59,600 / 100,000 tokens${state.master ? "" : " · EXTENSION OFF (settings paused)"}`,
    ledgerLine: "soft: 6 results · 103.4 KB · 1 event · thinking: 12 blocks · 88.0 KB · sandbox: 4 results · 40.0 KB",
    excludedTools: [...state.excluded].sort(),
    sections: [
      { title: "Extension", rows: [
        { key: "extension.enabled", label: "all mechanisms", value: state.master ? "on" : "off", kind: "toggle", rawValue: String(state.master) },
      ]},
      { title: "Soft compact", rows: [
        { key: "soft.enabled", label: "enabled", value: state.soft ? "on" : "off", kind: "toggle", rawValue: String(state.soft) },
        { key: "soft.at", label: "trigger at", value: `≥ ${state.at}%`, kind: "input", rawValue: String(state.at), inputHint: "Whole percent, 10-95" },
        { key: "soft.keep", label: "keep newest", value: String(state.keep), kind: "input", rawValue: String(state.keep) },
        { key: "soft.batch", label: "batch per event", value: state.batch, kind: "input", rawValue: state.batch },
        { key: "soft.min", label: "minimum result", value: state.min, kind: "input", rawValue: state.min },
        { key: "soft.excluded", label: "excluded tools", value: state.excluded.length ? state.excluded.join(", ") : "(none)", kind: "screen" },
      ]},
      { title: "Thinking", rows: [
        { key: "thinking.enabled", label: "enabled", value: state.thinking ? "on" : "off", kind: "toggle", rawValue: String(state.thinking) },
        { key: "thinking.mode", label: "mode", value: state.mode, kind: "cycle", rawValue: state.mode, choices: ["auto", "offload", "pace"] },
        { key: "thinking.keep", label: "keep turns", value: String(state.thinkingKeep), kind: "input", rawValue: String(state.thinkingKeep) },
        { key: "thinking.batch", label: "batch per event", value: state.thinkingBatch, kind: "input", rawValue: state.thinkingBatch },
      ]},
      { title: "Immediate sandbox (experimental)", rows: [
        { key: "sandbox.enabled", label: "before first model inspection", value: state.immediate ? "on" : "off", kind: "toggle", rawValue: String(state.immediate), valueStyle: state.immediate ? "warning" : "muted" },
        { key: "sandbox.general", label: "general threshold", value: state.general, kind: "input", rawValue: state.general },
        { key: "sandbox.read", label: "read threshold", value: state.read, kind: "input", rawValue: state.read },
      ]},
    ],
  });
  const apply = (key, raw) => {
    if (key === CTX_EXCLUDED_ADD_KEY) {
      const n = raw.trim().toLowerCase();
      if (!n) return "Enter a tool name";
      if (state.excluded.includes(n)) return `${n} is already excluded`;
      state.excluded.push(n);
      return null;
    }
    switch (key) {
      case "extension.enabled": state.master = raw === "true"; break;
      case "soft.enabled": state.soft = raw === "true"; break;
      case "soft.at": {
        const n = Number(raw);
        if (!Number.isInteger(n) || n < 10 || n > 95) return "Trigger must be between 10 and 95";
        state.at = n;
        break;
      }
      case "soft.keep": state.keep = Number(raw); break;
      case "soft.batch": state.batch = raw; break;
      case "soft.min": state.min = raw; break;
      case "thinking.enabled": state.thinking = raw === "true"; break;
      case "thinking.mode": state.mode = raw; break;
      case "thinking.keep": state.thinkingKeep = Number(raw); break;
      case "thinking.batch": state.thinkingBatch = raw; break;
      case "sandbox.enabled": state.immediate = raw === "true"; break;
      case "sandbox.general": state.general = raw; break;
      case "sandbox.read": state.read = raw; break;
      default: return `unknown ${key}`;
    }
    return null;
  };
  const activate = (key) => {
    if (key === "stats" || key === "doctor" || key === "paths") return { kind: "close", action: key };
    if (key === CTX_RESET_KEY) {
      if (!resetArmed) {
        resetArmed = true;
        return { kind: "updated", message: "Press r again to confirm statistics reset" };
      }
      resetArmed = false;
      state.reset++;
      return { kind: "updated", message: "Statistics ledger reset" };
    }
    if (key.startsWith("soft.exclude.remove:")) {
      const tool = key.slice("soft.exclude.remove:".length);
      state.excluded = state.excluded.filter((x) => x !== tool);
      return { kind: "updated", message: `Removed ${tool}` };
    }
    return { kind: "error", message: `Unknown action: ${key}` };
  };
  const panel = new SettingsPanel({
    theme,
    keybindings,
    initialKey,
    snapshot: () => buildCtxPanelSnapshot(view()),
    apply,
    activate,
    requestRender() { renders++; },
    done(result) { closed.push(result); },
  });
  return { panel, state, closed, renders: () => renders };
}

const type = (panel, text) => { for (const ch of text) panel.handleInput(ch); };
const clearInput = (panel, n) => { for (let i = 0; i < n; i++) panel.handleInput("\x7f"); };

{
  const { panel } = makeHarness();
  const lines = panel.render(80);
  check("main renders all sections", ["Extension", "Soft compact", "Thinking", "Immediate sandbox"].every((x) => lines.some((line) => line.includes(x))));
  check("immediate policy discloses timing and experimental status", lines.some((line) => line.includes("Immediate sandbox (experimental)")) && lines.some((line) => line.includes("before first model inspection")));
  check("title border continues horizontally", /Context Saver ─+╮$/.test(lines[0] ?? ""), lines[0] ?? "");
  check("ledger uses human-readable counts and units", lines.some((line) => line.includes("6 results · 103.4 KB · 1 event")) && lines.some((line) => line.includes("12 blocks · 88.0 KB")));
  const cappedLedger = panel.render(104).find((line) => line.includes("soft:")) ?? "";
  check("human ledger fits the capped expert-panel width", cappedLedger.includes("sandbox: 4 results · 40.0 KB") && !cappedLedger.includes("…"), cappedLedger);
  check("main is compact (<=30 lines)", lines.length <= 30, `${lines.length} lines`);
  check("80-col width invariant", lines.every((line) => visibleWidth(line) <= 80));
  const narrow = panel.render(62);
  check("62-col width invariant", narrow.every((line) => visibleWidth(line) <= 62));
  check("minimum-width footer keeps key actions", narrow.some((line) => line.includes("s stats")) && narrow.some((line) => line.includes("esc/q close")));
  check("main footer uses universal select wording", lines.some((line) => line.includes("enter select")));
  check("20-col width invariant", panel.render(20).every((line) => visibleWidth(line) <= 20));
  check("excluded add row present", lines.some((line) => line.includes("add excluded tool")));
}

{
  const { panel } = makeHarness("extension.enabled");
  panel.handleInput("\r");
  const rendered = panel.render(104).join("\n");
  check("master off explicitly marks settings paused", rendered.includes("EXTENSION OFF (settings paused)"));
  check("configured child mechanisms read on paused", (rendered.match(/on \(paused\)/g) ?? []).length === 2);
}

{
  const { panel, state } = makeHarness("soft.at");
  panel.focused = true;
  panel.handleInput("\r");
  const editing = panel.render(80).join("\n");
  check("inline edit renders cursor marker", editing.includes(CURSOR_MARKER));
  clearInput(panel, 2);
  type(panel, "40");
  panel.handleInput("\r");
  check("valid inline edit applies", state.at === 40);
  check("success displayed", panel.render(80).some((line) => line.includes("trigger at: ≥ 40%")));
}

{
  const { panel, state } = makeHarness("soft.at");
  panel.handleInput("\r");
  clearInput(panel, 2);
  type(panel, "200");
  panel.handleInput("\r");
  check("invalid inline edit rejected", state.at === 50);
  check("validation error shown", panel.render(80).some((line) => line.includes("Trigger must be between")));
  panel.handleInput("\x1b");
  check("escape cancels inline edit", panel.render(80).some((line) => line.includes("Edit cancelled")));
}

{
  const { panel, state } = makeHarness("soft.enabled");
  panel.handleInput("\r");
  check("toggle applies immediately", state.soft === false);
}

{
  const { panel, state } = makeHarness("thinking.mode");
  panel.handleInput("\r");
  check("cycle advances immediately", state.mode === "offload");
  panel.handleInput("\r");
  check("cycle advances again", state.mode === "pace");
}

{
  // The old excluded-tools sub-screen is now an inline add input row plus
  // per-tool remove action rows inside the Soft compact section.
  const { panel, state } = makeHarness(CTX_EXCLUDED_ADD_KEY);
  panel.handleInput("\r");
  type(panel, "WebFetch");
  panel.handleInput("\r");
  check("excluded add row adds normalized tool", state.excluded.length === 1 && state.excluded[0] === "webfetch");
  check("excluded list renders tool", panel.render(80).some((line) => line.includes("webfetch")));
  panel.handleInput("\x1b[B"); // move to the remove row for webfetch
  panel.handleInput("\r");
  check("remove action row removes excluded tool", state.excluded.length === 0);
  check("excluded removal reports success", panel.render(80).some((line) => line.includes("Removed webfetch")));
}

{
  const { panel, state, closed } = makeHarness("soft.enabled");
  panel.handleInput("r");
  check("reset shortcut requests confirmation", state.reset === 0 && panel.render(80).join("\n").includes("Press r again"));
  panel.handleInput("r");
  check("confirmed reset invokes callback", state.reset === 1);
  panel.handleInput("d");
  check("doctor shortcut closes with result", closed.at(-1)?.action === "doctor");
}

{
  const { panel, state, closed } = makeHarness("soft.enabled");
  panel.handleInput("r");
  panel.handleInput("d");
  check("shortcuts replace the armed reset", state.reset === 0);
  check("doctor shortcut closes with result", closed.at(-1)?.action === "doctor");
}

{
  const { panel, closed } = makeHarness();
  panel.handleInput("p");
  check("paths action closes with result", closed.at(-1)?.action === "paths");
}

{
  const { panel, closed } = makeHarness();
  panel.handleInput("s");
  check("stats action closes with result", closed.at(-1)?.action === "stats");
}

{
  const { panel, closed } = makeHarness();
  panel.handleInput("q");
  check("q closes panel", closed.length === 1 && Object.keys(closed[0]).length === 0);
}

{
  // Remapped core navigation: up="u", down="n", confirm="x", cancel=shift+tab.
  // Canonical semantics: when keybindings are injected, the injected confirm
  // (and space) select — bare enter follows the host binding, not a hardcoded
  // key (this is the deliberate difference from the retired bespoke panel).
  const remap = { "tui.select.up": "u", "tui.select.down": "n", "tui.select.confirm": "x", "tui.select.cancel": "\x1b[Z" };
  const kb = { matches: (data, action) => data === remap[action], getKeys: () => [] };
  const { panel, state, closed } = makeHarness("soft.enabled", kb);
  panel.handleInput("u");
  panel.handleInput("n");
  check("injected up/down bindings navigate without acting", state.soft === true);
  panel.handleInput("x");
  check("injected confirm binding selects the row", state.soft === false);
  panel.handleInput("\x1b[Z");
  check("injected cancel binding closes the panel", closed.length === 1);
  const { panel: second, state: secondState } = makeHarness("soft.enabled", kb);
  second.handleInput(" ");
  check("space still selects when keybindings are injected", secondState.soft === false);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
