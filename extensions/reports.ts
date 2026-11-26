/**
 * Reports and panel view-model — plain text/JSON produced from injected
 * settings, ledger, and host observations.
 *
 * Host-free by contract: the adapter supplies the session id, model
 * descriptor, and usage figures; nothing here imports Pi host types.
 */
import { existsSync, readdirSync } from "fs";
import { join } from "path";
import type { ModelDescriptor } from "./providers/profiles.ts";
import { CONFIG_DIR, CONFIG_FILE, CONFIG_PATH, LOG_FILE, STATS_FILE, resolveThinkingMode, type Settings } from "./config.ts";
import { formatSize, formatPanelCount, formatPanelSize } from "./transforms.ts";
import { thinkingSaverVersion } from "./version.ts";
import type { RuntimeState } from "./state.ts";

/** Panel row/section data types produced by reports.ts (`panelSections`,
 * `panelSnapshot`) and consumed by the snapshot builder in ui/ctx-snapshot.ts. */
export type CtxPanelRowKind = "toggle" | "input" | "cycle" | "screen";
export type CtxPanelValueStyle = "accent" | "success" | "warning" | "muted" | "text";

export interface CtxPanelRow {
  key: string;
  label: string;
  value: string;
  valueStyle?: CtxPanelValueStyle;
  kind: CtxPanelRowKind;
  /** Canonical value used for editing/toggling/cycling. */
  rawValue?: string;
  inputHint?: string;
  choices?: string[];
}

export interface CtxPanelSection {
  title: string;
  rows: CtxPanelRow[];
}

/** Loaded-version provenance line: the running copy is fixed at session start. */
const VERSION_LINE = `version: v${thinkingSaverVersion()} (loaded at session start; /reload picks up newer installs)`;

export interface UsageObservation {
  percent?: number;
  tokens?: number;
  contextWindow?: number;
}

export interface ReportContext {
  sessionId: string;
  lineageId?: string;
  model?: ModelDescriptor;
  usage?: UsageObservation;
  /** Session-scoped journal paths resolved by the application layer. */
  journals: { thinking: string | null; tools: string | null };
}

export function statsReport(settings: Settings, state: RuntimeState): string {
  const stats = state.stats;
  const lines: string[] = [
    "📊 Thinking Saver Statistics",
    "",
    `Status: ${settings.enabled ? "✅" : "❌"} | Thinking pruning: ${settings.thinking.enabled ? `✅ keep last ${settings.thinking.keepTurns} turn(s), batch ≥ ${formatSize(settings.thinking.clearAtLeastBytes)}` : "off"}`,
    `Thresholds: general ${formatSize(settings.immediate.generalThresholdBytes)}, read ${formatSize(settings.immediate.readThresholdBytes)}`,
    `Sessions: ${stats.sessions} | Heavy calls: ${stats.totalCalls}`,
    "",
    "Tool sandboxing:",
  ];
  for (const [tool, toolStats] of Object.entries(stats.tools)) {
    if (toolStats.calls === 0 && toolStats.sandboxed === 0) continue;
    lines.push(
      `  • ${tool}: ${toolStats.calls} calls, ${toolStats.sandboxed} sandboxed, saved ${formatSize(toolStats.totalBytesBefore - toolStats.totalBytesAfter)}`,
    );
  }
  lines.push(
    "",
    "Thinking pruning:",
    `  Prune events: ${stats.thinkingPruneEvents}`,
    `  Turns pruned: ${stats.thinkingTurnsPruned} | Blocks: ${stats.thinkingBlocksPruned}`,
    `  Context reclaimed: ${formatSize(stats.thinkingBytesPruned)}`,
    "",
    "Soft compact (tool outputs):",
    settings.soft.enabled
      ? `  enabled — trigger ≥${settings.soft.atPercent}% | keep ${settings.soft.keepToolResults} | batch ≥ ${formatSize(settings.soft.batchBytes)} | min ≥ ${formatSize(settings.soft.minBytes)}`
      : "  disabled",
    `  Events: ${stats.softTrimEvents} | Results archived: ${stats.softTrimResults}`,
    `  Context reclaimed: ${formatSize(stats.softTrimBytes)}`,
  );
  return lines.join("\n");
}

export function doctorReport(settings: Settings, state: RuntimeState, ctx: ReportContext, manifestLine: string): string {
  const files = existsSync(CONFIG_DIR) ? readdirSync(CONFIG_DIR) : [];
  const check = (label: string, ok: boolean) => `${ok ? "✅" : "❌"} ${label}`;
  void state;
  const checks = [
    "✅ Extension loaded (thinking-saver fork)",
    check("Config directory readable", existsSync(CONFIG_DIR)),
    check("Config file present", existsSync(CONFIG_FILE)),
    check("Stats file present", existsSync(STATS_FILE)),
    check("Audit log present", existsSync(LOG_FILE)),
    `Archive manifest: ${manifestLine}`,
    `Retention: ${settings.retention.maxAgeDays} days / ${formatSize(settings.retention.maxTotalBytes)} quota (active epoch protected)`,
    `Enabled: ${settings.enabled} | Thinking: ${settings.thinking.enabled} (${settings.thinking.mode} → ${resolveThinkingMode(settings, ctx.model)}) | Keep: ${settings.thinking.keepTurns} turn(s) | Batch: ${formatSize(settings.thinking.clearAtLeastBytes)}`,
    `Soft compact: ${settings.soft.enabled ? `on @ ≥${settings.soft.atPercent}% | keep ${settings.soft.keepToolResults} | batch ≥ ${formatSize(settings.soft.batchBytes)} | min ≥ ${formatSize(settings.soft.minBytes)}` : "off"}`,
    `Excluded tools: ${settings.excludedTools.size ? [...settings.excludedTools].sort().join(", ") : "(none)"}`,
    `Thinking journals: ${files.filter((f) => f.startsWith("thinking-")).length}`,
    `Tool journals: ${files.filter((f) => f.startsWith("tools-")).length}`,
    `Sandbox files: ${files.filter((f) => f.startsWith("sandbox-")).length}`,
  ];
  return "🔍 Thinking Saver Diagnostics\n\n" + [VERSION_LINE, ...checks].join("\n");
}

export function pathsReport(ctx: ReportContext): string {
  const thinking = ctx.journals.thinking || `${join(CONFIG_DIR, `thinking-${ctx.sessionId}.md`)} (created on first offload)`;
  const tools = ctx.journals.tools || `${join(CONFIG_DIR, `tools-${ctx.sessionId}.md`)} (created on first trim)`;
  return [
    "Context Saver paths",
    `Config: ${CONFIG_PATH}`,
    `Stats: ${STATS_FILE}`,
    `Thinking journal: ${thinking}`,
    `Tool journal: ${tools}`,
  ].join("\n");
}

export function statusReport(settings: Settings, state: RuntimeState, ctx: ReportContext): string {
  const percent = typeof ctx.usage?.percent === "number" ? `${ctx.usage.percent.toFixed(1)}%` : "unknown";
  return [
    "Context Saver",
    VERSION_LINE,
    `Extension: ${settings.enabled ? "enabled" : "disabled"} | context: ${percent}`,
    `Soft compact: ${settings.soft.enabled ? "on" : "off"} @ ≥${settings.soft.atPercent}% | keep ${settings.soft.keepToolResults} | batch ${formatSize(settings.soft.batchBytes)} | min ${formatSize(settings.soft.minBytes)}`,
    `Thinking: ${settings.thinking.enabled ? "on" : "off"} | mode ${settings.thinking.mode} → ${resolveThinkingMode(settings, ctx.model)} | keep ${settings.thinking.keepTurns} | batch ${formatSize(settings.thinking.clearAtLeastBytes)}`,
    `Sandbox: general ${formatSize(settings.immediate.generalThresholdBytes)} | read ${formatSize(settings.immediate.readThresholdBytes)}`,
    `Excluded: ${settings.excludedTools.size ? [...settings.excludedTools].sort().join(", ") : "(none)"}`,
    `Ledger: soft ${state.stats.softTrimResults} result(s) / ${formatSize(state.stats.softTrimBytes)} / ${state.stats.softTrimEvents} event(s); thinking ${state.stats.thinkingBlocksPruned} block(s) / ${formatSize(state.stats.thinkingBytesPruned)}`,
  ].join("\n");
}

export function thinkingStatusReport(settings: Settings, state: RuntimeState, ctx: ReportContext, journal: string): string {
  return (
    `Thinking pruning: ${settings.thinking.enabled ? "enabled" : "disabled"}\n` +
    `Mode: ${settings.thinking.mode} (current: ${resolveThinkingMode(settings, ctx.model)})\n` +
    `Keep last ${settings.thinking.keepTurns} completed turn(s); cache batch ≥ ${formatSize(settings.thinking.clearAtLeastBytes)}\n` +
    `Pruned so far: ${state.stats.thinkingBlocksPruned} blocks / ${formatSize(state.stats.thinkingBytesPruned)}\n` +
    `Journal: ${journal}`
  );
}

export function softStatusReport(settings: Settings, state: RuntimeState, ctx: ReportContext): string {
  const journal = ctx.journals.tools || `${join(CONFIG_DIR, `tools-${ctx.sessionId}.md`)} (created on first trim)`;
  return (
    `🗜️ Soft compact: ${settings.soft.enabled ? "enabled" : "disabled"}\n` +
    `Trigger: context usage ≥ ${settings.soft.atPercent}%\n` +
    `Keep newest ${settings.soft.keepToolResults} result(s) | batch ≥ ${formatSize(settings.soft.batchBytes)} | min ≥ ${formatSize(settings.soft.minBytes)}\n` +
    `Excluded tools: ${settings.excludedTools.size ? [...settings.excludedTools].sort().join(", ") : "(none)"}\n` +
    `Trimmed so far: ${state.stats.softTrimResults} results / ${formatSize(state.stats.softTrimBytes)} across ${state.stats.softTrimEvents} event(s)\n` +
    `Journal: ${journal}`
  );
}

export function excludedToolsLine(settings: Settings): string {
  return `Excluded tools: ${settings.excludedTools.size ? [...settings.excludedTools].sort().join(", ") : "(none)"}`;
}

export function panelSections(settings: Settings, ctx: ReportContext): CtxPanelSection[] {
  return [
    {
      title: "Extension",
      rows: [
        {
          key: "extension.enabled",
          label: "all mechanisms",
          value: settings.enabled ? "on" : "off",
          kind: "toggle",
          rawValue: String(settings.enabled),
        },
      ],
    },
    {
      title: "Soft compact",
      rows: [
        {
          key: "soft.enabled",
          label: "enabled",
          value: settings.soft.enabled ? "on" : "off",
          kind: "toggle",
          rawValue: String(settings.soft.enabled),
        },
        {
          key: "soft.at",
          label: "trigger at",
          value: `≥ ${settings.soft.atPercent}%`,
          kind: "input",
          rawValue: String(settings.soft.atPercent),
          inputHint: "Whole percent, 10-95 · Enter saves · Esc cancels",
        },
        {
          key: "soft.keep",
          label: "keep newest",
          value: String(settings.soft.keepToolResults),
          kind: "input",
          rawValue: String(settings.soft.keepToolResults),
          inputHint: "Newest results to keep, 0-50 · Enter saves · Esc cancels",
        },
        {
          key: "soft.batch",
          label: "batch per event",
          value: formatSize(settings.soft.batchBytes),
          kind: "input",
          rawValue: formatSize(settings.soft.batchBytes),
          inputHint: "Size such as 64KB or 1MB (minimum 1KB)",
        },
        {
          key: "soft.min",
          label: "minimum result",
          value: formatSize(settings.soft.minBytes),
          kind: "input",
          rawValue: formatSize(settings.soft.minBytes),
          inputHint: "Size such as 4KB (minimum 256B)",
        },
        {
          key: "soft.excluded",
          label: "excluded tools",
          value: settings.excludedTools.size ? [...settings.excludedTools].sort().join(", ") : "(none)",
          kind: "screen",
          valueStyle: settings.excludedTools.size ? "accent" : "muted",
        },
      ],
    },
    {
      title: "Thinking",
      rows: [
        {
          key: "thinking.enabled",
          label: "enabled",
          value: settings.thinking.enabled ? "on" : "off",
          kind: "toggle",
          rawValue: String(settings.thinking.enabled),
        },
        {
          key: "thinking.mode",
          label: "mode",
          value: settings.thinking.mode === "auto" ? `auto → ${resolveThinkingMode(settings, ctx.model)}` : settings.thinking.mode,
          kind: "cycle",
          rawValue: settings.thinking.mode,
          choices: ["auto", "offload", "pace"],
        },
        {
          key: "thinking.keep",
          label: "keep turns",
          value: String(settings.thinking.keepTurns),
          kind: "input",
          rawValue: String(settings.thinking.keepTurns),
          inputHint: "Completed turns kept in pace mode, 0-20",
        },
        {
          key: "thinking.batch",
          label: "batch per event",
          value: formatSize(settings.thinking.clearAtLeastBytes),
          kind: "input",
          rawValue: formatSize(settings.thinking.clearAtLeastBytes),
          inputHint: "Size such as 64KB or 1MB (minimum 1KB)",
        },
      ],
    },
    {
      title: "Immediate sandbox (experimental)",
      rows: [
        {
          key: "sandbox.enabled",
          label: "before first model inspection",
          value: settings.immediate.enabled ? "on" : "off",
          kind: "toggle",
          rawValue: String(settings.immediate.enabled),
          valueStyle: settings.immediate.enabled ? "warning" : "muted",
        },
        {
          key: "sandbox.general",
          label: "general threshold",
          value: formatSize(settings.immediate.generalThresholdBytes),
          kind: "input",
          rawValue: formatSize(settings.immediate.generalThresholdBytes),
          inputHint: "Size such as 10KB or 1MB (minimum 1KB)",
        },
        {
          key: "sandbox.read",
          label: "read threshold",
          value: formatSize(settings.immediate.readThresholdBytes),
          kind: "input",
          rawValue: formatSize(settings.immediate.readThresholdBytes),
          inputHint: "Size such as 50KB or 1MB (minimum 1KB)",
        },
      ],
    },
  ];
}

export interface PanelSnapshot {
  usageLine: string;
  ledgerLine: string;
  sections: CtxPanelSection[];
  excludedTools: string[];
}

export function panelSnapshot(settings: Settings, state: RuntimeState, ctx: ReportContext): PanelSnapshot {
  const percent = typeof ctx.usage?.percent === "number" ? `${ctx.usage.percent.toFixed(1)}%` : "unknown";
  const tokenPair =
    typeof ctx.usage?.tokens === "number" && typeof ctx.usage?.contextWindow === "number"
      ? ` · ${Math.round(ctx.usage.tokens).toLocaleString()} / ${Math.round(ctx.usage.contextWindow).toLocaleString()} tokens`
      : "";
  const toolStats = Object.values(state.stats.tools);
  const sandboxed = toolStats.reduce((sum, item) => sum + item.sandboxed, 0);
  const sandboxSaved = toolStats.reduce(
    (sum, item) => sum + Math.max(0, item.totalBytesBefore - item.totalBytesAfter),
    0,
  );
  return {
    usageLine: `${ctx.model?.id ?? "no model"} · context ${percent}${tokenPair} · v${thinkingSaverVersion()}${settings.enabled ? "" : " · EXTENSION OFF (settings paused)"}`,
    ledgerLine: `soft: ${formatPanelCount(state.stats.softTrimResults, "result")} · ${formatPanelSize(state.stats.softTrimBytes)} · ${formatPanelCount(state.stats.softTrimEvents, "event")} · thinking: ${formatPanelCount(state.stats.thinkingBlocksPruned, "block")} · ${formatPanelSize(state.stats.thinkingBytesPruned)} · sandbox: ${formatPanelCount(sandboxed, "result")} · ${formatPanelSize(sandboxSaved)}`,
    sections: panelSections(settings, ctx),
    excludedTools: [...settings.excludedTools].sort(),
  };
}

/** Diagnostics export payload. Archive bodies are excluded by construction. */
export function exportPayload(settings: Settings, ctx: ReportContext, diagnostics: string, manifest: unknown): Record<string, unknown> {
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    sessionId: ctx.sessionId,
    diagnostics,
    config: {
      enabled: settings.enabled,
      thinkingEnabled: settings.thinking.enabled,
      thinkingMode: settings.thinking.mode,
      immediateSandboxEnabled: settings.immediate.enabled,
      softCompact: settings.soft,
      retention: { maxAgeDays: settings.retention.maxAgeDays, maxTotalBytes: settings.retention.maxTotalBytes },
    },
    manifest,
  };
}

export const CTX_HELP = [
  "Context Saver",
  "  /ctx                         open the panel",
  "  /ctx soft|thinking|sandbox focus a panel section",
  "  /ctx status|stats|doctor|paths|export",
  "  /ctx cleanup [apply confirm]    preview/apply retention",
  "  /ctx rollback confirm          restore config.json.bak",
  "  /ctx reset confirm             reset statistics (destructive)",
  "  /ctx on|off",
  "  /ctx epoch-reset confirm       start a new wire epoch (headless confirmation)",
  "  /ctx soft <status|on|off|at|keep|batch|min|exclude|journal> ...",
  "  /ctx thinking <status|on|off|keep|batch|mode|journal> ...",
  "  /ctx sandbox <on|off|general|read> ...",
].join("\n");
