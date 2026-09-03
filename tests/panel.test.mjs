import { CtxPanel } from "./lib/ctx-panel.js";
import { CURSOR_MARKER, visibleWidth } from "@earendil-works/pi-tui";

const theme = {
  fg: (_color, text) => text,
  bg: (_color, text) => text,
  bold: (text) => text,
  italic: (text) => text,
  strikethrough: (text) => text,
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

function makeHarness(initialKey = "soft.at") {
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
  const snapshot = () => ({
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
  const panel = new CtxPanel({
    theme,
    initialKey,
    snapshot,
    apply,
    addExcluded(tool) {
      const n = tool.trim().toLowerCase();
      if (!n) return "Enter a tool name";
      if (state.excluded.includes(n)) return `${n} is already excluded`;
      state.excluded.push(n);
      return null;
    },
    removeExcluded(tool) {
      state.excluded = state.excluded.filter((x) => x !== tool);
    },
    resetStats() { state.reset++; },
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
  check("main is compact (<=24 lines)", lines.length <= 24, `${lines.length} lines`);
  check("80-col width invariant", lines.every((line) => visibleWidth(line) <= 80));
  const narrow = panel.render(62);
  check("62-col width invariant", narrow.every((line) => visibleWidth(line) <= 62));
  check("minimum-width footer keeps key actions", narrow.some((line) => line.includes("s stats")) && narrow.some((line) => line.includes("esc/q close")));
  check("main footer uses universal select wording", lines.some((line) => line.includes("enter select")));
  check("20-col width invariant", panel.render(20).every((line) => visibleWidth(line) <= 20));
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
  const { panel, state } = makeHarness("soft.excluded");
  panel.handleInput("\r");
  panel.handleInput("a");
  type(panel, "WebFetch");
  panel.handleInput("\r");
  check("excluded screen adds normalized tool", state.excluded.length === 1 && state.excluded[0] === "webfetch");
  check("excluded screen renders tool", panel.render(80).some((line) => line.includes("webfetch")));
  panel.handleInput("\r");
  check("enter removes excluded tool", state.excluded.length === 0);
  panel.handleInput("\x1b");
  check("escape returns to main", panel.render(80).some((line) => line.includes("Soft compact")));
}

{
  const { panel, state, closed } = makeHarness("soft.enabled");
  panel.handleInput("r");
  check("reset hotkey requests confirmation", state.reset === 0 && panel.render(80).join("\n").includes("Press r again"));
  panel.handleInput("r");
  check("confirmed reset invokes callback", state.reset === 1);
  panel.handleInput("d");
  check("doctor action closes with result", closed.at(-1)?.action === "doctor");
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

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
