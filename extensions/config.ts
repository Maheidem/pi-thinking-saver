/**
 * Configuration — archive paths, defaults, load/save, rollback, normalisation.
 *
 * Host-free by contract except for one import: `getAgentDir()` gives the
 * agent dir. This module registers nothing.
 * `config.json` on disk is a flat v2 document (spec FR-029 migration
 * contract), so the nested in-memory shape below maps back to those exact
 * keys on save.
 *
 * Also owns the append-only audit log, because every failure path in this
 * layer has to be recorded rather than swallowed (NFR-007).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { atomicJson } from "./archive/store.ts";
import type { ImmediateConfig } from "./policies/immediate-sandbox.ts";
import { resolveProfile, type ModelDescriptor } from "./providers/profiles.ts";

// Same directory as upstream pi-context-saver so old sandbox files stay readable.
export const CONFIG_DIR = join(getAgentDir(), "context-saver");
export const CONFIG_PATH = join(CONFIG_DIR, "config.json");
export const CONFIG_FILE = CONFIG_PATH;
export const CONFIG_BACKUP_FILE = `${CONFIG_FILE}.bak`;
export const STATS_FILE = join(CONFIG_DIR, "stats.json");
export const LOG_FILE = join(CONFIG_DIR, "access.log");

export type ThinkingMode = "auto" | "offload" | "pace";
export type ResolvedThinkingMode = "offload" | "pace" | "preserve";

/** Pressure-gated tool-result retirement tunables (persisted as `softCompact`). */
export interface SoftConfig {
  enabled: boolean;
  atPercent: number; // trigger when context usage % >= this
  keepToolResults: number; // most recent tool results never trimmed
  batchBytes: number; // cross the frontier only when new bytes >= this
  minBytes: number; // ignore results smaller than this
}

// Thinking retirement tunables (persisted as flat v2 keys).
//
// Mode:
//   "offload" (auto on local/OpenAI-compat providers like oMLX): strip ALL
//     thinking blocks from every assistant message the moment it is first
//     replayed, journal them, and append a deterministic tombstone. Thinking
//     NEVER appears on the wire, so the prompt is append-only and the
//     provider's prefix cache is NEVER broken by us. (pi only emits
//     reasoning_content/reasoning_details when thinking blocks are present,
//     so stripping is sufficient.)
//   "pace" (auto on Anthropic): thinking+signatures MUST round-trip inside a
//     tool-use turn, so thinking unavoidably hits the wire; we prune settled
//     turns past keepTurns with frontier pacing to minimize cache breaks.
export interface ThinkingConfig {
  enabled: boolean;
  mode: ThinkingMode;
  keepTurns: number; // completed turns whose thinking stays in context (pace mode)
  clearAtLeastBytes: number; // cache pacing batch floor before crossing the frontier
}

export interface RetentionConfig {
  maxAgeDays: number;
  maxTotalBytes: number;
}

/** One extension instance's complete mutable settings. Owned by application.ts. */
export interface Settings {
  enabled: boolean;
  thinking: ThinkingConfig;
  soft: SoftConfig;
  immediate: ImmediateConfig;
  retention: RetentionConfig;
  /** Tool names never trimmed. LOWERCASED, matched case-insensitively. */
  excludedTools: Set<string>;
}

export function defaultSettings(): Settings {
  return {
    enabled: true,
    thinking: { enabled: true, mode: "auto", keepTurns: 1, clearAtLeastBytes: 128 * 1024 },
    // SOFT COMPACT rationale: thinking offload is zero-break because thinking
    // never hits the wire. Tool results CANNOT be zero-break — the model must
    // see a result at least once to act on it, so its first (full) appearance
    // is what gets cached, and aging it out later necessarily breaks the
    // prefix. Best achievable is FEW-BREAK: trim rarely, in big batches, and
    // only under real context pressure, so summary compaction rarely has to
    // run at all. Nothing is lost: every trimmed result is archived exactly
    // and recallable via ctx_read_sandbox.
    soft: { enabled: true, atPercent: 70, keepToolResults: 10, batchBytes: 128 * 1024, minBytes: 8 * 1024 },
    immediate: { enabled: false, generalThresholdBytes: 10 * 1024, readThresholdBytes: 50 * 1024, headLines: 8, tailLines: 12, preserveErrors: true },
    retention: { maxAgeDays: 30, maxTotalBytes: 2 * 1024 * 1024 * 1024 },
    excludedTools: new Set<string>(),
  };
}

export function ensureConfigDir(): void {
  if (!existsSync(CONFIG_DIR)) mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
}

export function logLine(line: string): void {
  try {
    appendFileSync(LOG_FILE, line, { mode: 0o600 });
  } catch {
    /* ignore */
  }
}

/** Tool names arrive folded from providers; store and match them lowercased. */
export const normTool = (s: unknown): string => String(s ?? "").toLowerCase();

/** Parse "10KB" / "1.5MB" / "4096" into bytes; null when unparseable. */
export function parseSize(args: string): number | null {
  const m = args.match(/^(\d+(?:\.\d+)?)\s*(KB|MB|B)?$/i);
  if (!m) return null;
  let bytes = parseFloat(m[1]);
  const unit = (m[2] || "B").toUpperCase();
  if (unit === "KB") bytes *= 1024;
  if (unit === "MB") bytes *= 1024 * 1024;
  return Math.round(bytes);
}

export function parsePanelInteger(raw: string, min: number, max: number, label: string): number | string {
  const normalized = raw.trim().replace(/%$/, "");
  if (!/^\d+$/.test(normalized)) return `${label} must be a whole number (${min}-${max})`;
  const value = Number(normalized);
  if (value < min || value > max) return `${label} must be between ${min} and ${max}`;
  return value;
}

/**
 * Read `config.json` into `settings`, mutating in place.
 *
 * Returns false when the file is corrupt. A corrupt primary is never
 * overwritten with defaults (invariant 9): the caller keeps the defaults in
 * RAM for fail-open operation but suppresses `saveConfig()` so the user's
 * intent survives on disk for explicit recovery.
 */
export function loadConfig(settings: Settings): boolean {
  try {
    if (existsSync(CONFIG_FILE)) {
      const c = JSON.parse(readFileSync(CONFIG_FILE, "utf-8"));
      if (typeof c.enabled === "boolean") settings.enabled = c.enabled;
      // v2 migration deliberately disables legacy implicit pre-inspection sandboxing.
      if (c.immediateSandbox && typeof c.immediateSandbox.enabled === "boolean") settings.immediate.enabled = c.immediateSandbox.enabled;
      if (typeof c.thinkingEnabled === "boolean") settings.thinking.enabled = c.thinkingEnabled;
      if (Number.isFinite(c.retention?.maxAgeDays)) settings.retention.maxAgeDays = Math.max(0, Math.round(c.retention.maxAgeDays));
      if (Number.isFinite(c.retention?.maxTotalBytes)) settings.retention.maxTotalBytes = Math.max(0, Math.round(c.retention.maxTotalBytes));
      if (c.thinkingMode === "auto" || c.thinkingMode === "offload" || c.thinkingMode === "pace") settings.thinking.mode = c.thinkingMode;
      if (Number.isFinite(c.keepTurns)) settings.thinking.keepTurns = Math.max(0, Math.min(20, Math.round(c.keepTurns)));
      if (Number.isFinite(c.clearAtLeastBytes) && c.clearAtLeastBytes >= 1024) settings.thinking.clearAtLeastBytes = Math.round(c.clearAtLeastBytes);
      if (Number.isFinite(c.generalThresholdBytes) && c.generalThresholdBytes >= 1024) settings.immediate.generalThresholdBytes = Math.round(c.generalThresholdBytes);
      if (Number.isFinite(c.readThresholdBytes) && c.readThresholdBytes >= 1024) settings.immediate.readThresholdBytes = Math.round(c.readThresholdBytes);
      if (Array.isArray(c.excludeTools)) {
        settings.excludedTools.clear();
        for (const t of c.excludeTools) if (typeof t === "string" && t) settings.excludedTools.add(normTool(t));
      }
      if (c.softCompact && typeof c.softCompact === "object") {
        const s = c.softCompact;
        if (typeof s.enabled === "boolean") settings.soft.enabled = s.enabled;
        if (Number.isFinite(s.atPercent)) settings.soft.atPercent = Math.max(10, Math.min(95, Math.round(s.atPercent)));
        if (Number.isFinite(s.keepToolResults)) settings.soft.keepToolResults = Math.max(0, Math.min(50, Math.round(s.keepToolResults)));
        if (Number.isFinite(s.batchBytes) && s.batchBytes >= 1024) settings.soft.batchBytes = Math.round(s.batchBytes);
        if (Number.isFinite(s.minBytes) && s.minBytes >= 256) settings.soft.minBytes = Math.round(s.minBytes);
      }
    }
    return true;
  } catch (error) {
    logLine(`[config] config_invalid: ${String(error)}\n`);
    if (existsSync(CONFIG_BACKUP_FILE)) {
      try { JSON.parse(readFileSync(CONFIG_BACKUP_FILE, "utf-8")); logLine("[config] valid backup available; primary preserved for explicit recovery\n"); } catch {}
    }
    return false;
  }
}

/** Atomic write of the whole document; a failed write is logged, never silent. */
export function saveConfig(settings: Settings): void {
  try {
    atomicJson(
      CONFIG_FILE,
      {
        schemaVersion: 2,
        thinkingEnabled: settings.thinking.enabled,
        thinkingMode: settings.thinking.mode,
        keepTurns: settings.thinking.keepTurns,
        clearAtLeastBytes: settings.thinking.clearAtLeastBytes,
        generalThresholdBytes: settings.immediate.generalThresholdBytes,
        readThresholdBytes: settings.immediate.readThresholdBytes,
        enabled: settings.enabled,
        immediateSandbox: { enabled: settings.immediate.enabled, generalThresholdBytes: settings.immediate.generalThresholdBytes, readThresholdBytes: settings.immediate.readThresholdBytes, headLines: 8, tailLines: 12, preserveErrors: true },
        excludeTools: [...settings.excludedTools],
        softCompact: settings.soft,
        retention: { maxAgeDays: settings.retention.maxAgeDays, maxTotalBytes: settings.retention.maxTotalBytes },
      },
    );
  } catch (error) {
    logLine(`[config] archive_write_failed: ${String(error)}\n`);
  }
}

/**
 * Restore `config.json.bak` over `config.json`.
 *
 * The backup is parsed before it is published, so a corrupt backup throws
 * (and leaves the primary untouched) instead of half-restoring.
 */
export function rollbackConfig(): { file: string } {
  const backup = readFileSync(CONFIG_BACKUP_FILE, "utf8");
  JSON.parse(backup);
  writeFileSync(CONFIG_FILE, backup, { mode: 0o600 });
  return { file: CONFIG_FILE };
}

function isAnthropicModel(model?: ModelDescriptor): boolean {
  if (!model) return false;
  return model.api === "anthropic-messages" || model.provider === "anthropic" || /claude/i.test(model.id || "");
}

/**
 * Effective thinking mode for one request.
 *
 * `auto` never guesses: Anthropic paces, validated local profiles retire, and
 * every unknown server/model/template combination preserves thinking
 * (invariant 7).
 */
export function resolveThinkingMode(settings: Settings, model?: ModelDescriptor): ResolvedThinkingMode {
  if (settings.thinking.mode === "offload" || settings.thinking.mode === "pace") return settings.thinking.mode;
  if (isAnthropicModel(model)) return "pace";
  const resolved = resolveProfile(model);
  return resolved.state === "validated" && resolved.profile.completedTurnPolicy === "retire" ? "pace" : "preserve";
}
