/**
 * Runtime state — ledger, journal references, wire frontiers, dedupe sets.
 *
 * Host-free by contract: no Pi host types, no registrations.
 *
 * Every field lives on an instance created by `createRuntimeState()` in
 * application.ts, never on a module-global, so a second Pi session in the
 * same process cannot inherit another session's ledger or frontier.
 */
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "fs";
import { join } from "path";
import { CONFIG_DIR, STATS_FILE, logLine } from "./config.ts";

export interface ToolStats {
  calls: number;
  sandboxed: number;
  totalBytesBefore: number;
  totalBytesAfter: number;
}

export interface Stats {
  sessions: number;
  tools: Record<string, ToolStats>;
  totalSavings: number;
  totalCalls: number;
  // thinking pruning ledger
  thinkingPruneEvents: number;
  thinkingTurnsPruned: number;
  thinkingBlocksPruned: number;
  thinkingBytesPruned: number;
  // soft compact ledger
  softTrimEvents: number;
  softTrimResults: number;
  softTrimBytes: number;
}

export function createStats(): Stats {
  return {
    sessions: 0,
    tools: {},
    totalSavings: 0,
    totalCalls: 0,
    thinkingPruneEvents: 0,
    thinkingTurnsPruned: 0,
    thinkingBlocksPruned: 0,
    thinkingBytesPruned: 0,
    softTrimEvents: 0,
    softTrimResults: 0,
    softTrimBytes: 0,
  };
}

/**
 * Per-session/branch runtime.
 *
 * Invariant: paths, dedupe sets and wire frontiers are NEVER shared across
 * sessions or branches. One Pi process can serve several sessions (`/new`,
 * resume, clone/branch, RPC), so every journal path, tombstone dedupe key and
 * frontier counter is keyed by session id instead of living on a single
 * process-wide object (which would let session B point its tombstones at
 * session A's journal).
 */
export interface SessionRuntime {
  sessionId: string;
  /** Candidates already evicted from the wire (pace mode frontier). */
  wireEvictedCount: number;
  /** Session-stable journal paths, resolved on first use (see `openJournal`). */
  journals: { thinking: string | null; tools: string | null };
  /** Thinking dedupe keys, `${msg.timestamp}:${blockIndex}`. */
  journaledKeys: Set<string>;
  /** Tool-result source identities already trimmed (baseline re-apply). */
  trimmedToolResults: Set<string>;
}

/** Mutable per-instance runtime: cross-session ledger + per-session runtime map. */
export interface RuntimeState {
  stats: Stats;
  sessions: Map<string, SessionRuntime>;
}

export function createRuntimeState(): RuntimeState {
  return {
    stats: createStats(),
    sessions: new Map<string, SessionRuntime>(),
  };
}

/** Get (or lazily create) the runtime belonging to exactly one session. */
export function sessionRuntime(state: RuntimeState, sessionId: string): SessionRuntime {
  let session = state.sessions.get(sessionId);
  if (!session) {
    session = {
      sessionId,
      wireEvictedCount: 0,
      journals: { thinking: null, tools: null },
      journaledKeys: new Set<string>(),
      trimmedToolResults: new Set<string>(),
    };
    state.sessions.set(sessionId, session);
  }
  return session;
}

/**
 * Merge `stats.json` into the live ledger. Unknown/missing keys keep their
 * defaults, so a partial or legacy ledger file can never zero a counter that
 * the running process already owns.
 */
export function loadStats(state: RuntimeState): void {
  try {
    if (existsSync(STATS_FILE)) {
      Object.assign(state.stats, JSON.parse(readFileSync(STATS_FILE, "utf-8")));
    }
  } catch {
    /* ignore */
  }
}

/**
 * Persist the ledger.
 *
 * Deliberately a plain write, as upstream: `stats.json` is a derived
 * presentation ledger, never a source of truth, and a torn write is recoverable
 * by the next save. Config and manifests use `atomicJson()` instead.
 */
export function saveStats(state: RuntimeState): void {
  try {
    writeFileSync(STATS_FILE, JSON.stringify(state.stats, null, 2), { mode: 0o600 });
  } catch {
    /* ignore */
  }
}

export function resetStats(state: RuntimeState): void {
  state.stats = { ...createStats(), sessions: 1 };
  saveStats(state);
}

/** Number of sessions this process has runtime state for (diagnostics/tests). */
export function trackedSessionCount(state: RuntimeState): number {
  return state.sessions.size;
}

export function countToolCall(state: RuntimeState, toolName: string): void {
  if (!state.stats.tools[toolName]) {
    state.stats.tools[toolName] = { calls: 0, sandboxed: 0, totalBytesBefore: 0, totalBytesAfter: 0 };
  }
  state.stats.tools[toolName].calls++;
  state.stats.totalCalls++;
}

/**
 * Open (and if needed create) a session-stable journal file.
 *
 * Names are derived from the session id only — no boot timestamp — so that
 * tombstones we append to the wire are byte-identical across restarts and
 * never churn the provider's prefix cache.
 *
 * `reseed` re-hydrates the owning session's dedupe set from an existing file
 * so a restart neither duplicates journal entries nor un-trims what was already
 * trimmed (which would change previously-cached wire bytes).
 */
export function openSessionJournal(
  session: SessionRuntime,
  kind: "thinking" | "tools",
  file: string,
  header: string,
  reseed: RegExp,
): string {
  const cached = session.journals[kind];
  if (cached) return cached;
  session.journals[kind] = file;
  if (!existsSync(file)) {
    appendJournal(file, header);
  } else {
    const store = kind === "thinking" ? session.journaledKeys : session.trimmedToolResults;
    try {
      for (const line of readFileSync(file, "utf-8").split("\n")) {
        const m = line.match(reseed);
        if (m) store.add(m[1]);
      }
    } catch {
      /* ignore */
    }
  }
  return file;
}

/** Append to a journal; failures propagate to the caller's fail-open path. */
export function appendJournal(file: string, text: string): void {
  appendFileSync(file, text, { mode: 0o600 });
}

/** Retire sandbox scratch files older than the age budget. Journals are kept. */
export function cleanupSandboxFiles(maxAgeDays = 30): void {
  try {
    const cutoff = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
    for (const f of readdirSync(CONFIG_DIR)) {
      if (!/^sandbox-.*\.txt$/.test(f)) continue; // journals are kept
      const p = join(CONFIG_DIR, f);
      if (statSync(p).mtimeMs < cutoff) unlinkSync(p);
    }
  } catch {
    /* ignore */
  }
}

export { logLine };
