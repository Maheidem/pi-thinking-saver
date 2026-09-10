/**
 * `/ctx` command layer — argument parsing, validation, mutation, and
 * report selection.
 *
 * Host-free by contract: imports no Pi host types and registers nothing. It
 * returns plain outcomes; the adapter decides whether a message becomes
 * `ctx.ui.notify()`, stdout, or an RPC notification, and whether a panel
 * request opens a TUI overlay or prints its text fallback (TUI/print/RPC
 * parity, FR-031).
 *
 * Every mutation persists through `app.save()` (atomic config write) and every
 * destructive action requires an explicit `confirm` token, because reset and
 * rollback are irreversible from the user's point of view (FR-030).
 */
import { normTool, parsePanelInteger, parseSize, type ResolvedThinkingMode, type Settings } from "./config.ts";
import { formatSize } from "./transforms.ts";
import { CTX_HELP } from "./reports.ts";
import type { RuntimeState } from "./state.ts";

export type MessageLevel = "info" | "warning" | "error";

export type Outcome =
  | { kind: "message"; text: string; level?: MessageLevel }
  | { kind: "panel"; initialKey?: string };

/** Host transport the command was invoked from. Plain data, not a host type. */
export type InvocationMode = "tui" | "print" | "rpc";

/**
 * The narrow slice of the application service the command layer needs.
 * Declared here (not imported from application.ts) to keep the dependency
 * direction one-way: commands → application, never application → commands.
 */
export interface CommandTarget {
  settings: Settings;
  state: RuntimeState;
  save(): void;
  statusText(): string;
  statsText(): string;
  doctorText(): string;
  pathsText(): string;
  thinkingStatusText(): string;
  softStatusText(): string;
  /** Effective thinking mode for the bound session's current model. */
  currentThinkingMode(): ResolvedThinkingMode;
  /** Resolve (and create, as upstream did) the thinking journal path. */
  thinkingJournalPath(): string;
  /** Resolve (and create, as upstream did) the tool-output journal path. */
  toolJournalPath(): string;
  /** Drop the cached thinking-journal resolution so the next write re-seeds. */
  resetThinkingJournalCache(): void;
  retentionPreviewText(): string;
  retentionApplyText(): string;
  exportDiagnosticsPath(): string;
  /** Restore config.json.bak. Throws when the backup is unusable. */
  rollbackConfigFile(): string;
  resetStatsLedger(): void;
  resetWireEpoch(): number;
}

const msg = (text: string, level?: MessageLevel): Outcome => ({ kind: "message", text, level });

function excludedLine(settings: Settings): string {
  return `Excluded tools: ${settings.excludedTools.size ? [...settings.excludedTools].sort().join(", ") : "(none)"}`;
}

/** Toggle/validate one panel or CLI setting. Returns an error string on rejection. */
export function applyPanelSetting(app: CommandTarget, key: string, rawValue: string): string | null {
  const settings = app.settings;
  const raw = rawValue.trim();
  switch (key) {
    case "extension.enabled":
      if (raw !== "true" && raw !== "false") return "Extension state must be on or off";
      settings.enabled = raw === "true";
      break;
    case "soft.enabled":
      if (raw !== "true" && raw !== "false") return "Soft compact state must be on or off";
      settings.soft.enabled = raw === "true";
      break;
    case "soft.at": {
      const value = parsePanelInteger(raw, 10, 95, "Trigger");
      if (typeof value === "string") return value;
      settings.soft.atPercent = value;
      break;
    }
    case "soft.keep": {
      const value = parsePanelInteger(raw, 0, 50, "Keep newest");
      if (typeof value === "string") return value;
      settings.soft.keepToolResults = value;
      break;
    }
    case "soft.batch": {
      const value = parseSize(raw);
      if (value === null || value < 1024) return "Batch must be at least 1KB (for example 64KB)";
      settings.soft.batchBytes = value;
      break;
    }
    case "soft.min": {
      const value = parseSize(raw);
      if (value === null || value < 256) return "Minimum result size must be at least 256B (for example 4KB)";
      settings.soft.minBytes = value;
      break;
    }
    case "thinking.enabled":
      if (raw !== "true" && raw !== "false") return "Thinking state must be on or off";
      settings.thinking.enabled = raw === "true";
      break;
    case "thinking.mode":
      if (raw !== "auto" && raw !== "offload" && raw !== "pace") return "Mode must be auto, offload, or pace";
      settings.thinking.mode = raw as Settings["thinking"]["mode"];
      app.resetThinkingJournalCache();
      break;
    case "thinking.keep": {
      const value = parsePanelInteger(raw, 0, 20, "Keep turns");
      if (typeof value === "string") return value;
      settings.thinking.keepTurns = value;
      break;
    }
    case "thinking.batch": {
      const value = parseSize(raw);
      if (value === null || value < 1024) return "Thinking batch must be at least 1KB (for example 64KB)";
      settings.thinking.clearAtLeastBytes = value;
      break;
    }
    case "sandbox.enabled":
      if (raw !== "true" && raw !== "false") return "Immediate sandbox state must be on or off";
      settings.immediate.enabled = raw === "true";
      break;
    case "sandbox.general": {
      const value = parseSize(raw);
      if (value === null || value < 1024) return "Sandbox threshold must be at least 1KB";
      settings.immediate.generalThresholdBytes = value;
      break;
    }
    case "sandbox.read": {
      const value = parseSize(raw);
      if (value === null || value < 1024) return "Read threshold must be at least 1KB";
      settings.immediate.readThresholdBytes = value;
      break;
    }
    default:
      return `Unknown setting: ${key}`;
  }
  app.save();
  return null;
}

export function addExcludedTool(app: CommandTarget, tool: string): string | null {
  const normalized = normTool(tool.trim());
  if (!normalized) return "Enter a tool name";
  if (/\s/.test(normalized)) return "Tool names cannot contain spaces";
  if (app.settings.excludedTools.has(normalized)) return `${normalized} is already excluded`;
  app.settings.excludedTools.add(normalized);
  app.save();
  return null;
}

export function removeExcludedTool(app: CommandTarget, tool: string): void {
  app.settings.excludedTools.delete(normTool(tool));
  app.save();
}

function thinkingCommand(app: CommandTarget, rawArgs: string): Outcome[] {
  const settings = app.settings;
  const args = rawArgs.trim().toLowerCase();
  if (!args || args === "status") return [msg(app.thinkingStatusText())];
  if (args === "on" || args === "off") {
    settings.thinking.enabled = args === "on";
    app.save();
    return [msg(`Thinking pruning: ${settings.thinking.enabled ? "on" : "off"}, keep last ${settings.thinking.keepTurns}`)];
  }
  let match = args.match(/^mode\s+(auto|offload|pace)$/);
  if (match) {
    settings.thinking.mode = match[1] as Settings["thinking"]["mode"];
    app.resetThinkingJournalCache();
    app.save();
    return [msg(`Thinking mode: ${settings.thinking.mode} (current: ${app.currentThinkingMode()})`)];
  }
  match = args.match(/^batch\s+(.+)$/);
  if (match) {
    const bytes = parseSize(match[1].trim());
    if (bytes === null || bytes < 1024) return [msg("Usage: /ctx thinking batch <size> (minimum 1KB, e.g. 64KB)", "error")];
    settings.thinking.clearAtLeastBytes = bytes;
    app.save();
    return [msg(`Thinking cache batch: ${formatSize(bytes)}`)];
  }
  match = args.match(/^keep\s+(\d+)$/);
  if (match) {
    const value = Number(match[1]);
    if (value < 0 || value > 20) return [msg("Usage: /ctx thinking keep <0-20>", "error")];
    settings.thinking.keepTurns = value;
    app.save();
    return [msg(`Thinking pruning keeps ${value} completed turn(s) in pace mode`)];
  }
  if (args === "journal") return [msg(`Thinking journal: ${app.thinkingJournalPath()}`)];
  return [msg("Usage: /ctx thinking [status|on|off|keep <N>|batch <size>|mode <auto|offload|pace>|journal]", "error")];
}

function softCommand(app: CommandTarget, rawArgs: string): Outcome[] {
  const settings = app.settings;
  const raw = rawArgs.trim();
  const args = raw.toLowerCase();
  if (!args || args === "status") return [msg(app.softStatusText())];
  if (args === "on" || args === "off") {
    settings.soft.enabled = args === "on";
    app.save();
    return [msg(app.softStatusText())];
  }
  let match = args.match(/^at\s+(\d+(?:\.\d+)?)\s*%?$/);
  if (match) {
    const percent = Number(match[1]);
    if (percent < 10 || percent > 95) return [msg("Usage: /ctx soft at <10-95>", "error")];
    settings.soft.atPercent = Math.round(percent);
    app.save();
    return [msg(`Soft compact trigger: ≥ ${settings.soft.atPercent}% context usage`)];
  }
  match = args.match(/^keep\s+(\d+)$/);
  if (match) {
    const value = Number(match[1]);
    if (value < 0 || value > 50) return [msg("Usage: /ctx soft keep <0-50>", "error")];
    settings.soft.keepToolResults = value;
    app.save();
    return [msg(`Soft compact keeps newest ${value} tool result(s)`)];
  }
  match = args.match(/^batch\s+(.+)$/);
  if (match) {
    const bytes = parseSize(match[1].trim());
    if (bytes === null || bytes < 1024) return [msg("Usage: /ctx soft batch <size> (minimum 1KB, e.g. 64KB)", "error")];
    settings.soft.batchBytes = bytes;
    app.save();
    return [msg(`Soft compact batch: ≥ ${formatSize(bytes)} per event`)];
  }
  match = args.match(/^min\s+(.+)$/);
  if (match) {
    const bytes = parseSize(match[1].trim());
    if (bytes === null || bytes < 256) return [msg("Usage: /ctx soft min <size> (minimum 256B, e.g. 4KB)", "error")];
    settings.soft.minBytes = bytes;
    app.save();
    return [msg(`Soft compact minimum result: ${formatSize(bytes)}`)];
  }
  match = raw.match(/^exclude\s+(add|remove|list)(?:\s+(\S+))?$/i);
  if (match) {
    const verb = normTool(match[1]);
    const tool = normTool(match[2]);
    if (verb === "list") return [msg(excludedLine(settings))];
    if (!tool) return [msg(`Usage: /ctx soft exclude ${verb} <toolname>`, "error")];
    if (verb === "add") settings.excludedTools.add(tool);
    else settings.excludedTools.delete(tool);
    app.save();
    return [msg(excludedLine(settings))];
  }
  if (args === "journal") return [msg(`Tool journal: ${app.toolJournalPath()}`)];
  return [msg("Usage: /ctx soft [status|on|off|at <pct>|keep <N>|batch <size>|min <size>|exclude add|remove|list [tool]|journal]", "error")];
}

function sandboxCommand(app: CommandTarget, rawArgs: string, mode: InvocationMode): Outcome[] {
  const settings = app.settings;
  const raw = rawArgs.trim();
  const args = raw.toLowerCase();
  if (args === "on" || args === "off") {
    const error = applyPanelSetting(app, "sandbox.enabled", args === "on" ? "true" : "false");
    if (error) return [msg(error, "error")];
    return [msg(`Immediate sandbox: ${settings.immediate.enabled ? "on" : "off"}`)];
  }
  if (args === "general" || args === "read") {
    if (mode === "tui") return [{ kind: "panel", initialKey: args === "general" ? "sandbox.general" : "sandbox.read" }];
    return [msg(`${args} threshold: ${formatSize(args === "general" ? settings.immediate.generalThresholdBytes : settings.immediate.readThresholdBytes)}`)];
  }
  const match = raw.match(/^(general|read)\s+(.+)$/i);
  if (!match) return [msg("Usage: /ctx sandbox <on|off|general|read> <size>", "error")];
  const kind = match[1].toLowerCase();
  const bytes = parseSize(match[2].trim());
  if (bytes === null || bytes < 1024) return [msg("Sandbox thresholds must be at least 1KB (e.g. /ctx sandbox general 10KB)", "error")];
  if (kind === "general") settings.immediate.generalThresholdBytes = bytes;
  else settings.immediate.readThresholdBytes = bytes;
  app.save();
  return [msg(`${kind === "general" ? "General" : "Read"} sandbox threshold: ${formatSize(bytes)}`)];
}

/** Parse and execute one `/ctx` invocation. Never touches a host object. */
export function dispatchCtxCommand(rawArgs: string, app: CommandTarget, mode: InvocationMode): Outcome[] {
  const raw = rawArgs.trim();
  if (!raw) return [{ kind: "panel" }];

  const firstSpace = raw.indexOf(" ");
  const scope = (firstSpace === -1 ? raw : raw.slice(0, firstSpace)).toLowerCase();
  const rest = firstSpace === -1 ? "" : raw.slice(firstSpace + 1).trim();

  if (scope === "soft") return rest ? softCommand(app, rest) : [{ kind: "panel", initialKey: "soft.enabled" }];
  if (scope === "thinking") return rest ? thinkingCommand(app, rest) : [{ kind: "panel", initialKey: "thinking.enabled" }];
  if (scope === "sandbox") return rest ? sandboxCommand(app, rest, mode) : [{ kind: "panel", initialKey: "sandbox.general" }];

  if (scope === "status") return [msg(app.statusText())];
  if (scope === "stats") return [msg(app.statsText())];
  if (scope === "doctor") return [msg(app.doctorText())];
  if (scope === "paths") return [msg(app.pathsText())];

  if (scope === "cleanup") {
    if (rest === "apply confirm") return [msg(app.retentionApplyText())];
    return [msg(app.retentionPreviewText())];
  }

  if (scope === "export") return [msg(`Diagnostics exported (plaintext local metadata; archive bodies excluded): ${app.exportDiagnosticsPath()}`)];

  if (scope === "rollback") {
    if (rest !== "confirm") return [msg("Rollback requires: /ctx rollback confirm", "warning")];
    try {
      const file = app.rollbackConfigFile();
      return [msg(`Configuration restored from ${file}. Run /reload if another process has cached settings.`, "warning")];
    } catch (error) {
      return [msg(`Rollback failed: ${String(error)}`, "error")];
    }
  }

  if (scope === "on" || scope === "off") {
    app.settings.enabled = scope === "on";
    app.save();
    return [msg(`Context Saver: ${app.settings.enabled ? "enabled" : "disabled"}`, app.settings.enabled ? "info" : "warning")];
  }

  if (scope === "reset") {
    if (rest !== "confirm") {
      return [
        msg(
          "Reset clears ALL accumulated statistics (tool savings, thinking pruning, soft compact) in the stats ledger. This cannot be undone.\nTo proceed: /ctx reset confirm",
          "warning",
        ),
      ];
    }
    app.resetStatsLedger();
    return [msg("🗑️ Statistics reset")];
  }

  if (scope === "epoch-reset") {
    if (rest !== "confirm") return [msg("Epoch reset requires: /ctx epoch-reset confirm", "warning")];
    const epoch = app.resetWireEpoch();
    return [msg(`Wire epoch reset to ${epoch}; archives were preserved. The next request may require broad prefill.`, "warning")];
  }

  if (scope === "help") return [msg(CTX_HELP)];
  return [msg(CTX_HELP, "error")];
}

/** Autocomplete tree for `/ctx ` — unchanged surface, host-free data. */
export function argumentCompletions(prefix: string) {
  const normalized = prefix.toLowerCase();
  const root = [
    { value: "soft", label: "soft", description: "Open Soft compact in the panel" },
    { value: "thinking", label: "thinking", description: "Open Thinking in the panel" },
    { value: "sandbox", label: "sandbox", description: "Open Tool sandbox in the panel" },
    { value: "status", label: "status", description: "Plain-text status" },
    { value: "stats", label: "stats", description: "Full savings report" },
    { value: "doctor", label: "doctor", description: "Diagnostics" },
    { value: "paths", label: "paths", description: "Config and journal paths" },
    { value: "cleanup", label: "cleanup", description: "Preview archive retention" },
    { value: "cleanup apply confirm", label: "cleanup apply confirm", description: "Apply archive retention" },
    { value: "export", label: "export", description: "Export diagnostics and manifest" },
    { value: "rollback confirm", label: "rollback confirm", description: "Restore backed-up config" },
    { value: "on", label: "on", description: "Enable all mechanisms" },
    { value: "off", label: "off", description: "Disable all mechanisms" },
    { value: "reset", label: "reset", description: "Explain statistics reset (add confirm)" },
    { value: "reset confirm", label: "reset confirm", description: "Reset statistics (destructive)" },
    { value: "epoch-reset confirm", label: "epoch-reset confirm", description: "Confirmed wire baseline reset" },
    { value: "help", label: "help", description: "Show command help" },
  ];
  const soft = [
    { value: "soft status", label: "soft status" },
    { value: "soft on", label: "soft on" },
    { value: "soft off", label: "soft off" },
    { value: "soft at ", label: "soft at <10-95>" },
    { value: "soft keep ", label: "soft keep <0-50>" },
    { value: "soft batch ", label: "soft batch <size>" },
    { value: "soft min ", label: "soft min <size>" },
    { value: "soft exclude list", label: "soft exclude list" },
    { value: "soft exclude add ", label: "soft exclude add <tool>" },
    { value: "soft exclude remove ", label: "soft exclude remove <tool>" },
    { value: "soft journal", label: "soft journal" },
  ];
  const thinking = [
    { value: "thinking status", label: "thinking status" },
    { value: "thinking on", label: "thinking on" },
    { value: "thinking off", label: "thinking off" },
    { value: "thinking keep ", label: "thinking keep <0-20>" },
    { value: "thinking batch ", label: "thinking batch <size>" },
    { value: "thinking mode auto", label: "thinking mode auto" },
    { value: "thinking mode offload", label: "thinking mode offload" },
    { value: "thinking mode pace", label: "thinking mode pace" },
    { value: "thinking journal", label: "thinking journal" },
  ];
  const sandbox = [
    { value: "sandbox on", label: "sandbox on", description: "Enable the immediate sandbox" },
    { value: "sandbox off", label: "sandbox off", description: "Disable the immediate sandbox" },
    { value: "sandbox general", label: "sandbox general", description: "Focus the general threshold" },
    { value: "sandbox read", label: "sandbox read", description: "Focus the read threshold" },
    { value: "sandbox general ", label: "sandbox general <size>" },
    { value: "sandbox read ", label: "sandbox read <size>" },
  ];
  const choices = normalized.startsWith("soft ")
    ? soft
    : normalized.startsWith("thinking ")
      ? thinking
      : normalized.startsWith("sandbox ")
        ? sandbox
        : root;
  const matches = choices.filter((item) => item.value.toLowerCase().startsWith(normalized));
  return matches.length ? matches : null;
}
