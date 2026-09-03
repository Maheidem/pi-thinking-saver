# Context Management v1 — test and validation plan

## 1. Purpose

This plan verifies functional correctness, filesystem safety, lifecycle stability, local-provider protocol behavior, performance benefit, model recall, coding-task quality, migration, UX, packaging, and rollback.

Passing unit tests alone is insufficient. The release requires real Pi request serialization and real oMLX/llama.cpp runs.

---

## 2. Test principles

1. Use a unique temporary `HOME` for every automated suite.
2. Never read or write the developer's live `~/.pi/agent/context-saver` in tests.
3. Freeze time and randomness only where deterministic assertions require it.
4. Use actual filesystem permissions and symlinks for containment tests.
5. Test context transformations through both pure policy units and Pi's real adapter.
6. Capture full request hashes and longest-common-prefix positions without persisting secrets.
7. Test each policy independently before combinations.
8. Record server/model/template/build configuration with benchmark results.
9. Compare task outcomes, not just bytes.
10. Treat flaky cache/performance results as failures to understand, not numbers to average away.

---

## 3. Required environments

### ENV-UNIT

- Node 18 minimum and current development Node
- isolated temporary HOME
- macOS; Linux CI where available

### ENV-PI

- minimum supported Pi version
- current supported Pi version
- real Jiti extension load
- TUI component harness
- print mode
- RPC mode

### ENV-OMLX

Record:

- oMLX version/commit;
- model ID and weights/quantization;
- API surface (`openai-completions` or other);
- Pi model compatibility settings;
- thinking format/chat-template flags;
- context size;
- cache configuration;
- Apple hardware and memory;
- warm/cold cache state.

Initial required model: the locally configured Qwen model used during development. Add other profiles only if they are intended to ship as validated.

### ENV-LLAMA

Record:

- llama.cpp commit/build;
- model and quantization;
- `--cache-prompt` state;
- slot count and slot-selection settings;
- `--jinja` and chat-template configuration;
- reasoning preservation flags;
- context size;
- hardware and memory.

At least one Qwen reasoning model is required. Add gpt-oss/signed-reasoning coverage if the extension claims support.

---

## 4. Automated suite matrix

| Suite | Scope | Release priority |
|---|---|---|
| TEST-CONFIG | schema, defaults, migration, atomic writes | P0 |
| TEST-STORE | archive IDs, exact bytes, hashes, manifests | P0 |
| TEST-SEC | containment, symlinks, permissions | P0 |
| TEST-SESSION | `/new`, resume, branch, restart isolation | P0 |
| TEST-WIRE | determinism and monotonic frontier | P0 |
| TEST-SOFT | historical tool retirement | P0 |
| TEST-IMMEDIATE | fresh-result head/tail policy | P1 |
| TEST-THINKING | completed-turn selection and identity | P0 |
| TEST-PROVIDER | real Pi serializer request validity | P0 |
| TEST-RECALL | bounded exact retrieval and integrity | P0 |
| TEST-RETENTION | quota, age, active-reference protection | P1 |
| TEST-UX | panel, commands, headless parity | P1 |
| TEST-MIGRATION | legacy config/archive upgrade and rollback | P0 |
| TEST-PACKAGE | typecheck, pack, isolated load | P0 |
| TEST-PERF | oMLX/llama.cpp cache and latency | Release gate |
| TEST-QUAL | coding quality and autonomous recall | Release gate |

---

## 5. Detailed cases

## TEST-CONFIG

### CFG-001 — Fresh configuration

Given no config directory, startup creates schema-v2 config with valid defaults and owner-only permissions.

### CFG-002 — Valid round trip

Every setting changed through `/ctx` persists and reloads identically.

### CFG-003 — Atomic fault matrix

Inject failure:

- before temp creation;
- during temp write;
- after temp write;
- before rename;
- after rename;
- during backup update.

Expected: either prior or next complete valid config exists; malformed primary is never accepted silently.

### CFG-004 — Corrupt primary, valid backup

Expected: load backup, report degraded/recovered state, preserve corrupt artifact for diagnosis, and do not overwrite without recovery commit.

### CFG-005 — Invalid values

NaN, infinity, negative values, huge sizes, unknown enum values, unknown fields, malformed arrays, and wrong schema versions fail or normalize according to documented rules.

### CFG-006 — Concurrent writers

Concurrent command updates cannot truncate or lose unrelated fields. If updates use revision checks, stale update receives an explicit conflict.

---

## TEST-STORE

### STORE-001 — Exact textual round trip

Archive and recall:

- ASCII;
- Unicode and combining characters;
- emoji;
- invalid-looking Markdown fences;
- null bytes if supported by text path;
- empty final line;
- one extremely long line;
- 100,000-line output.

Hash, bytes, and lines must match defined serialization.

### STORE-002 — Idempotent same source/content

Repeated `put` returns the same immutable record and does not duplicate bytes.

### STORE-003 — Identity collision

Same nominal tool-call ID with different content must create distinct source identities/records or fail explicitly; it must not return the first content.

### STORE-004 — Filename collision

Freeze clock and issue at least 1,000 concurrent archive creates. No overwrite or ID collision.

### STORE-005 — Archive-before-pointer

Force archive or manifest failure. The original provider content remains unchanged and no dangling pointer is emitted.

### STORE-006 — Corruption

Mutate archive bytes after write. Recall reports `archive_integrity_failed` and does not present content as verified.

---

## TEST-SEC

### SEC-001 — Normal archive ID

Valid same-session archive ID reads successfully.

### SEC-002 — Parent traversal

Reject `../`, nested traversal, encoded variants accepted by the parameter layer, and absolute outside paths.

### SEC-003 — Sibling-prefix escape

If root is `context-saver`, reject `context-saver-private/secret`.

### SEC-004 — Symlink file escape

A symlink inside archive root pointing to `/etc/passwd` or another temporary outside file must be denied.

### SEC-005 — Symlink directory escape

A directory symlink and nested file must be denied.

### SEC-006 — TOCTOU attempt

Swap a tested path to a symlink between validation and open. Prefer open-by-handle/canonical verification; test that outside content cannot be returned.

### SEC-007 — Permissions

Created directories are `0700`; files are `0600`, subject to platform support. Migration tightens permissive legacy files.

### SEC-008 — Error disclosure

Denied reads do not reveal outside-file content or unnecessary metadata.

### SEC-009 — Recall bounds

Huge or invalid offset/limit/byte requests are capped or rejected and cannot allocate unbounded memory.

---

## TEST-SESSION

### SES-001 — Two sessions, one process

Create session A and B with identical tool-call IDs. Assert separate manifests, files, frontiers, and pointers.

### SES-002 — `/new`

Archive in session A, invoke actual or simulated Pi `/new`, archive in B, and verify no A path/state appears in B.

### SES-003 — Resume after restart

Retire content, terminate extension process, reload same session, and assert byte-identical transformed wire and no duplicate archive record.

### SES-004 — Independent resume

Resume two historical sessions in alternating order. Each recovers its own frontier.

### SES-005 — Branch switch

Create shared ancestor and divergent branches. Retire different candidates, switch repeatedly, and verify stable per-branch wire views.

### SES-006 — Compacted/reordered canonical history

Remove or summarize earlier messages as Pi native compaction might. Stable-ID records must remain correct; index-only fallbacks must not bind to wrong content.

### SES-007 — Model switch

Switch from validated profile to unknown and back. Existing pointers remain stable; no new unsafe thinking retirement occurs while unknown.

---

## TEST-WIRE

### WIRE-001 — Equivalent request determinism

Serialize transformed messages and assert byte equality over repeated calls.

### WIRE-002 — Restart determinism

Same as WIRE-001 across process restart.

### WIRE-003 — Append-only growth without retirement

Appending new canonical messages must leave all prior wire bytes identical.

### WIRE-004 — Controlled frontier event

At threshold/batch crossing, only selected historical regions and appended content may differ. Record first differing byte/message.

### WIRE-005 — Pressure falls

Previously retired items stay retired when context usage falls below trigger.

### WIRE-006 — Increase keep count

Previously retired items stay retired; future candidates honor new count.

### WIRE-007 — Change exclusions/minimum/batch

No setting change resurrects baseline items.

### WIRE-008 — Disable/re-enable policy

Disable stops new retirement but preserves baseline. Re-enable resumes from persisted frontier.

### WIRE-009 — Explicit epoch reset

Without confirmation, no change. With confirmation, epoch increments, archives remain, and expected broad wire change is logged.

### WIRE-010 — Pointer determinism

Pointer does not vary with boot time, request time, context percentage, stats, or absolute install path.

---

## TEST-SOFT

### SOFT-001 — Below threshold

No new candidate retires; baseline still reapplies.

### SOFT-002 — Batch below minimum

No frontier advance.

### SOFT-003 — Batch crossing

Exact expected candidates retire in one event.

### SOFT-004 — Absolute newest protection

Newest result never retires even when keep count is zero.

### SOFT-005 — Keep window

Newest N tool results—not merely newest N large eligible results—remain protected.

### SOFT-006 — Errors

Errors remain full by default.

### SOFT-007 — Images/mixed content

Any unsupported media-bearing result remains full.

### SOFT-008 — Tool policy

Exact and configured pattern matching behave predictably; case normalization is documented.

### SOFT-009 — Small output

Below-minimum result remains full.

### SOFT-010 — Duplicate IDs

Different content cannot resolve to the wrong archived object.

### SOFT-011 — Direct recall

Pointer archive ID returns exact selected result without scanning a monolithic journal.

### SOFT-012 — Archive failure

Failed candidate remains full and frontier does not claim it.

---

## TEST-IMMEDIATE

### IMM-001 — Default off

A fresh installation sends a 1 MB tool result unchanged when only immediate policy would apply.

### IMM-002 — Head and tail

With policy on, preview contains exact configured head/tail ranges and omitted count.

### IMM-003 — Tail-only error

A fixture whose only error is in final lines keeps that error visible.

### IMM-004 — Error default

Error result remains full even above threshold.

### IMM-005 — Short overlap

Head and tail do not duplicate lines when output fits preview.

### IMM-006 — Event metadata

`isError`, details, and available exit metadata survive transformation.

### IMM-007 — Recall

Archived fresh result recalls exactly.

### IMM-008 — Unlisted tool

Unknown tool follows documented safe default.

---

## TEST-THINKING

### THINK-001 — Active loop

Thinking in the latest assistant message plus outstanding tool call remains unchanged.

### THINK-002 — Multi-tool active loop

All reasoning needed for a sequence of tool calls stays present until settled.

### THINK-003 — Completed boundary

Only turns older than configured completed-turn keep window become candidates.

### THINK-004 — Exact archive

Every retired block, including signatures represented as content where permitted, hashes and recalls exactly.

### THINK-005 — Stable block identity

Multiple blocks in one assistant message receive distinct stable identities.

### THINK-006 — Restart

No duplicate archive and identical pointer after restart.

### THINK-007 — Batch threshold

Frontier advances only at configured batch; baseline reapplies before crossing.

### THINK-008 — Unknown profile

No thinking retirement; one deduplicated warning.

### THINK-009 — Model switch

No resurrection or accidental new retirement.

### THINK-010 — Tombstone influence fixture

Compare stable pointer, minimal marker, and full removal in provider validation. Selected form must be documented by evidence.

---

## TEST-PROVIDER

These tests must capture the request body after Pi's actual OpenAI-compatible conversion—not just the internal `CtxMessage[]`.

### PROV-001 — oMLX/Qwen active tool call

Assert request is accepted, tool call/result continuation succeeds, and required reasoning fields are preserved according to profile.

### PROV-002 — oMLX/Qwen completed turn

Assert completed-turn retirement produces accepted request and expected reasoning fields are absent/present exactly as profile states.

### PROV-003 — llama.cpp/Qwen template

Run with actual `--jinja`/chat-template settings. Assert valid tool invocation and continuation after retirement.

### PROV-004 — signed reasoning profile

If shipped, assert `thinkingSignature`, `reasoning_details`, tool-call thought signatures, and provider requirements survive appropriately.

### PROV-005 — unknown local server

Auto mode preserves reasoning and reports unknown profile.

### PROV-006 — wire claim verification

If UI says reasoning was absent from wire, captured HTTP body must prove it. Otherwise language must say internal blocks retired while serializer metadata may remain.

### PROV-007 — malformed/incompatible profile

Fail conservatively and preserve original context.

---

## TEST-RECALL

### REC-001 — Archive-ID resolution

Exact record is returned with integrity metadata.

### REC-002 — Legacy path

Valid old pointer inside root remains readable.

### REC-003 — Line range

Offset/limit boundaries, beyond-end behavior, negative/decimal/huge input validation.

### REC-004 — Byte cap

A request exceeding max output is truncated with continuation metadata, not silently cut.

### REC-005 — Missing/expired

Pointer failure clearly states unavailable state and recommended recovery.

### REC-006 — Autonomous model recall

Give the model a task whose answer depends on an archived middle or tail detail. Measure whether it invokes recall and answers correctly.

Fixtures must include:

- compiler error at tail;
- exact file path in middle;
- test failure name late in output;
- architectural constraint in old read result;
- previously rejected approach in thinking archive, where policy expects recall rather than active retention.

---

## TEST-RETENTION

### RET-001 — Age dry run

Report candidates without deleting.

### RET-002 — Quota dry run

Select oldest/unprotected records sufficient to reach quota.

### RET-003 — Active pointer protection

Never delete an active epoch's referenced archive.

### RET-004 — Apply cleanup

Delete only approved records and update indexes atomically.

### RET-005 — Interrupted cleanup

Manifest/file state remains recoverable.

### RET-006 — Legacy files

Legacy retention behavior is explicit and does not break active old pointers silently.

---

## TEST-UX

### UX-001 — One public root command

Only `/ctx` is required for this extension's control surface.

### UX-002 — TUI panel

Every setting/status is visible or reachable; rows fit widths; focus and IME behavior follow Pi components.

### UX-003 — Short terminal

At minimum supported dimensions, selected rows and footer actions remain reachable.

### UX-004 — Immediate setting language

UI explicitly says “before first model inspection” and marks experimental if applicable.

### UX-005 — Honest metrics

Bytes, tokens, provider metrics, disk reclamation, and unknown values are not conflated.

### UX-006 — Accurate doctor

False checks do not receive checkmarks. Inject each failure and verify actionable output.

### UX-007 — Confirmation

Stats reset, archive deletion, epoch reset, and recovery overwrite require confirmation.

### UX-008 — Headless parity

Status, doctor, config updates, cleanup dry-run/apply, epoch reset confirmation, migration, and paths work in print/RPC mode.

### UX-009 — Immediate feedback

Successful and failed changes request render and show clear feedback.

---

## TEST-MIGRATION

### MIG-001 — Current config

Migrate all current fields without losing explicit values.

### MIG-002 — Implicit immediate mode

Apply chosen safer migration: immediate policy off plus one-time notice.

### MIG-003 — Existing thinking journal

Index safely identifiable offload entries. Mark pace entries lacking keys as identity-unknown.

### MIG-004 — Existing tool journal

Keep path recall and index unique IDs/content where reliable.

### MIG-005 — Corrupt legacy state

Do not delete or overwrite; report manual remediation.

### MIG-006 — Idempotent migration

Running migration twice produces no duplicate records or notices.

### MIG-007 — Rollback rehearsal

Disable transformations, retain recall, restore prior configuration copy, and verify canonical transcript remains usable.

---

## TEST-PACKAGE

Run:

```bash
npm run typecheck
npm test
npm pack --dry-run
```

Also:

- inspect tarball contents;
- install packed artifact into isolated HOME;
- load via real Pi/Jiti;
- verify no undeclared runtime dependency;
- verify minimum Node/Pi versions or fail with actionable message;
- assert tests never touch live HOME;
- verify LICENSE attribution remains present.

---

## 6. Local performance plan — TEST-PERF

## 6.1 Configurations

For each provider profile run:

- PERF-A: extension disabled;
- PERF-B: archive infrastructure + soft compact only;
- PERF-C: completed-turn thinking retirement only;
- PERF-D: immediate sandbox only;
- PERF-E: proposed default combination.

Do not compare only PERF-A and PERF-E; attribution requires ablation.

## 6.2 Workloads

### P-W1 — Long file exploration

Repeated reads/searches across a repository, reaching 25%, 50%, 70%, and 85% context.

### P-W2 — Test/debug loop

At least 20 tool turns with large test outputs, errors at tail, fixes, and reruns.

### P-W3 — Large build/install output

High-volume low-value output followed by a task requiring one late warning.

### P-W4 — Architecture task

Multiple old file reads containing constraints needed near task completion.

### P-W5 — Reasoning-heavy tool loop

Local reasoning model performs multi-step investigation and tools before final implementation.

### P-W6 — Branch/resume

Build context, stop, restart, resume, branch, and continue.

## 6.3 Measurements

For every request capture where available:

- canonical input bytes/messages;
- transformed input bytes/messages;
- tokenizer-estimated and provider-reported prompt tokens;
- reused/cached prefix tokens or blocks;
- first changed message/byte relative to prior request;
- prompt processing/prefill time;
- TTFT;
- generation time;
- total time;
- generated tokens;
- recall calls and recalled bytes;
- retirement event and policy;
- correctness outcome.

## 6.4 Procedure

1. Pin all software/model/config versions.
2. Disable unrelated workloads where practical.
3. Warm model once.
4. Run cold-cache characterization separately.
5. Run at least 10 measured repetitions per workload/configuration.
6. Randomize configuration order where cache contamination is possible.
7. Reset session/cache according to documented protocol between independent runs.
8. Report p50, p95, mean, and dispersion; retain raw results.
9. Record failed/outlier runs with reasons; do not silently remove them.

## 6.5 Performance acceptance

At contexts above 50%, proposed defaults must achieve at least one:

- ≥20% lower median TTFT/prefill; or
- ≥30% fewer newly processed prompt tokens/blocks.

Additionally:

- p95 total-turn latency must not regress by more than 10% on workloads that trigger no recall;
- extension transform overhead should satisfy NFR-003;
- disk writes on unchanged requests must be effectively zero;
- quality gates must pass.

If soft compact causes a larger mid-prefix invalidation cost than it saves, raise threshold/batch or disable it for that profile.

---

## 7. Coding quality plan — TEST-QUAL

## 7.1 Evaluation dimensions

Score each workload for:

- task completion;
- correctness of edits;
- tests passing;
- constraint retention;
- avoidance of previously rejected approaches;
- diagnosis of tool errors;
- number and success of recalls;
- redundant re-reading/rework;
- total wall-clock and turns.

## 7.2 Required scenarios

At minimum:

1. Modify code based on a constraint in an early large file read.
2. Fix a failure whose decisive stack frame is at the end of a large output.
3. Respect an API decision made many turns earlier.
4. Resume after restart and continue correctly.
5. Switch branch and avoid importing the other branch's evidence.
6. Use a result with duplicate tool-call-like identity fixture.
7. Complete a multi-tool reasoning loop without active reasoning removal.
8. Detect and recall an archived exact symbol/path.
9. Avoid recall when pointer preview is sufficient.
10. Handle missing/corrupt archive transparently.

## 7.3 Repetitions and grading

- Use deterministic fixtures and fixed task prompts.
- Run enough seeds/repetitions to distinguish consistent effects; minimum 10 per local model/configuration for stochastic models.
- Use automated repository tests for objective correctness.
- Blind human grading may supplement but not replace executable checks.
- Persist prompts, configs, result summaries, and non-sensitive hashes.

## 7.4 Quality acceptance

- No critical scenario may regress from pass to fail under default configuration.
- Aggregate completion rate may not decrease by more than 3 percentage points.
- Tool/error evidence recall scenarios must pass ≥95%.
- Exact archive resolution and integrity must pass 100%.
- Any individual mechanism causing regression must be disabled by default even if the combined performance number improves.

---

## 8. Validation artifacts

Create one folder per release candidate:

```text
docs/context-management-v1/validation-results/
  YYYY-MM-DD-<version>/
    environment.md
    versions.json
    test-summary.md
    provider-profiles.json
    perf-raw.jsonl
    perf-summary.md
    quality-raw.jsonl
    quality-summary.md
    migration-report.md
    rollback-report.md
    request-shape-hashes.jsonl
```

Do not commit raw proprietary prompts, source, reasoning, or tool output. Store sanitized fixtures and cryptographic hashes where evidence is sensitive.

---

## 9. Release checklist

- [ ] All P0 suites pass.
- [ ] All P1 suites pass or have an approved, documented non-default exclusion.
- [ ] oMLX provider validation passes.
- [ ] llama.cpp provider validation passes.
- [ ] Performance gate passes.
- [ ] Quality gate passes.
- [ ] No open high-severity security/correctness issue.
- [ ] Migration is idempotent and rehearsed.
- [ ] Rollback is rehearsed.
- [ ] TUI, print, and RPC paths pass.
- [ ] Package typecheck/tests/pack/load pass.
- [ ] README and UI match final defaults.
- [ ] `TRACEABILITY.md` contains no orphan P0/P1 requirement or test.
- [ ] Validation artifacts are persisted.
