# Context Management v1 — normative specification

## 1. Executive summary

`@maheidem/pi-thinking-saver` shall become a secure, deterministic, local-model-first context-management layer for Pi. Its purpose is to reduce repeated prompt prefill and context pressure without modifying Pi's canonical transcript and without pretending that content stored on disk remains cognitively present to the model.

The product shall prioritize self-hosted inference through oMLX and llama.cpp. It shall optimize stable prompt prefixes, predictable retirement, exact recall, and measurable task performance. Anthropic-specific optimization is outside the primary scope.

The target release is not complete merely when bytes are archived. It is complete only when:

- archives and pointers are safe and exact;
- retirement remains stable across requests, restarts, branches, and setting changes;
- local provider serialization remains valid;
- the model can recover archived evidence when needed;
- measured local-inference benefit outweighs regressions;
- operators can understand, disable, diagnose, migrate, and roll back every mechanism independently.

---

## 2. Problem statement

Long Pi coding sessions accumulate tool output and reasoning traces. On local models this produces three costs:

1. finite context-window pressure;
2. repeated prompt prefill latency;
3. reduced prefix/KV-cache reuse when earlier wire content changes.

Naive deletion loses exact evidence. LLM summarization introduces semantic loss, nondeterminism, extra generation cost, and cache churn. Keeping everything can eventually force broad native compaction and expensive prefill.

The current extension explores exact disk archival plus deterministic wire pointers, but has correctness, security, lifecycle, policy, observability, and validation gaps. This specification defines the hardened product.

---

## 3. Goals

### G-001 — Preserve canonical history

All transformations MUST apply only to Pi's provider-facing context copy. The canonical session transcript MUST remain byte-for-byte untouched by the extension.

### G-002 — Stable local inference

The extension MUST maximize stable provider prompt prefixes between retirement events and MUST avoid silently resurrecting previously retired content.

### G-003 — Exact recoverability

Every retired textual item MUST be recoverable exactly, with integrity metadata and a direct bounded recall mechanism.

### G-004 — Safe local operation

Archives MUST be session-isolated, path-confined, permission-restricted, quota-controlled, and resilient to crashes and concurrent writes.

### G-005 — Independent policy control

Tool retirement, completed-turn thinking retirement, and immediate fresh-result sandboxing MUST be independently configurable and observable.

### G-006 — Evidence-based defaults

Default behavior MUST be based on measured oMLX/llama.cpp latency, cache reuse, recall, and coding-task quality—not byte-count intuition alone.

### G-007 — Honest UX

The product MUST distinguish archival from active cognitive context and MUST report measured facts separately from estimates.

---

## 4. Non-goals

### NG-001

The extension will not replace Pi's canonical transcript, native compaction, branching, or session persistence.

### NG-002

It will not provide semantic vector search or generated summaries in v1.

### NG-003

It will not guarantee that a model autonomously recalls every archived fact. It will provide exact retrieval and measure recall behavior.

### NG-004

It will not optimize primarily for Anthropic. Compatibility may be preserved where safe, but local-provider requirements and defaults take precedence.

### NG-005

It will not claim token, latency, or monetary savings based solely on UTF-8 byte counts.

### NG-006

It will not automatically redact arbitrary secrets perfectly. It will restrict local storage, expose retention controls, and support best-effort redaction policy.

---

## 5. Product decisions

### DEC-001 — Use “exact-content archival,” not “lossless context”

Documentation and UI MUST describe the mechanism as exact archival with on-demand recall. “Lossless” MAY describe byte preservation only when qualified; it MUST NOT imply unchanged model cognition.

### DEC-002 — Separate archive infrastructure from retirement policy

Storage, indexing, recall, integrity, lifecycle, and cleanup form one provider-independent layer. Policy modules consume that layer but do not own persistence.

### DEC-003 — Retirement is monotonic within a wire epoch

Once an item is retired in a session's current wire epoch, normal setting changes MUST NOT silently restore it to old prompt positions. Explicit epoch reset is required to rebuild the wire baseline.

### DEC-004 — Immediate fresh-result sandboxing defaults off

A model should normally inspect a fresh result before it can age out. Immediate interception is higher risk than historical retirement and MUST be opt-in until independently proven.

### DEC-005 — Local reasoning behavior is profile-driven

Provider name alone is insufficient. Thinking policy MUST use an explicit server/model/API/template profile and a conservative fallback.

### DEC-006 — Human-readable archives are not correctness state

Markdown or text views MAY be generated for humans. Frontier, identity, migration, deduplication, and integrity state MUST reside in a versioned structured manifest.

### DEC-007 — No generated semantic summary in v1

Pointers may contain deterministic excerpts and metadata only. Any future generated summary requires a separate design and quality gate.

---

## 6. Domain model

### 6.1 Session archive

A session archive consists of:

```text
~/.pi/agent/context-saver/
  config.json
  stats.json
  sessions/
    <safe-session-key>/
      manifest.json
      manifest.json.bak
      thinking/
        <archive-id>.txt
      tools/
        <archive-id>.txt
      immediate/
        <archive-id>.txt
```

The implementation MAY use JSONL or SQLite instead of JSON if tests demonstrate stronger atomicity and concurrency. The logical fields below remain required.

### 6.2 Archive record

Each archived object MUST include:

```ts
interface ArchiveRecord {
  schemaVersion: 1;
  archiveId: string;              // collision-resistant stable identifier
  sessionId: string;
  lineageId?: string;             // branch/leaf identity when Pi exposes it
  kind: "tool_result" | "thinking" | "immediate_tool_result";
  sourceIdentity: string;         // stable composite identity
  sourceContentSha256: string;
  relativePath: string;
  byteLength: number;
  lineCount: number;
  createdAt: string;
  toolCallId?: string;
  toolName?: string;
  messageTimestamp?: number;
  messageIndexHint?: number;       // diagnostic only, never sole identity
  blockIndex?: number;
  isError?: boolean;
  mediaTypes: string[];
  retirementEpoch: number;
  retiredAt?: string;
  redactionApplied?: boolean;
}
```

### 6.3 Session manifest

The manifest MUST include:

```ts
interface SessionManifest {
  schemaVersion: 1;
  sessionId: string;
  safeSessionKey: string;
  createdAt: string;
  updatedAt: string;
  retirementEpoch: number;
  records: ArchiveRecord[];
  retiredSourceIdentities: string[];
  thinkingFrontierRevision: number;
  toolFrontierRevision: number;
  migration?: {
    sourceVersion: string;
    migratedAt: string;
    warnings: string[];
  };
}
```

Large implementations SHOULD use an append-only manifest plus compacted index rather than rewriting an unbounded array.

### 6.4 Source identity

A source identity MUST be collision-resistant and stable across copied context arrays. It MUST include content hash and available stable IDs. It MUST NOT rely only on message array index.

Recommended forms:

```text
tool:<session>:<lineage?>:<toolCallId>:<sha256>
thinking:<session>:<lineage?>:<messageTimestamp>:<blockIndex>:<sha256>
```

If Pi cannot supply stable session/lineage/message identity, the extension MUST document the fallback and test compaction and reorder behavior.

---

## 7. Functional requirements

## 7.1 Archive infrastructure

### FR-001 — Session-scoped state

All journal paths, deduplication sets, frontier state, and open handles MUST be keyed by current session ID. A new or resumed session MUST resolve its own state before transforming context.

**Acceptance criteria**

- AC-001.1: Two sessions in one process never share archive paths or retired-ID sets.
- AC-001.2: Reused tool-call IDs in separate sessions archive independently.
- AC-001.3: `/new`, `/resume`, branch switch, and process restart tests pass.
- AC-001.4: Diagnostics display the active session key and epoch.

### FR-002 — Collision-safe archive creation

Archive filenames MUST be generated with a collision-resistant ID or exclusive temporary-file operation. Timestamps alone MUST NOT be used as unique names.

- AC-002.1: 1,000 concurrent/same-timestamp creations produce no overwrite.
- AC-002.2: Existing archive files are never silently replaced.

### FR-003 — Exact content and integrity

The archive MUST store the exact serialized textual content that would otherwise be retired. Each record MUST carry SHA-256, byte length, and line count.

- AC-003.1: Recall bytes hash to `sourceContentSha256`.
- AC-003.2: Corruption yields a structured integrity error, not unverified content.
- AC-003.3: Image-bearing or unsupported binary blocks are not text-retired unless a lossless media archive path is explicitly implemented and tested.

### FR-004 — Atomic state persistence

Configuration, statistics, and manifests MUST use atomic same-directory write-and-rename or a transactional store. Writes MUST survive interruption without replacing a valid file with malformed content.

- AC-004.1: Fault injection before write, during write, before rename, and after rename preserves either old or new valid state.
- AC-004.2: A valid backup is retained for recoverable corruption.
- AC-004.3: Errors surface in diagnostics and logs; they are not swallowed silently.
- AC-004.4: The extension does not overwrite unreadable config with defaults without explicit recovery.

### FR-005 — Restrictive local permissions

Configuration, manifests, archives, logs, and directories MUST use owner-only permissions where supported.

- Directories: `0700`
- Files: `0600`

Existing broader permissions SHOULD be tightened during migration with a recorded warning.

### FR-006 — Retention and quota

The extension MUST support:

- maximum archive age;
- maximum total bytes;
- per-kind retention overrides or exclusions;
- manual per-session deletion;
- dry-run cleanup report.

Cleanup MUST never delete content still referenced by an active manifest/pointer unless the wire epoch is reset or the pointer is converted to a clearly unavailable state.

Defaults proposed for validation:

- archive age: 30 days;
- total quota: 2 GiB;
- cleanup on startup and shutdown, rate-limited;
- no silent deletion of active-session references.

### FR-007 — Direct bounded recall

`ctx_read_sandbox` or its successor MUST:

- enforce canonical filesystem containment;
- reject sibling-prefix and symlink escapes;
- accept archive ID as the preferred input;
- retain path support only for backward compatibility;
- support bounded line/byte ranges;
- return total lines/bytes/hash and integrity status;
- cap one response to a configurable safe maximum;
- never follow an untrusted path outside the archive root.

### FR-008 — Pointer format

Every pointer MUST be deterministic within an epoch and contain:

```text
[archived <kind>]
Archive-ID: <id>
SHA256: <hash>
Tool/Source: <metadata>
Lines: <count>
Preview-Head: ...
Preview-Tail: ...
Recall: use ctx_read_sandbox with archive_id=<id>
```

The exact format MAY be compacted, but it MUST identify a single object directly. Pointer text MUST not include a boot timestamp or unstable absolute path when an archive ID can be used.

### FR-009 — Structured diagnostics

`/ctx doctor` MUST verify and accurately label:

- config parse and schema;
- atomic-write capability;
- root and file permissions;
- active session manifest;
- archive integrity sample;
- quota and disk usage;
- stale/missing pointer targets;
- active provider profile;
- unsupported profile conditions;
- migration warnings;
- last persistence/cleanup error.

Checks MUST use success/warning/error symbols consistent with their actual result.

---

## 7.2 Soft compact: historical tool-result retirement

### FR-010 — Independent policy

Soft compact MUST be independently enabled and configured. Disabling it MUST stop new frontier advances; it MUST NOT unretire baseline items in the current epoch.

### FR-011 — Eligibility safeguards

By default, soft compact MUST NOT retire:

- the newest tool result;
- a configured newest-result window;
- error results;
- results containing images or unsupported blocks;
- excluded tool names/patterns;
- results below minimum size;
- results from the active unresolved tool loop when that can be detected;
- records whose archive write/integrity verification failed.

The newest-result window MUST be computed over all relevant tool results, not only the already-filtered large-result subset, unless the UI explicitly labels different semantics.

### FR-012 — Pressure and batching

A frontier MAY advance only when all conditions hold:

1. policy enabled;
2. context pressure at or above threshold;
3. newly eligible archived bytes/tokens at or above batch threshold;
4. every selected item has an integrity-verified archive.

Provider/context usage used for the decision MUST be labeled as either:

- provider-reported prompt tokens;
- Pi context estimate;
- extension byte/token estimate.

The implementation MUST NOT claim the usage was recomputed after transformation unless it actually was.

### FR-013 — Monotonic baseline

Previously retired source identities MUST always receive the same pointer on future equivalent wire builds in the current epoch, regardless of:

- increasing or decreasing keep count;
- changing minimum size;
- changing exclusions;
- changing trigger or batch threshold;
- restart or resume;
- current context pressure falling below threshold.

An explicit epoch-reset command MAY reconstruct the baseline, but MUST explain that it invalidates prefix-cache continuity and require confirmation in TUI mode.

### FR-014 — Branch behavior

Branch handling MUST be explicit:

- shared ancestors MAY reference the same immutable archive objects;
- each branch MUST maintain an independent retirement frontier unless proven safe to share;
- switching branches MUST produce the same wire view previously used for that branch and epoch;
- orphaned branch archives remain subject to retention policy.

### FR-015 — Tool policy table

Tool handling MUST use a configurable policy table rather than one hard-coded legacy allowlist. Matching MUST support exact canonical names and optional explicit patterns.

Each entry MUST support:

```ts
strategy: "never" | "historical" | "immediate-head-tail";
thresholdBytes: number;
keepNewest?: number;
preserveError: boolean;
```

Unknown tools MUST default to `historical` eligibility only if generic textual handling is proven safe; otherwise they remain unchanged.

---

## 7.3 Immediate oversized-result sandboxing

### FR-016 — Default and warning

Immediate sandboxing MUST default to disabled for new installations. Migration MUST preserve an existing user's explicit setting where that setting exists; legacy implicit enablement requires a one-time notice and conservative migration described in FR-029.

The panel MUST label immediate sandboxing as “before first model inspection.”

### FR-017 — Rich deterministic preview

When enabled, replacement MUST include:

- first configurable N lines;
- last configurable N lines;
- omitted line/byte count;
- tool name;
- error/exit metadata available from the event;
- direct archive ID and hash;
- explicit recall instruction.

Head and tail ranges MUST not duplicate when output is short.

### FR-018 — Error handling

Fresh error results MUST remain fully visible by default. Any policy allowing immediate error archival must be separately explicit, preserve error status/details, and pass targeted quality tests.

### FR-019 — Archive-before-replace transaction

The tool result MUST be replaced only after archive content and manifest metadata are durably written and integrity-checked. On failure, return the original result unchanged and record a diagnostic error.

### FR-020 — Content-aware deterministic hints

The implementation MAY include deterministic lines matching configured diagnostic patterns, such as compiler error markers. It MUST NOT silently infer or generate an LLM summary in v1. Pattern extraction MUST be bounded and fully testable.

---

## 7.4 Thinking retirement for local models

### FR-021 — Active tool-loop preservation

Default local behavior MUST preserve thinking/reasoning associated with the active assistant/tool-use loop until the loop is settled by a subsequent real user-turn boundary or a provider-profile-specific safe boundary.

No default mode may strip active-loop reasoning merely to achieve a theoretical zero-break prefix.

### FR-022 — Completed-turn policy

Validated local profiles MAY retire thinking from completed turns. Defaults proposed for validation:

- keep one most-recent completed turn;
- retire older completed-turn thinking in batches;
- keep final assistant text and tool calls unchanged;
- archive thinking exactly before retirement.

### FR-023 — Provider profile

A profile MUST identify at minimum:

```ts
interface LocalReasoningProfile {
  id: string;
  serverFamily: "omlx" | "llama.cpp" | "other";
  api: string;
  modelPattern: string;
  thinkingFormat?: string;
  chatTemplate?: string;
  reasoningField?: string;
  preserveActiveToolReasoning: boolean;
  completedTurnPolicy: "preserve" | "retire";
  validated: boolean;
  evidenceVersion: string;
}
```

Auto mode MUST select only a matching validated profile. Unknown combinations MUST use a conservative fallback that preserves thinking or asks the user to opt into experimental retirement.

### FR-024 — Pi serializer compatibility

The extension MUST test the post-transform message shape through Pi's real OpenAI-compatible conversion path for each supported profile. It MUST account for:

- `reasoning_content`;
- signed reasoning fields;
- `reasoning_details` derived from thinking or tool-call signatures;
- Qwen chat-template `preserve_thinking` behavior;
- tool-call messages with null/empty content requirements.

The extension MUST NOT claim all reasoning was removed from the actual wire unless captured request evidence proves it.

### FR-025 — Stable thinking identity and frontier

Thinking block identities and retirement frontier MUST persist in the session manifest. Human-readable archive headings MUST include the stable archive/source identity. Restart reconstruction MUST not depend on regex parsing headings.

### FR-026 — Model switching

Switching model/profile MUST NOT silently apply an unsafe policy. The extension MUST:

1. resolve the new profile;
2. preserve existing retired baseline within its epoch;
3. stop new thinking retirement if the new profile is unknown;
4. warn when a wire-epoch reset is needed;
5. never restore historical reasoning silently.

### FR-027 — Optional deterministic decision residue

A future or experimental mode MAY retain deterministic metadata about decisions/unresolved work, but v1 MUST NOT derive a semantic summary from private reasoning. If implemented, residue must come from explicit structured session artifacts, not inferred chain-of-thought.

---

## 7.5 Configuration, UX, and commands

### FR-028 — Independent controls

The `/ctx` panel MUST expose separate state for:

- archive infrastructure status;
- soft compact;
- completed-turn thinking retirement;
- immediate sandboxing;
- provider profile;
- retention/quota;
- exclusions/tool policies;
- metrics and last errors.

A master switch MAY pause transformations but MUST not make archive state inaccessible.

### FR-029 — Configuration migration

The extension MUST migrate the existing configuration without losing user intent.

Required mapping:

- `softCompact.*` → soft-compact policy;
- `thinkingEnabled`, `thinkingMode`, `keepTurns`, `clearAtLeastBytes` → reasoning policy with a review warning if old `offload` stripped active turns;
- `generalThresholdBytes` and `readThresholdBytes` → immediate-sandbox policy thresholds;
- `excludeTools` → tool policy entries;
- `enabled` → master transformation switch.

Because immediate sandboxing was previously implicit whenever the master extension was on, migration MUST choose one of these explicit strategies and document it:

1. safer default: migrate immediate sandboxing to off and show a one-time notice; or
2. exact compatibility: keep it on only when a migration flag records that choice and show a risk notice.

The recommended choice is strategy 1.

### FR-030 — Confirmation for destructive/reset actions

TUI actions that delete archives, reset statistics, reset an epoch, or overwrite recovery state MUST require confirmation. Headless forms MUST require an explicit confirmation flag.

### FR-031 — Headless parity

Every configuration and diagnostic operation MUST have a print/RPC-safe textual or structured path. TUI-only calls MUST not be required for setup, migration, rollback, or validation.

### FR-032 — Actionable status language

UI and README language MUST distinguish:

- source bytes archived;
- estimated wire bytes avoided;
- provider-reported prompt/cached tokens;
- measured TTFT/latency;
- recall calls;
- archive integrity;
- cognitive quality benchmark status.

“Saved” MUST not aggregate incomparable measurements.

### FR-033 — Safe defaults

Final defaults were selected after the checked-in TEST-PERF and TEST-QUAL validation. The v1 defaults are:

| Setting | Final default |
|---|---:|
| Archive infrastructure | on |
| Soft compact | on |
| Soft trigger | 70% |
| Keep newest tool results | 10 |
| Soft batch | 128 KB |
| Soft minimum | 8 KB |
| Completed-turn thinking retirement | profile-dependent |
| Completed turns kept | 1 |
| Thinking batch | 128 KB |
| Immediate sandboxing | off |
| Retention | 30 days |
| Total quota | 2 GiB |

These values are promoted by the oMLX and llama.cpp benchmark evidence under `validation-results/2026-09-02-0.1.1-omlx-ablation/`, `2026-09-02-0.1.1-pi-rpc-test-qual/`, and `2026-09-03-0.1.1-desktop-llama-r5-v4-context/`. Unknown profiles still preserve thinking; immediate sandboxing remains off.

---

## 7.6 Metrics and evidence

### FR-034 — Event ledger

Each retirement event MUST record:

- session and epoch;
- policy;
- source identities;
- source and pointer byte counts;
- estimated token counts when available;
- context pressure source/value;
- provider profile;
- duration;
- archive result/integrity state;
- cache-prefix hash/revision where measurable.

No private archived content should be duplicated into the ledger.

### FR-035 — Provider measurements

When exposed by oMLX or llama.cpp, the extension or validation harness SHOULD collect:

- prompt tokens;
- cached/reused prompt tokens or longest reused prefix;
- time to first token;
- prefill/prompt-processing duration;
- generation duration;
- total turn duration;
- cache/slot identifier where safe.

Unavailable values MUST remain `unknown`, not zero.

### FR-036 — Recall metrics

The ledger MUST distinguish:

- pointer emitted;
- recall requested;
- successful exact recall;
- integrity failure;
- missing/expired archive;
- bytes/tokens reintroduced.

### FR-037 — Quality evidence

Default-policy releases MUST include benchmark evidence comparing baseline and each mechanism independently. Combined results alone are insufficient.

---

## 8. Non-functional requirements

### NFR-001 — Determinism

Given the same canonical messages, config revision, provider profile, session manifest, branch identity, and epoch, the wire transformation MUST be byte-identical.

### NFR-002 — Fail open for model context, fail closed for file access

- If archival or manifest persistence fails, the provider MUST receive original unretired content.
- If recall path validation or integrity fails, access MUST be denied with a structured error.

### NFR-003 — Performance

When no item is eligible and no cleanup is due, transformation overhead SHOULD be below 10 ms p95 for a 100,000-token-equivalent transcript on the target Apple Silicon development machine. Exact hardware must be recorded with results.

Archive writes MUST be proportional to newly archived content; unchanged requests MUST not rewrite archives or manifests unnecessarily.

### NFR-004 — Memory

The extension MUST not keep full archived contents duplicated in long-lived in-memory maps. Index state should remain metadata-only and bounded or paged.

### NFR-005 — Compatibility

Minimum supported Pi and Node versions MUST remain documented and tested. Package loading through real Pi/Jiti is required.

### NFR-006 — Privacy

The README and first-use UI MUST state that exact tool output and reasoning may be written in plaintext locally, name the storage location, show retention defaults, and explain deletion controls.

### NFR-007 — Auditability

Every schema/config migration, archive deletion, epoch reset, and integrity failure MUST be logged without embedding full sensitive archive content.

### NFR-008 — Maintainability

Domain logic MUST be separated from Pi registration and TUI rendering. Pure transformation and policy modules MUST be directly unit-testable.

### NFR-009 — Bounded output

Recall and diagnostic operations MUST impose line/byte/output limits to avoid recursively refilling the context with an entire oversized archive.

### NFR-010 — No hidden network dependency

Core archival and retirement MUST make no network request. Benchmark tooling may call configured local endpoints explicitly.

---

## 9. Safety invariants

The implementation MUST uphold all of these invariants:

1. Canonical Pi transcript is never mutated.
2. A pointer is never emitted before durable, integrity-verified archival.
3. A retired item never silently reappears in the same wire epoch.
4. A session never writes into another session's archive state.
5. Recall cannot escape the canonical archive root, including through symlinks.
6. Error and image results are preserved unless a separately tested explicit policy says otherwise.
7. Unknown provider profiles never receive experimental thinking retirement automatically.
8. Archive failure leaves original context visible.
9. Configuration corruption does not silently reset and overwrite user intent.
10. Reported metrics identify whether they are bytes, estimates, or provider measurements.
11. Cleanup never leaves a normal pointer falsely claiming recall is available.
12. Settings changes do not alter old wire bytes without an explicit epoch reset.

---

## 10. Error behavior

Errors MUST have stable codes and actionable messages. Minimum set:

| Code | Meaning | Required behavior |
|---|---|---|
| `archive_write_failed` | Content could not be persisted | Keep original content; record diagnostic |
| `archive_integrity_failed` | Hash mismatch | Deny recall; keep original on retirement path |
| `archive_not_found` | ID/path absent | Structured recall failure |
| `archive_access_denied` | Containment violation | Deny without revealing outside metadata |
| `config_invalid` | Parse/schema failure | Use last valid backup; do not overwrite |
| `manifest_invalid` | Session state malformed | Preserve context; enter degraded mode |
| `profile_unknown` | No validated local profile | Preserve thinking; warn once |
| `profile_incompatible` | Serializer evidence contradicts policy | Preserve thinking; disable profile |
| `quota_exceeded` | Archive cannot safely grow | Preserve original content; request cleanup |
| `epoch_reset_required` | Requested setting implies resurrection | Require explicit reset/confirmation |

Repeated warnings SHOULD be deduplicated per session.

---

## 11. Migration and backward compatibility

### 11.1 Existing files

The migration MUST discover legacy files:

```text
thinking-<session>.md
tools-<session>.md
sandbox-*.txt
config.json
stats.json
access.log
```

Legacy archives MUST remain recallable. They MAY be indexed lazily. Migration MUST NOT claim stable source identities when legacy headings do not provide enough evidence.

### 11.2 Legacy path pointers

The recall tool MUST retain fenced path reads for old transcript pointers. New pointers SHOULD use archive IDs.

### 11.3 Legacy pace headings

Legacy pace entries using `## Turn @ ...` cannot reliably reconstruct prior block IDs. The migrator MUST mark these as `identity_unknown` and MUST NOT use them to deduplicate new records by guesswork.

### 11.4 Upgrade flow

1. Back up existing config and stats.
2. Validate and normalize permissions.
3. Write versioned config atomically.
4. Create session storage root.
5. Index safely identifiable legacy files.
6. Record migration warnings.
7. Set immediate sandboxing according to FR-029.
8. Start a new retirement epoch.
9. Show one concise migration report.

### 11.5 Rollback

Rollback MUST be possible by disabling all transformations while preserving Pi transcripts and archives. The prior extension version may continue reading legacy paths. New archive-ID pointers require the new reader, so uninstall guidance MUST advise keeping the extension installed but disabled until active sessions no longer depend on those pointers.

---

## 12. Release acceptance

A release satisfies this specification only when all P0/P1 tests in the validation plan pass and the following gates are met.

### Gate R-1 — Security and storage

- All path-containment tests pass.
- Atomic-write fault tests pass.
- File permission tests pass on macOS/Linux.
- Session isolation and collision tests pass.
- No high-severity static finding remains open.

### Gate R-2 — Wire correctness

- Deterministic replay passes across normal calls, process restarts, resumes, branches, and setting changes.
- Retirement is monotonic within an epoch.
- Real Pi serializer tests pass for every enabled local profile.

### Gate R-3 — Recall

- Exact recall and SHA-256 verification pass for 100% of generated test records.
- Pointer-to-record resolution is 100% in deterministic tests.
- Missing, corrupt, expired, and denied records fail visibly and safely.

### Gate R-4 — Quality

Across the defined coding benchmark:

- no critical scenario may regress from pass to fail under the proposed default;
- aggregate task completion may not fall by more than 3 percentage points versus baseline;
- tool/error evidence recall scenarios must pass at least 95%;
- any weaker result requires disabling the responsible mechanism by default.

### Gate R-5 — Local performance

On at least one oMLX profile and one llama.cpp profile, for long-context workloads above 50% context utilization, the proposed default MUST demonstrate one of:

- at least 20% lower median TTFT/prefill time with no quality-gate failure; or
- at least 30% fewer newly processed prompt tokens/blocks with no quality-gate failure.

Results require at least 10 measured repetitions per workload after warm-up, with p50 and p95 reported. If provider metrics are unavailable, wall-clock methodology and limitations must be documented.

### Gate R-6 — UX and operations

- TUI and headless control paths pass.
- Destructive actions require confirmation.
- Doctor reports real state accurately.
- Migration and rollback are rehearsed on a copy of legacy data.
- README accurately describes plaintext archival, retention, and cognitive limitations.

---

## 13. Open questions requiring benchmark evidence

These questions must be answered by validation rather than assumption:

1. Is 70% the right soft-compact trigger for oMLX's prefix cache?
2. Does retiring content at 50–70% save more prefill than the mid-prefix rewrite costs?
3. Which Qwen/oMLX combinations benefit from preserving historical reasoning?
4. Does a stable tombstone improve or harm model behavior compared with removing the block entirely?
5. How often do models autonomously use archive pointers?
6. Is one completed thinking turn the correct keep window?
7. Should test/compiler tools receive larger keep windows than search/install tools?
8. What archive quota is appropriate for typical multi-week usage?
9. Can Pi expose stable branch/message identifiers, or must the extension synthesize them?
10. Which provider metrics reliably expose actual KV/prefix reuse?
