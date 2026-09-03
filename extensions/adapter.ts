/**
 * Pi host adapter — the ONLY module allowed to touch Pi host types.
 *
 * It binds host events and the single public `/ctx` command to the host-free
 * application service, translates host observations into plain data, and turns
 * plain command outcomes back into UI notifications, stdout, or RPC text
 * (TUI/print/RPC parity, FR-031).
 *
 * Keep this file thin and mechanical: any decision made here is a bug hiding
 * from the test suite, because nothing in this layer runs without Pi.
 */
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  ToolResultEvent,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { CtxPanel, type CtxPanelResult } from "./lib/ctx-panel.ts";
import { createContextManagement, type ContextManagement, type Observation } from "./application.ts";
import { argumentCompletions, applyPanelSetting, addExcludedTool, dispatchCtxCommand, removeExcludedTool } from "./commands.ts";
import { formatSize } from "./transforms.ts";

/** Extract the plain, session-scoped facts the application layer needs. Exported so host-shape drift is testable. */
export function observe(ctx: ExtensionContext): Observation {
  const sessionId =
    (ctx.sessionManager as unknown as { getSessionId?: () => string }).getSessionId?.() || "session";
  // Branch identity must be STABLE across turns on the same branch and differ
  // after a fork. `getBranch()` returns SessionEntry[], not a string: taking
  // String(entry[]) produced `[object Object]` and then a growing list, which
  // silently changed archived identity on every turn and let stale pointers
  // resurrect. Use the branch's first entry id (its root) instead.
  const branchEntries = (ctx.sessionManager as unknown as { getBranch?: (fromId?: string) => Array<{ id?: string }> }).getBranch?.() ?? [];
  const firstId = branchEntries[0]?.id;
  const lineageId = typeof firstId === "string" && firstId.length > 0 ? firstId : undefined;
  const usage = ctx.getContextUsage?.();
  return {
    sessionId,
    lineageId,
    model: ctx.model as Observation["model"],
    usage: usage ? { percent: usage.percent, tokens: usage.tokens, contextWindow: usage.contextWindow } : undefined,
    notify: ctx.hasUI ? (text, level) => ctx.ui.notify(text, level ?? "info") : undefined,
  };
}

/** Print/RPC-safe output: the TUI gets a notice, headless gets stdout. */
function say(ctx: ExtensionContext, text: string, level: "info" | "warning" | "error" = "info"): void {
  if (ctx.hasUI) ctx.ui.notify(text, level);
  else console.log(text);
}

/** Bind the application service to the Pi host. */
export function registerContextManagement(pi: ExtensionAPI, app: ContextManagement = createContextManagement()): void {
  app.boot();

  // `context` fires before every LLM call with a DEEP COPY of the outgoing
  // messages. Mutating here never touches the session file (TUI/tree/full
  // transcript stay intact) — only the wire payload changes (invariant 1).
  pi.on("context", async (event, ctx) => {
    const mutated = app.transformOutgoingContext(observe(ctx), messagesOf(event));
    return mutated ? { messages: mutated as never } : undefined;
  });

  pi.on("tool_result", async (event: ToolResultEvent, ctx: ExtensionContext) => {
    const obs = observe(ctx);
    const archived = app.archiveFreshToolResult(obs, {
      toolName: event.toolName,
      text: app.serializeContent(event.content),
      isError: event.isError,
      details: event.details,
      toolCallId: event.toolCallId,
      size: app.getContentSize(event.content),
    });
    if (!archived) return;
    say(ctx, `📦 ${event.toolName} output archived before first model inspection (${formatSize(archived.beforeBytes)})`, "warning");
    return { content: [{ type: "text", text: archived.pointer }] as never, details: event.details, isError: event.isError };
  });

  pi.registerCommand("ctx", {
    description: "Context Saver control panel, status, diagnostics, and scripting",
    getArgumentCompletions: argumentCompletions,
    handler: async (rawArgs, ctx) => {
      const mode = ctx.mode === "tui" ? "tui" : ctx.mode === "print" ? "print" : "rpc";
      for (const outcome of dispatchCtxCommand(rawArgs, app.commandTarget(observe(ctx)), mode)) {
        if (outcome.kind === "message") say(ctx, outcome.text, outcome.level ?? "info");
        else await openPanel(ctx, app, outcome.initialKey);
      }
    },
  });

  // Recall of archived/journalled content, fenced to the canonical archive
  // root and bounded; integrity failures surface as errors (fail closed).
  pi.registerTool({
    name: "ctx_read_sandbox",
    label: "Read Sandboxed Content",
    description: "Read the full content of a sandboxed output or thinking journal file",
    parameters: Type.Object({
      path: Type.Optional(Type.String({ description: "Legacy path inside the archive root" })),
      archive_id: Type.Optional(Type.String({ description: "Preferred immutable archive ID" })),
      offset: Type.Optional(Type.Number({ description: "Line number to start from (1-indexed)" })),
      limit: Type.Optional(Type.Number({ description: "Maximum lines to read" })),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const recall = app.recall(params as { path?: string; archive_id?: string; offset?: number; limit?: number }, observe(ctx));
      return { content: [{ type: "text", text: recall.text }], details: recall.details };
    },
  });

  pi.on("session_start", async (_event, ctx) => {
    if (ctx.hasUI) {
      ctx.ui.notify(
        `🧠 Thinking Saver loaded — thinking offload + soft compact ≥${app.settings.soft.atPercent}% (control panel: /ctx)`,
        "info",
      );
    }
  });

  pi.on("session_shutdown", async (_event, ctx) => {
    app.shutdown(observe(ctx));
  });
}

/** Read the outgoing message array off the host event. */
function messagesOf(event: { messages: unknown }) {
  return event.messages as Parameters<ContextManagement["transformOutgoingContext"]>[1];
}

/**
 * Open the settings panel, or print its equivalent when the host has no TUI.
 *
 * The panel is the only interactive surface; every action it exposes is also
 * reachable through `/ctx` arguments, so headless sessions lose nothing.
 */
async function openPanel(ctx: ExtensionCommandContext, app: ContextManagement, initialKey?: string): Promise<void> {
  if (ctx.mode !== "tui") {
    say(ctx, app.commandTarget(observe(ctx)).statusText(), "info");
    return;
  }

  const result = await ctx.ui.custom<CtxPanelResult>(
    (tui, theme, _keybindings, done) =>
      new CtxPanel({
        theme,
        initialKey,
        snapshot: () => app.panelSnapshot(observe(ctx)),
        apply: (key, rawValue) => applyPanelSetting(app.commandTarget(observe(ctx)), key, rawValue),
        addExcluded: (tool) => addExcludedTool(app.commandTarget(observe(ctx)), tool),
        removeExcluded: (tool) => removeExcludedTool(app.commandTarget(observe(ctx)), tool),
        resetStats: () => app.commandTarget(observe(ctx)).resetStatsLedger(),
        requestRender: () => tui.requestRender(),
        done,
      }),
    {
      overlay: true,
      overlayOptions: {
        anchor: "center",
        width: 104,
        minWidth: 62,
        maxHeight: 26,
        margin: 1,
      },
    },
  );

  const target = app.commandTarget(observe(ctx));
  if (result?.action === "stats") say(ctx, target.statsText(), "info");
  if (result?.action === "doctor") say(ctx, target.doctorText(), "info");
  if (result?.action === "paths") say(ctx, target.pathsText(), "info");
}
