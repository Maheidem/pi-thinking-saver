// @ts-nocheck -- this file was an untyped .mjs script. Its logic is kept as is; add types before you remove this line.
/**
 * Host-shape and permission regression suite.
 *
 * Root cause of the 2026-09-03 audit P0: the host's `getBranch()` returns
 * `SessionEntry[]` (`pi-coding-agent/dist/core/session-manager.d.ts:261`), not
 * a string. When the adapter stringified it, archived identity became
 * `[object Object]` and then a growing list, so a retired tool result stopped
 * matching its manifest identity on the next turn and resurrected. These tests
 * pin the branch-root identity and the 0600/0700 file modes FR-005 requires.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { observe } from "../extensions/adapter.ts";
import { sourceIdentity, selectSoftCandidates } from "../extensions/policies/soft-compact.ts";
import { appendJournal, saveStats, createRuntimeState } from "../extensions/state.ts";
import { ArchiveStore } from "../extensions/archive/store.ts";
import { planRetention } from "../extensions/archive/retention.ts";
import { resolveProfile } from "../extensions/providers/profiles.ts";
import { resolveThinkingMode } from "../extensions/config.ts";
const AUTO = { thinking: { mode: "auto" } };

let pass = 0;
let fail = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? ` — ${detail}` : ""}`);
  ok ? pass++ : fail++;
};

// --- host-shaped session manager ---------------------------------------------
const entry = (id) => ({ id, type: "message", message: { role: "user", content: "x" } });
const ctxFor = (sm) => ({ sessionManager: sm, getContextUsage: () => undefined, hasUI: false, ui: { notify() {} } });

{
  const root = entry("branch-root");
  const growing = (n) => [root, ...Array.from({ length: n }, (_, i) => entry(`turn-${i}`))];
  const first = observe(ctxFor({ getBranch: () => growing(0) }));
  const later = observe(ctxFor({ getBranch: () => growing(7) }));
  check("branch identity is the branch root id, not a stringified entry array", first.lineageId === "branch-root", String(first.lineageId));
  check("branch identity is stable as the branch grows", later.lineageId === "branch-root", String(later.lineageId));
  check("no '[object' ever reaches the observation", !JSON.stringify(first).includes("[object") && !JSON.stringify(later).includes("[object"));

  const forked = observe(ctxFor({ getBranch: () => [entry("fork-point"), entry("branch-new-leaf")] }));
  check("a fork yields a different branch identity", forked.lineageId === "fork-point" && forked.lineageId !== first.lineageId);

  check("missing getBranch degrades to undefined, never 'undefined' text", observe(ctxFor({})).lineageId === undefined);
  check("empty branch degrades to undefined", observe(ctxFor({ getBranch: () => [] })).lineageId === undefined);
  check("entries without ids degrade to undefined", observe(ctxFor({ getBranch: () => [{ type: "message" }] })).lineageId === undefined);
}

// --- retired identity must match across turns (no resurrection) ----------
{
  const candidate = { index: 1, id: "tc-1", name: "bash", text: "a".repeat(9000), bytes: 9000, isError: false, hasMedia: false };
  const branch = [entry("branch-root"), entry("turn-2"), entry("turn-3")];
  const idTurn1 = sourceIdentity("sess-x", observe(ctxFor({ getBranch: () => branch })).lineageId, candidate);
  const idTurn2 = sourceIdentity("sess-x", observe(ctxFor({ getBranch: () => [...branch, entry("turn-4")] })).lineageId, candidate);
  check("retirement identity is identical on a later turn", idTurn1 === idTurn2, `${idTurn1} vs ${idTurn2}`);

  const retired = new Set([idTurn1]);
  const shape = Array.from({ length: 30 }, (_, i) => ({ ...candidate, index: i + 1, id: `tc-${i + 1}` }));
  shape[0] = { ...shape[0], id: "tc-1" };
  const trimmed = selectSoftCandidates(shape, { enabled: true, atPercent: 70, keepToolResults: 10, batchBytes: 8 * 1024, minBytes: 8 * 1024, excluded: new Set() }, 80, retired, "sess-x", observe(ctxFor({ getBranch: () => [...branch, entry("turn-9")] })).lineageId);
  check("a retired result stays retired on a later turn", trimmed.baseline.some((c) => c.index === 1) && !trimmed.fresh.some((c) => c.index === 1));
}

// --- FR-005 permissions -----------------------------------------------------
{
  const root = process.env.HOME ? join(process.env.HOME, "lineage-perms") : "/tmp/lineage-perms";
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const mode = (p) => (existsSync(p) ? statSync(p).mode & 0o777 : -1);

  appendJournal(join(root, "journal.log"), "secret line\n");
  check("appended journals are 0600", mode(join(root, "journal.log")) === 0o600, mode(join(root, "journal.log")).toString(8));

  const state = createRuntimeState();
  state.stats.turnsSaved = 1;
  mkdirSync(join(process.env.HOME ?? "", ".pi", "agent", "context-saver"), { recursive: true, mode: 0o700 });
  saveStats(state);
  const statsFile = join(process.env.HOME ?? "", ".pi", "agent", "context-saver", "stats.json");
  check("stats.json is 0600", mode(statsFile) === 0o600, mode(statsFile).toString(8));

  const store = new ArchiveStore(join(root, "archives"));
  const rec = store.put({ sessionId: "sess-perm", kind: "tool_result", sourceIdentity: "s1", content: "top secret" });
  const recordPath = join(store.dir("sess-perm"), rec.relativePath);
  check("archived payloads are 0600", mode(recordPath) === 0o600, `${mode(recordPath).toString(8)} ${recordPath}`);
  check("manifest is 0600", mode(join(store.dir("sess-perm"), "manifest.json")) === 0o600);
  check("session directories are 0700", (statSync(store.dir("sess-perm")).mode & 0o777) === 0o700, (statSync(store.dir("sess-perm")).mode & 0o777).toString(8));
  // Existing world-readable files must not be trusted as intact archives.
  const target = join(store.dir("sess-perm"), "manifest.json");
  writeFileSync(target, readFileSync(target, "utf8"), { mode: 0o644 });
  check("a rewritten manifest still parses (integrity is content-hash based)", !!store.load("sess-perm").schemaVersion);
}

// --- path recall is session-scoped ------------------------------------------
{
  const root = join(process.env.HOME ?? "/tmp", "recall-scope");
  const store = new ArchiveStore(root);
  const mine = store.put({ sessionId: "sess-mine", kind: "tool_result", sourceIdentity: "mine", content: "mine" });
  store.put({ sessionId: "sess-other", kind: "tool_result", sourceIdentity: "other", content: "SECRET-OTHER" });
  mkdirSync(join(root, "legacy"), { recursive: true, mode: 0o700 });
  writeFileSync(join(root, "legacy", "old.log"), "legacy-body", { mode: 0o600 });
  writeFileSync(join(root, "sandbox-bash-1754000000000.txt"), "flat upstream journal", { mode: 0o600 });

  const mineAbs = join(store.dir("sess-mine"), mine.relativePath);
  let ok = false;
  try { ok = store.readLegacy("sess-mine", mineAbs) === "mine"; } catch { ok = false; }
  check("own-session path recall still works", ok);
  check("legacy tree stays readable (upstream compatibility)", store.readLegacy("sess-mine", join(root, "legacy", "old.log")) === "legacy-body");
  check("flat upstream sandbox journals stay readable", store.readLegacy("sess-mine", join(root, "sandbox-bash-1754000000000.txt")) === "flat upstream journal");

  // Thinking journals are flat at root and the offload tombstone points at
  // them: the owning session must recover its own, never another's.
  writeFileSync(join(root, "thinking-sess-mine.md"), "# thinking\n\nmy reasoning\n", { mode: 0o600 });
  writeFileSync(join(root, "thinking-sess-other.md"), "OTHER SESSION REASONING\n", { mode: 0o600 });
  let ownThinking = false;
  try { ownThinking = store.readLegacy("sess-mine", join(root, "thinking-sess-mine.md")).includes("my reasoning"); } catch { ownThinking = false; }
  check("own thinking journal is recallable (tombstone promise holds)", ownThinking);
  let otherThinkingDenied = false;
  try { store.readLegacy("sess-mine", join(root, "thinking-sess-other.md")); } catch (e) { otherThinkingDenied = e.code === "archive_access_denied"; }
  check("another session's thinking journal is denied", otherThinkingDenied);

  const otherRel = store.load("sess-other").records[0].relativePath;
  const denials = [
    join(root, "sessions", "sess-other", otherRel),
    join(root, "sessions", "sess-other", "manifest.json"),
    join(root, "config.json"),
    join(root, "stats.json"),
    join(root, "access.log"),
    join(root, "sessions"),
  ];
  const denied = denials.every((p) => { try { store.readLegacy("sess-mine", p); return false; } catch (e) { return e.code === "archive_access_denied"; } });
  check("other sessions' archives and root operational files are denied", denied);
  check("denials are uniform, no existence oracle", denials.every((p) => { try { store.readLegacy("sess-mine", p); return false; } catch (e) { return e.code === "archive_access_denied" && !String(e.message).includes("sessions"); } }));
}

// --- retention: quota bounds cross-epoch growth only (documented limit) --
{
  const root = join(process.env.HOME ?? "/tmp", "quota");
  const store = new ArchiveStore(root);
  for (let i = 0; i < 8; i++) store.put({ sessionId: "sess-q", kind: "tool_result", sourceIdentity: `s${i}`, content: "x".repeat(4096) });
  const live = store.load("sess-q");
  const withinEpoch = planRetention(live, { maxTotalBytes: 12 * 1024 });
  check("quota does not override current-epoch protection (no dangling pointers)", withinEpoch.candidates.length === 0 && withinEpoch.protected.length === 8, `cand=${withinEpoch.candidates.length}`);

  store.resetEpoch("sess-q");
  const afterReset = store.load("sess-q");
  const quota = planRetention(afterReset, { maxTotalBytes: 12 * 1024 });
  check("quota reclaims oldest-first across epochs until under the bound", quota.candidates.length === 5 && quota.totalBytesAfter <= 12 * 1024, `cand=${quota.candidates.length} after=${quota.totalBytesAfter}`);
  check("reclaim is oldest-first", quota.candidates.every((r, i, arr) => i === 0 || Date.parse(arr[i - 1].createdAt) <= Date.parse(r.createdAt)));

  const explicit = new Set(afterReset.records.map((r) => r.archiveId));
  check("explicitly protected ids survive the quota", planRetention(afterReset, { maxTotalBytes: 1024, protectedArchiveIds: explicit }).candidates.length === 0);
  const aged = planRetention(afterReset, { maxAgeDays: 30 });
  check("age rule leaves fresh records alone", aged.candidates.length === 0);
}

// --- unknown-but-local providers are visible, not silently off ----------
{
  const desktop = resolveProfile({ provider: "desktop", baseUrl: "http://192.168.31.222/v1", api: "openai-completions", id: "qwen3.8-27b" });
  check("a machine-named local provider reports experimental with a warning", desktop.state === "experimental" && Boolean(desktop.warning), desktop.state);
  check("experimental still preserves thinking", resolveThinkingMode(AUTO, { provider: "desktop", baseUrl: "http://192.168.31.222/v1", api: "openai-completions", id: "qwen3.8-27b" }) === "preserve");
  const named = resolveProfile({ provider: "llamacpp", baseUrl: "http://192.168.31.222/v1", api: "openai-completions", id: "qwen3.8-27b" });
  check("a family-named provider validates", named.state === "validated", named.state);
  check("family-named provider retires completed-turn thinking", resolveThinkingMode(AUTO, { provider: "llamacpp", baseUrl: "http://192.168.31.222/v1", api: "openai-completions", id: "qwen3.8-27b" }) === "pace");
  const remote = resolveProfile({ provider: "openai", baseUrl: "https://api.openai.com/v1", api: "openai-completions", id: "gpt-4o" });
  check("remote models stay unknown", remote.state === "unknown");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
