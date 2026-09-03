# Context Management v1 — review evidence

## 1. Review identity and scope

**Date:** 2026-09-02  
**Reviewed product:** `@maheidem/pi-thinking-saver` version `0.1.1`  
**Location:** `custom-extensions/pi-thinking-saver/`  
**Primary intended deployment:** Pi with self-hosted models served through oMLX and llama.cpp  
**Review mode:** source inspection, documentation inspection, test/typecheck/package execution, and focused external research

This record separates:

- **confirmed defects/behavior** — directly established from source or repeatable command output;
- **risks** — plausible failure modes requiring targeted validation;
- **opinions/product decisions** — recommended direction, not empirical fact;
- **external facts** — claims supported by linked primary or ecosystem sources.

Anthropic is not treated as the target architecture. It is mentioned only where existing implementation comments or policy choices were shaped around it, or where forcing a mode could create a general protocol problem.

---

## 2. Baseline artifact inventory

Reviewed implementation files:

```text
custom-extensions/pi-thinking-saver/
  README.md
  LICENSE
  package.json
  tsconfig.json
  extensions/thinking-saver.ts
  extensions/lib/ctx-panel.ts
  tests/run.mjs
  tests/panel.test.mjs
  tests/soft-compact.test.mjs
  tests/extension.test.mjs
```

Related design note:

```text
notes/context-saver-thinking-fork.md
```

Relevant Pi/workbench references inspected for the review included extension hooks, OpenAI-compatible serialization behavior, TUI conventions, package discipline, and the local `pi-extension-builder` standards.

### Baseline hashes

```text
745c90d46714ba7d223e8837e71e44108555c7961c2c1479410fd37b73342119  extensions/thinking-saver.ts
91d03176481bb096af084e556ba21b1ee7ad63656038b948d2c994d00bf0e4fa  extensions/lib/ctx-panel.ts
51194c675ff83bb6f2d911900de542379595c1cc86404056dfa96ebed2be1441  README.md
721690ada4e60ac036230e7dbc62f45835110fd59c7b2bd3feda71dc4b83a7cf  package.json
```

Repository commit at review time: `ff599d0`; the extension was in an uncommitted/untracked working-tree area, so hashes—not commit alone—identify the reviewed baseline.

---

## 3. Baseline command evidence

Executed from the extension directory:

```bash
npm test
npm run typecheck
npm pack --dry-run
```

Observed:

- tests passed;
- typecheck passed;
- package dry-run passed;
- tarball contained five intended files;
- package size was approximately 23.0 KB compressed and 87.0 KB unpacked;
- panel suite reported 30 passed;
- soft-compact suite reported 34 passed;
- extension adapter suite reported 15 passed.

Interpretation: the current test model is green. It does not cover real oMLX/llama.cpp requests, path-prefix/symlink attacks, same-process session changes, restart frontier recovery, config-write faults, model-quality regression, or actual cache benefit.

---

## 4. Current architecture map

## 4.1 Mechanism A — immediate tool-output sandboxing

Relevant source:

- heavy-tool list: `extensions/thinking-saver.ts:78`
- archive filename and serialization: `:362-370`
- first-five-line preview: `:372-381`
- tool-result interception: `:827-852`

Behavior:

1. Intercept selected fresh tool results.
2. Estimate content bytes.
3. If threshold exceeded, write exact serialized text to `sandbox-<tool>-<Date.now()>.txt`.
4. Replace result with metadata plus first five lines.
5. Preserve event `details` and `isError` fields.

Important distinction: the model does not first receive the full oversized result. This is not historical compaction.

## 4.2 Mechanism B — thinking offload/pacing

Relevant source:

- mode selection: `:204-215`
- journal state: `:218-220`, `:413-458`
- completed-turn candidate selection: `:475-525`
- immediate offload transform: `:536-579`
- paced transform/frontier: `:588-661`

Behavior:

- `offload`: strips all observed thinking blocks from copied assistant messages and appends a stable path tombstone.
- `pace`: identifies older completed turns, advances a process-memory count frontier in batches, archives selected thinking, and reapplies selected stripping on subsequent calls.

## 4.3 Mechanism C — soft compact

Relevant source:

- eligibility and size: `:690-705`
- keep/prunable/baseline logic: `:708-724`
- archival and pointer: `:726-755`
- stats/notification: `:757-769`

Behavior:

1. Locate eligible historical tool results.
2. Protect an eligible-result keep window and absolute newest eligible result.
3. Reapply IDs found in an in-memory/reseeded retired set.
4. Advance at context-pressure and batch threshold.
5. Append exact serialized text to a session-named Markdown journal.
6. Replace content with path, anchor, two-line preview, and recall hint.

## 4.4 Control and recall

- config writes: `:142-193`
- stats writes: `:296-320`
- panel assembly and actions: approximately `:986-1236`
- nested commands: approximately `:1259-1526`
- recall tool: `:1541-1566`
- startup/shutdown hooks: `:1568-1581`

---

## 5. Confirmed defects and behaviors

## C-001 — lexical path containment is insufficient

Source:

```ts
const absolutePath = resolve(params.path);
if (!absolutePath.startsWith(CONFIG_DIR)) ...
```

`extensions/thinking-saver.ts:1553-1558`

Confirmed from code semantics:

- a sibling whose name begins with the root string passes lexical prefix comparison;
- canonical symlink target is not checked.

This is a local file-read boundary defect in an LLM-callable tool.

## C-002 — session state is stored globally

Process-global variables:

- `wireEvictedCount`: `:104`
- `trimmedToolResults`: `:135`
- `journalRef`, `toolJournalRef`, `journaledKeys`: `:218-220`

`openJournal()` returns the already cached path without validating current session: `:413-416`.

Confirmed behavior: the code has no map or reset keyed by a changed session ID. Whether a concrete Pi flow reuses the process is a lifecycle condition to test, but the implementation itself is not session-safe under reuse.

## C-003 — fresh large results are hidden before inspection

`sandboxOutput()` retains only the first five lines in the replacement at `:372-381`. The `tool_result` hook applies this immediately at `:827-852`.

Confirmed behavior: content after line five is absent from active context unless the model calls recall.

## C-004 — old tool retirement is not monotonic under keep-setting changes

At `:708-713`, baseline is selected from the current `prunable` list. Increasing the keep count can remove an old retired item from `prunable`, preventing baseline transformation and restoring full historical content.

Confirmed from algorithm. Existing tests cover lowering keep, not raising it.

## C-005 — pace state cannot be reliably reconstructed

- frontier is `wireEvictedCount` in memory only (`:104`);
- journal reseed expects `## Turn <key> @` (`:441-447` and `openJournal` regex use);
- pace writes `## Turn @ <timestamp>` without key (`:619`).

Confirmed mismatch: pace headings cannot populate the expected key from the persisted journal.

## C-006 — fallback identity is positional

At `:703`, missing IDs become `idx${i}`. Earlier compaction/reorder can change index identity. Tool-call IDs also lack a content hash in the retired set and headings.

## C-007 — persistence is direct and errors are silent

Config and stats call `writeFileSync` directly and catch all failures without surfacing them (`:142-193`, `:296-320`). A malformed primary config is ignored and startup later saves current/default values.

## C-008 — retention excludes journals

`cleanupSandboxFiles()` selects only names matching `sandbox-*.txt` (`:773-785`). Thinking and tool journals have no quota or age cleanup.

## C-009 — filename uniqueness relies on milliseconds

Immediate archives use `Date.now()` (`:366`). Same-tool same-millisecond writes select the same path and `writeFileSync` overwrites normally.

## C-010 — pressure claim and implementation differ

The hook comment states soft compact runs after thinking so pressure is measured on a thinking-free wire (`:817-821`). Selection uses `ctx.getContextUsage()` (`:716`) without recomputing it from transformed messages.

## C-011 — reset lacks confirmation

Panel key handling calls `resetStats()` directly before showing success (`extensions/lib/ctx-panel.ts:120-136`).

## C-012 — doctor glyphs can misstate failure

The report prepends `✅` to interpolated booleans such as `Config dir: false` (`extensions/thinking-saver.ts:900-906`).

---

## 6. Risks requiring empirical validation

## RISK-001 — cognitive regression after thinking retirement

Exact reasoning remains on disk but may contain constraints, unresolved hypotheses, rejected alternatives, or intended next steps that final assistant text did not preserve. The model may not know to recall it.

Required evidence: TEST-THINKING, TEST-PROVIDER, and TEST-QUAL.

## RISK-002 — immediate previews miss decisive tail/middle evidence

Common test/compiler/build outputs put summaries or root diagnostics late. A first-five-lines preview is systematically weak for these tools.

Required evidence: IMM-003 and quality scenarios.

## RISK-003 — cache rewrite costs exceed reclaimed context

Soft compact changes old prompt positions. On oMLX/llama.cpp, that may invalidate a long reusable suffix after the first changed token. At some trigger/batch sizes, retaining old content could be faster than retiring it.

Required evidence: per-request prefix and TTFT measurements in TEST-PERF.

## RISK-004 — local reasoning serialization incompatibility

Pi's OpenAI-compatible adapter handles raw reasoning fields, signatures, `reasoning_details`, and chat-template settings. Removing internal thinking blocks before conversion may interact differently with Qwen, gpt-oss, DeepSeek, and custom templates.

Required evidence: captured real request bodies and provider acceptance in TEST-PROVIDER.

## RISK-005 — tombstones influence behavior

The stable tombstone is ordinary assistant text. Models may mimic, over-attend to, ignore, or interpret it as a prior assistant decision.

Required evidence: THINK-010 ablation.

## RISK-006 — archive recall cost cancels savings

Extra model/tool round trips and reintroduced bytes can offset prefill reduction.

Required evidence: recall frequency and total-turn latency, not just archive bytes.

## RISK-007 — plaintext archives capture secrets

Tool output and thinking can contain secrets or proprietary code. No network request is made, but local exposure, backups, indexing, and indefinite retention still matter.

Required controls: permissions, disclosure, quota/retention, deletion, and audit.

---

## 7. Product judgments adopted by the spec

These are recommendations, not facts proved by source inspection.

### J-001

Historical soft compact is the strongest mechanism because content was available at least once, retirement is pressure-gated, and exact recall remains possible.

### J-002

Immediate sandboxing is the highest-risk mechanism and should default off until its quality/performance value is independently demonstrated.

### J-003

For local reasoning models, preserve active tool-loop reasoning and consider retirement only after completed-turn boundaries.

### J-004

Use explicit oMLX/llama.cpp model/template profiles; unknown profiles should preserve thinking.

### J-005

Use deterministic exact pointers rather than LLM-generated summaries in v1.

### J-006

Treat retirement as a monotonic wire epoch. Any resurrection must be an explicit cache-invalidating operation.

### J-007

Do not call source-byte differences “savings” without measured provider and quality evidence.

---

## 8. External evidence

## 8.1 llama.cpp prompt caching

Primary repository/server documentation:

- <https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md>

Search-visible documentation states that prompt caching is enabled by default (`--cache-prompt`) and describes cache reuse controls. Tool-call support depends on Jinja/chat-template configuration.

Relevant maintainer/community discussions:

- KV cache reuse tutorial/discussion: <https://github.com/ggml-org/llama.cpp/discussions/13606>
- server prompt cache discussion: <https://github.com/ggml-org/llama.cpp/discussions/10937>
- prompt cache discussion: <https://github.com/ggml-org/llama.cpp/discussions/8947>

Implication drawn for this spec: unchanged long prefixes can avoid repeated prompt processing, but exact behavior is server/version/config dependent and must be benchmarked.

## 8.2 oMLX prefix/KV caching

Primary product/project entry points:

- <https://omlx.ai/>
- <https://github.com/ml-explore/mlx/discussions/3203>

oMLX describes paged SSD KV caching, prefix sharing, and reduced TTFT for coding-agent workloads.

Implication drawn for this spec: prompt-prefix stability is a first-class local performance concern. This does not prove that any specific retirement threshold improves performance; TEST-PERF must do so.

## 8.3 Qwen reasoning and tool use

Official Qwen documentation:

- Thinking parsing: <https://qwen.readthedocs.io/en/latest/inference/transformers.html>
- Function calling: <https://qwen.readthedocs.io/en/latest/framework/function_call.html>
- Qwen repository: <https://github.com/QwenLM/Qwen3>

These sources demonstrate structured thinking/reasoning and tool-use handling. Exact multi-turn preservation behavior depends on serving/template integration.

Implication: a generic “all OpenAI-compatible local providers” offload policy is too broad; validate concrete profiles.

## 8.4 Pi OpenAI-compatible conversion

The installed Pi OpenAI-compatible adapter was inspected at:

```text
/opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/
  node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js
```

Relevant observed behavior around its message conversion:

- collects `thinking` blocks;
- parses reasoning details/signatures;
- emits provider-compatible raw reasoning fields in supported formats;
- can derive preserved `reasoning_details` from thinking or tool-call signatures;
- sets Qwen chat-template `preserve_thinking: true` in one compatibility path;
- can require empty `reasoning_content` on assistant messages.

Implication: test the actual serialized HTTP request after extension transformation. Internal-message inspection is insufficient.

## 8.5 General context compaction evidence

Anthropic engineering guidance on agent context management was found during research:

- <https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents>

It recommends evaluating compaction on realistic complex traces and prioritizing recall. This is supporting general design evidence only, not a target-provider requirement.

---

## 9. Existing strengths to preserve

1. The context hook changes only provider-facing copies, not canonical transcript history.
2. Exact original textual content is archived instead of replaced by generated summaries.
3. Soft compact protects errors, image-bearing results, the newest result, configured newest items, small results, and exclusions under its current model.
4. Pointer transformation is intended to be deterministic between events.
5. TUI uses a consolidated `/ctx` control panel with headless nested commands.
6. Current tests isolate HOME and package contents are narrow.
7. The extension performs no network requests in its core path.
8. MIT attribution to the upstream foundation is retained.

These strengths must not be lost during hardening.

---

## 10. Evidence limitations

- No real oMLX or llama.cpp performance benchmark was executed during the review.
- No full coding-task quality ablation was executed.
- The session cross-contamination finding is established as an implementation flaw under same-process session reuse; exact Pi command lifecycle behavior still requires an integration reproduction.
- Provider behavior changes across versions and templates; linked sources do not replace pinned validation.
- Search results were used to locate sources; consequential design claims should be rechecked against pinned source versions during implementation.
- The baseline working tree was not clean, so artifact hashes identify reviewed files more reliably than commit ID.

---

## 11. Reproduction pointers

Useful source queries:

```bash
rg -n "journalRef|toolJournalRef|wireEvictedCount|trimmedToolResults" \
  custom-extensions/pi-thinking-saver/extensions/thinking-saver.ts

rg -n "startsWith\(CONFIG_DIR|Date\.now|const keep =|getContextUsage" \
  custom-extensions/pi-thinking-saver/extensions/thinking-saver.ts

rg -n "resetStats|doctorReport|cleanupSandboxFiles" \
  custom-extensions/pi-thinking-saver/extensions/{thinking-saver.ts,lib/ctx-panel.ts}
```

Baseline checks:

```bash
cd custom-extensions/pi-thinking-saver
npm test
npm run typecheck
npm pack --dry-run
```

All future validation results should be stored under the location defined in `TEST-AND-VALIDATION-PLAN.md` and linked from `TRACEABILITY.md`.
