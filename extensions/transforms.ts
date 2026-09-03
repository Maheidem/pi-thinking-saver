/**
 * Pure context transforms — the wire-facing half of the extension.
 *
 * Host-free by contract: no Pi host types, no registrations, no session
 * identity discovery. The adapter hands each transform the already-resolved
 * session/branch identity, the settings instance, and the runtime state.
 *
 * Invariants upheld here:
 *  - archive-before-pointer: content is durably written and SHA-256 verified
 *    by `ArchiveStore.put()` before a pointer replaces it (FR-019/NFR-002);
 *  - fail-open for model context: any archival failure leaves the original
 *    content on the wire;
 *  - no resurrection: a retired identity stays retired for its wire epoch
 *    because retirement lives in the session manifest, not in eligibility;
 *  - pointer text is built only from immutable archive fields.
 */
import { appendFileSync } from "fs";
import { pointer, selectSoftCandidates, sourceIdentity, type ToolCandidate } from "./policies/soft-compact.ts";
import { immediatePointer, shouldSandboxImmediate, type ImmediateInput } from "./policies/immediate-sandbox.ts";
import type { ArchiveRecord, ArchiveStore, SessionManifest } from "./archive/store.ts";
import type { Settings } from "./config.ts";
import type { RuntimeState, SessionRuntime } from "./state.ts";

export type Notify = (text: string, level?: "info" | "warning" | "error") => void;
export type Log = (line: string) => void;

/** Minimal structural message types (keeps us decoupled from pi-ai internals). */
export interface ThinkingBlock {
  type: "thinking";
  thinking: string;
  thinkingSignature?: string;
  redacted?: boolean;
}
export interface TextBlock {
  type: "text";
  text: string;
}
export type AnyBlock = ThinkingBlock | TextBlock | Record<string, unknown>;

export interface CtxMessage {
  role: string;
  content: AnyBlock[] | string;
  timestamp?: number;
  model?: string;
  toolCallId?: string;
  toolName?: string;
  isError?: boolean;
  [key: string]: unknown;
}

export function formatSize(bytes: number): string {
  const abs = Math.abs(bytes);
  const sign = bytes < 0 ? "-" : "";
  if (abs < 1024) return `${sign}${abs}B`;
  if (abs < 1024 * 1024) return `${sign}${(abs / 1024).toFixed(1)}KB`;
  return `${sign}${(abs / (1024 * 1024)).toFixed(1)}MB`;
}

export function formatPanelSize(bytes: number): string {
  return formatSize(bytes).replace(/([0-9])([A-Z]+)$/, "$1 $2");
}

export function formatPanelCount(count: number, singular: string): string {
  return `${count.toLocaleString()} ${count === 1 ? singular : `${singular}s`}`;
}

export function getContentSize(content: unknown): number {
  if (typeof content === "string") return Buffer.byteLength(content, "utf-8");
  if (Array.isArray(content)) return content.reduce((s, i) => s + getContentSize(i), 0);
  if (typeof content === "object" && content !== null) return getContentSize(JSON.stringify(content));
  return 0;
}

export function serializeContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((item) =>
        typeof item === "object" && item !== null && (item as AnyBlock).type === "text"
          ? (item as TextBlock).text
          : JSON.stringify(item),
      )
      .join("\n");
  }
  return JSON.stringify(content, null, 2);
}

/** First `n` lines of text, each clipped, for the archive pointer preview. */
export function previewLines(text: string, n = 2, width = 160): string {
  return text
    .split("\n")
    .slice(0, n)
    .map((l) => (l.length > width ? `${l.slice(0, width)}…` : l))
    .join("\n");
}

function isRealUserMessage(m: CtxMessage): boolean {
  if (m.role !== "user") return false;
  if (typeof m.content === "string") return true;
  // tool results ride on "toolResult" messages in pi; a user message that
  // (defensively) carries toolResult blocks is not a real turn boundary.
  return !Array.isArray(m.content) || !m.content.some((b) => (b as { type?: string }).type === "toolResult");
}

/**
 * Decide which thinking blocks are prunable.
 *
 * Turns are delimited by real user messages. The turn after the LAST user
 * message is the ACTIVE turn — never touched. The keepTurns completed turns
 * before it keep their thinking. Everything older is prunable.
 */
export function collectPrunableThinking(messages: CtxMessage[], keepTurns: number, currentModel?: string) {
  const userIdx: number[] = [];
  messages.forEach((m, i) => {
    if (isRealUserMessage(m)) userIdx.push(i);
  });

  // Need: active user + (keepTurns + 1) boundary users, and prunable range non-empty
  const needed = keepTurns + 2;
  if (userIdx.length < needed) return null;

  const keepStartIdx = userIdx[userIdx.length - 1 - keepTurns]; // start of oldest kept turn
  const candidates: {
    msgIdx: number;
    blocks: ThinkingBlock[];
    bytes: number;
  }[] = [];

  for (let i = 0; i < keepStartIdx; i++) {
    const m = messages[i];
    if (m.role !== "assistant" || !Array.isArray(m.content)) continue;
    const tblocks = m.content.filter((b): b is ThinkingBlock => (b as { type?: string }).type === "thinking");
    if (tblocks.length === 0) continue;
    const bytes = tblocks.reduce(
      (s, b) => s + Buffer.byteLength(b.thinking || (b.redacted ? b.thinkingSignature || "" : ""), "utf-8"),
      0,
    );
    if (bytes > 0) candidates.push({ msgIdx: i, blocks: tblocks, bytes });
  }

  // Model-switch rule: thinking blocks from a different model than the one
  // now answering are billed-but-ignored. Also prune model-mismatched
  // thinking inside the KEEP window (completed turns only — active turn is
  // sacred).
  const activeUserIdx = userIdx[userIdx.length - 1];
  const mismatched: typeof candidates = [];
  if (currentModel) {
    for (let i = keepStartIdx; i < activeUserIdx; i++) {
      const m = messages[i];
      if (m.role !== "assistant" || !Array.isArray(m.content)) continue;
      if (m.model && m.model === currentModel) continue;
      const tblocks = m.content.filter((b): b is ThinkingBlock => (b as { type?: string }).type === "thinking");
      if (tblocks.length === 0) continue;
      const bytes = tblocks.reduce((s, b) => s + Buffer.byteLength(b.thinking || b.thinkingSignature || "", "utf-8"), 0);
      if (bytes > 0) mismatched.push({ msgIdx: i, blocks: tblocks, bytes });
    }
  }

  return { candidates: candidates.concat(mismatched), keepStartIdx };
}

// ---------------------------------------------------------------------------
// Mechanism 2: thinking retirement
// ---------------------------------------------------------------------------

export interface JournalDeps {
  /**
   * Resolve (and lazily create) this session's journal path.
   *
   * A thunk rather than a string so each mechanism keeps its own creation
   * timing: offload opens on entry, pace opens only once it has something to
   * evict. Never resolve another session's journal.
   */
  journal: () => string;
  /** Per-session runtime: frontiers and tombstone dedupe never cross sessions. */
  session: SessionRuntime;
  state: RuntimeState;
  save: () => void;
  log: Log;
  notify?: Notify;
}

/**
 * OFFLOAD mode (local providers, e.g. oMLX).
 *
 * Deterministic transform applied to EVERY request: any assistant message
 * that still carries thinking blocks in the session copy gets those blocks
 * journaled and replaced by a fixed-position tombstone. Because pi only
 * serializes reasoning when thinking blocks exist, thinking never reaches
 * the provider. The transform is idempotent and deterministic, so wire bytes
 * for a given message never change between requests → append-only → the
 * provider's prefix cache is never invalidated by us.
 */
export function offloadThinking(messages: CtxMessage[], deps: JournalDeps): CtxMessage[] | null {
  const { session, state, save, log, notify } = deps;
  const journal = deps.journal();
  let blocks = 0;
  let bytes = 0;
  let dirty = false;

  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role !== "assistant" || !Array.isArray(m.content)) continue;
    const tblocks = m.content.filter((b): b is ThinkingBlock => (b as { type?: string }).type === "thinking");
    if (tblocks.length === 0) continue; // already offloaded (or never thought)

    const key = `${m.timestamp ?? i}:${i}`;
    if (!session.journaledKeys.has(key)) {
      const turnTs = new Date(m.timestamp ?? Date.now()).toISOString();
      let body = "";
      for (const b of tblocks) {
        body += b.redacted ? `[redacted thinking] ${b.thinkingSignature ?? ""}\n\n` : `${b.thinking}\n\n`;
      }
      if (body) {
        appendFileSync(journal, `## Turn ${key} @ ${turnTs} (model: ${m.model ?? "?"})\n\n${body}---\n\n`);
        bytes += Buffer.byteLength(body, "utf-8");
      }
      session.journaledKeys.add(key);
    }

    // Deterministic rebuild: keep non-thinking blocks in original order,
    // append a single stable tombstone at the tail.
    m.content = [
      ...(m.content as AnyBlock[]).filter((b) => (b as { type?: string }).type !== "thinking"),
      { type: "text", text: `\n[thinking archived → ${journal}]` },
    ];
    blocks += tblocks.length;
    dirty = true;
  }

  if (!dirty) return null;

  state.stats.thinkingPruneEvents++;
  state.stats.thinkingTurnsPruned += blocks;
  state.stats.thinkingBlocksPruned += blocks;
  state.stats.thinkingBytesPruned += bytes;
  save();
  log(`[${new Date().toISOString()}] thinking offload: journaled+stripped ${blocks} blocks (${formatSize(bytes)}) → ${journal}\n`);
  if (bytes > 0) notify?.(`🧠 ${formatSize(bytes)} thinking offloaded to journal (${blocks} blocks; wire stays append-only)`, "info");
  return messages;
}

/**
 * PACE mode (Anthropic, and validated local profiles that must round-trip
 * reasoning inside a tool turn).
 *
 * The baseline eviction set is re-applied on every request so the previously
 * cached prefix never changes; the frontier only advances in batches.
 */
export function pruneThinking(messages: CtxMessage[], deps: JournalDeps & { settings: Settings; modelId?: string }): CtxMessage[] | null {
  const { session, state, save, log, notify, settings, modelId } = deps;
  const found = collectPrunableThinking(messages, settings.thinking.keepTurns, modelId);
  if (!found || found.candidates.length === 0) return null;

  // Compaction (or tree navigation) can shrink the candidate set — clamp.
  session.wireEvictedCount = Math.min(session.wireEvictedCount, found.candidates.length);

  // Newly-eligible bytes since the last eviction event.
  const newBytes = found.candidates.slice(session.wireEvictedCount).reduce((s, c) => s + c.bytes, 0);
  const cross = newBytes >= settings.thinking.clearAtLeastBytes;

  // Always re-apply the baseline eviction set (the wire is rebuilt fresh from
  // the session each request; NOT pruning it would change the previously
  // cached prefix). Cross the frontier into bigger batches only when paced.
  const toPrune = cross ? found.candidates : found.candidates.slice(0, session.wireEvictedCount);
  if (toPrune.length === 0) return null;

  const journal = deps.journal();
  let blocksPruned = 0;
  let bytesNew = 0;

  for (const { msgIdx, blocks } of toPrune) {
    const m = messages[msgIdx];
    const turnTs = new Date(m.timestamp ?? Date.now()).toISOString();

    for (const b of blocks) {
      const key = `${m.timestamp ?? msgIdx}:${blocks.indexOf(b)}`;
      const body = b.redacted ? `[redacted thinking] ${b.thinkingSignature ?? ""}` : b.thinking;
      if (!session.journaledKeys.has(key) && body) {
        appendFileSync(journal, `## Turn @ ${turnTs}${modelId ? ` (model: ${m.model ?? "?"})` : ""}\n\n${body}\n\n---\n\n`);
        session.journaledKeys.add(key);
        bytesNew += Buffer.byteLength(body, "utf-8");
      }
    }

    // Strip thinking blocks; append tombstone as trailing text block.
    m.content = (m.content as AnyBlock[]).filter((b) => (b as { type?: string }).type !== "thinking");
    (m.content as AnyBlock[]).push({
      type: "text",
      text: `\n[thinking archived → ${journal}]`,
    });
    blocksPruned += blocks.length;
  }

  // Stats + notify only for genuinely NEW evictions (baseline re-application
  // every request must not inflate the ledger).
  if (cross) {
    session.wireEvictedCount = found.candidates.length;
    state.stats.thinkingPruneEvents++;
    state.stats.thinkingTurnsPruned += blocksPruned;
    state.stats.thinkingBlocksPruned += blocksPruned;
    state.stats.thinkingBytesPruned += bytesNew;
    save();
    log(`[${new Date().toISOString()}] thinking: pruned ${blocksPruned} blocks (${formatSize(bytesNew)}) from ${found.candidates.length} turns → ${journal}\n`);
    notify?.(`🧠 ${formatSize(bytesNew)} thinking pruned (${found.candidates.length} turns, kept last ${settings.thinking.keepTurns}) → journal (cache batch crossed)`, "info");
  }

  return messages;
}

// ---------------------------------------------------------------------------
// Mechanism 3: SOFT COMPACT — pressure-gated trimming of stale tool outputs
// ---------------------------------------------------------------------------

export interface SoftDeps {
  settings: Settings;
  state: RuntimeState;
  store: ArchiveStore;
  manifest: SessionManifest;
  sid: string;
  lineageId?: string;
  pressure: number | null;
  save: () => void;
  log: Log;
}

/**
 * Replace stale tool results with a deterministic archive pointer.
 *
 * Pressure gate: trims only when the reported context usage % >= atPercent,
 * so this stays out of the way until the context genuinely needs it, and runs
 * long before summary compaction has to.
 *
 * Cache behaviour: the first (full) appearance of a tool result is unavoidable
 * — the model has to read it once. Every later request re-applies the SAME
 * trimmed set (retired identities from the session manifest), so the wire
 * stays byte-stable between events; the frontier only advances when under
 * pressure AND new reclaimable bytes >= batchBytes. Net: one cache break per
 * trim event, not per turn.
 *
 * Invariants (so "nothing is lost" holds):
 *  - never trims a result carrying images (images are not journaled as text)
 *  - never trims error results (the failure signal stays visible)
 *  - never trims the newest tool result (the model's immediate footing)
 *  - never trims the last `keepToolResults` results, nor excluded tools,
 *    nor results smaller than `minBytes`
 */
export function softTrimToolResults(messages: CtxMessage[], deps: SoftDeps): CtxMessage[] | null {
  const { settings, state, store, sid, lineageId, pressure, save, log } = deps;
  let manifest = deps.manifest;
  const all: ToolCandidate[] = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]; if (m.role !== "toolResult") continue;
    const text = serializeContent(m.content);
    all.push({ index: i, id: m.toolCallId, name: m.toolName || "tool", text, bytes: Buffer.byteLength(text), isError: !!m.isError, hasMedia: Array.isArray(m.content) && m.content.some(b => (b as { type?: string }).type === "image") });
  }
  const retired = new Set(manifest.retiredSourceIdentities);
  const byIdentity = new Map(manifest.records.map(r => [r.sourceIdentity, r]));
  const selected = selectSoftCandidates(all, { ...settings.soft, excluded: settings.excludedTools }, pressure, retired, sid, lineageId);
  const chosen = [...selected.baseline, ...selected.fresh]; if (!chosen.length) return null;
  let changed = false, bytesNew = 0;
  for (const c of chosen) {
    const identity = sourceIdentity(sid, lineageId, c);
    try {
      let record = byIdentity.get(identity);
      // `store.put()` persists and returns the record, so the local index is
      // updated in place instead of re-reading the manifest from disk per
      // candidate (the old `store.load()` sat inside this loop).
      if (!record) { record = store.put({ sessionId: sid, lineageId, kind: "tool_result", sourceIdentity: identity, content: c.text, toolCallId: c.id, toolName: c.name, messageIndexHint: c.index }); byIdentity.set(identity, record); bytesNew += c.bytes; }
      messages[c.index].content = [{ type: "text", text: pointer(record, c.text) }]; changed = true;
    } catch (error) { log(`[archive] archive_write_failed: ${String(error)}\n`); }
  }
  if (selected.advance && bytesNew) { state.stats.softTrimEvents++; state.stats.softTrimResults += selected.fresh.length; state.stats.softTrimBytes += bytesNew; save(); }
  return changed ? messages : null;
}

/**
 * Immediate (pre-inspection) archival of one fresh tool result.
 *
 * Returns the pointer text, or null when the policy declines OR the archival
 * fails — a failed archive leaves the original output visible to the model
 * (fail open for model context, NFR-002).
 */
export function sandboxFreshResult(
  input: ImmediateInput & { toolCallId?: string },
  deps: { settings: Settings; store: ArchiveStore; sid: string; lineageId?: string; log: Log },
): string | null {
  const { settings, store, sid, lineageId, log } = deps;
  const immediate = settings.immediate;
  if (!shouldSandboxImmediate(immediate, input)) return null;
  const identity = `immediate:${sid}:${lineageId ?? "root"}:${input.toolCallId ?? "missing"}`;
  try {
    const record = store.put({ sessionId: sid, lineageId, kind: "immediate_tool_result", sourceIdentity: identity, content: input.text, toolCallId: input.toolCallId, toolName: input.toolName, isError: input.isError });
    return immediatePointer(record, input, immediate);
  } catch (error) {
    log(`[archive] archive_write_failed: ${String(error)}\n`);
    return null;
  }
}
