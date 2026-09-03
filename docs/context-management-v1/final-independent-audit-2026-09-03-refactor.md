# Independent pre-release audit — `@maheidem/pi-thinking-saver` 0.1.1 (post-refactor)

Auditor: independent delegated session `del_20260903T145410Z_1af764dd`. Date 2026-09-03.
Method: read-only source/config/doc analysis plus local deterministic suites and pure-Node
probes. **No provider endpoint was contacted** (no `curl`, no `pi -p`, no `pi --mode rpc`,
no new matrices). The in-flight live long-session run in
`validation-results/2026-09-03-0.1.1-live-r5/` was observed read-only, not restarted.

## VERDICT: NOT READY

Two P0 defects. One defeats the product's core monotonic-wire guarantee on the real host
path (and silently duplicates the canonical transcript into the session manifest); the other
is that release gate R-5 is marked Verified on evidence that is arithmetically incapable of
showing what it claims, while the only real extension-path long-session rows currently on
disk show the opposite direction. Six of the load-bearing "Verified" rows also assert
behaviour the code does not implement.

---

## P0 findings

### P0-1 — `lineageId` is `SessionEntry[]`, not a string: baseline identity is unstable every turn, retired content resurrects, and the manifest embeds the whole transcript

`extensions/adapter.ts:28`
: `const lineageId = (ctx.sessionManager as unknown as { getBranch?: () => string }).getBranch?.();`

The cast silences the host's real signature:
`pi-coding-agent/dist/core/session-manager.d.ts:261` → `getBranch(fromId?: string): SessionEntry[]`
(reached through `ctx.sessionManager: ReadonlySessionManager`, `dist/core/extensions/types.d.ts:219`,
which `Pick`s `"getBranch"`). `SessionMessageEntry` carries the full `message`
(`session-manager.d.ts:23-26`, union at `:105`).

Measured consequences (compiled tree, pure-Node probes):

1. **Identity is not stable across turns.** `sourceIdentity()` template-stringifies the array
   (`extensions/policies/soft-compact.ts:3`), producing
   `tool:sid:[object Object]:tc-1:<sha>`, which grows one `[object Object]` per appended
   branch entry. Two branches of equal length collide (branch isolation is lost), and the same
   result gets a **different identity on every turn** (`stable across turns? false`).
2. **The monotonic baseline silently fails.** `retired.has(id_turn2)` → `false` (probe), so a
   previously retired result falls into `fresh`. Below the batch/pressure gate `fresh` is
   dropped and the candidate is emitted **full and untrimmed** — silent resurrection of
   previously-cached-away content and a prefix break (violates invariant 3, FR-013, FR-014).
   Above the gate, `store.put()` misses `prior` and writes a **duplicate archive with a new
   archiveId** for identical bytes, so the pointer text changes every turn
   (`extensions/transforms.ts:361-366`) — the exact churn the "few-break" design exists to avoid.
3. **The manifest embeds the canonical transcript.** `store.ts:73` persists
   `lineageId: input.lineageId`; with a 30-entry branch and 5 records the manifest is
   **59,419 bytes** and literally contains the message text (`conversation text e29` → `true`).
   It grows O(records × branch entries), is rewritten whole on every `put()`
   (`store.ts:74`), and is copied into `/ctx export` (`reports.ts` `exportPayload` → `manifest`).

Why no test caught it: `tests/extension.test.mjs:39` supplies a fake `sessionManager` with
only `getSessionId`; `tests/engagement-envelope.test.mjs` and `tests/application.test.mjs`
pass `lineageId: undefined` or a string. No test ever supplies a host-shaped `getBranch()`.

Fix: take a scalar. `const lineageId = ctx.sessionManager.getLeafId?.() ?? undefined`
(documented in `docs/extensions.md:1010`, returns `string | null`), or
`sha256(getBranch().map(e => e.id).join(","))` if a path fingerprint is wanted. Then
(a) delete the `as unknown as { getBranch?: () => string }` cast, (b) type
`ArchiveRecord.lineageId` as `string` and assert at the boundary that no non-primitive reaches
`Observation`, (c) add a test that feeds a real `SessionEntry[]`-shaped branch through
`adapter.observe` → `softTrimToolResults` and asserts the identity is unchanged across three
synthetic turns and that `manifest.json` contains no message text.

### P0-2 — R-5 "Verified" rests on a harness that cannot measure R-5

Artifact checked: `validation-results/2026-09-03-0.1.1-desktop-llama-r5-v4-context/`
(`authoritative-summary.md`, `raw/perf.jsonl`, `run.mjs`, `environment.json`).

Recomputed from the raw rows (120 rows, concurrency 1):

| arm | n | prompt tokens p50 (min–max) | TTFT p50 | quality |
|---|---:|---|---:|---|
| PERF-A | 60 | 126,879 (126,735–126,987) | 82,908 ms | 60/60 |
| PERF-E | 60 | **169** (165–174) | 3,866 ms | 60/60 |

The 95.34 % TTFT and 99.87 % token "reductions" are a **fixture difference, not a mechanism
difference**. `run.mjs:11` builds the compacted arm as
`pointer(body, expected)` whose `Preserved-Content-Tail:` is the *expected answer*, and
`run.mjs:12` appends `TARGET=${expected}` inline in both arms. So PERF-E never carries the
retired evidence and never recalls it: it asks the same question with the answer already in
the prompt, and `quality_pass` is `response.includes(expected)` (`run.mjs:23`). A 169-token
prompt is 0.08 % of the 204,800-token window, i.e. PERF-E is not "the same long-context
workload with the mechanism on" as R-5 requires, and it does not exercise
`ArchiveStore`/`ctx_read_sandbox` at all.

The honest counter-evidence is already in the repo and points the other way:

- `validation-results/2026-09-03-0.1.1-live-r5/test-summary.md` + `live-raw.jsonl`
  (SHA-256 `abddec42…f32af`, verified to match the quoted numbers): on the real extension
  path at 21 % of window, forcing engagement cost **3.54×** more newly-processed tokens
  (42,923 → 151,804) and took recall-turn TTFT 527 ms → 27,801 ms.
- `validation-results/2026-09-03-0.1.1-live-r5/live-long-raw.jsonl` (in-flight, 4 rows,
  runner pid 70266 started 11:52; rows timestamped 14:58–15:15): peak context 144,410
  (70.5 % of window) — i.e. the correct regime — with PERF-E **above** PERF-A in
  newly-processed tokens in both pairs (143,906 vs 143,775; 144,536 vs 144,405),
  `recall_events: 0`, and `quality_pass: false` in all four rows. Not adjudicated by anyone
  yet; it is currently the only >70 %-pressure extension-path data and it does not support
  R-5.

Fix: demote R-5 to Open/In progress in `TRACEABILITY.md`; correct
`authoritative-summary.md`/`final-release-audit.md` to state the A/E arms are not
context-equivalent; gate release on the already-written
`validation-results/2026-09-03-0.1.1-live-r5/run-live-long.mjs` protocol with identical tasks
per arm, ≥10 repetitions, recall permitted, and a working quality grader.

---

## P1 findings

**P1-1 — `ctx_read_sandbox` is root-scoped, not session-scoped; it reads config, stats, the
audit log, and other sessions' archives.**
`extensions/application.ts:289` → `store.readLegacy(params.path ?? "")`;
`extensions/archive/store.ts:110` anchors containment at `this.root` (the whole
`~/.pi/agent/context-saver`), and `store.ts:93` only rejects paths that escape that root. The
tool is registered with no session requirement (`adapter.ts:86-100`; `_toolCallId` and
`ctx`-derived `sessionId` are never used to scope a path). Measured with the compiled tree in
an isolated `HOME`: `path:"config.json"` → 636 B returned; `path:"stats.json"` → 256 B;
`path:"access.log"` → the audit log contents (which include absolute host paths);
`path:"sessions/<safeKey(sessionBBB)>/tools/<id>.txt"` from session `sessionAAA` → the other
session's archived bytes, `details.integrity:"legacy-unverified"`. The 12-hex safeKey
(`store.ts:13`) is a ~48-bit rate-limit, not a control. No ENOENT oracle exists (all
realpath failures collapse to `archive_access_denied`, `store.ts:84-90`) — that part is
correct, and the pre-refactor cwd-anchored escape described in
`validation-results/2026-09-03-0.1.1-refactor-regression/test-summary.md` is genuinely fixed.
Fix: anchor `readLegacy` at `this.dir(sessionId)`; for the root level, allowlist only
`^(sandbox-[^\s/]*\.txt|thinking-<sid>\.md|tools-<sid>\.md)$` for the *current* session and
deny `config.json|stats.json|access.log|sessions/**|manifest.json` explicitly; add the four
rejectals to `tests/application.test.mjs`.

**P1-2 — Thinking retirement never reaches `ArchiveStore`: no record, no SHA-256, no archive
ID, no manifest, and its journal headings cannot be re-seeded after restart.**
`store.put()` is called only with `kind:"tool_result"` (`transforms.ts:365`) and
`kind:"immediate_tool_result"` (`transforms.ts:389`). Nothing writes `kind:"thinking"`, so
the `thinking/` directory in SPEC §6.1 is never created and every thinking claim resting on
FR-002/FR-003/FR-008/FR-025 (record, hash, archive-id pointer, manifest frontier) is
unimplemented: thinking recall is an unverified legacy path read of a Markdown journal whose
tombstone carries an absolute path (`transforms.ts:225`, `:290`). Worse, pace mode writes
headings `## Turn @ <ts>` (`transforms.ts:280`) while the re-seed regex is
`/^## Turn (\S+) @/` (`application.ts:129`, applied via `state.ts:openSessionJournal`) —
the two do not match, so after a restart `journaledKeys` is empty and the same thinking blocks
are appended to the journal again. FR-025 explicitly forbids heading-regex reconstruction.
Fix: journal thinking through `store.put({kind:"thinking"})` and emit an archive-ID pointer;
keep the Markdown journal as a view only; if the Markdown route is kept, write
`## Turn <key> @ …` in pace mode so re-seeding works, and assert re-seed round-trip in a test.

**P1-3 — The session manifest lock can wedge permanently; every later archive write stalls
15 s and then fails.**
`extensions/archive/store.ts:31-45`: the lock is created by `mkdirSync(lock)`, and the owner
pid is written *afterwards* (`:39`). If the process dies between the two, `owner` never
exists; the reclaim path `readFileSync(join(lock,"owner"))` (`:40`) throws ENOENT into a
 swallowing `catch {}`, so the lock is never reclaimed. Measured: `STALLED then: Timed out
waiting for session manifest lock after ms 15008`, `lock still present: true`. Effect: soft
compact and epoch reset permanently unavailable for that session, 15 s of blocked event loop
per attempt (`Atomics.wait`, `:41`), 20 candidates ⇒ ~5 min per request.
Fix: make the lock creation atomic with ownership (`writeFileSync(lock+owner, pid, {flag:"wx"})`
inside the `mkdirSync` failure path, or write `owner` via `openSync(...,"wx")` and treat a
missing/unparseable `owner` as reclaimable after a short grace period); cap the per-request
wait to ~1 s and fail open with a logged `manifest_lock_timeout`.

**P1-4 — Retention cannot enforce the shipped 30-day / 2 GiB quota; disk growth is unbounded
for a live session, and the quota is per-session-manifest, not global.**
`extensions/archive/retention.ts:12` protects every record whose `retirementEpoch ===
manifest.retirementEpoch` and whose identity is in `retiredSourceIdentities` — which is every
record ever archived in the current epoch, because `put()` appends to both unconditionally
(`store.ts:73-74`) and the epoch only moves on explicit reset (`store.ts:111`). Measured with
1,200 records: `planRetention → candidates 0, protected 1200`; with mixed epochs,
`age 30d → candidates 19 (all epoch-1 only? true)`; `quota 1 KiB → candidates 50 of 100`,
i.e. only cross-epoch records can ever be deleted. Additional gaps vs FR-006: quota is
evaluated per session manifest (N sessions ⇒ N × 2 GiB), no startup cleanup
(`application.ts boot()` does none), and `cleanupSandboxFiles()` is called with the hard-coded
30-day default instead of `settings.retention.maxAgeDays` (`application.ts:313`,
`state.ts:195`). No dangling-pointer risk was found: pointers are regenerated only from
identities present in the manifest, so invariant 11 holds, and `applyRetention` commits the
index before deleting files (`retention.ts:38-41`) in the correct order.
Fix: add an inactive-pointer concept separate from epoch protection (protect by *referenced in
the current wire*, bounded by a configurable `protectRecentDays`), make the quota a
cross-session sweep over `sessions/**`, pass `settings.retention.maxAgeDays` at both call
sites, and run a rate-limited cleanup in `boot()`.

**P1-5 — Headless `/ctx reset` destroys the ledger with no confirmation token.**
`extensions/commands.ts:316-319`. FR-030: "Headless forms MUST require an explicit
confirmation flag." The TUI path is correctly two-step (`lib/ctx-panel.ts:130-135`), and
`rollback`/`epoch-reset`/`cleanup apply` all require `confirm` (`commands.ts:305-313`,
`:321-328`) — `reset` is the one that does not. Note the internal contradiction in
`TRACEABILITY.md`: FR-030 is **Verified** while its originating finding F-015 ("Stats reset
has no confirmation") is still **Open**.
Fix: `if (rest !== "confirm") return [msg("Reset requires: /ctx reset confirm", "warning")]`;
add the refusal and acceptance assertions to `tests/application.test.mjs`; update
`argumentCompletions` (`commands.ts:348`) and README/`CTX_HELP`.

**P1-6 — FR-015's configurable tool policy table does not exist.**
No `strategy`, no per-tool `thresholdBytes`/`keepNewest`/`preserveError`, no pattern matching,
and no `policies/tool-policy.ts`. The only controls are `excludedTools` (a lowercased
exact-name `Set`, `config.ts:88`, `soft-compact.ts:9`) and two global immediate thresholds.
`grep -rn "strategy" extensions/` → zero matches. Yet FR-015 is **Verified** ("Exact/pattern
normalized tool policy"). F-012 remains honestly Open, so the matrix contradicts itself.
Fix: either implement the table (recommended: `{tool|pattern, strategy, thresholdBytes,
keepNewest?, preserveError}` in config, consumed by `selectSoftCandidates`), or mark FR-015
In progress and record the reduced contract in SPEC.

**P1-7 — Unknown-profile fallback is silent, and the validated llama.cpp profile is unreachable
under the naming the evidence itself uses; 4 of the 10 mandated error codes are unimplemented.**
`extensions/config.ts:223-228` returns `"preserve"` with no warning and no
`profile_unknown` code; SPEC §10 requires `profile_unknown` → "Preserve thinking; **warn
once**". `grep` counts: `profile_unknown` 0, `profile_incompatible` 0, `epoch_reset_required`
0, `quota_exceeded` 0 hits across `extensions/`. Additionally `resolveProfile`
(`providers/profiles.ts:22-27`) derives the server family from literal substrings of
`provider + baseUrl`; measured: `omlx/qwen3.8-27b → validated (pace)` but
`desktop/qwen3.8-27b → unknown (preserve)` and `openai-compatible/qwen3-32b → unknown`.
`validation-results/2026-09-03-0.1.1-desktop-llama-r5-v4-context/environment.json` records
`base_url: http://192.168.31.222` (llama-swap) and the repo's own fixture names that host
`provider: "desktop"` (`tests/application.test.mjs:25`) — under that naming the
`llamacpp-qwen-jinja-v1` profile never validates, so completed-turn thinking retirement stays
off on the very endpoint cited as its validation evidence, with no user-visible signal.
Fix: match on `baseUrl` host/port + `/health`/`/version`-style fingerprint only where network
is permitted (or read the model registry's provider id), keep an explicit operator override,
and emit a once-per-session `notify` + a `doctor` line when the resolved mode is `preserve`
because of `profile_unknown`.

**P1-8 — `stats.json` and `access.log` are created 0644 and `stats.json` non-atomically,
contraditing FR-004/FR-005/NFR-006 (all marked Verified).**
`extensions/state.ts:128` (`writeFileSync(STATS_FILE, …)`, no mode),
`extensions/config.ts:99` (`appendFileSync(LOG_FILE, …)`, no mode),
`extensions/config.ts:93-95` (`ensureConfigDir()` mkdir without `mode: 0o700`). Measured
after boot in an isolated `HOME`: `644 access.log`, `644 stats.json`, `600 config.json`,
`700 sessions`. Impact is limited by the 0700 parent (created by the `ArchiveStore`
constructor, `store.ts:50`), but FR-005 requires 0600 files and FR-004 explicitly lists
"configuration, statistics, and manifests". `rollbackConfig` also publishes with a direct
`writeFileSync` rather than write-and-rename (`config.ts:204-209`).
Fix: `{ mode: 0o600 }` on both writes, `mode: 0o700` on `ensureConfigDir`, `atomicJson` for
stats, plus a startup pass that tightens pre-existing broader modes and logs a warning
(also required by FR-005 and currently absent).

**P1-9 — NFR-003's 0.231 ms p95 is a substituted measurement of the cheapest possible path.**
`tests/transform-benchmark.mjs:10-13` passes `pressure = 0` and an **empty** `retired` set,
so `selectSoftCandidates`'s `[...retired].some(...)` inner scan (`soft-compact.ts:9`) never
runs and neither `softTrimToolResults` nor any I/O is measured. Measured on this machine with
the same module: empty retired set p95 0.44 ms; 300 retired identities 1.79 ms; 1,200 retired
identities **6.0 ms** — before the rest of the transform, which calls `store.load()` (full
`readFileSync` + `JSON.parse` of the entire manifest) **inside the per-candidate loop**
(`transforms.ts:365`) and `serializeContent()` over every `toolResult` (`transforms.ts:352`).
`planRetention` is also O(records × retired) via `includes()` (`retention.ts:12`): 5.5 ms at
1,200 records.
Fix: benchmark `transformOutgoingContext` end-to-end with a populated retired set and a real
manifest on disk; hoist `store.load()` out of the loop; replace the prefix scan with a
`Set` of exact identities plus a separate structure if prefix matching is genuinely needed
(see P2-8).

---

## P2 findings

**P2-1 — Startup banner and module comments assert a behaviour `auto` does not perform.**
`extensions/adapter.ts:105` announces `thinking offload + soft compact ≥70%` on every
session start even though `resolveThinkingMode` (`config.ts:223-228`) yields `pace` for
validated profiles and `preserve` otherwise, and prints the soft trigger even when
`settings.soft.enabled` is false. `config.ts:44-52` still documents "`offload` (auto on
local/OpenAI-compat providers like oMLX)" — that is the pre-profile contract; SPEC DEC-005 and
FR-023 superseded it. FR-032/F-019 (honest status language) are affected.
Fix: derive the banner from `currentThinkingMode()` + `soft.enabled`, e.g.
`thinking pace (validated profile) | thinking preserved (no validated profile) · soft compact on @ ≥70%`.

**P2-2 — Sandbox metrics are permanently zero in `/ctx stats` and in the panel.**
`state.ts:146` initialises `sandboxed/totalBytesBefore/totalBytesAfter`; nothing ever
increments them, and `totalSavings` (`state.ts:24`) is never written. `reports.ts:45` prints
`N calls, 0 sandboxed, saved 0B`; `reports.ts:292` prints `sandbox: 0 results · 0B`; and
`reports.ts:43` skips a tool entirely when `calls === 0`, so a sandboxed tool still renders
`sandboxed 0`. Fix: increment `sandboxed`, `totalBytesBefore/After` in
`application.archiveFreshToolResult` on the success path (`application.ts:200-209`), or delete
the fields and stop reporting them.

**P2-3 — FR-034's event ledger and FR-036's recall ledger do not exist.**
`softTrimToolResults` records only aggregate counters plus a free-text log line
(`transforms.ts:368-370`); there is no per-event record with session/epoch/policy/source
identities/pressure source/duration/integrity state, and `application.recall()`
(`application.ts:285-303`) never touches `state.stats`, so "pointer emitted / recall requested
/ exact recall / integrity failure / missing-expired / bytes reintroduced" are not counted
anywhere. Both rows are **Verified**, citing provider-harness raw JSONL — i.e. harness
evidence substituted for a product requirement. Fix: add a bounded append-only ledger
(`events-<sid>.jsonl`, capped, metadata-only) written from the transform and recall paths, or
relabel both rows In progress.

**P2-4 — The architecture suite does not prove the quarantine it claims.**
`tests/module-boundaries.test.mjs:44-60` checks host imports against a **hand-written list of
14 files** that omits `extensions/lib/ctx-panel.ts`, which imports *runtime* host values
(`lib/ctx-panel.ts:2`: `Input, Key, matchesKey, truncateToWidth, visibleWidth` from
`@earendil-works/pi-tui`). Adding any new module that imports the host silently passes.
Matching is a `from "…"` regex (misses `import()`/`require()`), and the "no process-global
ledger, frontier, or journal globals" check (`:112`) is a three-pattern grep that a module-scope
`const cache = new Map()` would not trip. Its genuinely useful parts are real: the 13-line
root cap, the one-way import direction, and the line caps all hold today.
Fix: enumerate with `readdirSync`/`cpSync` walk of `src/` instead of a literal list; assert
"no runtime `@earendil-works/*` import outside `adapter.ts`" (type-only allowed elsewhere, as
`ctx-panel.ts:1` already does); assert no top-level mutable collections in host-free modules;
add a runtime test that two `createContextManagement()` instances share no state.

**P2-5 — Post-refactor "Verified" rows cite pre-refactor artifacts and stale package facts.**
`validation-results/2026-09-03-0.1.1-requirement-closure/final-p0-p1-audit.md` (file dated
2026-09-02 23:25 on disk) reports "12 intended files including LICENSE"; the refactor summary
dated 2026-09-03 10:34 reports 19, and `npm pack --dry-run --ignore-scripts` re-run for this
audit reports **19 files, 38.2 kB packed / 136.3 kB unpacked, LICENSE included, no
docs/tests/node_modules paths**. Roughly 35 requirement rows in `TRACEABILITY.md` §4 cite
`2026-09-02-*` artifacts yet are presented as current post-refactor status.
Fix: for each row, either re-run the mapped suite on the refactored tree and link the new
artifact, or demote to In progress with the reason.

**P2-6 — README self-contradiction on quota and a permissions claim that is not true.**
README "Defaults" says `Retention | 30 days / 2 GiB total quota`; README "Storage and recall"
says `Retention defaults to 30 days / 1 GiB`; `config.ts:89` ships `2 * 1024 * 1024 * 1024`.
The same paragraph asserts "owner-only creation permissions" (see P1-8) and describes
`ctx_read_sandbox` as safe without disclosing that it reads any file under the root,
including `config.json`, `stats.json`, `access.log`, and other sessions' archives (P1-1) —
NFR-006 disclosure is therefore incomplete.

**P2-7 — Thinking tombstones carry the absolute host path into the wire.**
`transforms.ts:225`, `transforms.ts:290` emit `[thinking archived → /Users/<user>/.pi/agent/…
/thinking-<sid>.md]`. FR-008 forbids unstable absolute paths "when an archive ID can be used"
— none can today because thinking never produces a record (P1-2). Host layout disclosure to the
provider, and any future `HOME` change breaks every old tombstone.

**P2-8 — Journal appends are unguarded in the hot transform; a write failure duplicates
journal content.**
`transforms.ts:215` and `transforms.ts:280` (`appendFileSync`, no try/catch) run inside
`application.transformOutgoingContext` (`application.ts:172-197`), which also has no guard.
Pi catches the throw at `dist/core/extensions/runner.js:805-810`, so the turn survives with the
original content (fail-open holds), but the user sees a repeating extension error and
`journaledKeys.add(key)` is skipped after a partial append (`transforms.ts:218`, `:282`), so
the same reasoning is journaled again on the next request. Fix: wrap per-message journaling in
try/catch, only mark the key journaled after a successful append, and on failure leave that
message untouched and log `archive_write_failed` once per session.

**P2-9 — An empty thinking block produces a pointer to content that was never archived.**
`transforms.ts:213-225`: `if (body) { append… }` then unconditionally replaces the message
content with `[thinking archived → …]`. A `thinking: ""` block is retired with a tombstone and
nothing behind it (invariant 2, FR-019). Fix: skip mutation when `body` is empty.

**P2-10 — Assorted:** `saveConfig` hard-codes `headLines: 8, tailLines: 12, preserveErrors:
true` on write (`config.ts:187`) and `loadConfig` never reads them, so hand-edits to those
keys are silently discarded (FR-029 intent preservation); `resetEpoch` (`store.ts:111`) clears
`retiredSourceIdentities` but leaves the per-session thinking frontier
(`state.ts:wireEvictedCount`) and `trimmedToolResults` intact, so an epoch reset half-applies;
`ArchiveRecord.mediaTypes` is hard-coded `[]` (`store.ts:73`) while the immediate path does not
check for media at all (`policies/immediate-sandbox.ts:10`, no `hasMedia` guard) so an
image-bearing result > threshold is retired to base64 text when the toggle is on (AC-003.3);
`boundedRecall` returns silently empty text with `capped:false` for an offset past EOF
(`recall.ts:27-45`); `previewLines` is dead code (`transforms.ts:89`); `doctorReport`
(`reports.ts:65-92`) implements none of FR-009's required checks for permissions,
atomic-write capability, active provider profile / unsupported-profile conditions, last
persistence error, or stale/missing pointer targets (the ✅/❌ honesty fix for F-016 *is*
correct, `reports.ts:67`).

---

## Per-gate independent adjudication

| Gate | Adjudication | Artifact actually checked | Basis |
|---|---|---|---|
| **R-1** Security and storage | **CONDITIONAL PASS — not Verified** | `validation-results/2026-09-03-0.1.1-refactor-regression/test-summary.md` + live probes of `extensions/archive/store.ts` | Root-anchored containment, symlink in/out denial, four rejectals, collision ids (`store.ts:66`, `wx`), archive-before-pointer and index-before-delete ordering all confirmed in code and by probe. Blockers: P1-1 (root-scoped recall reads config/stats/log and other sessions), P1-3 (permanent lock wedge, measured 15 s + unreclaimed), P1-8 (0644 stats/log). |
| **R-2** Wire correctness | **FAIL** | `extensions/adapter.ts:28`, `extensions/policies/soft-compact.ts:3`, `extensions/transforms.ts:348-372`; recompiled tree probe | Determinism holds inside a turn, but identity is unstable across turns (P0-1): retired items resurrect below the batch gate and duplicate above it. Post-serializer capture (`2026-09-02-0.1.1-post-serializer/`) is a valid shape check and predates the refactor; it cannot detect an identity that only destabilises on the second request. |
| **R-3** Recall | **CONDITIONAL PASS — not Verified** | `extensions/archive/store.ts:81-110`, `extensions/archive/recall.ts`, probe outputs | Exact/integrity/bounded behaviour verified for archive-ID recall within the owning session (`verify()` before return, `store.ts:79-80`); 2,000-line/256 KiB caps verified; ENOENT collapsed to `archive_access_denied` (no layout oracle). Not met: no session scoping (P1-1), and thinking has no verifiable record at all (P1-2). |
| **R-4** Quality | **Verified for oMLX at fixture level; re-check required** | `validation-results/2026-09-02-0.1.1-pi-rpc-test-qual/final-adjudication.md`, `validation-results/2026-09-03-0.1.1-live-r5/live-raw.jsonl` | The 200/200 real-Pi RPC benchmark is a legitimate pre-refactor result and the fixture-vs-extension distinction is stated honestly in the changelog. Post-refactor extension-path quality is currently `quality_pass:false` on all four in-flight long rows and unadjudicated; do not treat 0.9–1.0 pre-refactor numbers as applying to the shipped tree. |
| **R-5** Local performance | **FAIL — demote to Open** | `validation-results/2026-09-03-0.1.1-desktop-llama-r5-v4-context/{raw/perf.jsonl,run.mjs,authoritative-summary.md}`; cross-checked against `…live-r5/live-raw.jsonl` and `…live-r5/live-long-raw.jsonl` | E arm sends 169 prompt tokens against A's 126,879 with the expected answer inline (`run.mjs:11-12`): the quoted 95.34 %/99.87 % are fixture truncation, not retirement+recall. Only real-path long-context rows (peak 144,410 = 70.5 % window) show E ≥ A newly-processed tokens, 0 recalls, quality false. |
| **R-6** UX and operations | **CONDITIONAL PASS — not Verified** | `extensions/commands.ts:300-330`, `extensions/lib/ctx-panel.ts:121-135`, `extensions/reports.ts:31-92`, `README.md` | Panel two-step reset confirmation, `rollback confirm`, `epoch-reset confirm`, `cleanup apply confirm`, and headless text parity are all real and verified. Blockers: headless `/ctx reset` without confirm (P1-5), doctor missing FR-009 checks (P2-10), zero-valued sandbox metrics (P2-2), README quota/permission contradictions (P2-6). |

Gate ledger to correct in `TRACEABILITY.md`: R-2, R-5 → Open/FAIL; R-1, R-3, R-6 → In
progress; R-4 → Verified (oMLX, pre-refactor, fixture-level) with the limitation stated.

---

## What remains unverified (explicit)

1. **R-5 on the shipped tree.** No completed ≥10-repetition A/B through the extension at
   >70 % pressure with identical tasks per arm. The in-flight
   `2026-09-03-0.1.1-live-r5/live-long-raw.jsonl` (4 rows, quality false) is the only data in
   the correct regime and is not adjudicated.
2. **Autonomous recall benefit.** `recall_events: 0` in all four long live rows; whether models
   actually use archive pointers at high pressure is unanswered (SPEC open question 5).
3. **Any post-refactor performance or token-savings number.** Every TTFT/token percentage in
   `TRACEABILITY.md` predates 2026-09-03 10:34 except `live-r5`, which explicitly disclaims
   being an R-5 measurement. The refactor summary already states this obligation at
   `…refactor-regression/test-summary.md` "Remaining risk" — it has not been discharged.
4. **Cache/prefix reuse.** No cache-reset API and no prefix-block metric on either endpoint;
   v4 reported `cached: 0`. No KV/prefix-reuse claim is supportable (SPEC open question 10).
5. **FR-015 tool policy table, FR-034 event ledger, FR-036 recall ledger, FR-020 diagnostic
   patterns** — not implemented, so nothing to verify (FR-020 is honestly Open).
6. **Thinking integrity.** No SHA-256/record ever exists for retired thinking, so
   AC-003.1/AC-003.2 for the thinking path are unverified by construction (P1-2), and the
   restart re-seed for pace mode is provably broken by the heading/regex mismatch.
7. **Multi-process retention correctness under quota pressure.** The quota path cannot select
   current-epoch records (P1-4), so quota enforcement and its interaction with concurrent
   `put()` have never been exercised on a quota-bound corpus.
8. **TUI at the extremes.** `panel.test.mjs` (32 assertions) passes; I did not re-verify
   narrow-width/focus behaviour independently, so FR-028/FR-030 TUI claims stand on the
   existing artifact only (`2026-09-02-0.1.1-r1-r3-r6-audit/release-gate-audit.md`).
9. **`ModelDescriptor` naming in real pi configs.** Whether `ctx.model.provider`/`baseUrl`
   contains `omlx`/`llama` on the operator's host is unverified; the code path that decides
   thinking retirement depends entirely on that string (P1-7).
10. **`package.json` compatibility floor.** `peerDependencies` are `"*"` while README claims
    "Pi 0.84.0 or newer"; only `0.84.4` was exercised, so NFR-005's "documented and tested"
    minimums are inconsistent.

## Verification performed for this audit

| Command / probe | Result |
|---|---|
| `npm test` (full suite, isolated fake HOME per suite) | PASS — panel 32, soft-compact 34, extension 15, application 34, engagement-envelope 16, context-v1 PASS, module-boundaries PASS ("13-line root, one host module (adapter.ts), 9 capped modules") |
| `./node_modules/.bin/tsc -p tsconfig.json --noEmit false --outDir /tmp/pts-audit-build` | exit 0 (build outside the repo) |
| `npm pack --dry-run --ignore-scripts` | 19 files, 38.2 kB packed / 136.3 kB unpacked, LICENSE present, no `docs/`, `tests/`, `node_modules/`; no tarball written |
| `sourceIdentity` probe with host-shaped `getBranch()` | `tool:sid:[object Object]:tc-1:<sha>`; `stable across turns? false`; `retired.has(id2) = false` |
| `ArchiveStore.put({lineageId: SessionEntry[]})` | `manifest.json` 59,419 B for 5 records; contains transcript text; mode 600 |
| `app.recall({path})` from an unrelated session | `config.json` 636 B OK · `stats.json` 256 B OK · `access.log` OK · other session's archive OK (`integrity:"legacy-unverified"`) · `""` and `sessions/` denied |
| `statSync` of config dir after boot | `644 access.log`, `644 stats.json`, `600 config.json`, `700 sessions` |
| `planRetention` (1,200 single-epoch records; mixed-epoch corpus) | `candidates 0 / protected 1200`; age 30 d selects epoch-1 only (`true`); quota 1 KiB selects 50 of 100; post-reset `retired=[]` selects 100 |
| `selectSoftCandidates` microbenchmark | retired=0 p95 0.44 ms · 300 → 1.79 ms · 1,200 → 6.03 ms; `planRetention` 1,200 records 5.5 ms |
| `withManifestFileLock` with missing `owner` | stalls 15,008 ms → `manifest_lock_timeout`; lock never reclaimed |
| `resolveProfile` / `resolveThinkingMode` naming matrix | `omlx/…→validated(pace)`; `desktop/…→unknown(preserve)`; `llama-swap/…→validated(pace)`; `openai-compatible/qwen→unknown(preserve)` |
| Host API confirmation (read-only) | `session-manager.d.ts:261 getBranch(): SessionEntry[]`; `types.d.ts:219 sessionManager: ReadonlySessionManager`; `runner.js:793 structuredClone(messages)` — invariant 1 (no canonical mutation) confirmed; `runner.js:805-810` catches transform throws |
| Live endpoints | **not contacted**, per constraint |

## Working-tree note

Only this file was created:
`docs/context-management-v1/final-independent-audit-2026-09-03-refactor.md`.
No extension source, test, spec, or config file was modified; no `~/.pi` state was touched
(probes ran under `/tmp/pts-audit-home*`); the running `run-live-long.mjs` (pid 70266) and
its outputs were left untouched.
