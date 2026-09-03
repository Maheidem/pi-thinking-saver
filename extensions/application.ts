/**
 * Application service — composes config, runtime state, provider/profile
 * policy, archive store, transforms and reports into the operations the host
 * drives, and nothing else.
 *
 * Host-free by contract: imports no Pi host types and registers nothing, so
 * the whole orchestration layer is testable without a Pi process. Only
 * `adapter.ts` may touch `ExtensionAPI`/`ExtensionContext`.
 *
 * Identity arrives pre-resolved in an `Observation` (session id, branch/lineage,
 * model, usage) so that no transform can silently borrow another session's
 * journal, frontier, or dedupe set (invariant 4).
 */
import { join } from "path";
import { ArchiveError, ArchiveStore, atomicJson } from "./archive/store.ts";
import { boundedRecall } from "./archive/recall.ts";
import { applyRetention, planRetention } from "./archive/retention.ts";
import {
  CONFIG_BACKUP_FILE,
  CONFIG_DIR,
  defaultSettings,
  ensureConfigDir,
  loadConfig,
  logLine,
  normTool,
  resolveThinkingMode,
  rollbackConfig,
  saveConfig,
  type Settings,
} from "./config.ts";
import {
  cleanupSandboxFiles,
  countToolCall,
  createRuntimeState,
  loadStats,
  openSessionJournal,
  resetStats,
  saveStats,
  sessionRuntime,
  type RuntimeState,
} from "./state.ts";
import {
  formatSize,
  getContentSize,
  offloadThinking,
  pruneThinking,
  sandboxFreshResult,
  serializeContent,
  softTrimToolResults,
  type CtxMessage,
  type Log,
  type Notify,
} from "./transforms.ts";
import {
  doctorReport,
  exportPayload,
  panelSnapshot,
  pathsReport,
  softStatusReport,
  statsReport,
  statusReport,
  thinkingStatusReport,
  type PanelSnapshot,
  type ReportContext,
  type UsageObservation,
} from "./reports.ts";
import type { ModelDescriptor } from "./providers/profiles.ts";
import { shouldSandboxImmediate, type ImmediateInput } from "./policies/immediate-sandbox.ts";
import type { CommandTarget } from "./commands.ts";

/** Everything the host can observe about the current request/session. */
export interface Observation {
  sessionId: string;
  lineageId?: string;
  model?: ModelDescriptor;
  usage?: UsageObservation;
  /** Supplied only when the host actually has a UI (print/RPC omit it). */
  notify?: Notify;
}

export interface RecallParams {
  path?: string;
  archive_id?: string;
  offset?: number;
  limit?: number;
}

/** One fresh tool result, measured before any retirement decision. */
export interface FreshResultInput extends ImmediateInput {
  toolCallId?: string;
  /** Original wire-facing size in bytes, supplied by the adapter. */
  size: number;
}

export interface RecallResult {
  text: string;
  details: Record<string, unknown>;
}

const THINKING_HEADER = (sid: string) =>
  `# Thinking journal\nArchived thinking blocks pruned from outgoing context.\nSession: ${sid}\nStarted: ${new Date().toISOString()}\n\n`;
const TOOL_HEADER = (sid: string) =>
  `# Tool output journal\nArchived tool results removed from outgoing context by soft compact.\nRecall any entry with ctx_read_sandbox using the path.\nSession: ${sid}\nStarted: ${new Date().toISOString()}\n\n`;

/** Build the single application instance backing one loaded extension. */
export function createContextManagement() {
  const settings: Settings = defaultSettings();
  const state: RuntimeState = createRuntimeState();
  const store = new ArchiveStore(CONFIG_DIR);
  const log: Log = (line) => logLine(line);

  /** Persist explicit user intent. Boot alone never rewrites the file. */
  const save = () => saveConfig(settings);
  const persist = () => saveStats(state);
  const retentionOptions = () => ({
    maxAgeDays: settings.retention.maxAgeDays,
    maxTotalBytes: settings.retention.maxTotalBytes,
  });

  const runtimeFor = (obs: Observation) => sessionRuntime(state, obs.sessionId);

  const thinkingJournal = (obs: Observation) =>
    openSessionJournal(runtimeFor(obs), "thinking", join(CONFIG_DIR, `thinking-${obs.sessionId}.md`), THINKING_HEADER(obs.sessionId), /^## Turn (\S+) @/);

  const toolJournal = (obs: Observation) =>
    openSessionJournal(runtimeFor(obs), "tools", join(CONFIG_DIR, `tools-${obs.sessionId}.md`), TOOL_HEADER(obs.sessionId), /^## Result (\S+)/);

  const reportContext = (obs: Observation): ReportContext => ({
    sessionId: obs.sessionId,
    lineageId: obs.lineageId,
    model: obs.model,
    usage: obs.usage,
    journals: runtimeFor(obs).journals,
  });

  /** Manifest load is fail-open for the model: null means "change nothing". */
  const loadManifest = (obs: Observation) => {
    try {
      return store.load(obs.sessionId);
    } catch (error) {
      log(`[archive] ${String(error)}\n`);
      return null;
    }
  };

  const manifestLine = (obs: Observation) => {
    try {
      const manifest = store.load(obs.sessionId);
      return `${manifest.records.length} record(s), epoch ${manifest.retirementEpoch}`;
    } catch (error) {
      return `ERROR: ${String(error)}`;
    }
  };

  return {
    settings,
    state,

    /** Read ledger + config, count the session, publish defaults when usable. */
    boot(): void {
      ensureConfigDir();
      loadStats(state);
      const configValid = loadConfig(settings);
      state.stats.sessions++;
      persist();
      // Write the (possibly default) config on boot so every tunable is visible
      // and editable on disk from the very first session. A corrupt primary is
      // never overwritten with defaults (invariant 11).
      if (configValid) save();
    },

    transformOutgoingContext(obs: Observation, messages: CtxMessage[]): CtxMessage[] | null {
      if (!settings.enabled) return null;
      let mutated: CtxMessage[] | null = null;

      if (settings.thinking.enabled) {
        const mode = resolveThinkingMode(settings, obs.model);
        const deps = {
          journal: () => thinkingJournal(obs),
          session: runtimeFor(obs),
          state,
          save: persist,
          log,
          notify: obs.notify,
        };
        mutated =
          mode === "offload"
            ? offloadThinking(messages, deps)
            : mode === "pace"
              ? pruneThinking(messages, { ...deps, settings, modelId: obs.model?.id })
              : null;
      }

      // Soft compact runs after thinking offload so pressure is measured on a
      // thinking-free wire and trim decisions see the leaner baseline.
      if (settings.soft.enabled) {
        const manifest = loadManifest(obs);
        if (manifest) {
          mutated =
            softTrimToolResults(messages, {
              settings,
              state,
              store,
              manifest,
              sid: obs.sessionId,
              lineageId: obs.lineageId,
              pressure: obs.usage?.percent ?? null,
              save: persist,
              log,
            }) ?? mutated;
        }
      }

      return mutated;
    },

    /** Immediate (pre-inspection) archival of one fresh tool result. */
    archiveFreshToolResult(obs: Observation, input: FreshResultInput): { pointer: string; beforeBytes: number } | null {
      if (!settings.enabled) return null;
      if (normTool(input.toolName) === "ctx_read_sandbox") return null; // never pointer-to-pointer
      if (!shouldSandboxImmediate(settings.immediate, input)) return null;
      const beforeBytes = input.size;
      countToolCall(state, input.toolName);
      const pointerText = sandboxFreshResult(input, { settings, store, sid: obs.sessionId, lineageId: obs.lineageId, log });
      return pointerText ? { pointer: pointerText, beforeBytes } : null;
    },

    serializeContent,
    getContentSize,

    /** Bind the host-free command layer to one observed session. */
    commandTarget(obs: Observation): CommandTarget {
      const ctx = () => reportContext(obs);
      return {
        settings,
        state,
        save,
        statusText: () => statusReport(settings, state, ctx()),
        statsText: () => statsReport(settings, state),
        doctorText: () => doctorReport(settings, state, ctx(), manifestLine(obs)),
        pathsText: () => pathsReport(ctx()),
        thinkingStatusText: () =>
          thinkingStatusReport(settings, state, ctx(), runtimeFor(obs).journals.thinking || "(not created yet — nothing pruned this session)"),
        softStatusText: () => softStatusReport(settings, state, ctx()),
        currentThinkingMode: () => resolveThinkingMode(settings, obs.model),
        thinkingJournalPath: () => thinkingJournal(obs),
        toolJournalPath: () => toolJournal(obs),
        resetThinkingJournalCache: () => {
          runtimeFor(obs).journals.thinking = null;
        },
        retentionPreviewText: () => {
          const manifest = store.load(obs.sessionId);
          const report = planRetention(manifest, retentionOptions());
          return `Retention preview: ${report.candidates.length} archive(s), ${formatSize(report.reclaimedBytes)} reclaimable; ${report.protected.length} active archive(s) protected. Apply with /ctx cleanup apply confirm.`;
        },
        retentionApplyText: () => {
          const manifest = store.load(obs.sessionId);
          const report = planRetention(manifest, retentionOptions());
          const applied = applyRetention(CONFIG_DIR, join(CONFIG_DIR, "sessions", manifest.safeSessionKey, "manifest.json"), manifest, report);
          return `Retention applied: deleted ${applied.candidates.length} archive(s), reclaimed ${formatSize(applied.reclaimedBytes)}; protected ${applied.protected.length}.`;
        },
        exportDiagnosticsPath: () => {
          const out = join(CONFIG_DIR, `diagnostics-${Date.now()}.json`);
          atomicJson(
            out,
            exportPayload(settings, ctx(), doctorReport(settings, state, ctx(), manifestLine(obs)), store.load(obs.sessionId)),
          );
          return out;
        },
        rollbackConfigFile: () => {
          rollbackConfig();
          return CONFIG_BACKUP_FILE;
        },
        resetStatsLedger: () => resetStats(state),
        resetWireEpoch: () => store.resetEpoch(obs.sessionId),
      };
    },

    panelSnapshot(obs: Observation): PanelSnapshot {
      return panelSnapshot(settings, state, reportContext(obs));
    },

    /** Bounded, containment-checked recall. Integrity failures fail closed. */
    recall(params: RecallParams, obs: Observation): RecallResult {
      try {
        const sid = obs.sessionId;
        const found = params.archive_id
          ? store.getById(sid, params.archive_id)
          : { record: undefined, content: store.readLegacy(sid, params.path ?? "") };
        const slice = boundedRecall(found.content, params.offset, params.limit);
        const suffix = slice.capped ? "\n[output capped; continue with nextOffset]" : "";
        return {
          text: slice.text + suffix,
          details: {
            totalLines: slice.totalLines,
            totalBytes: slice.totalBytes,
            returnedBytes: slice.returnedBytes,
            startLine: slice.startLine,
            endLine: slice.endLine,
            sha256: found.record?.sourceContentSha256,
            integrity: found.record ? "verified" : "legacy-unverified",
            nextOffset: slice.nextOffset,
          },
        };
      } catch (error) {
        throw error instanceof ArchiveError ? new Error(`${error.code}: ${error.message}`) : error;
      }
    },

    /** Shutdown housekeeping: ledger, scratch retention, archive retention. */
    shutdown(obs: Observation): void {
      persist();
      cleanupSandboxFiles();
      try {
        const manifest = store.load(obs.sessionId);
        const report = planRetention(manifest, retentionOptions());
        if (report.candidates.length) applyRetention(CONFIG_DIR, join(CONFIG_DIR, "sessions", manifest.safeSessionKey, "manifest.json"), manifest, report);
      } catch (error) {
        log(`[retention] cleanup_failed: ${String(error)}\n`);
      }
    },
  };
}

export type ContextManagement = ReturnType<typeof createContextManagement>;
