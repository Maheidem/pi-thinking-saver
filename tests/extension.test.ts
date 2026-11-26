// @ts-nocheck -- this file was an untyped .mjs script. Its logic is kept as is; add types before you remove this line.
import mod from "../extensions/index.ts";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const commands = {};
mod({
  on() {},
  registerTool() {},
  registerCommand(name, options) { commands[name] = options; },
});

let pass = 0;
let fail = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? ` — ${detail}` : ""}`);
  ok ? pass++ : fail++;
};
const theme = {
  fg: (_color, text) => text,
  bg: (_color, text) => text,
  bold: (text) => text,
  italic: (text) => text,
  strikethrough: (text) => text,
};
const cfg = () => JSON.parse(readFileSync(join(homedir(), ".pi", "agent", "context-saver", "config.json"), "utf8"));
const type = (component, text) => { for (const ch of text) component.handleInput(ch); };
const clear = (component, n) => { for (let i = 0; i < n; i++) component.handleInput("\x7f"); };

function makeCtx(script) {
  let optionsSeen;
  let renderCount = 0;
  const notices = [];
  const ctx = {
    mode: "tui",
    hasUI: true,
    cwd: process.cwd(),
    model: { id: "qwen3.8-flash", provider: "mac-m3", api: "openai-completions" },
    sessionManager: { getSessionId: () => "panel-integration" },
    getContextUsage: () => ({ tokens: 59600, percent: 59.6, contextWindow: 100000 }),
    ui: {
      notify(message, type) { notices.push({ message, type }); },
      custom(factory, options) {
        optionsSeen = options;
        return new Promise((resolve) => {
          const keybindings = {
            matches: (data, action) =>
              ({ "tui.select.cancel": data === "\x1b", "tui.select.up": data === "\x1b[A", "tui.select.down": data === "\x1b[B", "tui.select.confirm": data === "\r" })[action] ?? false,
            getKeys: () => [],
          };
          const component = factory({ requestRender() { renderCount++; } }, theme, keybindings, resolve);
          component.focused = true;
          script(component);
        });
      },
    },
  };
  return { ctx, getOptions: () => optionsSeen, notices, renders: () => renderCount };
}

check("/ctx command registered", !!commands.ctx);
check("only /ctx is registered", Object.keys(commands).length === 1 && !!commands.ctx, Object.keys(commands).join(","));

{
  let rendered = "";
  const h = makeCtx((component) => {
    rendered = component.render(80).join("\n");
    component.handleInput("\x1b[B");
    component.handleInput("\x1b[B");
    component.handleInput("\r");
    clear(component, 2);
    type(component, "40");
    component.handleInput("\r");
    component.handleInput("q");
  });
  await commands.ctx.handler("", h.ctx);
  check("/ctx opens all-state panel", ["Extension", "Soft compact", "Thinking", "Immediate sandbox"].every((x) => rendered.includes(x)));
  // MOUNT CONTRACT (QUALITY-GATES §12): inline mount, no overlay popup.
  check("/ctx mounts inline (no overlay)", h.getOptions()?.overlay === undefined && typeof h.getOptions()?.onCancel === "function");
  check("panel edit persisted through real adapter", cfg().softCompact.atPercent === 40);
}

{
  const h = makeCtx((component) => {
    component.handleInput("\r");
    component.handleInput("q");
  });
  await commands.ctx.handler("soft", h.ctx);
  check("/ctx soft opens focused panel", cfg().softCompact.enabled === false);
}

{
  const h = makeCtx((component) => {
    component.handleInput("\r");
    component.handleInput("q");
  });
  await commands.ctx.handler("thinking", h.ctx);
  check("/ctx thinking opens focused panel", cfg().thinkingEnabled === false);
}

{
  const h = makeCtx((component) => {
    component.handleInput("\r");
    clear(component, 6);
    type(component, "12KB");
    component.handleInput("\r");
    component.handleInput("q");
  });
  await commands.ctx.handler("sandbox general", h.ctx);
  check("/ctx sandbox general opens focused panel", cfg().generalThresholdBytes === 12 * 1024, String(cfg().generalThresholdBytes));
}

{
  const h = makeCtx((component) => {
    for (let i = 0; i < 6; i++) component.handleInput("\x1b[B"); // move to the excluded-tools add row
    component.handleInput("\r");
    type(component, "WebFetch");
    component.handleInput("\r");
    component.handleInput("q");
  });
  await commands.ctx.handler("", h.ctx);
  check("excluded-tool panel persists normalized name", cfg().excludeTools.includes("webfetch"));
}

{
  const roots = commands.ctx.getArgumentCompletions("") ?? [];
  const modes = commands.ctx.getArgumentCompletions("thinking mode ") ?? [];
  check("autocomplete exposes consolidated roots", ["soft", "thinking", "sandbox", "stats", "doctor"].every((value) => roots.some((item) => item.value === value)));
  check("autocomplete exposes thinking modes", ["auto", "offload", "pace"].every((mode) => modes.some((item) => item.value === `thinking mode ${mode}`)));
}

{
  const h = makeCtx(() => { throw new Error("nested commands must not open the panel"); });
  await commands.ctx.handler("thinking mode offload", h.ctx);
  await commands.ctx.handler("thinking keep 3", h.ctx);
  await commands.ctx.handler("thinking batch 32KB", h.ctx);
  await commands.ctx.handler("sandbox read 64KB", h.ctx);
  await commands.ctx.handler("off", h.ctx);
  let persisted = cfg();
  check("nested thinking settings persist", persisted.thinkingMode === "offload" && persisted.keepTurns === 3 && persisted.clearAtLeastBytes === 32 * 1024);
  check("nested sandbox setting persists", persisted.readThresholdBytes === 64 * 1024);
  check("nested global off persists", persisted.enabled === false);
  await commands.ctx.handler("on", h.ctx);
  persisted = cfg();
  check("nested global on persists", persisted.enabled === true);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
